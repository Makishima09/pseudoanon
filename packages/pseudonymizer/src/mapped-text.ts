/** Un texto transformado, con la posición en el original de cada carácter suyo (`end` exclusivo). */
export type MappedText = { text: string; starts: number[]; ends: number[] };

/**
 * Caracteres invisibles de formato (Cf): espacio de ancho cero, guion blando,
 * marcas de dirección, etiquetas. No se ven, pero cortan palabras y números.
 */
export const INVISIBLE = /\p{Cf}/u;

/** El carácter (punto de código) que empieza en `index`, o "" al final. */
const charAt = (text: string, index: number): string => {
  const cp = text.codePointAt(index);
  return cp === undefined ? "" : String.fromCodePoint(cp);
};

/**
 * El texto sin los caracteres que diga `drop`, con la posición en el original
 * de cada uno de los que quedan: lo encontrado en el texto resultante se tapa
 * en el original tal como se escribió.
 */
export function dropChars(text: string, drop: (char: string, index: number) => boolean): MappedText {
  const parts: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  for (let i = 0; i < text.length; ) {
    const char = charAt(text, i);
    if (!drop(char, i)) {
      for (let k = 0; k < char.length; k++) {
        parts.push(char.charAt(k));
        starts.push(i);
        ends.push(i + char.length);
      }
    }
    i += char.length;
  }
  return { text: parts.join(""), starts, ends };
}

/** Un tramo del texto transformado, en posiciones del original. */
export const mapBack = (mapped: MappedText, start: number, end: number): { start: number; end: number } => ({
  start: mapped.starts[start]!,
  end: mapped.ends[end - 1]!,
});
