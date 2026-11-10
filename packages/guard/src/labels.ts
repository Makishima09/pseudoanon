import type { KnownEntityKind } from "@pseudoanon/pseudonymizer";

/*
 * Reglas por etiquetas del documento. Las nóminas, los contratos, los informes
 * médicos y las facturas siguen un patrón: el nombre va tras «Trabajador:» o
 * «D.», el domicilio tras «Domicilio:», el número de afiliación tras «NAF:».
 * Se tapa lo que va detrás de la etiqueta aunque el detector no lo reconozca
 * (un nombre poco corriente como «Leocadio Quimera Prado»).
 *
 * - Las etiquetas se buscan sin mayúsculas ni tildes, con o sin dos puntos.
 *   Sin dos puntos, solo al principio de una línea (salvo los tratamientos).
 * - El valor llega hasta el final de la línea, hasta la siguiente etiqueta o
 *   hasta una columna (dos espacios seguidos). En las personas, son las
 *   palabras con mayúscula (con partículas y, en «APELLIDOS, NOMBRE», una
 *   coma). Se quita la puntuación del final.
 * - En un contrato, el nombre que va antes de «en adelante, EL TRABAJADOR».
 */

export interface LabeledValue {
  kind: KnownEntityKind;
  value: string;
  /** La etiqueta tal como está escrita («Trabajador:», «D.»), para explicar de dónde salió. */
  label: string;
}

type Mode = "person" | "honorific" | "line" | "identifier";

/** Etiquetas en minúsculas y sin tildes; las largas antes que las cortas. */
const LABELS: readonly { pattern: string; kind: KnownEntityKind; mode: Mode }[] = [
  { pattern: String.raw`apellidos\s+y\s+nombre|nombre\s+y\s+apellidos`, kind: "person", mode: "person" },
  { pattern: String.raw`trabajador(?:\s*\/\s*a|a)?|empleado(?:\s*\/\s*a|a)?`, kind: "person", mode: "person" },
  { pattern: String.raw`paciente|titular|representante|firmado(?:\s+por)?|nombre`, kind: "person", mode: "person" },
  { pattern: String.raw`domicilio\s+social|domicilio|direccion`, kind: "address", mode: "line" },
  {
    pattern: String.raw`n\s*[º°o.]*\s*(?:de\s+)?afiliacion(?:\s+(?:a\s+la\s+)?(?:s\.?\s*s\.?|seguridad\s+social))?|naf|nuss`,
    kind: "other",
    mode: "identifier",
  },
  { pattern: String.raw`n\s*[º°o.]*\s*(?:de\s+)?historia(?:\s+clinica)?`, kind: "other", mode: "identifier" },
  { pattern: String.raw`dni\s*\/\s*ni[fe]|nif\s*\/\s*dni|dni|nif|nie`, kind: "tax_id", mode: "identifier" },
  { pattern: String.raw`razon\s+social|empresa|cliente|proveedor`, kind: "organization", mode: "line" },
];
const HONORIFIC = String.raw`d\.\s*\/\s*d[ªa]\.?|d[ªa]\.|dna\.|dona|don|d\.`;
/** Otras etiquetas habituales que solo sirven para saber dónde acaba un valor. */
const BOUNDARY_ONLY = String.raw`categoria|puesto|grupo|antig[uü]edad|fecha|periodo|centro|ccc|cif|c\.i\.f\.|n[º°o]|total|importe|telefono|tel|movil|email|correo|cp|c\.p\.|localidad|provincia|edad|sexo|servicio|medico|diagnostico`;

const LABEL_RE = new RegExp(String.raw`(?<![\p{L}\p{N}])(${LABELS.map((l) => `(${l.pattern})`).join("|")})(?![\p{L}\p{N}])[ \t]*(:)?[ \t]*`, "gu");
const HONORIFIC_RE = new RegExp(String.raw`(?<![\p{L}\p{N}])(${HONORIFIC})(?![\p{L}\p{N}])[ \t]*`, "gu");
const ANY_LABEL_COLON = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:${LABELS.map((l) => l.pattern).join("|")}|${BOUNDARY_ONLY})[ \t]*:`,
  "u",
);
/** Una línea que empieza por una etiqueta conocida (con dos puntos): no es el valor de la de arriba. */
const LINE_STARTS_WITH_LABEL = new RegExp(`^(?:${ANY_LABEL_COLON.source})`, "u");
const CLAUSE = /en\s+adelante,?\s*[«"“']?\s*(?:el|la)\s+trabajador(?:a)?/gu;

/**
 * El texto en minúsculas y sin tildes, letra a letra, con las mismas
 * posiciones que el original: así lo que se encuentra aquí se corta allí.
 */
const fold = (text: string): string => {
  let out = "";
  for (const unit of text) {
    const f = unit.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    out += f.length === unit.length ? f : unit.toLowerCase().length === unit.length ? unit.toLowerCase() : unit;
  }
  return out;
};

const PARTICLES: ReadonlySet<string> = new Set(["de", "del", "la", "las", "los", "y", "e", "i", "da", "do", "dos", "van", "von"]);
const NAME_TOKEN = /^[\p{L}\p{M}'’-]+/u;

/** Las palabras con mayúscula que empiezan en `from` (con partículas y, como mucho, una coma). Devuelve su final. */
const nameRunEnd = (text: string, from: number, allowComma: boolean): number => {
  let end = from;
  let pos = from;
  let words = 0;
  let commas = 0;
  for (;;) {
    const gap = /^(?: |, ?)?/.exec(text.slice(pos))?.[0] ?? "";
    if (pos > from && gap === "") break;
    if (gap.includes(",")) {
      if (!allowComma || commas > 0) break;
      commas++;
    }
    const token = NAME_TOKEN.exec(text.slice(pos + gap.length))?.[0];
    if (token === undefined) break;
    const next = pos + gap.length + token.length;
    if (/^\p{Lu}/u.test(token)) {
      end = next;
      words++;
    } else if (!PARTICLES.has(token) || pos === from) break;
    pos = next;
    if (words >= 6) break;
  }
  return end;
};

/** Hasta dónde llega el valor de una línea: final, siguiente etiqueta o columna. */
const lineValueEnd = (text: string, folded: string, from: number): number => {
  const lineEnd = text.indexOf("\n", from);
  let end = lineEnd < 0 ? text.length : lineEnd;
  const column = /[ \t]{2,}|\t|\|/.exec(text.slice(from, end));
  if (column !== null) end = from + column.index;
  const next = ANY_LABEL_COLON.exec(folded.slice(from, end));
  if (next !== null && next.index > 0) end = from + next.index;
  return end;
};

/**
 * Un identificador tras su etiqueta: letras, cifras, «/», «-» y «.», y más
 * grupos separados por un espacio si empiezan por cifra («28 12345678 91»).
 */
const IDENTIFIER_RUN = /^[\p{L}\p{N}][\p{L}\p{N}/.-]*(?:[ ]\p{N}[\p{L}\p{N}/.-]*)*/u;

const lettersIn = (value: string): number => value.match(/\p{L}/gu)?.length ?? 0;
const normaliseWord = (word: string): string => fold(word).replace(/[^a-z]/g, "");
/** Palabras que no abren un nombre tras un tratamiento: artículos, contracciones y preposiciones. */
const NOT_A_NAME_START: ReadonlySet<string> = new Set(["el", "la", "los", "las", "lo", "un", "una", "unos", "unas", "al", "del", "de", "en", "por", "para", "con", "y", "o", "a"]);

const trimValue = (value: string): string => value.replace(/[\s.,;:]+$/u, "").replace(/^[\s:]+/u, "");

export const findLabeledValues = (text: string): LabeledValue[] => {
  const folded = fold(text);
  const out: LabeledValue[] = [];
  const seen = new Set<string>();
  const add = (kind: KnownEntityKind, value: string, label: string) => {
    const key = `${kind} ${value}`;
    if (value === "" || seen.has(key)) return;
    seen.add(key);
    out.push({ kind, value, label });
  };
  const atLineStart = (index: number) => /(?:^|\n)[ \t]*$/.test(text.slice(Math.max(0, index - 40), index));

  for (const m of folded.matchAll(LABEL_RE)) {
    const groupIndex = m.slice(2).findIndex((g) => g !== undefined);
    const spec = LABELS[groupIndex];
    if (spec === undefined) continue;
    const colon = m[m.length - 1] === ":";
    if (!colon && !atLineStart(m.index)) continue;
    let from = m.index + m[0].length;
    const label = text.slice(m.index, from).trimEnd();
    let end = lineValueEnd(text, folded, from);
    // Una etiqueta sola al final de la línea («Trabajador:»): el valor va en la línea de abajo, si no es otra etiqueta.
    if (colon && text.slice(from, end).trim() === "" && text.charAt(end) === "\n") {
      const next = /^[ \t]*/.exec(text.slice(end + 1))?.[0].length ?? 0;
      const nextStart = end + 1 + next;
      if (!LINE_STARTS_WITH_LABEL.test(folded.slice(nextStart, nextStart + 60))) {
        from = nextStart;
        end = lineValueEnd(text, folded, from);
      }
    }
    if (spec.mode === "person") {
      const runEnd = Math.min(nameRunEnd(text, from, true), end);
      add("person", trimValue(text.slice(from, runEnd)), label);
    } else if (spec.mode === "identifier") {
      // El primer tramo con forma de identificador: lo que siga en la línea («Grupo de cotización 7») no lo tira.
      const value = trimValue(IDENTIFIER_RUN.exec(text.slice(from, end))?.[0] ?? "");
      if (/\d/.test(value)) add(spec.kind, value, label);
    } else {
      // Con dos puntos, también en minúscula («c/ Inventada 7», «avda. …», «talleres …»): tapar de más es el lado
      // seguro. Sin ellos («Proveedor habitual …»), solo si empieza por mayúscula o cifra: si no, es una frase.
      const value = trimValue(text.slice(from, end));
      const starts = colon ? /[\p{L}\p{N}]/u.test(value) : /^\p{Lu}|^\d/u.test(value);
      if (starts && value.length >= 2 && value.length <= 120) add(spec.kind, value, label);
    }
  }

  for (const m of folded.matchAll(HONORIFIC_RE)) {
    const from = m.index + m[0].length;
    const runEnd = nameRunEnd(text, from, false);
    const value = trimValue(text.slice(from, runEnd));
    // Tras un tratamiento, un nombre de verdad: al menos tres letras y que no empiece por un artículo o una
    // preposición («apartado d. El plazo», «letra d. Al respecto»). Una persona de una o dos letras no se
    // taparía y la comprobación final bloquearía el envío.
    const first = normaliseWord(value.split(/\s+/)[0] ?? "");
    if (lettersIn(value) < 3 || NOT_A_NAME_START.has(first)) continue;
    add("person", value, text.slice(m.index, from).trimEnd());
  }

  // «…, D. Leocadio Quimera Prado, mayor de edad, …, en adelante, EL TRABAJADOR»: el primer nombre de la frase.
  for (const m of folded.matchAll(CLAUSE)) {
    const sentenceStart = Math.max(text.lastIndexOf(".", m.index - 1) + 1, text.lastIndexOf("\n", m.index - 1) + 1, m.index - 300);
    const segment = text.slice(sentenceStart, m.index);
    const run = /\p{Lu}[\p{L}\p{M}'’-]+(?:[ ]+(?:(?:de|del|la|las|los|y)[ ]+)*\p{Lu}[\p{L}\p{M}'’-]+)+/u.exec(segment);
    if (run !== null) add("person", run[0], text.slice(m.index, m.index + m[0].length));
  }
  return out;
};
