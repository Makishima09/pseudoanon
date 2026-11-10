/*
 * La respuesta de la IA llega en Markdown. Aquí se convierte, sin React, en
 * bloques que se pintan con elementos: texto (con negrita, títulos y viñetas),
 * tablas y rayas. También salen de aquí el texto y el HTML que se copian.
 * Lo restaurado (los datos de vuelta) nunca se toca: sus caracteres no cuentan
 * como Markdown y su trozo sigue entero.
 */
import type { Segment } from "./text.js";

/** Un trozo de la respuesta: su texto, su marca (si es un dato restaurado) y si va en negrita. */
export type AnswerPiece<M> = { text: string; mark?: M; bold: boolean };
export type CellAlign = "left" | "center" | "right";
export type AnswerBlock<M> =
  | { kind: "text"; pieces: AnswerPiece<M>[] }
  | { kind: "table"; align: CellAlign[]; head: AnswerPiece<M>[][]; rows: AnswerPiece<M>[][][] }
  | { kind: "rule" };

const HEADING = /^#{1,6}[ \t]+/;
const BULLET = /^([ \t]*)[-*][ \t]+/;
const RULE = /^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$/;
const SEPARATOR_CELL = /^[ \t]*:?-+:?[ \t]*$/;
const BLANK = /^[ \t\r]*$/;
/** Una cifra, con signo, separadores y «€» o «%» si acaso: se alinea a la derecha. */
const NUMERIC = /^[-+−]?\s*\d[\d.,\s]*(?:€|%|eur|euros)?$/i;

type Range = { start: number; end: number };

/**
 * Los bloques de la respuesta, listos para pintar:
 * - `**negrita**` en la misma línea (o celda), aunque cruce un dato restaurado; un `**` sin pareja se queda tal cual;
 * - un título (`#` a `######` y un espacio) pierde las almohadillas y va en negrita;
 * - una viñeta (`- ` o `* `, con o sin sangría) sale como `• `;
 * - líneas seguidas que empiezan y acaban en `|`, con la segunda separadora (`|---|:--:|`), son una tabla;
 * - una línea con solo `---`, `***` o `___` es una raya.
 */
export const answerBlocks = <M>(segments: readonly Segment<M>[]): AnswerBlock<M>[] => {
  const text = segments.map((s) => s.text).join("");
  // De qué trozo viene cada carácter; los de un dato restaurado no se tocan.
  const owner: number[] = [];
  segments.forEach((s, i) => {
    for (let k = 0; k < s.text.length; k++) owner.push(i);
  });
  const restored = (i: number) => segments[owner[i] ?? -1]?.mark !== undefined;
  const free = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (restored(i)) return false;
    return true;
  };

  // Lo que sale de cada carácter («» si se quita) y si va en negrita. Por unidades
  // de UTF-16, como `length` y las marcas (no por caracteres de Unicode).
  const out = text.split("");
  const bold = new Array<boolean>(text.length).fill(false);

  /** Los «**» libres del tramo, por parejas; el último sin pareja se queda. */
  const pairBold = (from: number, to: number) => {
    const stars: number[] = [];
    for (let i = from; i < to - 1; i++) {
      if (text[i] === "*" && text[i + 1] === "*" && free(i, i + 2)) {
        stars.push(i);
        i++;
      }
    }
    for (let p = 0; p + 1 < stars.length; p += 2) {
      const open = stars[p] ?? 0;
      const close = stars[p + 1] ?? 0;
      out[open] = out[open + 1] = out[close] = out[close + 1] = "";
      for (let i = open + 2; i < close; i++) bold[i] = true;
    }
  };

  /** Los caracteres seguidos del tramo, del mismo trozo y con la misma negrita, juntos. */
  const piecesIn = (from: number, to: number): AnswerPiece<M>[] => {
    const pieces: AnswerPiece<M>[] = [];
    let current: { owner: number; piece: AnswerPiece<M> } | undefined;
    for (let i = from; i < to; i++) {
      const piece = out[i] ?? "";
      if (piece === "") continue;
      const source = owner[i] ?? 0;
      const strong = bold[i] ?? false;
      if (current !== undefined && current.owner === source && current.piece.bold === strong) {
        current.piece.text += piece;
        continue;
      }
      const mark = segments[source]?.mark;
      current = { owner: source, piece: mark === undefined ? { text: piece, bold: strong } : { text: piece, mark, bold: strong } };
      pieces.push(current.piece);
    }
    return pieces;
  };

  const lines: Range[] = [];
  for (let start = 0; start <= text.length; ) {
    const newline = text.indexOf("\n", start);
    const end = newline === -1 ? text.length : newline;
    lines.push({ start, end });
    start = end + 1;
  }
  const lineText = (l: Range) => text.slice(l.start, l.end);

  /** Las celdas de una fila de tabla, o nada si la línea no lo es. Un «|» restaurado o con «\» delante no separa. */
  const cellsOf = (l: Range): Range[] | undefined => {
    let start = l.start;
    let end = l.end;
    while (start < end && " \t\r".includes(text[start] ?? "")) start++;
    while (end > start && " \t\r".includes(text[end - 1] ?? "")) end--;
    if (end - start < 2 || text[start] !== "|" || text[end - 1] !== "|" || !free(start, start + 1) || !free(end - 1, end)) return undefined;
    const cells: Range[] = [];
    let from = start + 1;
    for (let i = start + 1; i < end - 1; i++) {
      if (text[i] === "|" && text[i - 1] !== "\\" && free(i, i + 1)) {
        cells.push({ start: from, end: i });
        from = i + 1;
      }
    }
    cells.push({ start: from, end: end - 1 });
    // Sin los espacios de los lados.
    return cells.map((c) => {
      let s = c.start;
      let e = c.end;
      while (s < e && " \t".includes(text[s] ?? "")) s++;
      while (e > s && " \t".includes(text[e - 1] ?? "")) e--;
      return { start: s, end: e };
    });
  };
  const isSeparator = (cells: Range[] | undefined) =>
    cells !== undefined && cells.every((c) => SEPARATOR_CELL.test(text.slice(c.start, c.end)));
  const alignOf = (c: Range): CellAlign | undefined => {
    const spec = text.slice(c.start, c.end);
    const left = spec.startsWith(":");
    const right = spec.endsWith(":");
    return left && right ? "center" : right ? "right" : left ? "left" : undefined;
  };

  const tableAt = (index: number): { block: AnswerBlock<M>; lines: number } | undefined => {
    const first = lines[index];
    const second = lines[index + 1];
    if (first === undefined || second === undefined) return undefined;
    const headCells = cellsOf(first);
    const separator = cellsOf(second);
    if (headCells === undefined || separator === undefined || !isSeparator(separator)) return undefined;
    const rowCells: Range[][] = [];
    for (let k = index + 2; k < lines.length; k++) {
      const row = cellsOf(lines[k] ?? { start: 0, end: 0 });
      if (row === undefined) break;
      rowCells.push(row);
    }
    const cellPieces = (c: Range) => {
      pairBold(c.start, c.end);
      return piecesIn(c.start, c.end);
    };
    const head = headCells.map(cellPieces);
    const rows = rowCells.map((r) => r.map(cellPieces));
    const columns = Math.max(head.length, ...rows.map((r) => r.length));
    const pad = (r: AnswerPiece<M>[][]) => [...r, ...Array.from({ length: columns - r.length }, () => [])];
    const plain = (cell: AnswerPiece<M>[] | undefined) => (cell ?? []).map((p) => p.text).join("");
    const align = Array.from({ length: columns }, (_, col): CellAlign => {
      const given = separator[col] === undefined ? undefined : alignOf(separator[col]);
      if (given !== undefined) return given;
      // Sin indicación: a la derecha si todas las celdas con algo de la columna son cifras.
      const values = rows.map((r) => plain(r[col])).filter((v) => v.trim() !== "");
      return values.length > 0 && values.every((v) => NUMERIC.test(v.trim())) ? "right" : "left";
    });
    return { block: { kind: "table", align, head: pad(head), rows: rows.map(pad) }, lines: 2 + rowCells.length };
  };

  const blocks: AnswerBlock<M>[] = [];
  let paragraph: Range[] = [];
  const flush = () => {
    // Sin las líneas en blanco de los lados: la tabla y la raya ya llevan su espacio.
    while (paragraph.length > 0 && BLANK.test(lineText(paragraph[0] ?? { start: 0, end: 0 }))) paragraph.shift();
    while (paragraph.length > 0 && BLANK.test(lineText(paragraph[paragraph.length - 1] ?? { start: 0, end: 0 }))) paragraph.pop();
    const first = paragraph[0];
    const last = paragraph[paragraph.length - 1];
    if (first !== undefined && last !== undefined) blocks.push({ kind: "text", pieces: piecesIn(first.start, last.end) });
    paragraph = [];
  };

  for (let index = 0; index < lines.length; ) {
    const line = lines[index] ?? { start: 0, end: 0 };
    const table = tableAt(index);
    if (table !== undefined) {
      flush();
      blocks.push(table.block);
      index += table.lines;
      continue;
    }
    const content = lineText(line);
    if (RULE.test(content) && free(line.start, line.end)) {
      flush();
      blocks.push({ kind: "rule" });
      index++;
      continue;
    }

    let from = line.start;
    const heading = HEADING.exec(content);
    const bullet = heading === null ? BULLET.exec(content) : null;
    if (heading !== null && free(line.start, line.start + heading[0].length)) {
      for (let i = line.start; i < line.start + heading[0].length; i++) out[i] = "";
      for (let i = line.start; i < line.end; i++) bold[i] = true;
      from = line.start + heading[0].length;
    } else if (bullet !== null && free(line.start, line.start + bullet[0].length)) {
      const marker = line.start + (bullet[1] ?? "").length;
      out[marker] = "• ";
      for (let i = marker + 1; i < line.start + bullet[0].length; i++) out[i] = "";
      from = line.start + bullet[0].length;
    }
    pairBold(from, line.end);
    paragraph.push(line);
    index++;
  }
  flush();
  return blocks;
};

const piecesText = (pieces: readonly { text: string }[]) => pieces.map((p) => p.text).join("");

/**
 * El texto de la respuesta tal como se ve, sin símbolos de Markdown, para pegarlo en un correo:
 * una tabla, una línea por fila con las celdas separadas por tabuladores; una raya, una línea vacía.
 */
export const answerPlainText = <M>(blocks: readonly AnswerBlock<M>[]): string =>
  blocks
    .map((b) =>
      b.kind === "text" ? piecesText(b.pieces) : b.kind === "rule" ? "" : [b.head, ...b.rows].map((r) => r.map(piecesText).join("\t")).join("\n"),
    )
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n");

/** Para meter texto en HTML: es el único sitio donde un texto se convierte en HTML. */
export const escapeHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const P_STYLE = "margin:0 0 12px";
const TABLE_STYLE = "border-collapse:collapse;margin:0 0 12px";
const CELL_STYLE = "border:1px solid #c8cdd4;padding:4px 8px;vertical-align:top";
const HR_STYLE = "border:0;border-top:1px solid #c8cdd4;margin:12px 0";

/** Los trozos en HTML: negrita con <strong>, y los datos restaurados como texto normal (sin resaltar). */
const piecesHtml = (pieces: readonly { text: string; bold: boolean }[]) =>
  pieces.map((p) => (p.bold ? `<strong>${escapeHtml(p.text)}</strong>` : escapeHtml(p.text))).join("");

/**
 * La respuesta en HTML sencillo, con estilos en línea, para pegarla en Outlook o Gmail:
 * párrafos con <p> y <br>, <strong>, tablas con bordes y rayas. Todo el texto va escapado.
 */
export const answerHtml = <M>(blocks: readonly AnswerBlock<M>[]): string =>
  blocks
    .map((b) => {
      if (b.kind === "rule") return `<hr style="${HR_STYLE}">`;
      if (b.kind === "text") {
        // Los saltos van fuera de la negrita (que no pasa de una línea): se puede partir el HTML por ellos.
        return piecesHtml(b.pieces)
          .split(/\n(?:[ \t\r]*\n)+/)
          .map((p) => `<p style="${P_STYLE}">${p.replace(/\r?\n/g, "<br>")}</p>`)
          .join("");
      }
      const cell = (tag: "th" | "td", pieces: AnswerPiece<M>[], col: number) =>
        `<${tag} style="${CELL_STYLE};text-align:${b.align[col] ?? "left"}">${piecesHtml(pieces)}</${tag}>`;
      const head = `<thead><tr>${b.head.map((c, col) => cell("th", c, col)).join("")}</tr></thead>`;
      const body = `<tbody>${b.rows.map((r) => `<tr>${r.map((c, col) => cell("td", c, col)).join("")}</tr>`).join("")}</tbody>`;
      return `<table style="${TABLE_STYLE}">${head}${body}</table>`;
    })
    .join("");
