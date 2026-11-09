import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createRampartEdgeDetector,
  DEFAULT_MODEL_DIR,
  NameDetectorError,
  readVocabulary,
  refineSpans,
  tokenize,
  type RawSpan,
} from "./index.js";

// Todos los nombres y direcciones son ficticios.

describe("tokenize", () => {
  it("da los mismos ids que el tokenizador oficial del modelo", () => {
    // Los ids los dio el tokenizador de Hugging Face (BertTokenizer); casos de reforma-digital (MIT).
    const cases = JSON.parse(readFileSync(new URL("./tokenizer.fixture.json", import.meta.url), "utf8")) as {
      texto: string;
      ids: number[];
    }[];
    const vocab = readVocabulary(readFileSync(new URL("vocab.txt", DEFAULT_MODEL_DIR), "utf8"));
    expect(cases.length).toBeGreaterThan(10);
    for (const { texto, ids } of cases) {
      const pieces = tokenize(texto, vocab);
      expect(pieces.map((p) => p.id), texto).toEqual(ids);
      // Cada pieza señala su parte del texto original: es lo que se tapará.
      for (const p of pieces) expect(p.end, texto).toBeGreaterThan(p.start);
    }
  });
});

describe("refineSpans", () => {
  const span = (text: string, value: string, label: RawSpan["label"] = "NAME", score = 0.9): RawSpan => {
    const start = text.indexOf(value);
    return { label, start, end: start + value.length, score };
  };

  it("un nombre se queda de la primera a la última palabra en mayúscula", () => {
    const text = "Elija la oficina, Rosalía Inventada Fernández.";
    const [s] = refineSpans(text, [span(text, "oficina, Rosalía Inventada Fernández")]);
    expect(s && text.slice(s.start, s.end)).toBe("Rosalía Inventada Fernández");
    expect(s?.kind).toBe("person");
  });

  it("descarta los nombres sin mayúscula, los trozos de palabra y las etiquetas que no son nombre ni dirección", () => {
    const text = "Mi hijo vive en Torrecilla con superRosalía; correo ana@ejemplo.es";
    expect(refineSpans(text, [span(text, "hijo")])).toEqual([]);
    expect(refineSpans(text, [span(text, "Rosalía")])).toEqual([]);
    expect(refineSpans(text, [span(text, "ana@ejemplo.es", "EMAIL")])).toEqual([]);
  });

  it("las direcciones se conservan como dirección", () => {
    const text = "Vive en Calle Inventada 12, 3º B, de Villaficticia.";
    const [s] = refineSpans(text, [span(text, "Calle Inventada 12, 3º B", "ADDRESS", 0.7)]);
    expect(s).toEqual({ kind: "address", start: 8, end: 32, score: 0.7 });
  });
});

describe("createRampartEdgeDetector con el modelo de verdad", () => {
  // Se carga una vez para todo el bloque: es lo que hará la aplicación.
  const detector = createRampartEdgeDetector();
  const found = async (text: string) =>
    (await detector.detect(text)).map((s) => ({ kind: s.kind, value: text.slice(s.start, s.end) }));

  it("encuentra un nombre completo ficticio en una frase", async () => {
    const spans = await found("Te paso el contacto de Leocadio Ficticio Prado, el gestor de mi cuñado.");
    expect(spans).toContainEqual({ kind: "person", value: "Leocadio Ficticio Prado" });
  }, 30_000);

  it("encuentra una dirección postal ficticia", async () => {
    const spans = await found("Mi vecino vive en Calle Inventada 12, 3º B, 41001 Villaficticia desde marzo.");
    expect(spans.filter((s) => s.kind === "address").map((s) => s.value).join(" ")).toContain("Calle Inventada 12");
  }, 30_000);

  it("los valores están dentro del texto y la puntuación es una probabilidad", async () => {
    const text = "Hola, soy Leocadio Ficticio Prado y vivo en Calle Inventada 12, 3º B, Villaficticia.";
    const spans = await detector.detect(text);
    expect(spans.length).toBeGreaterThan(0);
    for (const s of spans) {
      expect(s.start).toBeGreaterThanOrEqual(0);
      expect(s.end).toBeLessThanOrEqual(text.length);
      expect(s.end).toBeGreaterThan(s.start);
      expect(s.score).toBeGreaterThan(0);
      expect(s.score).toBeLessThanOrEqual(1);
    }
  }, 30_000);

  it("un texto más largo que la ventana del modelo se analiza entero", async () => {
    const filler = "El expediente sigue su curso normal sin novedades relevantes en esta semana. ".repeat(60);
    const spans = await found(`${filler}Te paso el contacto de Leocadio Ficticio Prado, el gestor de mi cuñado.`);
    // Con tanto contexto el modelo a veces parte el nombre; basta con que lo vea al final del texto.
    expect(spans.some((s) => s.kind === "person" && s.value.includes("Leocadio"))).toBe(true);
  }, 30_000);

  it("un texto repetido (las mismas instrucciones en cada petición) no se vuelve a analizar", async () => {
    const text = `${"Instrucciones fijas para resumir correos de la asesoría con cuidado. ".repeat(80)}Fin.`;
    const first = performance.now();
    const a = await detector.detect(text);
    const firstMs = performance.now() - first;
    const second = performance.now();
    const b = await detector.detect(text);
    const secondMs = performance.now() - second;
    expect(b).toEqual(a);
    expect(secondMs).toBeLessThan(firstMs / 5);
    // Lo devuelto es una copia: cambiarlo no cambia lo guardado.
    b.push({ kind: "person", start: 0, end: 1, score: 1 });
    expect(await detector.detect(text)).toEqual(a);
  }, 30_000);

  it("un texto vacío no tiene nada y varias peticiones a la vez no se pisan", async () => {
    expect(await detector.detect("")).toEqual([]);
    const text = "Te paso el contacto de Leocadio Ficticio Prado, el gestor de mi cuñado.";
    const all = await Promise.all([detector.detect(text), detector.detect(text), detector.detect(text)]);
    expect(all[1]).toEqual(all[0]);
    expect(all[2]).toEqual(all[0]);
  }, 30_000);
});

describe("createRampartEdgeDetector: fallo cerrado", () => {
  it("sin el modelo, detect falla con un error propio que no lleva el texto", async () => {
    const detector = createRampartEdgeDetector({ modelDir: new URL("./no-existe/", import.meta.url) });
    const error = await detector.detect("Rosalía Inventada Fernández").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NameDetectorError);
    expect(String((error as Error).message)).not.toContain("Rosalía");
  });
});
