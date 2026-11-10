/*
 * Adaptado de reforma-digital (packages/agent/src/profile.ts),
 * https://github.com/samuelcorsan/reforma-digital
 * Copyright (c) 2026 Reforma Digital contributors. Licencia MIT; texto
 * completo en THIRD_PARTY_NOTICES.md.
 *
 * Se toman del original las ideas del correo deletreado, del plan de
 * numeración, de la exclusión de importes y de los límites entre cifras. Se
 * reescriben los patrones para corregir lo que dejaba escapar: CIF en
 * minúscula o con separadores, DNI de siete cifras, NUSS con puntos, IBAN con
 * espacios irregulares y correos con letras fuera del ASCII.
 */
import { longestNonOverlapping } from "./spans.js";
import {
  compactIdentifier,
  isValidCcc,
  isValidCif,
  isValidDni,
  isValidIban,
  isValidNie,
  isValidNifKlm,
  isValidNuss,
} from "./validators.js";

export type IdentifierKind =
  | "dni"
  | "nie"
  | "nif"
  | "cif"
  | "nuss"
  | "iban"
  | "ccc"
  | "email"
  | "phone";

/** Un identificador encontrado en el texto, con sus posiciones (`end` exclusivo). */
export type Detection = { kind: IdentifierKind; start: number; end: number };

const WORD = "\\p{L}\\p{N}\\p{M}";
const WORD_START = `(?<![${WORD}])`;
const WORD_END = `(?![${WORD}])`;
/**
 * Un número de solo cifras no es un trozo de otro más largo: «2100 0418 45…»
 * no lleva un NUSS dentro. Sin esto, cualquier cifra larga daría candidatos.
 */
const DIGITS_START = "(?<![\\p{L}\\p{N}]|\\p{N}(?:[ \\u00A0]{1,3}|[./-]))";
const DIGITS_END = "(?![\\p{L}\\p{N}]|(?:[ \\u00A0]{1,3}|[./-])\\p{N})";
/**
 * Separadores dentro de un identificador: un punto, un guion o de uno a tres
 * espacios (un texto justificado o copiado de un PDF deja más de uno, como ya
 * se aceptaba en el IBAN), también los duros, finos y de cifra que dejan los
 * PDF. Sin saltos de línea: unirían renglones distintos.
 */
const SPACES = "[ \\u00A0\\u2007\\u2009\\u202F]{1,3}";
const SEP = `(?:${SPACES}|[.\\-])`;
const SEP_NUSS = `(?:${SPACES}|[./\\-])`;
/** Entre los grupos de miles de un número: un punto o espacios. */
const THOUSANDS_SEP = `(?:\\.|${SPACES})`;

/**
 * La letra de control en mayúscula puede ir separada; en minúscula, solo
 * pegada o tras un guion: «12.000.000 a» es un importe seguido de una
 * preposición, no un DNI.
 */
const CONTROL_LETTER = `(?:${SEP}?[A-Z]|-?[a-z])`;
const SEVEN_DIGITS = `(?:\\d{7}|\\d${THOUSANDS_SEP}\\d{3}${THOUSANDS_SEP}\\d{3})`;

const DNI = new RegExp(
  `${WORD_START}(?:\\d{7,8}|\\d{1,2}(${THOUSANDS_SEP})\\d{3}\\1\\d{3})${CONTROL_LETTER}${WORD_END}`,
  "gu",
);
const prefixed = (upper: string) =>
  new RegExp(
    `${WORD_START}(?:[${upper}]${SEP}?|[${upper.toLowerCase()}]-?)${SEVEN_DIGITS}${CONTROL_LETTER}${WORD_END}`,
    "gu",
  );
const NIE = prefixed("XYZ");
const NIF = prefixed("KLM");
const CIF_LETTERS = "ABCDEFGHJNPQRSUVW";
const CIF = new RegExp(
  `${WORD_START}(?:[${CIF_LETTERS}]${SEP}?|[${CIF_LETTERS.toLowerCase()}]-?)` +
    `(?:\\d{7}|\\d{2}${THOUSANDS_SEP}\\d{3}${THOUSANDS_SEP}\\d{2})(?:${SEP}?[0-9A-J]|-?[a-j])${WORD_END}`,
  "gu",
);
const NUSS = new RegExp(`${DIGITS_START}\\d{2}${SEP_NUSS}?\\d{8}${SEP_NUSS}?\\d{2}${DIGITS_END}`, "gu");
const CCC = new RegExp(`${DIGITS_START}\\d(?:${SEP}?\\d){19}${DIGITS_END}`, "gu");

const LOCAL_CHAR = `[${WORD}._%+\\-]`;
/** En un dictado, «juan punto pérez» es la parte local de un correo. */
const LOCAL = `${LOCAL_CHAR}+(?:\\s+(?:punto|gui[oó]n(?:\\s+bajo)?)\\s+${LOCAL_CHAR}+)*`;
const AT = "(?:@|\\s*[\\[({](?:at|arroba)[\\])}]\\s*|\\s+arroba\\s+)";
const DOT = "(?:\\.|\\s*[\\[({](?:dot|punto)[\\])}]\\s*|\\s+punto\\s+)";
const LABEL = `[${WORD}](?:[${WORD}\\-]*[${WORD}])?`;
/**
 * Empieza donde empieza la palabra: sin ese límite, un texto largo sin
 * espacios se probaría desde cada carácter.
 */
const EMAIL = new RegExp(
  `(?<!${LOCAL_CHAR})${LOCAL}${AT}${LABEL}(?:${DOT}${LABEL})*${DOT}\\p{L}{2,}${WORD_END}`,
  "giu",
);

/**
 * Plan de numeración español: móviles (6 y 7), fijos (8 y 9) y los de
 * servicios (80x, 90x), que también pueden identificar a un cliente. Los que
 * empiezan por 1 a 5 no son números de abonado. El prefijo puede ir entre
 * paréntesis («(91) 555 12 34», «(+34) 91 555 12 34»): el paréntesis de
 * apertura solo va con el número si cierra el prefijo; uno que encierra el
 * número entero («(612 345 678)») se queda fuera.
 */
const PHONE_SEP = `(?:${SEP}|\\)(?:${SPACES})?)`;
const SPANISH_PHONE = new RegExp(
  `(?<![\\p{L}\\p{N}+]|\\p{N}[.,]|[€$]\\s?)(?:(?:\\((?=(?:\\+|00)34\\)))?(?:\\+|00)34\\)?${SEP}?)?(?:\\((?=\\d{2,3}\\)))?[6-9](?:${PHONE_SEP}?\\d){8}(?![\\p{L}\\p{N}]|[.,]\\p{N})`,
  "gu",
);
/**
 * Con el prefijo internacional (E.164: de 8 a 15 cifras), agrupadas por espacios
 * (también finos o duros), puntos, guiones, rayas o paréntesis. El +34 sigue el
 * plan español. Con «00» en lugar del «+» («0044 20 7946 0958», también con un
 * separador tras el 00: «00 44 …», «00-49 …»), igual, pero solo si va agrupado
 * o si lo dice delante una palabra de teléfono: una ristra de cifras sin
 * separar es más a menudo una referencia.
 */
const INTERNATIONAL_PHONE = /(?<![\p{L}\p{N}+])(?:\+|00[ \u00A0.\-]?)(?!34)[1-9](?:[ \u00A0\u2007\u2009\u202F.()\u2010-\u2015\u2212-]{0,2}\d){7,14}(?![.,]?\p{N})/gu;
const GROUPED = /\d\D+\d/u;
const MONEY_AFTER =/^\s?(?:€|\$|eur(?:os?)?(?!\p{L}))/iu;
/** «600.000.000» es más a menudo un importe: así escrito, solo es teléfono si lo dice delante. */
const THOUSANDS = /^\d{3}\.\d{3}\.\d{3}$/;
const PHONE_CONTEXT = /tel[eé]fono|tel[.:]|tlf|tfno|m[oó]vil|fijo|fax|whatsapp|sms|ll[aá]m|phone|mobile/iu;

type Rule = {
  kind: IdentifierKind;
  pattern: RegExp;
  accept: (match: string, text: string, start: number, end: number) => boolean;
};

const notMoney = (_m: string, text: string, _s: number, end: number) =>
  !MONEY_AFTER.test(text.slice(end, end + 8));

const RULES: readonly Rule[] = [
  { kind: "dni", pattern: DNI, accept: (m) => isValidDni(m) },
  { kind: "nie", pattern: NIE, accept: (m) => isValidNie(m) },
  { kind: "nif", pattern: NIF, accept: (m) => isValidNifKlm(m) },
  { kind: "cif", pattern: CIF, accept: (m) => isValidCif(m) },
  { kind: "nuss", pattern: NUSS, accept: (m) => isValidNuss(m) },
  { kind: "ccc", pattern: CCC, accept: (m) => isValidCcc(m) },
  { kind: "email", pattern: EMAIL, accept: () => true },
  {
    kind: "phone",
    pattern: SPANISH_PHONE,
    accept: (m, text, start, end) => {
      if (!notMoney(m, text, start, end)) return false;
      if (!THOUSANDS.test(m)) return true;
      return PHONE_CONTEXT.test(text.slice(Math.max(0, start - 25), start));
    },
  },
  {
    kind: "phone",
    pattern: INTERNATIONAL_PHONE,
    accept: (m, text, start, end) =>
      notMoney(m, text, start, end) &&
      (m.startsWith("+") || GROUPED.test(m) || PHONE_CONTEXT.test(text.slice(Math.max(0, start - 25), start))),
  },
];

const IBAN_START = new RegExp(`${WORD_START}[A-Za-z]{2}\\d{2}`, "gu");
const ALNUM = /[\p{L}\p{N}]/u;
const IBAN_SEPARATOR = /^(?:[ \u00A0]{1,3}|-)/;

/**
 * El IBAN no tiene una forma fija de agruparse, así que se lee grupo a grupo y
 * se prueba del final hacia atrás. Un grupo siguiente solo cuenta si lleva una
 * cifra o va en mayúsculas: si no, «… 1332 para el» se tragaría «para».
 */
function findIbans(text: string): Detection[] {
  const found: Detection[] = [];
  for (const m of text.matchAll(IBAN_START)) {
    const start = m.index;
    // Escrito entero en minúscula («gb29 nwbk …»), el código del banco también
    // va en minúscula. Una palabra que siga se descarta igual: el control solo
    // cuadra en el final verdadero, que se busca de atrás hacia delante.
    const lowercase = /^[a-z]{2}/.test(m[0]);
    let pos = start;
    let chars = "";
    const ends: { length: number; end: number }[] = [];
    while (pos < text.length) {
      let g = pos;
      while (g < text.length && ALNUM.test(text.charAt(g))) g++;
      const group = text.slice(pos, g);
      if (ends.length > 0 && !lowercase && !/\d/.test(group) && group !== group.toUpperCase()) break;
      chars += group.toUpperCase();
      if (chars.length > 34) break;
      ends.push({ length: chars.length, end: g });
      const sep = IBAN_SEPARATOR.exec(text.slice(g, g + 3));
      if (!sep || !ALNUM.test(text.charAt(g + sep[0].length))) break;
      pos = g + sep[0].length;
    }
    for (let i = ends.length - 1; i >= 0; i--) {
      const e = ends[i]!;
      if (e.length >= 15 && isValidIban(chars.slice(0, e.length))) {
        found.push({ kind: "iban", start, end: e.end });
        break;
      }
    }
  }
  return found;
}

/** Todos los candidatos válidos, aunque se pisen. Quien llama decide cuál se queda. */
export function findIdentifierCandidates(text: string): Detection[] {
  const found: Detection[] = findIbans(text);
  for (const rule of RULES) {
    for (const m of text.matchAll(rule.pattern)) {
      const start = m.index;
      const end = start + m[0].length;
      if (rule.accept(m[0], text, start, end)) found.push({ kind: rule.kind, start, end });
    }
  }
  return found;
}

/**
 * Los identificadores del texto con validación oficial donde la hay, sin
 * solapes (gana el más largo) y en orden.
 */
export function findIdentifiers(text: string): Detection[] {
  return longestNonOverlapping(findIdentifierCandidates(text));
}

/** El correo escrito como se escribe, sin mayúsculas: el deletreado y el normal valen lo mismo. */
export function normalizeEmail(raw: string): string {
  return raw
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s*[[({](?:at|arroba)[\])}]\s*|\s+arroba\s+/gu, "@")
    .replace(/\s*[[({](?:dot|punto)[\])}]\s*|\s+punto\s+/gu, ".")
    .replace(/\s+gui[oó]n\s+bajo\s+/gu, "_")
    .replace(/\s+gui[oó]n\s+/gu, "-")
    .replace(/\s+/gu, "");
}

/** El teléfono sin separadores y, si es español, sin el prefijo: «+34 600…» y «600…» son el mismo. */
export function normalizePhone(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (raw.trimStart().startsWith("+")) d = `00${d}`;
  if (d.startsWith("0034") && d.length === 13) return d.slice(4);
  if (d.startsWith("00")) return `+${d.slice(2)}`;
  if (d.startsWith("34") && d.length === 11) return d.slice(2);
  return d;
}

/** La forma con la que se comparan dos apariciones del mismo identificador. */
export function normalizeIdentifier(kind: IdentifierKind, raw: string): string {
  if (kind === "email") return normalizeEmail(raw);
  if (kind === "phone") return normalizePhone(raw);
  const compact = compactIdentifier(raw);
  // Un DNI de siete cifras es el mismo que con el cero delante.
  return kind === "dni" && compact.length === 8 ? `0${compact}` : compact;
}
