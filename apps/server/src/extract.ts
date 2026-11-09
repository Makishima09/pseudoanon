import mammoth from "mammoth";
import { extractText as extractPdfText, getDocumentProxy } from "unpdf";

/*
 * El texto de un documento subido, sacado en este equipo: nada sale para
 * leerlo. `.txt` (UTF-8 o Windows-1252), `.pdf` con texto (unpdf, que lleva
 * PDF.js) y `.docx` (mammoth). Un PDF escaneado no tiene texto y se dice; no
 * hay reconocimiento de imagen en el MVP.
 */

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export type DocumentKind = "txt" | "pdf" | "docx";

export type ExtractErrorCode = "too_large" | "unsupported_type" | "unreadable" | "no_text";

export class ExtractError extends Error {
  constructor(readonly code: ExtractErrorCode) {
    super(`Document could not be read (${code}).`);
    this.name = "ExtractError";
  }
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

const normalise = (text: string): string => text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

const fromPdf = async (bytes: Buffer): Promise<string> => {
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") throw new ExtractError("unreadable");
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes));
  } catch {
    throw new ExtractError("unreadable");
  }
  try {
    return (await extractPdfText(pdf, { mergePages: true })).text;
  } catch {
    throw new ExtractError("unreadable");
  } finally {
    await pdf.loadingTask.destroy().catch(() => undefined);
  }
};

const fromDocx = async (bytes: Buffer): Promise<string> => {
  // Un .docx es un zip: empieza por «PK».
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new ExtractError("unreadable");
  try {
    return (await mammoth.extractRawText({ buffer: bytes })).value;
  } catch {
    throw new ExtractError("unreadable");
  }
};

export const extractText = async (fileName: string, bytes: Buffer): Promise<{ kind: DocumentKind; text: string }> => {
  if (bytes.length > MAX_UPLOAD_BYTES) throw new ExtractError("too_large");
  const kind = kindOf(fileName);
  if (kind === undefined) throw new ExtractError("unsupported_type");
  const raw = kind === "txt" ? decodeText(bytes) : kind === "pdf" ? await fromPdf(bytes) : await fromDocx(bytes);
  const text = normalise(raw).trim() === "" ? "" : normalise(raw);
  if (text === "" && kind !== "txt") throw new ExtractError("no_text");
  return { kind, text: kind === "txt" ? text : text.trim() };
};
