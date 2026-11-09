import type { DetectedSpan } from "@pseudoanon/name-detector";
import {
  blankPlaceholders,
  findPlaceholders,
  PseudonymizationError,
  type FindingKind,
  type KnownEntity,
} from "@pseudoanon/pseudonymizer";
import { extendAddressEnd } from "./addresses.js";

/*
 * Adaptado de `model-guard` (email-legaltech): sin el propietario ni el
 * despacho, que eran de aquella aplicación. Aquí las palabras que no se tapan
 * las decide quien usa el guardián (`protectedWords`).
 */

/** Minúsculas, sin tildes y sin puntuación: así se comparan las palabras. */
export const normaliseText = (value: string): string =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Partículas y tratamientos que van dentro de un nombre y no lo identifican. */
export const NOT_A_NAME: ReadonlySet<string> = new Set([
  "de", "del", "la", "las", "los", "el", "lo", "y", "i", "e", "van", "von", "der", "den", "ter",
  "da", "das", "do", "dos", "di", "du", "le", "mc", "mac", "san", "santa", "santo", "sr", "sra",
  "srta", "don", "dona", "dna", "dr", "dra",
]);

/**
 * Una comprobación de palabras protegidas: un texto lo está si todas sus
 * palabras (sin contar partículas) son de alguno de esos nombres. «Jaime» y
 * «Jaime Director» lo están si se protege «Jaime Director Ficticio»; «Jaime
 * Prado», no.
 */
export const protectedWords = (names: readonly string[]): ((text: string) => boolean) => {
  const words = new Set<string>();
  for (const name of names) for (const w of normaliseText(name).split(" ")) if (w !== "" && !NOT_A_NAME.has(w)) words.add(w);
  return (text: string) => {
    const key = normaliseText(text);
    if (key === "") return false;
    const parts = key.split(" ").filter((w) => !NOT_A_NAME.has(w));
    return parts.length > 0 && parts.every((w) => words.has(w));
  };
};

const NOTHING_PROTECTED = (): boolean => false;

/*
 * De lo que marca un detector de nombres (Rampart Edge u otro) a valores
 * conocidos de una petición, que se tapan por el mismo camino que los nombres
 * de los participantes. La política vive aquí y no en el detector: así otro
 * modelo hereda los mismos umbrales y las mismas exclusiones.
 */

/**
 * Por debajo de esta confianza no se tapa. El modelo no está calibrado: el
 * valor sale de la evaluación de fugas de email-legaltech (T3), donde los nombres de verdad
 * quedaban casi siempre por encima y lo que estaba por debajo eran sobre todo
 * palabras corrientes con mayúscula al empezar frase.
 */
export const MIN_DETECTION_SCORE = 0.5;
/**
 * Una sola palabra pide más: el modelo no marca nombres de pila sueltos según
 * su ficha, así que una palabra suelta suele ser un error («Getafe», «Alta»).
 * Es el mismo umbral que usa la referencia (reforma-digital).
 */
export const MIN_SINGLE_WORD_SCORE = 0.6;
/** Lo mismo que la longitud mínima del seudonimizador: menos letras taparía media frase. */
const MIN_LETTERS = 3;

/**
 * Palabras que el modelo arrastra al principio o al final de un nombre y que
 * no lo identifican: saludos, tratamientos, partículas y palabras que van con
 * mayúscula al empezar frase («Hola Rosalía», «Estimada Sra. Inventada»).
 */
const EDGE_WORDS: ReadonlySet<string> = new Set([
  ...NOT_A_NAME,
  "d", "hola", "buenos", "buenas", "dias", "tardes", "noches", "estimado", "estimada", "estimados", "estimadas",
  "querido", "querida", "saludos", "un", "una", "gracias", "atentamente", "cordialmente", "att", "atte",
  "manana", "ayer", "hoy", "segun", "firmado", "fdo", "quedo", "quedamos", "soy", "somos",
]);

const KINDS: ReadonlySet<string> = new Set(["person", "address"]);

const lettersIn = (text: string): number => text.match(/\p{L}/gu)?.length ?? 0;

/** Un tramo que no es de este texto es un detector roto: mejor no enviar nada. */
const assertSpan = (text: string, span: DetectedSpan): void => {
  const { kind, start, end, score } = span as Partial<DetectedSpan>;
  if (
    typeof kind !== "string" ||
    !KINDS.has(kind) ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    (start as number) < 0 ||
    (end as number) > text.length ||
    (start as number) >= (end as number) ||
    typeof score !== "number" ||
    Number.isNaN(score)
  )
    throw new Error("invalid detected span");
};

type Word = { start: number; end: number; key: string };

/** Las palabras de un tramo, sin la puntuación que llevan pegada («Sra.», «Prado,»). */
const wordsIn = (text: string, start: number, end: number): Word[] =>
  [...text.slice(start, end).matchAll(/\S+/g)].flatMap((m) => {
    const lead = /^[^\p{L}\p{N}]*/u.exec(m[0])?.[0].length ?? 0;
    const trail = /[^\p{L}\p{N}]*$/u.exec(m[0])?.[0].length ?? 0;
    if (lead >= m[0].length) return [];
    const s = start + m.index + lead;
    const e = start + m.index + m[0].length - trail;
    return [{ start: s, end: e, key: normaliseText(text.slice(s, e)) }];
  });

/** Quita de los extremos los saludos, tratamientos y partículas. */
const trimEdges = (words: readonly Word[]): Word[] => {
  let from = 0;
  let to = words.length;
  while (from < to && EDGE_WORDS.has(words[from]?.key ?? "")) from++;
  while (to > from && EDGE_WORDS.has(words[to - 1]?.key ?? "")) to--;
  return words.slice(from, to);
};

/**
 * Los valores que hay que tapar en `text` según lo que marcó el detector. Las
 * palabras protegidas (el propietario, el despacho) parten el nombre: nunca
 * se tapan, porque las instrucciones las usan. Un nombre de varias palabras
 * se tapa sin distinguir mayúsculas; uno de una palabra, solo con mayúscula,
 * para no tapar la palabra corriente («Rocío» sí, «el rocío» no). Todos se
 * buscan también tal como se escribieron (`literal`): una raya o un carácter
 * invisible entre sus palabras no puede dejarlos sin tapar.
 */
export const entitiesFromDetections = (
  text: string,
  spans: readonly DetectedSpan[],
  isProtected: (text: string) => boolean = NOTHING_PROTECTED,
): KnownEntity[] => {
  const out = new Map<string, KnownEntity>();
  const add = (entity: KnownEntity) => {
    const id = `${entity.kind} ${entity.capitalizedOnly === true ? "C" : "-"} ${entity.value}`;
    if (!out.has(id)) out.set(id, entity);
  };
  for (const detected of spans) {
    assertSpan(text, detected);
    if (detected.score < MIN_DETECTION_SCORE) continue;
    // Una dirección cortada tras su código postal se alarga hasta el final de la población.
    const span = detected.kind === "address" ? { ...detected, end: extendAddressEnd(text, detected.start, detected.end) } : detected;
    const words = wordsIn(text, span.start, span.end);
    // Una palabra suelta pide más confianza. Un trozo de una palabra que queda
    // suelto porque una palabra protegida partió el nombre, no: el detector
    // marcó un nombre de varias palabras, y pedirle más dejaría salir el trozo.
    const singleWord = (span.kind === "person" ? trimEdges(words) : words).length === 1;
    // Trozos seguidos de palabras no protegidas. Una dirección no se parte: «Calle
    // Jaime I, 3» se tapa entera y solo coincide con esa dirección escrita entera.
    const segments: Word[][] = [[]];
    for (const w of words) {
      if (span.kind === "person" && isProtected(text.slice(w.start, w.end))) segments.push([]);
      else segments.at(-1)?.push(w);
    }
    for (const raw of segments) {
      const segment = span.kind === "person" ? trimEdges(raw) : raw;
      const first = segment[0];
      const last = segment.at(-1);
      if (first === undefined || last === undefined) continue;
      const value = text.slice(first.start, last.end);
      if (lettersIn(value) < MIN_LETTERS || isProtected(value)) continue;
      if (segment.length === 1) {
        if ((singleWord && span.score < MIN_SINGLE_WORD_SCORE) || !/^\p{Lu}/u.test(value)) continue;
        add({ kind: span.kind, value, capitalizedOnly: true, literal: true });
      } else add({ kind: span.kind, value, literal: true });
    }
  }
  return [...out.values()];
};

/** Lo que forma palabra, como en el seudonimizador. */
const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;
const isWordChar = (char: string | undefined): boolean => char !== undefined && WORD_CHAR.test(char);

/** El carácter (punto de código) que acaba justo antes de `index`. */
const charBefore = (text: string, index: number): string | undefined => [...text.slice(Math.max(0, index - 2), index)].at(-1);
/** El carácter (punto de código) que empieza en `index`. */
const charAt = (text: string, index: number): string | undefined => {
  const cp = text.codePointAt(index);
  return cp === undefined ? undefined : String.fromCodePoint(cp);
};

/**
 * El texto descompuesto (NFD) y sin marcas combinantes: «José» compuesto
 * (NFC), con la tilde aparte (NFD) y «Jose» quedan igual.
 */
const unmark = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "");

/**
 * Cuántas veces está `form` en `plain` (un texto ya pasado por `unmark`),
 * sin ir pegada a otra palabra («Ana» no cuenta en «Anabel»). Se compara sin
 * tildes: la misma forma en otra codificación (NFC o NFD), o sin la tilde que
 * cortó el detector («Jose» cuenta en «José.», no en «Josefa» ni en
 * «Joséfa»), también cuenta. Es la misma regla con la que se tapa, o más
 * amplia, para no dejar pasar lo que el buscador no tapó.
 */
const occurrences = (plain: string, form: string): number => {
  const plainForm = unmark(form);
  if (plainForm === "") return 0;
  const chars = [...plainForm];
  const wordStart = isWordChar(chars[0]);
  const wordEnd = isWordChar(chars.at(-1));
  let count = 0;
  for (let i = plain.indexOf(plainForm); i >= 0; i = plain.indexOf(plainForm, i + 1)) {
    if (wordStart && isWordChar(charBefore(plain, i))) continue;
    if (wordEnd && isWordChar(charAt(plain, i + plainForm.length))) continue;
    count++;
  }
  return count;
};

/**
 * La comprobación final de lo detectado, sobre exactamente lo que va a salir:
 * ninguna forma escrita que marcó el detector puede seguir ahí. No usa el
 * buscador del seudonimizador, así que un fallo suyo no la ciega. Lo que hay
 * dentro de un marcador que dio la sesión (`isIssued`) no cuenta: un nombre
 * detectado igual a una categoría («PERSON») bloquearía cualquier petición.
 * Lo que solo tiene forma de marcador («{{Iban_1}}») se revisa como cualquier
 * texto. Si queda alguna, lanza sin decir cuál, como `assertClean`.
 */
export const assertDetectedRemoved = (
  texts: readonly string[],
  detected: readonly KnownEntity[],
  isIssued: (placeholder: string) => boolean = () => false,
): void => {
  const kinds = new Set<FindingKind>();
  let count = 0;
  const plains = texts.map((text) =>
    unmark(blankPlaceholders(text, findPlaceholders(text).filter((p) => isIssued(p.raw)))),
  );
  for (const entity of detected) {
    for (const form of [entity.value, ...(entity.aliases ?? [])]) {
      for (const plain of plains) {
        const n = occurrences(plain, form);
        if (n === 0) continue;
        kinds.add(entity.kind);
        count += n;
      }
    }
  }
  if (count > 0)
    throw new PseudonymizationError(
      "identifiers_remaining",
      `Detected names check failed: ${count} detected value(s) remain (${[...kinds].join(", ")}).`,
      { kinds: [...kinds], count },
    );
};
