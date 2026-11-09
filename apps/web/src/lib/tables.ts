import type { Client, LogEntry } from "../types.js";

/* Lo que hacen las tablas de Clientes e Historial: tipo, búsqueda, filtros y páginas. */

export type ClientKindFilter = "all" | "person" | "organization" | "unknown";

const LEGAL_FORM = /(?:^|[\s,])(?:s\.?\s?l\.?(?:\s?[ul]\.?)?|s\.?\s?a\.?(?:\s?u\.?)?|s\.?\s?coop\.?|c\.?\s?b\.?|s\.?\s?c\.?|ltd\.?|inc\.?|gmbh|llc)\s*$/iu;
const CIF = /^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/;
const DNI_OR_NIE = /^(?:\d{8}|[XYZ]\d{7})[A-Z]$/;

const compact = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, "").toUpperCase();
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Persona o empresa, solo para enseñarlo: el tipo guardado manda; si no, las mismas pistas que usa el registro. */
export const clientKind = (c: Client): "person" | "organization" | "unknown" => {
  if (c.kind !== undefined) return c.kind;
  const id = compact(c.taxId);
  if (LEGAL_FORM.test(c.name.trim()) || CIF.test(id)) return "organization";
  if (DNI_OR_NIE.test(id) || /\p{L}\s*,\s*\p{L}/u.test(c.name)) return "person";
  return "unknown";
};

export const filterClients = (clients: readonly Client[], query: string, kind: ClientKindFilter): Client[] => {
  const q = plain(query.trim());
  return clients.filter(
    (c) =>
      (kind === "all" || clientKind(c) === kind) &&
      (q === "" || plain([c.name, c.taxId, c.email, c.phone, ...c.aliases].join(" ")).includes(q)),
  );
};

export interface Page<T> {
  items: T[];
  page: number;
  pages: number;
  from: number;
  to: number;
  total: number;
}

export const paginate = <T>(items: readonly T[], page: number, size: number): Page<T> => {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(Math.max(1, page), pages);
  const start = (current - 1) * size;
  const slice = items.slice(start, start + size);
  return { items: slice, page: current, pages, from: slice.length === 0 ? 0 : start + 1, to: start + slice.length, total: items.length };
};

export type LogStatusFilter = "all" | LogEntry["status"];

export const maskedTotal = (e: LogEntry): number => Object.values(e.counts ?? {}).reduce((n, c) => n + c, 0);

export const filterLog = (entries: readonly LogEntry[], query: string, status: LogStatusFilter): LogEntry[] => {
  const q = plain(query.trim());
  return entries.filter(
    (e) => (status === "all" || e.status === status) && (q === "" || plain(`${e.model ?? ""} ${e.prompt ?? ""}`).includes(q)),
  );
};
