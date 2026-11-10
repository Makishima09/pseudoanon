import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { extractText, ExtractError, MAX_PDF_OBJECTS, MAX_TEXT_CHARS, MAX_UNPACKED_BYTES, MAX_UPLOAD_BYTES, PDF_TIMEOUT_MS } from "./extract.js";

/** Un PDF mínimo, una línea de texto por página, escrito a mano con sus posiciones. */
const tinyPdf = (...lines: string[]): Buffer => {
  const pages = lines.length === 0 ? [""] : lines;
  const objects: string[] = ["<< /Type /Catalog /Pages 2 0 R >>", ""];
  const kids: string[] = [];
  const font = 3 + pages.length * 2;
  pages.forEach((line, i) => {
    const pageId = 3 + i * 2;
    // Cada salto de línea es otra línea, 14 puntos más abajo: lo que se sale de la página, PDF.js no lo lee.
    const rows = line.split("\n").map((row, r) => `${r === 0 ? "" : "0 -14 Td "}(${row}) Tj`);
    const content = line === "" ? "" : `BT /F1 10 Tf 40 760 Td ${rows.join(" ")} ET`;
    kids.push(`${pageId} 0 R`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${pageId + 1} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`);
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  objects[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages.length} >>`;
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) pdf += `${String(o).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
};

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
const RELS =
  '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';

/** Un DOCX mínimo con sus párrafos. */
const tinyDocx = async (paragraphs: string[]): Promise<Buffer> => {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", CONTENT_TYPES);
  zip.file("_rels/.rels", RELS);
  const body = paragraphs.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join("");
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  );
  return zip.generateAsync({ type: "nodebuffer" });
};

const failure = async (promise: Promise<unknown>): Promise<ExtractError> => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ExtractError);
    return error as ExtractError;
  }
  throw new Error("no ha fallado");
};

// Todo ficticio.
describe("extractText", () => {
  it("un .txt en UTF-8, con o sin BOM", async () => {
    expect(await extractText("nota.txt", Buffer.from("\uFEFFHola, Ana Ficticia.", "utf8"))).toEqual({ kind: "txt", text: "Hola, Ana Ficticia." });
  });

  it("un .txt guardado en Windows-1252 se lee con sus tildes", async () => {
    const latin1 = Buffer.from("Nómina de José Ficticio", "latin1");
    expect((await extractText("nomina.txt", latin1)).text).toBe("Nómina de José Ficticio");
  });

  it("los finales de línea de Windows quedan como saltos normales", async () => {
    expect((await extractText("a.txt", Buffer.from("uno\r\ndos", "utf8"))).text).toBe("uno\ndos");
  });

  it("un .pdf con texto", async () => {
    const { kind, text } = await extractText("contrato.pdf", tinyPdf("Contrato de Ana Ficticia"));
    expect(kind).toBe("pdf");
    expect(text).toContain("Contrato de Ana Ficticia");
  });

  it("un .docx", async () => {
    const { kind, text } = await extractText("informe.docx", await tinyDocx(["Informe de Leocadio Quimera.", "Segundo párrafo."]));
    expect(kind).toBe("docx");
    expect(text).toContain("Informe de Leocadio Quimera.");
    expect(text).toContain("Segundo párrafo.");
  });

  it("un tipo que no conoce, o un contenido que no es lo que dice su extensión, falla con un código", async () => {
    expect((await failure(extractText("foto.png", Buffer.from([0x89, 0x50])))).code).toBe("unsupported_type");
    expect((await failure(extractText("falso.pdf", Buffer.from("no soy un pdf")))).code).toBe("unreadable");
    expect((await failure(extractText("falso.docx", Buffer.from("no soy un docx")))).code).toBe("unreadable");
  });

  it("un PDF sin texto (escaneado) lo dice", async () => {
    expect((await failure(extractText("escaneo.pdf", tinyPdf("")))).code).toBe("no_text");
  });

  it("un .docx que se infla al descomprimirlo (bomba zip) se rechaza sin leerlo entero", async () => {
    const bomb = "<w:t>aaaaaaaaaa</w:t>".repeat(Math.ceil((MAX_UNPACKED_BYTES + 1024) / 20));
    const zip = new JSZip();
    zip.file("[Content_Types].xml", CONTENT_TYPES);
    zip.file("_rels/.rels", RELS);
    zip.file("word/document.xml", `<w:document xmlns:w="x"><w:body><w:p><w:r>${bomb}</w:r></w:p></w:body></w:document>`);
    const bytes = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 9 } });
    expect(bytes.length).toBeLessThan(MAX_UPLOAD_BYTES);
    expect((await failure(extractText("bomba.docx", bytes))).code).toBe("too_large");
  });

  it("un texto de más de 200.000 caracteres se rechaza con su propio código, venga de donde venga", async () => {
    const long = "Texto ficticio de relleno. ".repeat(Math.ceil((MAX_TEXT_CHARS + 10) / 27));
    expect((await failure(extractText("largo.txt", Buffer.from(long, "utf8")))).code).toBe("too_long");
    expect((await failure(extractText("largo.docx", await tinyDocx([long])))).code).toBe("too_long");
    const page = Array.from({ length: 50 }, () => "x".repeat(80)).join("\n");
    expect((await failure(extractText("largo.pdf", tinyPdf(...Array.from({ length: 55 }, () => page))))).code).toBe("too_long");
  });

  it("un PDF con demasiadas páginas se rechaza antes de leerlas", async () => {
    expect((await failure(extractText("muchas.pdf", tinyPdf("a", "b", "c"), { maxPdfPages: 2 }))).code).toBe("too_large");
    expect((await extractText("pocas.pdf", tinyPdf("Uno", "Dos"), { maxPdfPages: 2 })).text).toMatch(/Uno[\s\S]*Dos/);
  });

  it("no acepta ficheros más grandes del límite", async () => {
    expect((await failure(extractText("grande.txt", Buffer.alloc(MAX_UPLOAD_BYTES + 1, 0x61)))).code).toBe("too_large");
  });
});

describe("extractText: texto normal en las dos partes", () => {
  it("los espacios y rayas raros que deja un PDF salen ya normalizados", async () => {
    const raw = "Invoice number RYTFORKV\u20110008, Oct 4\u2013Nov 4, 2026. Tel +1\u2009415\u202F555\u00A00199";
    const { text } = await extractText("factura.txt", Buffer.from(raw, "utf8"));
    expect(text).toBe("Invoice number RYTFORKV-0008, Oct 4-Nov 4, 2026. Tel +1 415 555 0199");
  });
});

describe("extractText: el PDF, acotado antes de leerlo entero (P10-8b)", () => {
  it("con demasiados objetos se rechaza sin abrirlo", async () => {
    expect((await failure(extractText("objetos.pdf", tinyPdf("Uno", "Dos", "Tres"), { maxPdfObjects: 5 }))).code).toBe("too_large");
    expect(MAX_PDF_OBJECTS).toBeGreaterThanOrEqual(5000);
  });

  it("si se pasa del tiempo, se para con su propio código", async () => {
    expect((await failure(extractText("lento.pdf", tinyPdf("Uno", "Dos", "Tres"), { timeoutMs: 0 }))).code).toBe("too_slow");
    expect(PDF_TIMEOUT_MS).toBeLessThanOrEqual(60_000);
  });
});
