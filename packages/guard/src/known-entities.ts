import type { KnownEntity } from "@pseudoanon/pseudonymizer";
import { normaliseText, NOT_A_NAME } from "./detected-names.js";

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
  /** Si se sabe (guardado a mano desde la interfaz); si no, se deduce del nombre y del NIF. */
  kind?: "person" | "organization";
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

const lettersIn = (text: string): number => text.match(/\p{L}/gu)?.length ?? 0;
const wordsOf = (text: string): string[] => text.split(/[^\p{L}\p{M}\p{N}'’-]+/u).filter((w) => w !== "");

/**
 * Las formas de una persona nombrada solo en parte, como hace `model-guard`
 * (email-legaltech) con los participantes de un correo:
 *
 * - cada palabra del nombre (el de pila, cada apellido) como alias que solo
 *   cuenta con mayúscula inicial («Estimado Leocadio», «el Sr. Quimera»,
 *   «PRADO»), nunca las partículas («de», «la») ni las de menos de tres
 *   letras;
 * - el orden «APELLIDOS, NOMBRE» de un nombre registrado en el orden normal
 *   (el contrario ya lo cubre el seudonimizador), suponiendo que los dos
 *   últimos son los apellidos (uno, si solo hay dos palabras).
 *
 * El nombre con el primer apellido y los dos apellidos solos ya los busca el
 * seudonimizador. Aquí no hay propietario ni despacho que proteger: sus
 * palabras no están en el registro de clientes.
 */
export const personForms = (name: string): { aliases: string[]; capitalizedAliases: string[] } => {
  const seen = new Set<string>();
  const capitalizedAliases: string[] = [];
  // Un apellido compuesto («Pérez-Gómez») va entero y también por partes: «la Sra. Gómez» la nombra igual.
  const words = wordsOf(name.replace(/,/g, " ")).flatMap((w) => (w.includes("-") ? [w, ...w.split("-")] : [w]));
  for (const word of words) {
    const key = normaliseText(word);
    if (lettersIn(word) < 3 || NOT_A_NAME.has(key) || seen.has(key)) continue;
    seen.add(key);
    capitalizedAliases.push(word);
  }
  const aliases: string[] = [];
  if (!name.includes(",")) {
    const words = name.trim().split(/\s+/);
    const surnames = words.length >= 3 ? 2 : words.length === 2 ? 1 : 0;
    if (surnames > 0) aliases.push(`${words.slice(-surnames).join(" ")}, ${words.slice(0, -surnames).join(" ")}`);
  }
  return { aliases, capitalizedAliases };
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
      const kind = client.kind ?? kindOfName(name, taxId);
      const forms = kind === "person" ? personForms(name) : { aliases: [], capitalizedAliases: [] };
      const aliases = unique([...(client.aliases ?? []), ...forms.aliases], name);
      entities.push({
        kind,
        value: name,
        ...(aliases.length > 0 ? { aliases } : {}),
        ...(forms.capitalizedAliases.length > 0 ? { capitalizedAliases: forms.capitalizedAliases } : {}),
      });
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
