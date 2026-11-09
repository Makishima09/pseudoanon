import { describe, expect, it } from "vitest";
import { detectionRows, methodLabel, methodSummary, PIPELINE, PIPELINE_NOTE } from "./detection.js";

// Marcas ficticias, como las devuelve la vista previa.
const mark = (value: string, placeholder: string, method: string, reason: string, extra: Record<string, unknown> = {}) => ({
  start: 0,
  end: value.length,
  value,
  category: placeholder.replace(/^\{\{|_\d+\}\}$/g, ""),
  placeholder,
  source: "detected" as const,
  removable: method !== "rule" && method !== "registry",
  method: method as never,
  reason,
  ...extra,
});

const MARKS = [
  mark("00000000T", "{{TAX_ID_1}}", "rule", "DNI con letra de control válida"),
  mark("00000000T", "{{TAX_ID_1}}", "rule", "DNI con letra de control válida"),
  mark("Talleres Inventados S.L.", "{{ORG_1}}", "registry", "Está en el registro de clientes"),
  mark("Leocadio Quimera Prado", "{{PERSON_1}}", "label", "Tras «Trabajador:»", { label: "Trabajador:" }),
  mark("Herminia Ficticia", "{{PERSON_2}}", "detector", "IA local (confianza 87 %)", { confidence: 0.87 }),
  mark("Quercus", "{{OTHER_1}}", "manual", "Marcado a mano"),
  mark("ana@correo-ficticio.es", "{{EMAIL_1}}", "rule", "Correo"),
];

describe("detectionRows", () => {
  it("una fila por dato tapado (por marcador), con cuántas veces sale, en el orden del texto", () => {
    const rows = detectionRows(MARKS);
    expect(rows.map((r) => [r.placeholder, r.count])).toEqual([
      ["{{TAX_ID_1}}", 2],
      ["{{ORG_1}}", 1],
      ["{{PERSON_1}}", 1],
      ["{{PERSON_2}}", 1],
      ["{{OTHER_1}}", 1],
      ["{{EMAIL_1}}", 1],
    ]);
    expect(rows[2]).toMatchObject({ value: "Leocadio Quimera Prado", method: "label", reason: "Tras «Trabajador:»" });
  });
});

describe("methodSummary", () => {
  it("cuenta por método, en el orden del proceso, con su texto", () => {
    expect(methodSummary(MARKS)).toEqual([
      { method: "rule", count: 2, text: "2 por reglas" },
      { method: "registry", count: 1, text: "1 del registro" },
      { method: "label", count: 1, text: "1 por etiqueta" },
      { method: "detector", count: 1, text: "1 por IA local" },
      { method: "manual", count: 1, text: "1 manual" },
    ]);
    expect(methodSummary([MARKS[0] as never]).map((s) => s.text)).toEqual(["1 por regla"]);
  });
});

describe("textos", () => {
  it("el nombre de cada método, y el proceso en cuatro pasos y una nota, en español", () => {
    expect(["rule", "registry", "label", "detector", "manual"].map((m) => methodLabel(m as never))).toEqual([
      "Regla",
      "Registro de clientes",
      "Etiqueta del documento",
      "IA local",
      "Marca manual",
    ]);
    expect(PIPELINE).toHaveLength(4);
    expect(PIPELINE_NOTE).toBe(
      "Primero reglas y registro (código), después etiquetas del documento y, al final, la IA local para los nombres que no siguen un patrón. Todo en este equipo.",
    );
    expect([...PIPELINE.map((p) => `${p.title} ${p.text}`), PIPELINE_NOTE].join(" ")).not.toMatch(/an[oó]nim/i);
  });
});
