export type PlaceholderCategory =
  | "ORG"
  | "PERSON"
  | "TAX_ID"
  | "SOCIAL_SECURITY"
  | "IBAN"
  | "BANK_ACCOUNT"
  | "EMAIL"
  | "PHONE"
  | "ADDRESS"
  | "OTHER";

const CATEGORIES: ReadonlySet<string> = new Set<PlaceholderCategory>([
  "ORG",
  "PERSON",
  "TAX_ID",
  "SOCIAL_SECURITY",
  "IBAN",
  "BANK_ACCOUNT",
  "EMAIL",
  "PHONE",
  "ADDRESS",
  "OTHER",
]);

/**
 * Los modelos a veces devuelven el marcador con otras mayúsculas o con
 * espacios (`{{ org_1 }}`); se aceptan para no dejar sin restaurar un valor
 * que sí se generó.
 */
const PLACEHOLDER = /\{\{\s*([A-Za-z]+(?:\s*_\s*[A-Za-z]+)*)\s*_\s*(\d+)\s*\}\}/g;

export type PlaceholderMatch = { start: number; end: number; raw: string; canonical: string };

/** Los marcadores con forma de este paquete, con su forma canónica (`ORG_1`). */
export function findPlaceholders(text: string): PlaceholderMatch[] {
  const found: PlaceholderMatch[] = [];
  for (const m of text.matchAll(PLACEHOLDER)) {
    const category = m[1]!.replace(/\s+/g, "").toUpperCase();
    if (!CATEGORIES.has(category)) continue;
    found.push({
      start: m.index,
      end: m.index + m[0].length,
      raw: m[0],
      canonical: `${category}_${Number(m[2])}`,
    });
  }
  return found;
}

export const formatPlaceholder = (canonical: string): string => `{{${canonical}}}`;

/**
 * Tapa los marcadores con un carácter que no es letra, cifra ni separador,
 * conservando las posiciones: así ni las reglas ni los valores conocidos («ORG»)
 * encuentran nada dentro de un marcador.
 */
export function blankPlaceholders(text: string, placeholders: readonly PlaceholderMatch[]): string {
  if (placeholders.length === 0) return text;
  let out = "";
  let last = 0;
  for (const p of placeholders) {
    out += text.slice(last, p.start) + "\u0000".repeat(p.end - p.start);
    last = p.end;
  }
  return out + text.slice(last);
}
