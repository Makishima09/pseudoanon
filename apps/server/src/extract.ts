import JSZip from "jszip";
import mammoth from "mammoth";
import { getDocumentProxy } from "unpdf";
import { normalizeText } from "./normalize.js";

/*
 * El texto de un documento subido, sacado en este equipo: nada sale para
 * leerlo. `.txt` (UTF-8 o Windows-1252), `.pdf` con texto (unpdf, que lleva
 * PDF.js) y `.docx` (mammoth). Un PDF escaneado no tiene texto y se dice; no
 * hay reconocimiento de imagen en el MVP.
 *
 * Todo acotado: un fichero pequeño puede inflarse mucho al leerlo (un .docx
 * de 300 KB llegó a 300 MB de texto). Se mide lo descomprimido de un .docx
 * antes de dárselo a mammoth, se limitan las páginas de un PDF y se deja de
 * leer en cuanto el texto pasa del límite que acepta el guardián.
 */

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
/** Lo que puede ocupar un .docx descomprimido, todas sus partes juntas. */
export const MAX_UNPACKED_BYTES = 30 * 1024 * 1024;
/** El mismo límite de texto que el guardián (`MAX_TEXT_CHARS`). */
export const MAX_TEXT_CHARS = 200_000;
export const MAX_PDF_PAGES = 1000;
const MAX_ZIP_ENTRIES = 2000;

export type DocumentKind = "txt" | "pdf" | "docx";

export type ExtractErrorCode = "too_large" | "too_long" | "unsupported_type" | "unreadable" | "no_text";

export class ExtractError extends Error {
  constructor(readonly code: ExtractErrorCode) {
    super(`Document could not be read (${code}).`);
    this.name = "ExtractError";
  }
}

export interface ExtractOptions {
  maxPdfPages?: number;
}

const kindOf = (fileName: string): DocumentKind | undefined => {
  const ext = /\.([a-z0-9]+)$/i.exec(fileName.trim())?.[1]?.toLowerCase();
  return ext === "txt" || ext === "pdf" || ext === "docx" ? ext : undefined;
};

/** UTF-8 si lo es; si no, Windows-1252, que es como guarda el Bloc de notas antiguo. */
const decodeText = (bytes: Buffer): string => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
};

/** Sin BOM, con saltos de línea normales y sin los caracteres raros de los PDF (`normalize.ts`). */
const normalise = (text: string): string => normalizeText(text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

const assertLength = (text: string): void => {
  if (text.length > MAX_TEXT_CHARS) throw new ExtractError("too_long");
};

const fromPdf = async (bytes: Buffer, maxPages: number): Promise<string> => {
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") throw new ExtractError("unreadable");
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes));
  } catch {
    throw new ExtractError("unreadable");
  }
  try {
    if (pdf.numPages > maxPages) throw new ExtractError("too_large");
    // Página a página, y se para en cuanto el texto pasa del límite.
    const pages: string[] = [];
    let length = 0;
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      let text = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        text += item.str + (item.hasEOL ? "\n" : "");
      }
      page.cleanup();
      pages.push(text.replace(/[^\S\n]+/g, " ").replace(/ *\n */g, "\n"));
      length += text.length;
      if (length > MAX_TEXT_CHARS) throw new ExtractError("too_long");
    }
    return pages.join("\n").replace(/\n{3,}/g, "\n\n");
  } catch (error) {
    if (error instanceof ExtractError) throw error;
    throw new ExtractError("unreadable");
  } finally {
    await pdf.loadingTask.destroy().catch(() => undefined);
  }
};

/**
 * Cuánto ocupa el .docx descomprimido, midiéndolo de verdad (lo que declara
 * el zip puede mentir): se para en cuanto pasa del límite.
 */
const assertUnpackedSize = async (bytes: Buffer): Promise<void> => {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new ExtractError("unreadable");
  }
  const entries = Object.values(zip.files).filter((f) => !f.dir);
  if (entries.length > MAX_ZIP_ENTRIES) throw new ExtractError("too_large");
  let total = 0;
  for (const entry of entries) {
    await new Promise<void>((resolve, reject) => {
      const stream = entry.nodeStream("nodebuffer");
      stream.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > MAX_UNPACKED_BYTES) {
          stream.pause();
          stream.removeAllListeners("data");
          reject(new ExtractError("too_large"));
        }
      });
      stream.on("end", () => resolve());
      stream.on("error", () => reject(new ExtractError("unreadable")));
    });
  }
};

const fromDocx = async (bytes: Buffer): Promise<string> => {
  // Un .docx es un zip: empieza por «PK».
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new ExtractError("unreadable");
  await assertUnpackedSize(bytes);
  try {
    return (await mammoth.extractRawText({ buffer: bytes })).value;
  } catch {
    throw new ExtractError("unreadable");
  }
};

export const extractText = async (
  fileName: string,
  bytes: Buffer,
  options: ExtractOptions = {},
): Promise<{ kind: DocumentKind; text: string }> => {
  if (bytes.length > MAX_UPLOAD_BYTES) throw new ExtractError("too_large");
  const kind = kindOf(fileName);
  if (kind === undefined) throw new ExtractError("unsupported_type");
  const raw =
    kind === "txt" ? decodeText(bytes) : kind === "pdf" ? await fromPdf(bytes, options.maxPdfPages ?? MAX_PDF_PAGES) : await fromDocx(bytes);
  const text = normalise(raw);
  assertLength(text);
  if (text.trim() === "" && kind !== "txt") throw new ExtractError("no_text");
  return { kind, text: kind === "txt" ? text : text.trim() };
};
