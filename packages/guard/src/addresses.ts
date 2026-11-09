/*
 * Direcciones postales con código postal. El detector de nombres a veces
 * corta una dirección por la mitad («94103 San» de «94103 San Francisco
 * Cádiz») y lo que queda sale a la vista. Dos reglas, a propósito de tapar de
 * más:
 *
 * - un tramo de dirección que lleva un código postal se alarga por las
 *   palabras con mayúscula que le siguen en la misma línea;
 * - un código postal de 5 cifras seguido de palabras con mayúscula hasta el
 *   final de la línea es una dirección, la marque o no el detector.
 *
 * Entre esas palabras pueden ir partículas en minúscula («San Sebastián de
 * los Reyes»), comas y paréntesis («(Madrid)»); nunca un salto de línea.
 */

const POSTAL_CODE = /(?<![\p{L}\p{N}])\d{5}(?![\p{L}\p{N}])/gu;
const PARTICLES: ReadonlySet<string> = new Set(["de", "del", "la", "las", "los", "el", "y", "e", "i"]);
/** Lo que separa dos palabras de la misma dirección: espacios, comas y paréntesis, sin saltar de línea. */
const GAP = /^[ \t,()]*/;
/** Una palabra; un punto solo por dentro («S.L»), no el que cierra la frase. */
const TOKEN = /^[\p{L}\p{M}'’-]+(?:\.[\p{L}\p{M}'’-]+)*/u;
const CAPITALIZED = /^\p{Lu}/u;

/**
 * Hasta dónde llegan las palabras con mayúscula que empiezan en `from`, en la
 * misma línea. Devuelve `from` si no hay ninguna. Un paréntesis que se abre
 * dentro se incluye con su cierre.
 */
const capitalizedRunEnd = (text: string, from: number): number => {
  let end = from;
  let pos = from;
  let open = false;
  for (;;) {
    const gap = GAP.exec(text.slice(pos))?.[0] ?? "";
    const token = TOKEN.exec(text.slice(pos + gap.length))?.[0];
    if (token === undefined) break;
    const next = pos + gap.length + token.length;
    if (gap.includes("(")) open = true;
    if (CAPITALIZED.test(token)) {
      end = next;
      // Un paréntesis que cierra justo detrás va con la palabra.
      if (open && text[end] === ")") {
        end += 1;
        open = false;
      }
    } else if (!PARTICLES.has(token)) break;
    pos = next;
  }
  return end;
};

/** Las direcciones que empiezan por un código postal de 5 cifras. */
export const findPostalAddresses = (text: string): string[] => {
  const out: string[] = [];
  for (const m of text.matchAll(POSTAL_CODE)) {
    const codeEnd = m.index + m[0].length;
    // Entre el código y la primera palabra, solo espacios.
    if (!/^[ \t]+\S/.test(text.slice(codeEnd, codeEnd + 4))) continue;
    const end = capitalizedRunEnd(text, codeEnd);
    if (end > codeEnd) out.push(text.slice(m.index, end));
  }
  return [...new Set(out)];
};

/** El final de un tramo de dirección, alargado si lleva un código postal. */
export const extendAddressEnd = (text: string, start: number, end: number): number => {
  if (!new RegExp(POSTAL_CODE.source, "u").test(text.slice(start, end))) return end;
  return Math.max(end, capitalizedRunEnd(text, end));
};
