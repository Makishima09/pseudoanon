import { describe, expect, it } from "vitest";
import { categoryLabel, countsSummary, placeholderSegments, segmentByMarks, selectionMark, suggestManualKind } from "./text.js";

// Todo ficticio.
describe("segmentByMarks", () => {
  it("parte el texto en trozos sueltos y marcados, en orden", () => {
    const text = "Ana Ficticia, DNI 00000000T.";
    const marks = [
      { start: 0, end: 12, category: "PERSON" },
      { start: 18, end: 27, category: "TAX_ID" },
    ];
    expect(segmentByMarks(text, marks)).toEqual([
      { text: "Ana Ficticia", mark: marks[0] },
      { text: ", DNI " },
      { text: "00000000T", mark: marks[1] },
      { text: "." },
    ]);
  });

  it("sin marcas, un solo trozo; y las marcas desordenadas o pisadas no rompen el texto", () => {
    expect(segmentByMarks("hola", [])).toEqual([{ text: "hola" }]);
    const text = "abcdefgh";
    const parts = segmentByMarks(text, [
      { start: 4, end: 6, category: "X" },
      { start: 0, end: 2, category: "Y" },
      { start: 1, end: 3, category: "Z" },
      { start: 7, end: 99, category: "W" },
    ]);
    expect(parts.map((p) => p.text).join("")).toBe(text);
  });
});

describe("placeholderSegments", () => {
  it("encuentra los marcadores y su tipo", () => {
    expect(placeholderSegments("Hola {{PERSON_1}}, tu NIF {{TAX_ID_2}}.")).toEqual([
      { text: "Hola " },
      { text: "{{PERSON_1}}", category: "PERSON" },
      { text: ", tu NIF " },
      { text: "{{TAX_ID_2}}", category: "TAX_ID" },
      { text: "." },
    ]);
  });
});

describe("etiquetas", () => {
  it("cada tipo tiene un nombre en español, en singular y en plural", () => {
    expect(categoryLabel("PERSON", 1)).toBe("persona");
    expect(categoryLabel("PERSON", 3)).toBe("personas");
    expect(categoryLabel("TAX_ID", 2)).toBe("DNI, NIE, NIF o CIF");
    expect(categoryLabel("RARO", 1)).toBe("otro dato");
  });

  it("resume los datos tapados por tipo, de más a menos", () => {
    expect(countsSummary({ PHONE: 1, PERSON: 3, EMAIL: 1 })).toEqual([
      { category: "PERSON", count: 3, label: "personas" },
      { category: "EMAIL", count: 1, label: "correo" },
      { category: "PHONE", count: 1, label: "teléfono" },
    ]);
    expect(countsSummary({})).toEqual([]);
  });

  it("nunca dice «anónimo» ni «anonimizar»", () => {
    const all = ["PERSON", "ORG", "TAX_ID", "SOCIAL_SECURITY", "IBAN", "BANK_ACCOUNT", "EMAIL", "PHONE", "ADDRESS", "OTHER"]
      .flatMap((c) => [categoryLabel(c, 1), categoryLabel(c, 2)])
      .join(" ");
    expect(all).not.toMatch(/an[oó]nim/i);
  });
});

describe("selectionMark", () => {
  it("convierte una selección en una marca manual, sin espacios en los extremos", () => {
    expect(selectionMark("  Quercus  ")).toBe("Quercus");
    expect(selectionMark("Calle Inventada 3")).toBe("Calle Inventada 3");
  });

  it("no acepta selecciones vacías, de una letra o demasiado largas", () => {
    expect(selectionMark("   ")).toBeUndefined();
    expect(selectionMark("a")).toBeUndefined();
    expect(selectionMark("x".repeat(201))).toBeUndefined();
  });
});

describe("suggestManualKind", () => {
  it("si acaba en forma jurídica o suena a empresa, «Empresa»; si no, «Persona»", () => {
    for (const v of ["MB Ficticia Solutions", "Talleres Supuestos", "Quimera Ficticia S.L.", "DE PAZ FICTICIA SL", "Imaginaria Consulting Group", "Figurados Ltd"]) {
      expect(suggestManualKind(v), v).toBe("organization");
    }
    for (const v of ["Leocadio Quimera Prado", "Herminia", "Quercus", "Calle Inventada 3"]) {
      expect(suggestManualKind(v), v).toBe("person");
    }
  });
});
