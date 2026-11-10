/*
 * La respuesta de la IA llega en Markdown. Aquí se convierte, sin React y sin
 * HTML, en trozos que se pintan con elementos: negrita, títulos y viñetas.
 * Lo restaurado (los datos de vuelta) nunca se toca: sus caracteres no cuentan
 * como Markdown y su trozo sigue entero.
 */
import type { Segment } from "./text.js";

/** Un trozo de la respuesta: su texto, su marca (si es un dato restaurado) y si va en negrita. */
export type AnswerPiece<M> = { text: string; mark?: M; bold: boolean };

const HEADING = /^#{1,6}[ \t]+/;
const BULLET = /^([ \t]*)[-*][ \t]+/;

/**
 * Los trozos de la respuesta, listos para pintar:
 * - `**negrita**` en la misma línea, aunque cruce un dato restaurado; un `**` sin pareja se queda tal cual;
 * - un título (`#` a `######` y un espacio) pierde las almohadillas y va en negrita;
 * - una viñeta (`- ` o `* `, con o sin sangría) sale como `• `.
 */
export const answerPieces = <M>(segments: readonly Segment<M>[]): AnswerPiece<M>[] => {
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

  // Lo que sale de cada carácter («» si se quita) y si va en negrita.
  // Por unidades de UTF-16, como `length` y las marcas (no por caracteres de Unicode).
  const out = text.split("");
  const bold = new Array<boolean>(text.length).fill(false);

  let start = 0;
  while (start <= text.length) {
    const newline = text.indexOf("\n", start);
    const end = newline === -1 ? text.length : newline;
    const line = text.slice(start, end);
    let from = start;

    const heading = HEADING.exec(line);
    const bullet = heading === null ? BULLET.exec(line) : null;
    if (heading !== null && free(start, start + heading[0].length)) {
      for (let i = start; i < start + heading[0].length; i++) out[i] = "";
      for (let i = start; i < end; i++) bold[i] = true;
      from = start + heading[0].length;
    } else if (bullet !== null && free(start, start + bullet[0].length)) {
      const marker = start + (bullet[1] ?? "").length;
      out[marker] = "• ";
      for (let i = marker + 1; i < start + bullet[0].length; i++) out[i] = "";
      from = start + bullet[0].length;
    }

    // Los «**» libres de la línea, por parejas; el último sin pareja se queda.
    const stars: number[] = [];
    for (let i = from; i < end - 1; i++) {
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

    start = end + 1;
  }

  // Se juntan los caracteres seguidos del mismo trozo y con la misma negrita.
  const pieces: AnswerPiece<M>[] = [];
  let current: { owner: number; piece: AnswerPiece<M> } | undefined;
  for (let i = 0; i < text.length; i++) {
    const piece = out[i] ?? "";
    if (piece === "") continue;
    const from = owner[i] ?? 0;
    const strong = bold[i] ?? false;
    if (current !== undefined && current.owner === from && current.piece.bold === strong) {
      current.piece.text += piece;
      continue;
    }
    const mark = segments[from]?.mark;
    current = { owner: from, piece: mark === undefined ? { text: piece, bold: strong } : { text: piece, mark, bold: strong } };
    pieces.push(current.piece);
  }
  return pieces;
};

/** El texto de la respuesta tal como se ve, sin símbolos de Markdown: para copiarlo y pegarlo en un correo. */
export const answerPlainText = (pieces: readonly { text: string }[]): string => pieces.map((p) => p.text).join("");
