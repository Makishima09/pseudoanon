import type { DetectedSpan, NameDetector } from "@pseudoanon/name-detector";
import { NameDetectorError } from "@pseudoanon/name-detector";
import { findIdentifiers, findPlaceholders, type KnownEntity } from "@pseudoanon/pseudonymizer";
import { describe, expect, it } from "vitest";
import { createGuard, GuardError, type GuardOptions, type MessageParams, type MessagesClient } from "./guard.js";
import { entitiesFromClients } from "./known-entities.js";
import { PLACEHOLDER_INSTRUCTION, SYSTEM_PROMPT } from "./notices.js";

// Todo ficticio: la empresa, la persona, el NIF (control válido), el correo y el teléfono.
const ENTITIES: KnownEntity[] = [
  { kind: "organization", value: "Construcciones Ficticias del Norte S.L." },
  { kind: "person", value: "INVENTADO PRUEBA, ANDRÉS" },
  { kind: "tax_id", value: "00000000T" },
];
const TEXT =
  "Andrés Inventado Prueba, de Construcciones Ficticias del Norte S.L. (NIF 00000000T), " +
  "escribe desde ana@ficticias-norte.es y su móvil es 600 000 000. Lo comentó con Leocadio Quimera. Importe: 1.250,00 €.";
const SECRETS = ["Andrés Inventado", "Construcciones Ficticias", "00000000T", "ana@ficticias-norte.es", "600 000 000", "Leocadio Quimera"];

/** Un detector falso que marca los valores que se le dicen, allí donde estén. */
const fakeDetector = (values: readonly string[], score = 0.9): NameDetector & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    detect: async (text: string): Promise<DetectedSpan[]> => {
      calls.push(text);
      const spans: DetectedSpan[] = [];
      for (const value of values) {
        for (let i = text.indexOf(value); i >= 0; i = text.indexOf(value, i + 1)) {
          spans.push({ kind: "person", start: i, end: i + value.length, score });
        }
      }
      return spans;
    },
  };
};

type Sent = { params: MessageParams; options: unknown; apiKey: string };

/** Un cliente falso: apunta lo que sale y contesta con lo que diga `reply`, que ve el texto enviado. */
const fakeClient = (reply: (prompt: string) => string = (prompt) => `Resumen: ${prompt}`) => {
  const sent: Sent[] = [];
  const createClient = (apiKey: string): MessagesClient => ({
    messages: {
      create: async (params, options) => {
        sent.push({ params, options, apiKey });
        const prompt = String(params.messages[0]?.content ?? "");
        return {
          id: "msg_1",
          type: "message",
          role: "assistant",
          model: params.model,
          stop_reason: "end_turn",
          content: [{ type: "text", text: reply(prompt) }],
          usage: { input_tokens: 1, output_tokens: 1 },
        } as never;
      },
    },
  });
  return { createClient, sent };
};

const guardWith = (overrides: Partial<GuardOptions> = {}) => {
  const client = fakeClient();
  const guard = createGuard({
    knownEntities: () => ENTITIES,
    detector: fakeDetector(["Leocadio Quimera"]),
    createClient: client.createClient,
    ...overrides,
  });
  return { guard, ...client };
};

const SEND = { text: TEXT, instruction: "Resume el documento.", model: "claude-opus-5" } as const;
const KEY = { apiKey: "sk-ant-ficticia-000" };

const rejection = async (promise: Promise<unknown>): Promise<GuardError> => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GuardError);
    return error as GuardError;
  }
  throw new Error("no ha fallado");
};

describe("preview: lo que saldría, sin llamar a nadie", () => {
  it("tapa el registro, los identificadores y lo detectado, y deja los importes", async () => {
    const { guard, sent } = guardWith();
    const preview = await guard.preview({ text: TEXT });
    for (const secret of SECRETS) expect(preview.masked).not.toContain(secret);
    expect(preview.masked).toContain("1.250,00 €");
    expect(preview.masked).toMatch(/\{\{PERSON_1\}\}/);
    expect(sent).toEqual([]);
  });

  it("cada marca dice dónde está en el original, su tipo y su marcador; juntas reconstruyen el texto", async () => {
    const { guard } = guardWith();
    const preview = await guard.preview({ text: TEXT });
    expect(preview.marks.length).toBeGreaterThanOrEqual(6);
    for (const mark of preview.marks) {
      expect(TEXT.slice(mark.start, mark.end)).toBe(mark.value);
      expect(mark.placeholder).toMatch(new RegExp(`^\\{\\{${mark.category}_\\d+\\}\\}$`));
    }
    const tax = preview.marks.find((m) => m.value === "00000000T");
    expect(tax).toMatchObject({ category: "TAX_ID", removable: false });
    const detected = preview.marks.find((m) => m.value === "Leocadio Quimera");
    expect(detected).toMatchObject({ category: "PERSON", source: "detected", removable: true });
    // Sustituir cada marca por su marcador da exactamente lo que sale.
    let rebuilt = "";
    let last = 0;
    for (const m of preview.marks) {
      rebuilt += TEXT.slice(last, m.start) + m.placeholder;
      last = m.end;
    }
    expect(rebuilt + TEXT.slice(last)).toBe(preview.masked);
  });

  it("cuenta los datos tapados por tipo", async () => {
    const { guard } = guardWith();
    const { counts } = await guard.preview({ text: TEXT });
    expect(counts["TAX_ID"]).toBe(1);
    expect(counts["EMAIL"]).toBe(1);
    expect(counts["PHONE"]).toBe(1);
    expect(counts["ORG"]).toBe(1);
    expect(counts["PERSON"]).toBeGreaterThanOrEqual(2);
  });

  it("una marca manual tapa esa palabra en todo el texto", async () => {
    const { guard } = guardWith();
    const text = "El expediente Quercus sigue abierto; Quercus vence en marzo.";
    const preview = await guard.preview({ text, manual: [{ value: "Quercus", kind: "other" }] });
    expect(preview.masked).toBe("El expediente {{OTHER_1}} sigue abierto; {{OTHER_1}} vence en marzo.");
    expect(preview.marks.every((m) => m.source === "manual" && m.removable)).toBe(true);
  });

  it("desmarcar una detección la deja tal cual; desmarcar un identificador o un cliente no lo destapa", async () => {
    const { guard } = guardWith();
    const preview = await guard.preview({ text: TEXT, ignored: ["Leocadio Quimera", "00000000T", "Construcciones Ficticias del Norte S.L."] });
    expect(preview.masked).toContain("Leocadio Quimera");
    expect(preview.masked).not.toContain("00000000T");
    expect(preview.masked).not.toContain("Construcciones Ficticias");
  });

  it("un DNI o NIE con la letra equivocada también se tapa (una errata sigue identificando), y no se puede desmarcar", async () => {
    const { guard } = guardWith();
    const text = "DNI 12345678A (letra mal), nie x1234567a, otro 87654321-b y 11223344 C. Importe: 12345678 euros.";
    const preview = await guard.preview({ text, ignored: ["12345678A", "x1234567a"] });
    for (const shape of ["12345678A", "x1234567a", "87654321-b", "11223344 C"]) expect(preview.masked, shape).not.toContain(shape);
    expect(preview.masked).toContain("12345678 euros");
    const marks = preview.marks.filter((m) => m.category === "TAX_ID");
    expect(marks).toHaveLength(4);
    expect(marks.every((m) => !m.removable && m.source === "rule")).toBe(true);
  });

  it("un DNI o NIE con la letra equivocada se tapa aunque lleve puntos de millar, espacios o un carácter invisible", async () => {
    const { guard } = guardWith();
    // La letra buena de 12345678 es la Z: todos llevan la letra mal.
    const written = [
      "El trabajador, con DNI 12.345.678-A, firma.",
      "DNI 12 345 678 A, pendiente.",
      "NIE X 1234567 A, pendiente.",
      "NIE X-1.234.567.A, pendiente.",
      "DNI 12345678​A, pendiente.",
      "DNI 12345678 A, pendiente.",
    ];
    for (const text of written) {
      const preview = await guard.preview({ text });
      expect(preview.masked, text).not.toMatch(/\d{3}/);
      expect(preview.counts["TAX_ID"], text).toBe(1);
    }
    // Ni un importe ni una fecha.
    const plain = "Importe: 1.250,00 €, 12.345.678 euros y 1 234 567 €. Fecha: 12.03.2024.";
    expect((await guard.preview({ text: plain })).masked).toBe(plain);
  });

  it("un DNI o NIE con la letra equivocada se tapa con varios espacios, espacios finos o un invisible junto a la palabra, y vuelve exacto", async () => {
    const { guard, sent } = guardWith();
    // La letra buena de 12345678 es la Z: todos llevan la letra mal.
    const written = [
      "DNI 12  345  678 A, pendiente.",
      "DNI 12   345   678   A, pendiente.",
      "DNI 12345678  A, pendiente.",
      "NIE X  1234567  A, pendiente.",
      "DNI 12 345 678 A, pendiente.",
      "DNI 12 345 678-A, pendiente.",
      "DNI 12 345 678 A, pendiente.",
      "DNI 12 ​345 678 A, pendiente.",
      "DNI​12345678A, pendiente.",
      "DNI 12345678A​pendiente.",
    ];
    for (const text of written) {
      const preview = await guard.preview({ text });
      expect(preview.masked, text).not.toMatch(/\d{3}/);
      expect(preview.counts["TAX_ID"], text).toBe(1);
      const result = await guard.send({ ...SEND, text }, KEY);
      expect(result.answer, text).toContain(text);
      expect(String(sent.at(-1)?.params.messages[0]?.content), text).not.toMatch(/\d{3}/);
    }
    // Ni un importe ni una fecha, tampoco con espacios finos o dobles.
    const plain = "Importe: 1 234 567 €, 12  345  678 euros y 1.250,00 €. Fecha: 12.03.2024.";
    expect((await guard.preview({ text: plain })).masked).toBe(plain);
  });

  it("una dirección con código postal se tapa entera aunque el detector solo marque el principio, y vuelve exacta", async () => {
    const text = "Bill to: Calle Inventada 7\n94103 San Francisco Cádiz\nTotal: 1.250,00 €";
    const { guard, sent } = guardWith({
      detector: {
        detect: async (t: string) => {
          const i = t.indexOf("94103 San");
          return i < 0 ? [] : [{ kind: "address", start: i, end: i + "94103 San".length, score: 0.9 }];
        },
      },
    });
    const preview = await guard.preview({ text });
    expect(preview.masked).not.toMatch(/94103|Francisco|Cádiz/);
    expect(preview.masked).toContain("Total: 1.250,00 €");
    const result = await guard.send({ ...SEND, text }, KEY);
    expect(result.answer).toContain(text);
    expect(JSON.stringify(sent[0]?.params)).not.toMatch(/Francisco|Cádiz/);
  });

  it("sin detector, la regla del código postal también la tapa", async () => {
    const { guard } = guardWith({ detector: { detect: async () => [] } });
    const preview = await guard.preview({ text: "Envío a 41001 Sevilla Este, mañana." });
    expect(preview.masked).toBe("Envío a {{ADDRESS_1}}, mañana.");
  });

  it("una empresa con forma jurídica que no está en el registro se tapa, también sin la forma y en otras mayúsculas", async () => {
    const { guard } = guardWith({ detector: { detect: async () => [] } });
    const text = "Factura de DE PAZ FICTICIA SL.\nGracias por confiar en DE PAZ FICTICIA. Saludos de De Paz Ficticia y de MB Ficticia Ltd (MB Ficticia).";
    const preview = await guard.preview({ text });
    expect(preview.masked).not.toMatch(/paz ficticia|mb ficticia/i);
    expect(preview.masked.startsWith("Factura de {{ORG_")).toBe(true);
    expect(preview.marks.filter((m) => m.category === "ORG").every((m) => m.removable)).toBe(true);
  });

  it("también tapa la instrucción, con la misma sesión", async () => {
    const { guard } = guardWith();
    const preview = await guard.preview({ text: TEXT, instruction: "Escribe a Leocadio Quimera un resumen." });
    expect(preview.maskedInstruction).not.toContain("Leocadio");
    const placeholder = preview.marks.find((m) => m.value === "Leocadio Quimera")?.placeholder;
    expect(preview.maskedInstruction).toContain(placeholder);
  });

  it("si el detector falla, no hay vista previa: falla cerrado", async () => {
    const { guard } = guardWith({
      detector: { detect: async () => Promise.reject(new NameDetectorError("model_unavailable")) },
    });
    const error = await rejection(guard.preview({ text: TEXT }));
    expect(error.code).toBe("protection_failed");
    expect(error.message).not.toMatch(/Andrés|Leocadio|00000000T/);
  });

  it("rechaza entradas que no sabe revisar", async () => {
    const { guard } = guardWith();
    for (const input of [
      { text: 3 },
      { text: "x".repeat(200_001) },
      { text: "hola", manual: [{ value: "Quercus", kind: "tax_id" }] },
      { text: "hola", manual: "Quercus" },
      { text: "hola", ignored: [1] },
      { text: "hola", extra: true },
    ]) {
      const error = await rejection(guard.preview(input as never));
      expect(error.code, JSON.stringify(input).slice(0, 60)).toBe("invalid_request");
    }
  });
});

describe("send: el único camino hacia la IA", () => {
  it("envía solo lo tapado, con las instrucciones de marcadores, y restaura la respuesta exacta", async () => {
    const { guard, sent } = guardWith();
    const result = await guard.send(SEND, KEY);
    expect(sent).toHaveLength(1);
    const wire = JSON.stringify(sent[0]?.params);
    for (const secret of SECRETS) expect(wire).not.toContain(secret);
    expect(sent[0]?.params.system).toContain(PLACEHOLDER_INSTRUCTION);
    expect(sent[0]?.apiKey).toBe(KEY.apiKey);
    expect(Object.keys(sent[0]?.params ?? {}).sort()).toEqual(["max_tokens", "messages", "model", "system"]);
    // El cliente falso devuelve lo que recibió: la vuelta tiene que ser exacta.
    expect(result.answer).toContain(TEXT);
    expect(result.unresolved).toEqual([]);
    for (const mark of result.restoredMarks) {
      expect(result.answer.slice(mark.start, mark.end)).toBe(mark.value);
    }
    expect(result.restoredMarks.map((m) => m.value)).toContain("00000000T");
  });

  it("lo que sale es lo que enseñó la vista previa", async () => {
    const { guard, sent } = guardWith();
    const preview = await guard.preview({ text: TEXT, instruction: SEND.instruction });
    const result = await guard.send({ ...SEND, expectedPrompt: preview.prompt }, KEY);
    expect(result.prompt).toBe(preview.prompt);
    expect(sent[0]?.params.messages[0]?.content).toBe(preview.prompt);
  });

  it("si lo que saldría ya no es lo de la vista previa, no sale nada", async () => {
    const { guard, sent } = guardWith();
    const error = await rejection(guard.send({ ...SEND, expectedPrompt: "otra cosa" }, KEY));
    expect(error.code).toBe("preview_mismatch");
    expect(sent).toEqual([]);
  });

  it("si el detector falla, no sale nada", async () => {
    const { guard, sent } = guardWith({ detector: { detect: async () => Promise.reject(new Error("roto")) } });
    expect((await rejection(guard.send(SEND, KEY))).code).toBe("protection_failed");
    expect(sent).toEqual([]);
  });

  it("si el registro no se puede preparar, no sale nada", async () => {
    const { guard, sent } = guardWith({ knownEntities: () => [{ kind: "nope", value: "x" } as never] });
    expect((await rejection(guard.send(SEND, KEY))).code).toBe("protection_failed");
    expect(sent).toEqual([]);
  });

  it("sin clave, no sale nada", async () => {
    const { guard, sent } = guardWith();
    for (const apiKey of ["", "  ", "con espacio", undefined]) {
      expect((await rejection(guard.send(SEND, { apiKey } as never))).code).toBe("not_configured");
    }
    expect(sent).toEqual([]);
  });

  it("solo acepta un modelo con forma de modelo y un máximo de tokens razonable", async () => {
    const { guard, sent } = guardWith();
    for (const bad of [{ model: "" }, { model: "claude opus" }, { model: "x".repeat(101) }, { maxTokens: 0 }, { maxTokens: 1.5 }, { maxTokens: 1e9 }]) {
      expect((await rejection(guard.send({ ...SEND, ...bad }, KEY))).code, JSON.stringify(bad)).toBe("invalid_request");
    }
    expect(sent).toEqual([]);
  });

  it("las opciones de la petición: solo señal, reintentos y tiempo de espera, en una copia nueva", async () => {
    const { guard, sent } = guardWith();
    const signal = new AbortController().signal;
    const requestOptions = { signal, maxRetries: 0, timeout: 5000 };
    await guard.send(SEND, { ...KEY, requestOptions });
    const passed = sent[0]?.options as Record<string, unknown>;
    expect(passed).not.toBe(requestOptions);
    expect(Object.getPrototypeOf(passed)).toBe(null);
    expect({ ...passed }).toEqual(requestOptions);
  });

  it.each([
    ["con body", { body: { messages: [] } }],
    ["con headers", { headers: { "x-otra": "1" } }],
    ["con query", { query: { a: "1" } }],
    ["con un getter", Object.defineProperty({}, "timeout", { get: () => 1, enumerable: true })],
    ["con prototipo", Object.create({ body: "x" }) as object],
    ["con una señal falsa", { signal: "no" }],
    ["con un número infinito", { timeout: Infinity }],
  ])("opciones %s: no sale nada", async (_name, requestOptions) => {
    const { guard, sent } = guardWith();
    expect((await rejection(guard.send(SEND, { ...KEY, requestOptions: requestOptions as never }))).code).toBe("invalid_request");
    expect(sent).toEqual([]);
  });

  it("antes de llamar a la IA avisa con lo que va a salir (para apuntarlo); si ese aviso falla, no sale nada", async () => {
    const { guard, sent } = guardWith();
    const seen: string[] = [];
    await guard.send(SEND, { ...KEY, beforeSend: async (outgoing) => void seen.push(outgoing.prompt) });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toBe(sent[0]?.params.messages[0]?.content);
    expect(seen[0]).not.toContain("00000000T");

    const failing = guardWith();
    const error = await rejection(
      failing.guard.send(SEND, {
        ...KEY,
        beforeSend: async () => {
          throw new Error("disco lleno");
        },
      }),
    );
    expect(error.code).toBe("log_failed");
    expect(failing.sent).toEqual([]);
  });

  it("si la IA falla, lo dice con su código y sin datos", async () => {
    const guard = createGuard({
      knownEntities: () => ENTITIES,
      createClient: () => ({
        messages: {
          create: async () => {
            throw Object.assign(new Error("401 Andrés Inventado"), { status: 401 });
          },
        },
      }),
    });
    const error = await rejection(guard.send(SEND, KEY));
    expect(error.code).toBe("model_failed");
    expect(error.status).toBe(401);
    expect(error.message).not.toContain("Andrés");
    // Lo que salió, ya tapado, para poder apuntarlo.
    expect(error.sentPrompt).toMatch(/\{\{PERSON_1\}\}/);
    expect(error.sentPrompt).not.toContain("Andrés");
  });

  it("un marcador que la IA se inventa se deja tal cual y se avisa", async () => {
    const client = fakeClient(() => "Hablé con {{PERSON_99}} y con {{ person_1 }}.");
    const guard = createGuard({ knownEntities: () => ENTITIES, createClient: client.createClient });
    const result = await guard.send(SEND, KEY);
    expect(result.unresolved).toEqual(["{{PERSON_99}}"]);
    expect(result.answer).toMatch(/^Hablé con \{\{PERSON_99\}\} y con Andrés Inventado Prueba\.$/);
    expect(result.restoredMarks).toEqual([
      { start: result.answer.indexOf("Andrés"), end: result.answer.indexOf("Andrés") + "Andrés Inventado Prueba".length, category: "PERSON", value: "Andrés Inventado Prueba" },
    ]);
  });
});

describe("cómo se ha encontrado cada dato", () => {
  const TEXT_HOW = [
    "Trabajador: Eustaquio Imaginario Postizo",
    "Construcciones Ficticias del Norte S.L. paga a Andrés Inventado Prueba (DNI 00000000T).",
    "Lo comentó con Leocadio Quimera. Correo: ana@ficticias-norte.es",
    "Proveedor habitual DE PAZ FICTICIA SL, en 41001 Sevilla Este.",
    "Expediente Quercus.",
  ].join("\n");

  it("cada marca dice el método y el motivo: regla, registro, etiqueta, IA local (con su confianza) o marca manual", async () => {
    const { guard } = guardWith({ detector: fakeDetector(["Leocadio Quimera"], 0.87) });
    const preview = await guard.preview({ text: TEXT_HOW, manual: [{ value: "Quercus", kind: "other" }] });
    const by = (value: string) => preview.marks.find((m) => m.value === value);
    expect(by("00000000T")).toMatchObject({ method: "rule", reason: "DNI con letra de control válida", removable: false });
    expect(by("ana@ficticias-norte.es")).toMatchObject({ method: "rule", reason: "Correo" });
    expect(by("Construcciones Ficticias del Norte S.L.")).toMatchObject({ method: "registry", reason: "Está en el registro de clientes", removable: false });
    expect(by("Andrés Inventado Prueba")).toMatchObject({ method: "registry" });
    expect(by("Eustaquio Imaginario Postizo")).toMatchObject({ method: "label", reason: "Tras «Trabajador:»", label: "Trabajador:", removable: true });
    expect(by("Leocadio Quimera")).toMatchObject({ method: "detector", reason: "IA local (confianza 87 %)", confidence: 0.87, removable: true });
    expect(by("Quercus")).toMatchObject({ method: "manual", reason: "Marcado a mano", removable: true });
    expect(by("DE PAZ FICTICIA SL")).toMatchObject({ method: "rule", reason: "Empresa con forma jurídica", removable: true });
    expect(by("41001 Sevilla Este")).toMatchObject({ method: "rule", reason: "Código postal y población", removable: true });
  });

  it("una parte que coincide con otro cliente del registro no cambia cómo se encontró el dato entero", async () => {
    // «Quimera» es apellido de un cliente; «Empresa: Quimera Logística Supuesta» se encontró por la etiqueta.
    const clients = entitiesFromClients([{ name: "QUIMERA PRADO, LEOCADIO" }]);
    const { guard } = guardWith({ detector: { detect: async () => [] }, knownEntities: () => clients });
    const preview = await guard.preview({ text: "Empresa: Quimera Logística Supuesta\nLo firmó Leocadio Quimera Prado." });
    expect(preview.marks.find((m) => m.value === "Quimera Logística Supuesta")).toMatchObject({ method: "label", reason: "Tras «Empresa:»" });
    expect(preview.marks.find((m) => m.value === "Leocadio Quimera Prado")).toMatchObject({ method: "registry" });
  });

  it("lo que sale a la IA no lleva nada de eso: solo el texto tapado", async () => {
    const { guard, sent } = guardWith({ detector: fakeDetector(["Leocadio Quimera"], 0.87) });
    await guard.send({ ...SEND, text: TEXT_HOW }, KEY);
    const wire = JSON.stringify(sent[0]?.params);
    for (const meta of ["Regla", "registro de clientes", "Tras «", "IA local", "confianza", "Marcado a mano", "method", "reason"]) {
      expect(wire, meta).not.toContain(meta);
    }
  });
});

describe("P10-1: DNI con la letra equivocada, invisibles y espacios raros", () => {
  // La letra buena de 12345678 es la Z: todos llevan la letra mal.
  const ZWSP = String.fromCharCode(0x200b);
  const cases = [
    `DNI${ZWSP}12345678${ZWSP}A, pendiente.`,
    `DNI${ZWSP}1234${ZWSP}5678A`,
    `DNI 12345678${ZWSP}A${ZWSP}pendiente.`,
    `DNI 12${String.fromCharCode(0x2002)}345${String.fromCharCode(0x2005)}678${String.fromCharCode(0x200a)}A, pendiente.`,
    `DNI 12${String.fromCharCode(0x205f)}345${String.fromCharCode(0x3000)}678${String.fromCharCode(0x2008)}A, pendiente.`,
    "DNI\t12345678\tA, pendiente.",
    "NIE X    1234567    A, pendiente.",
    "DNI 12     345     678     A, pendiente.",
  ];

  it("se tapa tal cual está escrito, la comprobación final lo ve y vuelve byte a byte", async () => {
    for (const text of cases) {
      const { guard, sent } = guardWith({ detector: { detect: async () => [] } });
      const preview = await guard.preview({ text });
      expect(preview.masked, JSON.stringify(text)).not.toMatch(/\d{3}/);
      expect(preview.counts["TAX_ID"], JSON.stringify(text)).toBe(1);
      const result = await guard.send({ ...SEND, text }, KEY);
      expect(result.answer, JSON.stringify(text)).toContain(text);
      expect(String(sent.at(-1)?.params.messages[0]?.content), JSON.stringify(text)).not.toMatch(/\d{3}/);
    }
  });

  it("un código del registro también se encuentra con espacios raros, tabuladores o muchos espacios", async () => {
    // 00000000T está en el registro de los tests.
    for (const text of [`NIF 00000000${String.fromCharCode(0x2004)}T.`, "NIF 0000 0000\tT.", "NIF 0000     0000     T."]) {
      const { guard } = guardWith({ detector: { detect: async () => [] } });
      const preview = await guard.preview({ text });
      expect(preview.masked, JSON.stringify(text)).toBe("NIF {{TAX_ID_1}}.");
    }
  });
});

describe("P10-5: CIF, NIF K/L/M y NUSS con el control equivocado", () => {
  it("se tapan como la forma de DNI, no se pueden desmarcar y vuelven exactos", async () => {
    // B12345674 es un CIF válido: aquí, el control equivocado. K1234567L y el NUSS, igual.
    for (const [text, category] of [
      ["La sociedad B12345679 firma.", "TAX_ID"],
      ["Sociedad con CIF B-1234567-9.", "TAX_ID"],
      ["Extranjero con NIF K1234567A.", "TAX_ID"],
      ["Trabajador afiliado 28 12345678 91 desde marzo.", "OTHER"],
      ["Afiliación 28/12345678/91.", "OTHER"],
      ["Afiliación 281234567891.", "OTHER"],
    ] as const) {
      const { guard } = guardWith({ detector: { detect: async () => [] } });
      const preview = await guard.preview({ text });
      expect(preview.masked, text).not.toMatch(/\d{4}/);
      const mark = preview.marks.find((m) => /\d{4}/.test(m.value));
      expect(mark, text).toMatchObject({ category, method: "rule", removable: false });
      expect((await guard.send({ ...SEND, text }, KEY)).answer, text).toContain(text);
    }
  });

  it("nunca un importe ni una fecha", async () => {
    const { guard } = guardWith({ detector: { detect: async () => [] } });
    const plain = "Importe: 12.345.678,91 € y 281234567891,50 €. Fecha: 28/12/2024. Pedido 1234567.";
    expect((await guard.preview({ text: plain })).masked).toBe(plain);
  });
});

describe("P10-7: el texto fijo del sistema no se compara con el registro ni con lo detectado", () => {
  it("un cliente llamado «España» o «Despacho Profesional S.L.» no bloquea los envíos", async () => {
    for (const value of ["España", "Despacho Profesional S.L."]) {
      const { guard, sent } = guardWith({
        knownEntities: () => [{ kind: "organization", value }],
        detector: { detect: async (t: string) => (t.includes("España") ? [{ kind: "person", start: t.indexOf("España"), end: t.indexOf("España") + 6, score: 0.9 }] : []) },
      });
      const result = await guard.send({ ...SEND, text: `Informe para ${value}.` }, KEY);
      expect(result.answer, value).toContain(value);
      expect(String(sent.at(-1)?.params.messages[0]?.content), value).not.toContain(value);
    }
  });

  it("el texto del sistema es nuestro: sin marcadores ni datos personales", () => {
    expect(findPlaceholders(SYSTEM_PROMPT)).toEqual([]);
    expect(findIdentifiers(SYSTEM_PROMPT)).toEqual([]);
  });
});

describe("P13: clientes del registro con signos entre las palabras", () => {
  it("se tapan en lo que sale, sin etiqueta delante, y la respuesta los devuelve tal cual", async () => {
    for (const name of ["Talleres Ribera | Norte S.L.", "Construcciones García – López S.L.", "O´Neill Consulting S.L."]) {
      const { guard, sent } = guardWith({
        knownEntities: () => entitiesFromClients([{ name }]),
        detector: { detect: async () => [] },
      });
      const text = `Factura pendiente de ${name} desde marzo.`;
      const result = await guard.send({ ...SEND, text }, KEY);
      const prompt = String(sent.at(-1)?.params.messages[0]?.content);
      expect(prompt, name).not.toMatch(/Ribera|Norte|García|López|Neill|Consulting/);
      expect(result.answer, name).toContain(text);
    }
  });
});

describe("P10-9: una «d.» suelta no bloquea el envío", () => {
  it("«apartado d. El plazo…» se envía sin falsas alarmas", async () => {
    const { guard } = guardWith({ detector: { detect: async () => [] } });
    const text = "Según el apartado d. El plazo vence el lunes.";
    const result = await guard.send({ ...SEND, text }, KEY);
    expect(result.answer).toContain(text);
  });
});
