import type { Mark, MarkMethod } from "../types.js";

/* Cómo se ha detectado cada dato: filas, recuento por método y la explicación del proceso. */

const LABELS: Readonly<Record<MarkMethod, string>> = {
  rule: "Regla",
  registry: "Registro de clientes",
  label: "Etiqueta del documento",
  detector: "IA local",
  manual: "Marca manual",
};

export const METHOD_ORDER: readonly MarkMethod[] = ["rule", "registry", "label", "detector", "manual"];

export const methodLabel = (method: MarkMethod): string => LABELS[method];

export interface DetectionRow {
  placeholder: string;
  value: string;
  category: string;
  method: MarkMethod;
  reason: string;
  count: number;
}

/** Una fila por dato tapado (un marcador), en el orden en que aparece en el texto. */
export const detectionRows = (marks: readonly Mark[]): DetectionRow[] => {
  const rows = new Map<string, DetectionRow>();
  for (const m of marks) {
    const row = rows.get(m.placeholder);
    if (row !== undefined) row.count++;
    else rows.set(m.placeholder, { placeholder: m.placeholder, value: m.value, category: m.category, method: m.method, reason: m.reason, count: 1 });
  }
  return [...rows.values()];
};

const SUMMARY_TEXT: Readonly<Record<MarkMethod, [string, string]>> = {
  rule: ["por regla", "por reglas"],
  registry: ["del registro", "del registro"],
  label: ["por etiqueta", "por etiqueta"],
  detector: ["por IA local", "por IA local"],
  manual: ["manual", "manuales"],
};

/** Cuántos datos ha encontrado cada método («12 por reglas · 3 del registro…»). */
export const methodSummary = (marks: readonly Mark[]): { method: MarkMethod; count: number; text: string }[] => {
  const rows = detectionRows(marks);
  return METHOD_ORDER.flatMap((method) => {
    const count = rows.filter((r) => r.method === method).length;
    if (count === 0) return [];
    const [one, many] = SUMMARY_TEXT[method];
    return [{ method, count, text: `${count} ${count === 1 ? one : many}` }];
  });
};

/** El proceso, para entenderlo en diez segundos. */
export const PIPELINE: readonly { title: string; text: string }[] = [
  { title: "Reglas", text: "DNI, IBAN, teléfonos y correos, con su control" },
  { title: "Registro", text: "tus clientes, siempre" },
  { title: "Etiquetas", text: "lo que va tras «Trabajador:», «D.», «Paciente:»…" },
  { title: "IA local", text: "nombres sin patrón, en este equipo" },
];

export const PIPELINE_NOTE =
  "Primero reglas y registro (código), después etiquetas del documento y, al final, la IA local para los nombres que no siguen un patrón. Todo en este equipo.";
