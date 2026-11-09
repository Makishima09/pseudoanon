/*
 * Lo que la interfaz hace con el texto, sin React: partirlo por las marcas,
 * encontrar los marcadores y nombrar cada tipo de dato en español.
 */

export interface Span {
  start: number;
  end: number;
}

export type Segment<M> = { text: string; mark?: M };

/** El texto partido en trozos sueltos y marcados. Las marcas fuera de sitio o pisadas se ignoran. */
export const segmentByMarks = <M extends Span>(text: string, marks: readonly M[]): Segment<M>[] => {
  const sorted = [...marks].filter((m) => m.start >= 0 && m.end <= text.length && m.start < m.end).sort((a, b) => a.start - b.start);
  const out: Segment<M>[] = [];
  let last = 0;
  for (const mark of sorted) {
    if (mark.start < last) continue;
    if (mark.start > last) out.push({ text: text.slice(last, mark.start) });
    out.push({ text: text.slice(mark.start, mark.end), mark });
    last = mark.end;
  }
  if (last < text.length || out.length === 0) out.push({ text: text.slice(last) });
  return out;
};

const PLACEHOLDER = /\{\{([A-Z]+(?:_[A-Z]+)*)_\d+\}\}/g;

/** El texto que sale, con los marcadores aparte y su tipo. */
export const placeholderSegments = (text: string): { text: string; category?: string }[] => {
  const out: { text: string; category?: string }[] = [];
  let last = 0;
  for (const m of text.matchAll(PLACEHOLDER)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: m[0], category: m[1] ?? "OTHER" });
    last = m.index + m[0].length;
  }
  if (last < text.length || out.length === 0) out.push({ text: text.slice(last) });
  return out;
};

const LABELS: Readonly<Record<string, readonly [string, string]>> = {
  PERSON: ["persona", "personas"],
  ORG: ["empresa", "empresas"],
  TAX_ID: ["DNI, NIE, NIF o CIF", "DNI, NIE, NIF o CIF"],
  SOCIAL_SECURITY: ["n.º de la Seguridad Social", "n.º de la Seguridad Social"],
  IBAN: ["IBAN", "IBAN"],
  BANK_ACCOUNT: ["cuenta bancaria", "cuentas bancarias"],
  EMAIL: ["correo", "correos"],
  PHONE: ["teléfono", "teléfonos"],
  ADDRESS: ["dirección", "direcciones"],
  OTHER: ["otro dato", "otros datos"],
};

export const CATEGORIES = Object.keys(LABELS);

export const categoryLabel = (category: string, count: number): string => {
  const [one, many] = LABELS[category] ?? LABELS["OTHER"] ?? ["otro dato", "otros datos"];
  return count === 1 ? one : many;
};

/** Los datos tapados por tipo, de más a menos (y, si empatan, en el orden de siempre). */
export const countsSummary = (counts: Readonly<Record<string, number>>): { category: string; count: number; label: string }[] =>
  Object.entries(counts)
    .filter(([, n]) => n > 0)
    .sort(([a, x], [b, y]) => y - x || CATEGORIES.indexOf(a) - CATEGORIES.indexOf(b))
    .map(([category, count]) => ({ category, count, label: categoryLabel(category, count) }));

/** Lo seleccionado, listo para marcarlo a mano; o nada, si no sirve. */
export const selectionMark = (selected: string): string | undefined => {
  const value = selected.replace(/\s+/g, " ").trim();
  return value.length >= 2 && value.length <= 200 ? value : undefined;
};

const LEGAL_FORM_END = /(?:^|[\s,])(?:s\.?\s?l\.?(?:\s?[ul]\.?)?|s\.?\s?a\.?(?:\s?u\.?)?|s\.?\s?coop\.?|c\.?\s?b\.?|s\.?\s?c\.?|sll|slu|sau|ltd\.?|inc\.?|gmbh|llc)\s*$/iu;
/** Palabras que suelen ir en el nombre de una empresa y casi nunca en el de una persona. */
const COMPANY_WORDS =
  /(?:^|\s)(?:solutions|consulting|consultores|consultoria|asesores|asesoria|gestoria|talleres|construcciones|servicios|grupo|group|hermanos|distribuciones|logistica|logistics|abogados|inversiones|inmobiliaria|transportes|industrias|comercial|holding|partners|studio|labs|systems|technologies|software|ingenieria|agencia|clinica|farmacia|restaurante|hotel|desguaces|asociados)(?:\s|$)/iu;

/** El tipo que se propone para una marca manual: «Empresa» si lo parece; si no, «Persona». */
export const suggestManualKind = (value: string): "organization" | "person" => {
  const plain = value.normalize("NFD").replace(/\p{M}/gu, "").trim();
  return LEGAL_FORM_END.test(plain) || COMPANY_WORDS.test(plain) ? "organization" : "person";
};
