import type { DetectedSpan } from "@pseudoanon/name-detector";
import { describe, expect, it } from "vitest";
import { PseudonymizationError, type KnownEntity } from "@pseudoanon/pseudonymizer";
import {
  assertDetectedRemoved,
  entitiesFromDetections,
  MIN_DETECTION_SCORE,
  MIN_SINGLE_WORD_SCORE,
  protectedWords,
} from "./detected-names.js";

/*
 * Adaptado de los tests de `model-guard` de email-legaltech. Todos los nombres
 * y direcciones son ficticios. Aquí no hay propietario ni despacho: las
 * palabras protegidas son las que quien usa el guardián decide no tapar.
 */
const isProtected = protectedWords(["Jaime Director Ficticio", "Despacho Ficticio"]);

const spanOf = (text: string, value: string, score = 0.9, kind: DetectedSpan["kind"] = "person"): DetectedSpan => {
  const start = text.indexOf(value);
  if (start < 0) throw new Error(`no está: ${value}`);
  return { kind, start, end: start + value.length, score };
};

describe("entitiesFromDetections", () => {
  it("un nombre de varias palabras se tapa sin distinguir mayúsculas", () => {
    const text = "Te paso el contacto de Leocadio Quimera Prado.";
    expect(entitiesFromDetections(text, [spanOf(text, "Leocadio Quimera Prado")], isProtected)).toEqual([
      { kind: "person", value: "Leocadio Quimera Prado", literal: true },
    ]);
  });

  it("un nombre de una palabra cuenta solo con mayúscula y pide más confianza", () => {
    const text = "Lo trae Prudencio mañana.";
    expect(entitiesFromDetections(text, [spanOf(text, "Prudencio", MIN_SINGLE_WORD_SCORE)], isProtected)).toEqual([
      { kind: "person", value: "Prudencio", capitalizedOnly: true, literal: true },
    ]);
    expect(entitiesFromDetections(text, [spanOf(text, "Prudencio", MIN_SINGLE_WORD_SCORE - 0.01)], isProtected)).toEqual([]);
  });

  it("por debajo del umbral, o con menos de tres letras, no se tapa", () => {
    const text = "Un saludo, Leocadio Quimera Prado";
    expect(entitiesFromDetections(text, [spanOf(text, "Leocadio Quimera Prado", MIN_DETECTION_SCORE - 0.01)], isProtected)).toEqual([]);
    expect(entitiesFromDetections(text, [spanOf(text, "Un", 0.99)], isProtected)).toEqual([]);
  });

  it("nunca las palabras protegidas, aunque el detector las marque", () => {
    const text = "Hola Jaime, te escribe Despacho Ficticio. Firmado: Jaime Director Ficticio.";
    const spans = [spanOf(text, "Hola Jaime"), spanOf(text, "Despacho Ficticio"), spanOf(text, "Jaime Director Ficticio")];
    expect(entitiesFromDetections(text, spans, isProtected)).toEqual([]);
  });

  it("una palabra protegida se quita del nombre detectado y el resto se tapa", () => {
    const text = "Lo firmaron Jaime y Leocadio Prado.";
    expect(entitiesFromDetections(text, [spanOf(text, "Jaime y Leocadio Prado")], isProtected)).toEqual([
      { kind: "person", value: "Leocadio Prado", literal: true },
    ]);
  });

  it("si una palabra protegida parte el nombre, los trozos de una palabra no piden más confianza que el nombre entero", () => {
    const text = "Lo firmaron Leocadio Jaime Prado y otros.";
    // Basta para un nombre de varias palabras, no para una palabra suelta.
    const score = MIN_SINGLE_WORD_SCORE - 0.05;
    expect(score).toBeGreaterThanOrEqual(MIN_DETECTION_SCORE);
    expect(entitiesFromDetections(text, [spanOf(text, "Leocadio Jaime Prado", score)], isProtected)).toEqual([
      { kind: "person", value: "Leocadio", capitalizedOnly: true, literal: true },
      { kind: "person", value: "Prado", capitalizedOnly: true, literal: true },
    ]);
    // Una palabra marcada sola sigue pidiendo más, aunque lleve un saludo delante.
    const hello = "Hola Leocadio, ¿qué tal?";
    expect(entitiesFromDetections(hello, [spanOf(hello, "Hola Leocadio", score)], isProtected)).toEqual([]);
  });

  it("los saludos, tratamientos y partículas de los extremos no forman parte del nombre", () => {
    const text = "Estimada Sra. Rosalía de la Inventada: le escribo.";
    expect(entitiesFromDetections(text, [spanOf(text, "Estimada Sra. Rosalía de la Inventada")], isProtected)).toEqual([
      { kind: "person", value: "Rosalía de la Inventada", literal: true },
    ]);
  });

  it("las palabras de cortesía con mayúscula al empezar frase no se tapan («Quedo a la espera», «Soy Leocadio»)", () => {
    const text = "Quedo a la espera. Soy Leocadio Quimera.";
    expect(entitiesFromDetections(text, [spanOf(text, "Quedo", 0.9), spanOf(text, "Soy Leocadio Quimera", 0.9)], isProtected)).toEqual([
      { kind: "person", value: "Leocadio Quimera", literal: true },
    ]);
  });

  it("una dirección postal se tapa entera como dirección", () => {
    const text = "Vive en Calle Inventada 12, 3º B, 41001 Villaficticia.";
    const span = spanOf(text, "Calle Inventada 12, 3º B, 41001 Villaficticia", 0.8, "address");
    expect(entitiesFromDetections(text, [span], isProtected)).toEqual([
      { kind: "address", value: "Calle Inventada 12, 3º B, 41001 Villaficticia", literal: true },
    ]);
  });

  it("sin palabras protegidas, se tapa todo lo detectado con confianza suficiente", () => {
    const text = "Hola Jaime.";
    expect(entitiesFromDetections(text, [spanOf(text, "Jaime", 0.99)])).toEqual([
      { kind: "person", value: "Jaime", capitalizedOnly: true, literal: true },
    ]);
  });

  it("un tramo que no es del texto es un detector roto: lanza", () => {
    const text = "Hola.";
    expect(() => entitiesFromDetections(text, [{ kind: "person", start: 2, end: 99, score: 0.9 }])).toThrow();
    expect(() => entitiesFromDetections(text, [{ kind: "phone" as never, start: 0, end: 2, score: 0.9 }])).toThrow();
  });
});

describe("assertDetectedRemoved", () => {
  const DETECTED: KnownEntity[] = [
    { kind: "person", value: "Ana", capitalizedOnly: true, literal: true },
    { kind: "address", value: "Calle Inventada 3, 2º–B", literal: true },
  ];
  const thrown = (fn: () => unknown): unknown => {
    try {
      fn();
    } catch (e) {
      return e;
    }
    return undefined;
  };

  it("lanza si una forma detectada sigue tal cual en lo que va a salir, sin decir cuál", () => {
    for (const texts of [["Vive en Calle Inventada 3, 2º–B."], ["Nada.", "Escribe Ana."]]) {
      const e = thrown(() => assertDetectedRemoved(texts, DETECTED));
      expect(e, texts.join(" | ")).toBeInstanceOf(PseudonymizationError);
      expect((e as PseudonymizationError).code).toBe("identifiers_remaining");
      expect((e as PseudonymizationError).count).toBe(1);
      expect(String((e as Error).message)).not.toMatch(/Ana|Inventada/);
    }
  });

  it("cuenta la forma aunque la siga una tilde separada de la letra (NFD)", () => {
    const detected: KnownEntity[] = [{ kind: "person", value: "Leocadio; Quimera Jose", literal: true }];
    for (const text of ["Escribe Leocadio; Quimera José.", "Escribe Leocadio; Quimera José̂"]) {
      const e = thrown(() => assertDetectedRemoved([text], detected));
      expect(e, text).toBeInstanceOf(PseudonymizationError);
      expect((e as PseudonymizationError).count).toBe(1);
    }
    // Una tilde suelta delante de la primera letra tampoco la esconde.
    expect(thrown(() => assertDetectedRemoved(["(́Leocadio; Quimera Jose)"], detected))).toBeInstanceOf(
      PseudonymizationError,
    );
    // Pero no dentro de otra palabra: «Josefa», «Joséfa».
    expect(() =>
      assertDetectedRemoved(["Leocadio; Quimera Josefa y Leocadio; Quimera Joséfa.", "MaríLeocadio; Quimera Jose"], detected),
    ).not.toThrow();
  });

  it("cuenta la forma escrita en otra codificación (NFC o NFD), o con la tilde que cortó el detector", () => {
    const nfc = "Leocadio; Quimera José".normalize("NFC");
    for (const [value, text] of [
      [nfc, `Escribe ${nfc.normalize("NFD")}.`],
      [nfc.normalize("NFD"), `Escribe ${nfc}.`],
      ["Leocadio; Quimera Jose", `Escribe ${nfc}.`],
    ] as const) {
      const e = thrown(() => assertDetectedRemoved([text], [{ kind: "person", value, literal: true }]));
      expect(e, value).toBeInstanceOf(PseudonymizationError);
      expect((e as PseudonymizationError).count).toBe(1);
    }
  });

  it("no se dispara con textos largos: 1.000 formas en 400.000 caracteres, en menos de 2 segundos", () => {
    const detected: KnownEntity[] = Array.from({ length: 1000 }, (_, i) => ({
      kind: "person",
      value: `Nombre${i}; Apellido${i} Supuesto`,
      literal: true,
    }));
    let text = "";
    for (let i = 0; text.length < 400_000; i++) text += `Escribe {{PERSON_${i}}} sobre la factura del trimestre, con la tilde de José.\n`;
    const started = performance.now();
    assertDetectedRemoved([text], detected);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(2000);
  }, 30_000);

  it("no cuenta lo que hay dentro de un marcador de la sesión, aunque lo detectado se llame como una categoría", () => {
    const detected: KnownEntity[] = [{ kind: "person", value: "PERSON", capitalizedOnly: true, literal: true }];
    const issued = (placeholder: string) => /PERSON\s*_\s*[12]\s*\}/.test(placeholder);
    expect(() => assertDetectedRemoved(["Escribe {{PERSON_1}}; ver {{ PERSON _ 2 }}."], detected, issued)).not.toThrow();
    expect(thrown(() => assertDetectedRemoved(["En la ficha pone PERSON."], detected, issued))).toBeInstanceOf(PseudonymizationError);
  });

  it("lo que solo tiene forma de marcador, sin ser de la sesión, se revisa como cualquier otro texto", () => {
    const detected: KnownEntity[] = [{ kind: "person", value: "Iban_1", capitalizedOnly: true, literal: true }];
    for (const issued of [undefined, (placeholder: string) => placeholder === "{{PERSON_1}}"]) {
      const e = thrown(() => assertDetectedRemoved(["Pagará {{Iban_1}} mañana; {{PERSON_1}}."], detected, issued));
      expect(e).toBeInstanceOf(PseudonymizationError);
      expect((e as PseudonymizationError).count).toBe(1);
    }
  });

  it("no cuenta la forma dentro de otra palabra ni lo ya tapado", () => {
    expect(() =>
      assertDetectedRemoved(["Anabel y MariAna viven en {{ADDRESS_1}}; {{PERSON_1}} también.", "ana"], DETECTED),
    ).not.toThrow();
  });
});

describe("protectedWords", () => {
  it("protege el nombre entero y cada una de sus palabras, sin distinguir mayúsculas ni tildes", () => {
    for (const t of ["Jaime", "jaime", "Jaime Director Ficticio", "Ficticio", "Despacho Ficticio", "JAIME DIRECTOR"]) {
      expect(isProtected(t), t).toBe(true);
    }
    for (const t of ["Leocadio Prado", "Jaime Prado", ""]) expect(isProtected(t), t).toBe(false);
  });
});

describe("assertDetectedRemoved: formas escritas con invisibles (P10-1)", () => {
  it("ve un identificador escrito con un invisible dentro y pegado a la palabra", () => {
    const zwsp = String.fromCharCode(0x200b);
    const raw = `12345678${zwsp}A`;
    const detected: KnownEntity[] = [{ kind: "tax_id", value: raw, literal: true }];
    expect(() => assertDetectedRemoved([`DNI${zwsp}${raw}, pendiente.`], detected)).toThrow(PseudonymizationError);
    expect(() => assertDetectedRemoved([`DNI${zwsp}{{TAX_ID_1}}, pendiente.`], detected)).not.toThrow();
  });
});
