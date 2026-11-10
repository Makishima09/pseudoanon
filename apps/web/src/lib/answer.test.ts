import { describe, expect, it } from "vitest";
import { answerBlocks, answerHtml, answerPlainText } from "./answer.js";
import { segmentByMarks } from "./text.js";

// Todo ficticio.
type TestMark = { start: number; end: number; category: string };
const blocks = (text: string, marks: TestMark[] = []) => answerBlocks(segmentByMarks(text, marks));
/** Los trozos de una respuesta que es solo texto (un bloque). */
const pieces = (text: string, marks: TestMark[] = []) => {
  const all = blocks(text, marks);
  if (all.length === 0) return [];
  expect(all).toHaveLength(1);
  const [only] = all;
  if (only?.kind !== "text") throw new Error("se esperaba un bloque de texto");
  return only.pieces;
};
const at = (text: string, value: string, category: string): TestMark => ({
  start: text.indexOf(value),
  end: text.indexOf(value) + value.length,
  category,
});

describe("answerBlocks, texto (P11)", () => {
  it("sin Markdown, el texto sale igual, en los mismos trozos", () => {
    const text = "Hola, Ana Ficticia.\nUn saludo.";
    const mark = { start: 6, end: 18, category: "PERSON" };
    expect(pieces(text, [mark])).toEqual([
      { text: "Hola, ", bold: false },
      { text: "Ana Ficticia", mark, bold: false },
      { text: ".\nUn saludo.", bold: false },
    ]);
  });

  it("**negrita** quita los asteriscos y marca el tramo", () => {
    expect(pieces("Total **1.000 €** al mes")).toEqual([
      { text: "Total ", bold: false },
      { text: "1.000 €", bold: true },
      { text: " al mes", bold: false },
    ]);
  });

  it("la negrita cruza los trozos: el dato restaurado queda dentro", () => {
    const text = "Para **Ana Ficticia**: nómina de **octubre de {{x}}**.";
    const name = { start: 7, end: 19, category: "PERSON" };
    expect(pieces(text, [name])).toEqual([
      { text: "Para ", bold: false },
      { text: "Ana Ficticia", mark: name, bold: true },
      { text: ": nómina de ", bold: false },
      { text: "octubre de {{x}}", bold: true },
      { text: ".", bold: false },
    ]);

    const mixed = "**Nómina de Ana Ficticia en octubre**";
    const inside = { start: 12, end: 24, category: "PERSON" };
    expect(pieces(mixed, [inside])).toEqual([
      { text: "Nómina de ", bold: true },
      { text: "Ana Ficticia", mark: inside, bold: true },
      { text: " en octubre", bold: true },
    ]);
  });

  it("un ** sin pareja se queda tal cual", () => {
    expect(pieces("Base **1.000 € y fin")).toEqual([{ text: "Base **1.000 € y fin", bold: false }]);
    expect(pieces("**Uno** y **dos")).toEqual([
      { text: "Uno", bold: true },
      { text: " y **dos", bold: false },
    ]);
    // La pareja va en la misma línea.
    expect(pieces("**abre\ncierra**")).toEqual([{ text: "**abre\ncierra**", bold: false }]);
  });

  it("los títulos (# a ######) pierden las almohadillas y van en negrita", () => {
    expect(pieces("## Resumen de la nómina — Octubre 2026\nTexto normal.")).toEqual([
      { text: "Resumen de la nómina — Octubre 2026", bold: true },
      { text: "\nTexto normal.", bold: false },
    ]);
    expect(pieces("# **Resumen**")).toEqual([{ text: "Resumen", bold: true }]);
    expect(pieces("###### Seis")).toEqual([{ text: "Seis", bold: true }]);
    // Siete almohadillas, sin espacio o no al principio: no es un título.
    expect(pieces("####### Siete\n#sin espacio\nNota # dos")).toEqual([
      { text: "####### Siete\n#sin espacio\nNota # dos", bold: false },
    ]);
  });

  it("las viñetas «- » y «* » salen como «• », también sangradas", () => {
    expect(pieces("- uno\n* dos\n  - tres\n-sin espacio")).toEqual([
      { text: "• uno\n• dos\n  • tres\n-sin espacio", bold: false },
    ]);
    expect(pieces("- **Bruto:** 1.000 €")).toEqual([
      { text: "• ", bold: false },
      { text: "Bruto:", bold: true },
      { text: " 1.000 €", bold: false },
    ]);
  });

  it("lo restaurado no se toca, aunque lleve símbolos de Markdown", () => {
    const text = "# **Ficticia** - S.L.";
    const mark = { start: 0, end: text.length, category: "ORG" };
    expect(pieces(text, [mark])).toEqual([{ text, mark, bold: false }]);
  });

  it("un texto vacío no da trozos", () => {
    expect(pieces("")).toEqual([]);
  });
});

const NOMINA = [
  "Nómina:",
  "",
  "| Concepto | Importe |",
  "|---|---|",
  "| Salario base | 1.650,00 € |",
  "| **Líquido a percibir** | **1.402,50 €** |",
  "",
  "Un saludo.",
].join("\n");

describe("answerBlocks, tablas y rayas (P12)", () => {
  it("una tabla con fila separadora es una tabla: cabecera, filas, negrita y cifras a la derecha", () => {
    expect(blocks(NOMINA)).toEqual([
      { kind: "text", pieces: [{ text: "Nómina:", bold: false }] },
      {
        kind: "table",
        align: ["left", "right"],
        head: [[{ text: "Concepto", bold: false }], [{ text: "Importe", bold: false }]],
        rows: [
          [[{ text: "Salario base", bold: false }], [{ text: "1.650,00 €", bold: false }]],
          [[{ text: "Líquido a percibir", bold: true }], [{ text: "1.402,50 €", bold: true }]],
        ],
      },
      { kind: "text", pieces: [{ text: "Un saludo.", bold: false }] },
    ]);
  });

  it("la alineación de la fila separadora manda; las filas cortas se completan", () => {
    const [table] = blocks("| A | B | C |\n|:--|:-:|--:|\n| 1 | y |");
    expect(table).toEqual({
      kind: "table",
      align: ["left", "center", "right"],
      head: [[{ text: "A", bold: false }], [{ text: "B", bold: false }], [{ text: "C", bold: false }]],
      rows: [[[{ text: "1", bold: false }], [{ text: "y", bold: false }], []]],
    });
  });

  it("un dato restaurado puede ir en una celda, aunque lleve «|» o «**»", () => {
    const text = "| Trabajador | Empresa |\n|---|---|\n| Ana Ficticia | Ficticia | **Supuesta** S.L. |";
    const name = at(text, "Ana Ficticia", "PERSON");
    const org = at(text, "Ficticia | **Supuesta** S.L.", "ORG");
    expect(blocks(text, [name, org])).toEqual([
      {
        kind: "table",
        align: ["left", "left"],
        head: [[{ text: "Trabajador", bold: false }], [{ text: "Empresa", bold: false }]],
        rows: [[[{ text: "Ana Ficticia", mark: name, bold: false }], [{ text: "Ficticia | **Supuesta** S.L.", mark: org, bold: false }]]],
      },
    ]);
  });

  it("sin fila separadora no es una tabla: se queda como texto", () => {
    const text = "| Concepto | Importe |\n| Salario base | 1.650,00 € |";
    expect(pieces(text)).toEqual([{ text, bold: false }]);
  });

  it("una línea con solo ---, *** o ___ es una raya", () => {
    expect(blocks("Uno\n---\nDos\n\n***\n  ___  \n--- no\n-- dos")).toEqual([
      { kind: "text", pieces: [{ text: "Uno", bold: false }] },
      { kind: "rule" },
      { kind: "text", pieces: [{ text: "Dos", bold: false }] },
      { kind: "rule" },
      { kind: "rule" },
      { kind: "text", pieces: [{ text: "--- no\n-- dos", bold: false }] },
    ]);
  });
});

describe("answerPlainText (P11, P12)", () => {
  it("lo que se copia es lo que se ve, sin símbolos de Markdown", () => {
    const text = "## Nómina de Ana Ficticia\n- **Bruto:** 1.000 €\n* Neto: **900 €**\nUn ** suelto.";
    const mark = { start: 13, end: 25, category: "PERSON" };
    expect(answerPlainText(blocks(text, [mark]))).toBe("Nómina de Ana Ficticia\n• Bruto: 1.000 €\n• Neto: 900 €\nUn ** suelto.");
  });

  it("una tabla, una línea por fila con las celdas separadas por tabuladores; la raya, una línea vacía", () => {
    expect(answerPlainText(blocks(NOMINA))).toBe(
      "Nómina:\n\nConcepto\tImporte\nSalario base\t1.650,00 €\nLíquido a percibir\t1.402,50 €\n\nUn saludo.",
    );
    expect(answerPlainText(blocks("Uno\n---\nDos"))).toBe("Uno\n\nDos");
    expect(answerPlainText(blocks("Uno\n\n---\n\nDos"))).toBe("Uno\n\nDos");
  });
});

describe("answerHtml (P12)", () => {
  it("párrafos, saltos, negrita, tabla y raya, con estilos en línea y sin resaltados", () => {
    const table = NOMINA.split("\n").slice(2, 6).join("\n");
    const text = `Hola **Ana Ficticia**,\nadjunto el detalle.\n\n${table}\n---\nUn saludo.`;
    const html = answerHtml(blocks(text, [at(text, "Ana Ficticia", "PERSON")]));
    expect(html).toContain('<p style="margin:0 0 12px">Hola <strong>Ana Ficticia</strong>,<br>adjunto el detalle.</p>');
    expect(html).toContain("<table style=");
    expect(html).toMatch(
      /<thead><tr><th style="[^"]*text-align:left[^"]*">Concepto<\/th><th style="[^"]*text-align:right[^"]*">Importe<\/th><\/tr><\/thead>/,
    );
    expect(html).toMatch(/<td style="[^"]*"><strong>Líquido a percibir<\/strong><\/td>/);
    expect(html).toContain("<hr style=");
    expect(html).toContain(">Un saludo.</p>");
    expect(html).not.toContain("<mark");
    expect(html).not.toContain("**");
  });

  it('escapa &, <, > y " en cada trozo: un dato con <script> sale como texto', () => {
    const evil = '<script>alert("x")</script> & Cía';
    const text = `Cliente: ${evil}\n\n| Nombre |\n|---|\n| **${evil}** |`;
    const first = at(text, evil, "ORG");
    const second = { ...first, start: text.lastIndexOf(evil), end: text.lastIndexOf(evil) + evil.length };
    const html = answerHtml(blocks(text, [first, second]));
    const escaped = "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; Cía";
    expect(html).toContain(`Cliente: ${escaped}</p>`);
    expect(html).toContain(`<strong>${escaped}</strong></td>`);
    expect(html).not.toMatch(/<\/?script/i);
    expect(html).not.toContain('"x"');
  });
});
