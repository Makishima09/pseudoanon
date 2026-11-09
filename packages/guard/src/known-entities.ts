import type { KnownEntity } from "@pseudoanon/pseudonymizer";

/*
 * Qué valores conocidos se tapan siempre: los del registro de clientes de la
 * oficina. Adaptado de `model-guard` (email-legaltech), sin su modelo de
 * fichas. Tapar de más solo empobrece el texto y se restaura en local; tapar
 * de menos lo envía, así que no se filtra nada más allá de la longitud mínima
 * del seudonimizador.
 */

/** Un cliente tal como lo guarda el registro (importado de un CSV). */
export interface ClientRecord {
  name: string;
  taxId?: string;
  email?: string;
  phone?: string;
  aliases?: readonly string[];
}

const byClients = new WeakMap<readonly ClientRecord[], readonly KnownEntity[]>();

const DNI_OR_NIE = /^(?:\d{8}|[XYZ]\d{7})[A-Z]$/;
/** Un CIF: empieza por la letra de la forma jurídica. */
const CIF = /^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/;
/** Formas jurídicas habituales, con o sin puntos, al final del nombre. */
const LEGAL_FORM =
  /(?:^|[\s,])(?:s\.?\s?l\.?(?:\s?u\.?|\s?l\.?|\s?n\.?\s?e\.?)?|s\.?\s?a\.?(?:\s?u\.?|\s?l\.?)?|s\.?\s?coop\.?|c\.?\s?b\.?|s\.?\s?c\.?|sociedad\s+(?:limitada|an[oó]nima|cooperativa|civil)|cooperativa|fundaci[oó]n|asociaci[oó]n)\.?\s*$/iu;

const compact = (value: string): string => value.replace(/[^\p{L}\p{N}]/gu, "").toUpperCase();

const hasLegalForm = (name: string): boolean => LEGAL_FORM.test(name.trim());

/** «APELLIDOS, NOMBRE» es como se suele escribir a una persona en un registro. */
const looksLikePerson = (name: string): boolean => /\p{L}\s*,\s*\p{L}/u.test(name) && !hasLegalForm(name);

const unique = (values: readonly (string | undefined)[], except: string): string[] => {
  const seen = new Set([except.trim()]);
  const out: string[] = [];
  for (const raw of values) {
    const value = raw?.trim() ?? "";
    if (value === "" || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
};

const kindOfName = (name: string, taxId: string): KnownEntity["kind"] => {
  const id = compact(taxId);
  if (hasLegalForm(name) || CIF.test(id)) return "organization";
  if (DNI_OR_NIE.test(id) || looksLikePerson(name)) return "person";
  // Sin pistas, persona: el seudonimizador busca además el nombre con el
  // primer apellido y los apellidos solos, que es lo que más se escapa.
  return "person";
};

/**
 * Los valores conocidos del registro. El nombre lleva sus alias como formas
 * del mismo valor. El mismo array de clientes da la misma lista (congelada):
 * así el guardián sabe que el registro no ha cambiado y no la vuelve a
 * preparar.
 */
export const entitiesFromClients = (clients: readonly ClientRecord[]): readonly KnownEntity[] => {
  const cached = byClients.get(clients);
  if (cached !== undefined) return cached;
  const entities: KnownEntity[] = [];
  for (const client of clients) {
    const name = client.name.trim();
    const taxId = client.taxId?.trim() ?? "";
    if (name !== "") {
      const aliases = unique(client.aliases ?? [], name);
      entities.push({ kind: kindOfName(name, taxId), value: name, ...(aliases.length > 0 ? { aliases } : {}) });
    }
    if (taxId !== "") entities.push({ kind: "tax_id", value: taxId });
    const email = client.email?.trim() ?? "";
    if (email !== "") entities.push({ kind: "email", value: email });
    const phone = client.phone?.trim() ?? "";
    if (phone !== "") entities.push({ kind: "phone", value: phone });
  }
  const frozen = Object.freeze(entities);
  byClients.set(clients, frozen);
  return frozen;
};
