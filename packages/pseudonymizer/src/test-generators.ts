/*
 * Adaptado de reforma-digital (packages/agent/src/agent.test.ts),
 * https://github.com/samuelcorsan/reforma-digital
 * Copyright (c) 2026 Reforma Digital contributors. Licencia MIT; texto
 * completo en THIRD_PARTY_NOTICES.md.
 *
 * Los controles se calculan aquí, aparte de la implementación y siguiendo la
 * definición oficial, para que un error en `validators.ts` no se compense con
 * el mismo error en los datos de prueba. Todos los valores son ficticios.
 */

/** Generador determinista: un test que falla tiene que fallar igual al repetirlo. */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Generated = { valid: string; invalid: string };

export function createGenerators(random: () => number) {
  const int = (n: number) => Math.floor(random() * n);
  const digits = (n: number) => Array.from({ length: n }, () => String(int(10))).join("");
  const pick = <T>(items: readonly T[]): T => items[int(items.length)] as T;
  /** Otro carácter del mismo alfabeto: el control deja de cuadrar. */
  const other = (c: string, alphabet: string) =>
    alphabet.charAt((alphabet.indexOf(c) + 1 + int(alphabet.length - 1)) % alphabet.length);

  const DNI_LETTERS = "TRWAGMYFPDXBNJZSQVHLCKE";
  const dniLetter = (n: string) => DNI_LETTERS.charAt(Number(n) % 23);
  const cifControl = (body: string) => {
    let sum = 0;
    for (let i = 0; i < 7; i++) {
      const n = Number(body[i]) * (i % 2 === 0 ? 2 : 1);
      sum += n > 9 ? n - 9 : n;
    }
    const d = (10 - (sum % 10)) % 10;
    return { digit: String(d), letter: "JABCDEFGHI".charAt(d) };
  };
  const cccDigit = (s: string) => {
    const r = 11 - ([1, 2, 4, 8, 5, 10, 9, 7, 3, 6].reduce((t, w, i) => t + w * Number(s[i]), 0) % 11);
    return String(r === 11 ? 0 : r === 10 ? 1 : r);
  };
  const mod97 = (s: string) => [...s].reduce((r, c) => (r * 10 + Number(c)) % 97, 0);
  const ibanCheck = (country: string, bban: string) => {
    const numeric = [...`${bban}${country}00`]
      .map((c) => (/\d/.test(c) ? c : String(c.charCodeAt(0) - 55)))
      .join("");
    return String(98 - mod97(numeric)).padStart(2, "0");
  };
  const ccc = () => {
    const bank = digits(8);
    const account = digits(10);
    return `${bank}${cccDigit(`00${bank}`)}${cccDigit(account)}${account}`;
  };

  return {
    dni(): Generated {
      // Una parte con siete cifras: los DNI antiguos se escriben sin el cero.
      const n = int(4) === 0 ? `${1 + int(9)}${digits(6)}` : `${1 + int(9)}${digits(7)}`;
      const l = dniLetter(n);
      return { valid: n + l, invalid: n + other(l, DNI_LETTERS) };
    },
    nie(): Generated {
      const x = int(3);
      const n = digits(7);
      const l = dniLetter(`${x}${n}`);
      const prefix = "XYZ".charAt(x);
      return { valid: prefix + n + l, invalid: prefix + n + other(l, DNI_LETTERS) };
    },
    nifKlm(): Generated {
      const k = pick(["K", "L", "M"]);
      const n = digits(7);
      const l = dniLetter(n);
      return { valid: k + n + l, invalid: k + n + other(l, DNI_LETTERS) };
    },
    cif(): Generated {
      const kind = pick([..."ABCDEFGHJNPQRSUVW"]);
      const body = digits(7);
      const { digit, letter } = cifControl(body);
      const withLetter = "NPQRSW".includes(kind) || (!"ABEH".includes(kind) && int(2) === 1);
      return withLetter
        ? { valid: kind + body + letter, invalid: kind + body + other(letter, "ABCDEFGHIJ") }
        : { valid: kind + body + digit, invalid: kind + body + other(digit, "0123456789") };
    },
    nuss(): Generated {
      const province = String(1 + int(52)).padStart(2, "0");
      // La mitad con número de menos de ocho cifras, que se calcula sin el cero de la izquierda.
      const number = int(2) ? `0${digits(7)}` : `${1 + int(9)}${digits(7)}`;
      const base = Number(number) < 1e7 ? `${Number(province)}${number.slice(1)}` : province + number;
      const control = mod97(base);
      const wrong = (control + 1 + int(96)) % 97;
      const two = (n: number) => String(n).padStart(2, "0");
      return { valid: province + number + two(control), invalid: province + number + two(wrong) };
    },
    ccc(): Generated {
      const c = ccc();
      return { valid: c, invalid: c.slice(0, 8) + other(c.charAt(8), "0123456789") + c.slice(9) };
    },
    ibanEs(): Generated {
      const bban = ccc();
      const check = ibanCheck("ES", bban);
      const wrong = String((Number(check) + 1 + int(90)) % 97).padStart(2, "0");
      return { valid: `ES${check}${bban}`, invalid: `ES${wrong}${bban}` };
    },
    /** Un IBAN de otro país con letras en el código del banco, como los británicos. */
    ibanGb(): Generated {
      const bban = `${pick(["NWBK", "BARC", "LOYD"])}${digits(14)}`;
      const check = ibanCheck("GB", bban);
      const wrong = String((Number(check) + 1 + int(90)) % 97).padStart(2, "0");
      return { valid: `GB${check}${bban}`, invalid: `GB${wrong}${bban}` };
    },
    mobile(): string {
      return `6${digits(8)}`;
    },
    digits,
  };
}

export type Generators = ReturnType<typeof createGenerators>;
