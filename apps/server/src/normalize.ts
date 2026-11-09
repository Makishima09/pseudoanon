/*
 * El texto, tal como lo verá la persona y tal como se tapa. Un PDF deja
 * caracteres raros entre cifras y palabras: espacios duros o finos, rayas,
 * guiones que no cortan, glifos de uso privado. En pantalla salen como cajas
 * y, peor, las reglas no reconocen un teléfono partido por ellos. Se cambian
 * aquí, en un único sitio: lo extraído de un documento y lo pegado a mano
 * pasan por esta función antes de llegar al guardián.
 *
 * Cada carácter se cambia por uno (salvo los de los planos privados
 * suplementarios, que ocupan dos unidades y pasan a ser un espacio): el texto
 * se sigue leyendo igual.
 */

/** Cualquier separador de espacio de Unicode (duro, fino, de cifra, ideográfico…) salvo el normal. */
const SPACE_SEPARATORS = /(?! )\p{Zs}/gu;
const LINE_SEPARATORS = /[\u2028\u2029]/g;
/** Guiones y rayas (incluido el guion que no corta) y el signo menos. */
const DASHES = /(?!-)[\p{Pd}\u2212]/gu;
/** Uso privado, sin asignar y el carácter de sustitución: lo que sale como una caja. */
const BOXES = /[\p{Co}\p{Cn}\uFFFD]/gu;

export const normalizeText = (text: string): string =>
  text.replace(SPACE_SEPARATORS, " ").replace(LINE_SEPARATORS, "\n").replace(DASHES, "-").replace(BOXES, " ");
