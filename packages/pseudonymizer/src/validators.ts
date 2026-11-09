/*
 * Adaptado de reforma-digital (packages/agent/src/profile.ts),
 * https://github.com/samuelcorsan/reforma-digital
 * Copyright (c) 2026 Reforma Digital contributors. Licencia MIT; texto
 * completo en THIRD_PARTY_NOTICES.md.
 *
 * Cambios respecto al original: DNI de siete u ocho cifras, CIF con todas las
 * letras de entidad y sin distinguir mayúsculas, IBAN con la longitud española
 * comprobada y validadores que aceptan el valor con sus separadores.
 */

/** Los separadores que se escriben dentro de un identificador no cambian su valor. */
export const compactIdentifier = (value: string): string =>
  value.replace(/[\s./-]/g, "").toUpperCase();

const DNI_LETTERS = "TRWAGMYFPDXBNJZSQVHLCKE";
const dniLetter = (digits: string): string => DNI_LETTERS.charAt(Number(digits) % 23);

export function isValidDni(value: string): boolean {
  const s = compactIdentifier(value);
  const m = /^(\d{7,8})([A-Z])$/.exec(s);
  return m !== null && dniLetter(m[1]!) === m[2];
}

/** NIE: X, Y y Z valen 0, 1 y 2 delante de las siete cifras. */
export function isValidNie(value: string): boolean {
  const s = compactIdentifier(value);
  const m = /^([XYZ])(\d{7})([A-Z])$/.exec(s);
  return m !== null && dniLetter(`${"XYZ".indexOf(m[1]!)}${m[2]!}`) === m[3];
}

/**
 * K (menores de 14 años), L (españoles no residentes) y M (extranjeros sin
 * NIE): la letra del DNI calculada con las siete cifras.
 */
export function isValidNifKlm(value: string): boolean {
  const s = compactIdentifier(value);
  const m = /^[KLM](\d{7})([A-Z])$/.exec(s);
  return m !== null && dniLetter(m[1]!) === m[2];
}

/**
 * CIF (Orden EHA/451/2008): A, B, E y H acaban en cifra; N, P, Q, R, S y W,
 * en letra; el resto, en cualquiera de las dos.
 */
export function isValidCif(value: string): boolean {
  const s = compactIdentifier(value);
  const m = /^([ABCDEFGHJNPQRSUVW])(\d{7})([0-9A-J])$/.exec(s);
  if (m === null) return false;
  const [, kind, body, control] = m as unknown as [string, string, string, string];
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    const n = Number(body[i]) * (i % 2 === 0 ? 2 : 1);
    sum += Math.floor(n / 10) + (n % 10);
  }
  const digit = (10 - (sum % 10)) % 10;
  const letter = "JABCDEFGHI".charAt(digit);
  if ("ABEH".includes(kind)) return control === String(digit);
  if ("NPQRSW".includes(kind)) return control === letter;
  return control === String(digit) || control === letter;
}

/**
 * NUSS: provincia (2), número (8) y control (2), que es el resto entre 97 del
 * número con la provincia delante. Si el número tiene menos de ocho cifras, se
 * le quita el cero de la izquierda antes de unirlo.
 */
export function isValidNuss(value: string): boolean {
  const s = compactIdentifier(value);
  if (!/^\d{12}$/.test(s)) return false;
  const number = Number(s.slice(2, 10));
  const base = number < 1e7 ? Number(s.slice(0, 2)) * 1e7 + number : Number(s.slice(0, 10));
  return base % 97 === Number(s.slice(10));
}

const CCC_WEIGHTS = [1, 2, 4, 8, 5, 10, 9, 7, 3, 6];
const cccDigit = (digits: string): number => {
  const d = 11 - ([...digits].reduce((t, c, i) => t + Number(c) * CCC_WEIGHTS[i]!, 0) % 11);
  return d === 11 ? 0 : d === 10 ? 1 : d;
};

/** CCC: entidad y oficina (8), dos dígitos de control (módulo 11) y cuenta (10). */
export function isValidCcc(value: string): boolean {
  const s = compactIdentifier(value);
  if (!/^\d{20}$/.test(s)) return false;
  return `${cccDigit(`00${s.slice(0, 8)}`)}${cccDigit(s.slice(10))}` === s.slice(8, 10);
}

/**
 * Longitud del IBAN de los países de la zona SEPA. Sin ella, al leer un IBAN
 * por grupos, uno de cada 97 trozos más cortos cuadraría por azar. Del resto
 * de países solo se exige una longitud plausible.
 */
export const IBAN_LENGTHS: Readonly<Record<string, number>> = {
  AD: 24, AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20,
  ES: 24, FI: 18, FR: 27, GB: 22, GI: 23, GR: 27, HR: 21, HU: 28, IE: 22, IS: 26,
  IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MT: 31, NL: 18, NO: 15, PL: 28,
  PT: 25, RO: 24, SE: 24, SI: 19, SK: 24, SM: 27, VA: 22,
};

/**
 * IBAN (ISO 13616): el resto entre 97, con el país y el control al final y las
 * letras como números (A = 10), tiene que ser 1.
 */
export function isValidIban(value: string): boolean {
  const s = compactIdentifier(value);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const expected = IBAN_LENGTHS[s.slice(0, 2)];
  if (expected !== undefined && s.length !== expected) return false;
  let remainder = 0;
  for (const c of s.slice(4) + s.slice(0, 4)) {
    const digits = c >= "0" && c <= "9" ? c : String(c.charCodeAt(0) - 55);
    for (const d of digits) remainder = (remainder * 10 + Number(d)) % 97;
  }
  return remainder === 1;
}
