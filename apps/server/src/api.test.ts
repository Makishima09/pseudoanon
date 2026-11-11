import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGuard, entitiesFromClients, GuardError, type Guard, type MessageParams, type MessagesClient } from "@pseudoanon/guard";
import { afterEach, describe, expect, it } from "vitest";
import { createApi, type ApiRequest } from "./api.js";
import { SecretCodecError, type SecretCodec } from "./secret-codec.js";
import { createStore, type Store } from "./store.js";

// Todo ficticio: clientes, NIF (control válido), correos y teléfonos.
const HOST = "127.0.0.1:4317";
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const TEXT = "Ana Ruiz Inventada (NIF 00000000T) pide la nómina; su correo es ana@correo-ficticio.es. Importe: 1.250,00 €.";

const setup = async (
  options: { mode?: "local" | "lan"; reply?: (prompt: string) => string; failModel?: boolean; codec?: SecretCodec; settingsFile?: unknown } = {},
) => {
  const dir = mkdtempSync(join(tmpdir(), "pseudoanon-api-"));
  dirs.push(dir);
  if (options.settingsFile !== undefined) writeFileSync(join(dir, "settings.json"), JSON.stringify(options.settingsFile));
  const store: Store = await createStore(dir, options.codec === undefined ? {} : { codec: options.codec });
  const sent: MessageParams[] = [];
  const createClient = (): MessagesClient => ({
    messages: {
      create: async (params) => {
        if (options.failModel === true) throw Object.assign(new Error("401"), { status: 401 });
        sent.push(params);
        const prompt = String(params.messages[0]?.content ?? "");
        return {
          content: [{ type: "text", text: (options.reply ?? ((p: string) => `Respuesta sobre: ${p}`))(prompt) }],
          stop_reason: "end_turn",
        } as never;
      },
    },
  });
  const guard = createGuard({ knownEntities: () => entitiesFromClients(store.clients()), createClient });
  const api = createApi({
    store,
    guard,
    network: { mode: options.mode ?? "local", allowedHosts: new Set([HOST, "localhost:4317", "192.168.1.20:4317"]) },
  });
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}, remoteAddress = "127.0.0.1") => {
    const request: ApiRequest = {
      method,
      path,
      headers: { host: HOST, ...headers },
      body: body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body)),
      remoteAddress,
    };
    return api.handle(request);
  };
  const token = async (): Promise<string> => {
    const res = await call("POST", "/api/session", {});
    return (res.body as { token: string }).token;
  };
  const authed = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    call(method, path, body, { "x-session-token": await token(), ...headers });
  return { dir, store, sent, call, token, authed };
};

describe("sesión y origen", () => {
  it("en modo local, el propio equipo obtiene un token sin código", async () => {
    const { call } = await setup();
    const res = await call("POST", "/api/session", {});
    expect(res.status).toBe(200);
    expect((res.body as { token: string }).token).toMatch(/^[a-f0-9]{64}$/);
  });

  it("toda la API pide el token", async () => {
    const { call } = await setup();
    for (const [method, path] of [
      ["POST", "/api/preview"],
      ["POST", "/api/send"],
      ["GET", "/api/clients"],
      ["GET", "/api/settings"],
      ["GET", "/api/log"],
      ["POST", "/api/extract"],
    ] as const) {
      expect((await call(method, path, {})).status, path).toBe(401);
      expect((await call(method, path, {}, { "x-session-token": "f".repeat(64) })).status, path).toBe(401);
    }
  });

  it("rechaza otro host (DNS rebinding) y otro origen, incluso con token", async () => {
    const { call, token } = await setup();
    const t = await token();
    expect((await call("GET", "/api/settings", undefined, { host: "evil.example:4317", "x-session-token": t })).status).toBe(403);
    expect((await call("GET", "/api/settings", undefined, { origin: "http://evil.example", "x-session-token": t })).status).toBe(403);
    expect((await call("POST", "/api/session", {}, { origin: "http://evil.example" })).status).toBe(403);
  });

  it("en modo red, desde otro equipo hace falta el código de acceso", async () => {
    const { call, store } = await setup({ mode: "lan" });
    const res = await call("PUT", "/api/settings", { accessCode: "codigo-ficticio-1" }, { "x-session-token": "" });
    expect(res.status).toBe(401);
    // Se pone el código desde el propio equipo.
    const local = (await call("POST", "/api/session", {})).body as { token: string };
    expect((await call("PUT", "/api/settings", { accessCode: "codigo-ficticio-1" }, { "x-session-token": local.token })).status).toBe(200);
    expect(store.settings().accessCode).not.toBeNull();
    const remote = "192.168.1.30";
    expect((await call("POST", "/api/session", {}, { host: "192.168.1.20:4317" }, remote)).status).toBe(401);
    expect((await call("POST", "/api/session", { accessCode: "otro" }, { host: "192.168.1.20:4317" }, remote)).status).toBe(401);
    const ok = await call("POST", "/api/session", { accessCode: "codigo-ficticio-1" }, { host: "192.168.1.20:4317" }, remote);
    expect(ok.status).toBe(200);
  });

  it("en modo red, demasiados intentos fallidos bloquean esa dirección", async () => {
    const { call, authed } = await setup({ mode: "lan" });
    await authed("PUT", "/api/settings", { accessCode: "codigo-ficticio-1" });
    const remote = "192.168.1.31";
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await call("POST", "/api/session", { accessCode: "mal" }, {}, remote)).status;
    expect(last).toBe(429);
    expect((await call("POST", "/api/session", { accessCode: "codigo-ficticio-1" }, {}, remote)).status).toBe(429);
  });

  it("en modo red, muchas direcciones distintas no pueden probar códigos sin fin", async () => {
    const { call, authed } = await setup({ mode: "lan" });
    await authed("PUT", "/api/settings", { accessCode: "codigo-ficticio-1" });
    const statuses: number[] = [];
    for (let ip = 0; ip < 50; ip++) {
      for (let k = 0; k < 2; k++) statuses.push((await call("POST", "/api/session", { accessCode: `mal-${ip}-${k}` }, {}, `10.9.0.${ip}`)).status);
    }
    expect(statuses.filter((s) => s === 401).length).toBeLessThanOrEqual(20);
    expect(statuses.at(-1)).toBe(429);
    // Bloqueado para todos, también con el código bueno, hasta que pase el tiempo.
    expect((await call("POST", "/api/session", { accessCode: "codigo-ficticio-1" }, {}, "10.9.1.1")).status).toBe(429);
  });

  it("en modo red, muchos intentos a la vez desde una dirección no pasan del límite (5 por minuto)", async () => {
    const { call, authed } = await setup({ mode: "lan" });
    await authed("PUT", "/api/settings", { accessCode: "codigo-ficticio-1" });
    const statuses = (
      await Promise.all(Array.from({ length: 30 }, (_, k) => call("POST", "/api/session", { accessCode: `mal-${k}` }, {}, "192.168.1.32")))
    ).map((r) => r.status);
    expect(statuses.filter((s) => s === 401).length).toBe(5);
    expect(statuses.filter((s) => s === 429).length).toBe(25);
  });

  it("en modo red, muchos intentos a la vez desde muchas direcciones no pasan del límite global (20)", async () => {
    const { call, authed } = await setup({ mode: "lan" });
    await authed("PUT", "/api/settings", { accessCode: "codigo-ficticio-1" });
    const statuses = (
      await Promise.all(Array.from({ length: 60 }, (_, ip) => call("POST", "/api/session", { accessCode: `mal-${ip}` }, {}, `10.8.0.${ip}`)))
    ).map((r) => r.status);
    expect(statuses.filter((s) => s === 401).length).toBe(20);
    expect(statuses.filter((s) => s === 429).length).toBe(40);
    expect((await call("POST", "/api/session", { accessCode: "codigo-ficticio-1" }, {}, "10.8.1.1")).status).toBe(429);
  });

  it("cambiar el código cierra todas las sesiones abiertas", async () => {
    const { call, authed } = await setup({ mode: "lan" });
    await authed("PUT", "/api/settings", { accessCode: "codigo-ficticio-1" });
    const remote = (await call("POST", "/api/session", { accessCode: "codigo-ficticio-1" }, {}, "192.168.1.40")).body as { token: string };
    expect((await call("GET", "/api/settings", undefined, { "x-session-token": remote.token }, "192.168.1.40")).status).toBe(200);
    await authed("PUT", "/api/settings", { accessCode: "codigo-ficticio-2" });
    expect((await call("GET", "/api/settings", undefined, { "x-session-token": remote.token }, "192.168.1.40")).status).toBe(401);
  });

  it("puede generar un código fuerte y lo enseña una sola vez", async () => {
    const { authed, store } = await setup();
    const res = await authed("PUT", "/api/settings", { generateAccessCode: true });
    expect(res.status).toBe(200);
    const code = (res.body as { generatedAccessCode: string }).generatedAccessCode;
    expect(code).toMatch(/^[A-Z2-9]{4}(?:-[A-Z2-9]{4}){3}$/);
    expect(store.settings().accessCode).not.toBeNull();
    expect(JSON.stringify((await authed("GET", "/api/settings")).body)).not.toContain(code);
  });

  it("el estado público no lleva secretos", async () => {
    const { call, authed } = await setup();
    await authed("PUT", "/api/settings", { apiKey: "sk-ant-ficticia-1234" });
    const res = await call("GET", "/api/status");
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain("sk-ant");
    // Sin token, ni si hay clave ni qué modelo: solo lo necesario para saber si pedir el código.
    expect(res.body).toEqual({ mode: "local", needsCode: false });
  });
});

describe("vista previa y envío", () => {
  it("la vista previa tapa los clientes del registro y no llama a nadie", async () => {
    const { authed, sent, store } = await setup();
    await store.addClients([{ name: "RUIZ INVENTADA, ANA", taxId: "00000000T", aliases: [] }]);
    const res = await authed("POST", "/api/preview", { text: TEXT });
    expect(res.status).toBe(200);
    const body = res.body as { masked: string; counts: Record<string, number> };
    expect(body.masked).not.toMatch(/Ana Ruiz|00000000T|ana@correo/);
    expect(body.masked).toContain("1.250,00 €");
    expect(body.counts["TAX_ID"]).toBe(1);
    expect(sent).toEqual([]);
  });

  it("un texto pegado con espacios raros se normaliza y la vista previa devuelve el texto ya normal", async () => {
    const { authed } = await setup();
    const raw = "Llamar al +1\u2009415\u202F555\u00A00199 (Oct 4\u2013Nov 4).";
    const res = await authed("POST", "/api/preview", { text: raw });
    const body = res.body as { text: string; masked: string; marks: { start: number; end: number; value: string }[] };
    expect(body.text).toBe("Llamar al +1 415 555 0199 (Oct 4-Nov 4).");
    expect(body.masked).toBe("Llamar al {{PHONE_1}} (Oct 4-Nov 4).");
    for (const m of body.marks) expect(body.text.slice(m.start, m.end)).toBe(m.value);
  });

  it("la vista previa dice cómo se encontró cada dato; el registro de envíos solo guarda el texto tapado", async () => {
    const { authed, dir } = await setup();
    await authed("PUT", "/api/settings", { apiKey: "sk-ant-ficticia-1234" });
    const text = "Trabajador: Eustaquio Imaginario Postizo\nDNI 00000000T";
    const preview = (await authed("POST", "/api/preview", { text, instruction: "Resume." })).body as {
      prompt: string;
      marks: { value: string; method: string; reason: string }[];
    };
    expect(preview.marks).toContainEqual(expect.objectContaining({ value: "Eustaquio Imaginario Postizo", method: "label", reason: "Tras «Trabajador:»" }));
    expect(preview.marks).toContainEqual(expect.objectContaining({ value: "00000000T", method: "rule" }));
    await authed("POST", "/api/send", { text, instruction: "Resume.", expectedPrompt: preview.prompt });
    const log = readFileSync(join(dir, "send-log.jsonl"), "utf8");
    expect(log).not.toMatch(/Tras «|method|reason|Eustaquio/);
  });

  it("sin clave, el envío no sale y lo dice en español", async () => {
    const { authed, sent } = await setup();
    const res = await authed("POST", "/api/send", { text: TEXT, instruction: "Resume.", expectedPrompt: "x" });
    expect(res.status).toBe(400);
    expect((res.body as { error: { code: string; message: string } }).error).toMatchObject({ code: "not_configured" });
    expect((res.body as { error: { message: string } }).error.message).toMatch(/clave/i);
    expect(sent).toEqual([]);
  });

  it("envía con el modelo de los ajustes, restaura la respuesta y apunta en el registro solo lo tapado", async () => {
    const { authed, sent, dir } = await setup();
    await authed("PUT", "/api/settings", { apiKey: "sk-ant-ficticia-1234", model: "claude-opus-5" });
    const preview = (await authed("POST", "/api/preview", { text: TEXT, instruction: "Resume." })).body as { prompt: string };
    const res = await authed("POST", "/api/send", { text: TEXT, instruction: "Resume.", expectedPrompt: preview.prompt });
    expect(res.status).toBe(200);
    const body = res.body as { answer: string; model: string };
    expect(body.model).toBe("claude-opus-5");
    expect(body.answer).toContain(TEXT);
    expect(sent[0]?.model).toBe("claude-opus-5");
    const log = readFileSync(join(dir, "send-log.jsonl"), "utf8");
    expect(log).toContain("{{TAX_ID_1}}");
    for (const secret of ["00000000T", "ana@correo-ficticio.es", "Respuesta sobre"]) expect(log).not.toContain(secret);
    const entries = (await authed("GET", "/api/log")).body as { entries: { status: string; prompt: string }[] };
    expect(entries.entries[0]).toMatchObject({ status: "sent", model: "claude-opus-5" });
  });

  it("si la IA falla, el registro dice que salió (tapado) y el error es comprensible", async () => {
    const { authed } = await setup({ failModel: true });
    await authed("PUT", "/api/settings", { apiKey: "sk-ant-ficticia-1234" });
    const preview = (await authed("POST", "/api/preview", { text: TEXT, instruction: "Resume." })).body as { prompt: string };
    const res = await authed("POST", "/api/send", { text: TEXT, instruction: "Resume.", expectedPrompt: preview.prompt });
    expect(res.status).toBe(502);
    expect((res.body as { error: { message: string } }).error.message).toMatch(/clave/i);
    const log = (await authed("GET", "/api/log")).body as { entries: { status: string; prompt?: string }[] };
    expect(log.entries[0]).toMatchObject({ status: "error" });
    expect(log.entries[0]?.prompt).not.toContain("00000000T");
  });

  it("el envío exige la vista previa: sin ella no sale nada", async () => {
    const { authed, sent } = await setup();
    await authed("PUT", "/api/settings", { apiKey: "sk-ant-ficticia-1234" });
    for (const body of [{ text: TEXT, instruction: "Resume." }, { text: TEXT, instruction: "Resume.", expectedPrompt: 3 }]) {
      const res = await authed("POST", "/api/send", body);
      expect(res.status).toBe(400);
      expect((res.body as { error: { message: string } }).error.message).toMatch(/Ver lo que sale/);
    }
    expect(sent).toEqual([]);
  });

  it("si la vista previa ya no coincide, no sale nada y queda apuntado como bloqueado, sin texto", async () => {
    const { authed, sent } = await setup();
    await authed("PUT", "/api/settings", { apiKey: "sk-ant-ficticia-1234" });
    const res = await authed("POST", "/api/send", { text: TEXT, instruction: "Resume.", expectedPrompt: "otra" });
    expect(res.status).toBe(409);
    expect(sent).toEqual([]);
    const log = (await authed("GET", "/api/log")).body as { entries: Record<string, unknown>[] };
    expect(log.entries[0]).toMatchObject({ status: "blocked", reason: "preview_mismatch" });
    expect(log.entries[0]).not.toHaveProperty("prompt");
  });

  it("un cuerpo que no es JSON es un error claro", async () => {
    const { call, token } = await setup();
    const res = await call("POST", "/api/preview", Buffer.from("{no"), { "x-session-token": await token() });
    expect(res.status).toBe(400);
  });
});

describe("ajustes", () => {
  it("nunca devuelven la clave, solo sus últimas cifras", async () => {
    const { authed } = await setup();
    await authed("PUT", "/api/settings", { apiKey: "sk-ant-ficticia-1234" });
    const res = await authed("GET", "/api/settings");
    expect(JSON.stringify(res.body)).not.toContain("sk-ant-ficticia");
    expect(res.body).toMatchObject({ hasApiKey: true, apiKeyHint: "1234", networkMode: "local", hasAccessCode: false });
  });

  it("el modo red pide un código de al menos 10 caracteres", async () => {
    const { authed } = await setup();
    expect((await authed("PUT", "/api/settings", { networkMode: "lan" })).status).toBe(400);
    expect((await authed("PUT", "/api/settings", { networkMode: "lan", accessCode: "123456789" })).status).toBe(400);
    const ok = await authed("PUT", "/api/settings", { networkMode: "lan", accessCode: "codigo-ficticio-1" });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ networkMode: "lan", hasAccessCode: true, restartRequired: true });
  });

  it("en modo red con HTTPS, enseñan la huella del certificado para comprobarla", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pseudoanon-api-"));
    dirs.push(dir);
    const store = await createStore(dir);
    const api = createApi({
      store,
      guard: createGuard({ knownEntities: () => [] }),
      network: { mode: "lan", allowedHosts: new Set([HOST]), secure: true, tlsFingerprint: "AB:CD" },
    });
    const headers = { host: HOST, origin: `https://${HOST}` };
    const { token } = (await api.handle({ method: "POST", path: "/api/session", headers, body: Buffer.alloc(0), remoteAddress: "127.0.0.1" })).body as { token: string };
    const res = await api.handle({ method: "GET", path: "/api/settings", headers: { ...headers, "x-session-token": token }, body: Buffer.alloc(0), remoteAddress: "127.0.0.1" });
    expect(res.body).toMatchObject({ tlsFingerprint: "AB:CD" });
    // Un origen en claro no vale cuando se sirve por HTTPS.
    expect((await api.handle({ method: "POST", path: "/api/session", headers: { host: HOST, origin: `http://${HOST}` }, body: Buffer.alloc(0), remoteAddress: "127.0.0.1" })).status).toBe(403);
  });

  it("rechaza campos desconocidos y valores raros", async () => {
    const { authed } = await setup();
    for (const body of [{ otro: 1 }, { model: "claude opus" }, { apiKey: 3 }, { networkMode: "internet" }]) {
      expect((await authed("PUT", "/api/settings", body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it("se puede borrar la clave", async () => {
    const { authed, store } = await setup();
    await authed("PUT", "/api/settings", { apiKey: "sk-ant-ficticia-1234" });
    await authed("PUT", "/api/settings", { apiKey: null });
    expect(store.settings().apiKey).toBeNull();
  });
});

describe("registro de clientes", () => {
  it("importa un CSV, lista y borra", async () => {
    const { authed } = await setup();
    const csv = "nombre;nif;correo;teléfono;alias\nTalleres Inventados S.L.;B00000000;admin@talleres-inventados.es;954000000;TISL\nRUIZ INVENTADA, ANA;00000000T;;;";
    const imported = await authed("POST", "/api/clients/import", { csv });
    expect(imported.status).toBe(200);
    expect(imported.body).toMatchObject({ added: 2, skipped: 0, duplicated: 0, total: 2 });
    const list = (await authed("GET", "/api/clients")).body as { clients: { id: string; name: string }[] };
    expect(list.clients.map((c) => c.name)).toEqual(["RUIZ INVENTADA, ANA", "Talleres Inventados S.L."]);
    const id = list.clients[0]?.id ?? "";
    expect((await authed("DELETE", `/api/clients/${id}`)).status).toBe(200);
    expect((await authed("DELETE", `/api/clients/${id}`)).status).toBe(404);
    expect((await authed("DELETE", "/api/clients")).status).toBe(200);
    expect(((await authed("GET", "/api/clients")).body as { clients: unknown[] }).clients).toEqual([]);
  });

  it("guarda un nombre suelto en el registro (desde «Tapar también») y se tapa en lo siguiente", async () => {
    const { authed } = await setup();
    const saved = await authed("POST", "/api/clients", { name: "  MB Ficticia Solutions ", kind: "organization" });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ added: 1, total: 1 });
    expect((await authed("POST", "/api/clients", { name: "MB Ficticia Solutions", kind: "organization" })).body).toMatchObject({ added: 0 });
    const preview = (await authed("POST", "/api/preview", { text: "Pago a MB Ficticia Solutions y a mb ficticia solutions." })).body as { masked: string };
    expect(preview.masked).toBe("Pago a {{ORG_1}} y a {{ORG_2}}.");
    for (const body of [{ name: "" }, { name: "x" }, { name: "y".repeat(201) }, { name: "Ana Ficticia", kind: "otro" }, { name: "Ana", extra: 1 }, { name: 3 }]) {
      expect((await authed("POST", "/api/clients", body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it("un CSV sin columna de nombre se rechaza con el motivo", async () => {
    const { authed } = await setup();
    const res = await authed("POST", "/api/clients/import", { csv: "foo,bar\n1,2" });
    expect(res.status).toBe(400);
    expect((res.body as { error: { message: string } }).error.message).toMatch(/nombre/);
  });
});

describe("documentos", () => {
  it("extrae el texto de un .txt subido", async () => {
    const { authed } = await setup();
    const res = await authed("POST", "/api/extract", Buffer.from("Hola, Ana Ficticia."), { "x-file-name": encodeURIComponent("nota ñ.txt") });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ kind: "txt", text: "Hola, Ana Ficticia." });
  });

  it("un tipo que no conoce se rechaza con un mensaje claro", async () => {
    const { authed } = await setup();
    const res = await authed("POST", "/api/extract", Buffer.from("x"), { "x-file-name": "foto.png" });
    expect(res.status).toBe(415);
    expect((res.body as { error: { message: string } }).error.message).toMatch(/txt|pdf|docx/i);
  });
});

describe("rutas", () => {
  it("lo que no existe es 404 y un método equivocado, 405", async () => {
    const { authed } = await setup();
    expect((await authed("GET", "/api/nada")).status).toBe(404);
    expect((await authed("DELETE", "/api/preview")).status).toBe(405);
  });
});

describe("documentos a la vez", () => {
  it("como mucho dos extracciones a la vez; la tercera espera turno con un mensaje claro", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pseudoanon-api-"));
    dirs.push(dir);
    const store = await createStore(dir);
    const guard = createGuard({ knownEntities: () => [] });
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const api = createApi({
      store,
      guard,
      network: { mode: "local", allowedHosts: new Set([HOST]) },
      extract: async () => {
        await gate;
        return { kind: "txt", text: "hola" };
      },
    });
    const req = (body: Buffer, token?: string): ApiRequest => ({
      method: "POST",
      path: token === undefined ? "/api/session" : "/api/extract",
      headers: { host: HOST, ...(token === undefined ? {} : { "x-session-token": token, "x-file-name": "a.txt" }) },
      body,
      remoteAddress: "127.0.0.1",
    });
    const { token } = (await api.handle(req(Buffer.alloc(0)))).body as { token: string };
    const first = api.handle(req(Buffer.from("a"), token));
    const second = api.handle(req(Buffer.from("b"), token));
    const third = await api.handle(req(Buffer.from("c"), token));
    expect(third.status).toBe(429);
    expect((third.body as { error: { message: string } }).error.message).toMatch(/otro documento/i);
    release();
    expect((await first).status).toBe(200);
    expect((await second).status).toBe(200);
    expect((await api.handle(req(Buffer.from("d"), token))).status).toBe(200);
  });

  it("un documento demasiado largo da un mensaje que dice el límite", async () => {
    const { authed } = await setup();
    const res = await authed("POST", "/api/extract", Buffer.from("x".repeat(200_001)), { "x-file-name": "largo.txt" });
    expect(res.status).toBe(413);
    expect((res.body as { error: { message: string } }).error.message).toMatch(/200\.000/);
  });
});

describe("registro de envíos: se apunta antes de salir", () => {
  const stubbed = async (send: Guard["send"], storeOverrides: Partial<Store> = {}) => {
    const dir = mkdtempSync(join(tmpdir(), "pseudoanon-api-"));
    dirs.push(dir);
    const real = await createStore(dir);
    const store: Store = { ...real, ...storeOverrides };
    await real.updateSettings({ apiKey: "sk-ant-ficticia-1234" });
    const guard: Guard = { preview: async () => Promise.reject(new Error("no se usa")), send };
    const api = createApi({ store, guard, network: { mode: "local", allowedHosts: new Set([HOST]) } });
    const call = async (method: string, path: string, body?: unknown, token?: string) =>
      api.handle({
        method,
        path,
        headers: { host: HOST, ...(token === undefined ? {} : { "x-session-token": token }) },
        body: body === undefined ? Buffer.alloc(0) : Buffer.from(JSON.stringify(body)),
        remoteAddress: "127.0.0.1",
      });
    const token = ((await call("POST", "/api/session")).body as { token: string }).token;
    return { real, send: (body: unknown) => call("POST", "/api/send", body, token), log: async () => real.readLog() };
  };
  const BODY = { text: "x", instruction: "Resume.", expectedPrompt: "p" };
  const OUTGOING = { prompt: "Resume.\n\n<documento>\n{{PERSON_1}}\n</documento>", model: "m", counts: { PERSON: 1 } };

  it("si la respuesta llega pero no se puede restaurar, queda apuntado como error con lo que salió", async () => {
    const { send, log } = await stubbed(async (_input, options) => {
      await options.beforeSend?.(OUTGOING);
      throw new GuardError("restore_failed");
    });
    expect((await send(BODY)).status).toBe(502);
    const entries = await log();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ status: "error", reason: "restore_failed", prompt: OUTGOING.prompt });
  });

  it("si no se puede apuntar antes, no sale nada y lo dice", async () => {
    let called = false;
    const { send } = await stubbed(
      async (_input, options) => {
        await options.beforeSend?.(OUTGOING).catch((e: unknown) => {
          throw new GuardError("log_failed", e);
        });
        called = true;
        throw new Error("no debería llegar aquí");
      },
      { startLog: async () => Promise.reject(new Error("disco lleno")) },
    );
    const res = await send(BODY);
    expect(res.status).toBe(503);
    expect((res.body as { error: { message: string } }).error.message).toMatch(/No se ha enviado nada/);
    expect(called).toBe(false);
  });

  it("si falla apuntar el resultado después de un envío bueno, la respuesta no se pierde", async () => {
    const { send, log } = await stubbed(
      async (_input, options) => {
        await options.beforeSend?.(OUTGOING);
        return { model: "m", prompt: OUTGOING.prompt, masked: "", maskedInstruction: "", answer: "Hecho.", restoredMarks: [], unresolved: [], stopReason: "end_turn" };
      },
      { finishLog: async () => Promise.reject(new Error("disco lleno")) },
    );
    const res = await send(BODY);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ answer: "Hecho." });
    // Lo que salió sí quedó apuntado antes de salir.
    expect((await log())[0]).toMatchObject({ status: "pending", prompt: OUTGOING.prompt });
  });
});

describe("P10-8: comprobación previa, pista de la clave y mensajes de espera", () => {
  it("precheck: host, origen y sesión sin el cuerpo", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pseudoanon-api-"));
    dirs.push(dir);
    const store = await createStore(dir);
    const api = createApi({ store, guard: createGuard({ knownEntities: () => [] }), network: { mode: "local", allowedHosts: new Set([HOST]) } });
    const base = { method: "POST", path: "/api/preview", remoteAddress: "127.0.0.1" };
    expect(api.precheck({ ...base, headers: { host: "evil.example:4317" } })?.status).toBe(403);
    expect(api.precheck({ ...base, headers: { host: HOST } })?.status).toBe(401);
    expect(api.precheck({ ...base, path: "/api/session", headers: { host: HOST } })).toBeNull();
    const { token } = (await api.handle({ ...base, path: "/api/session", headers: { host: HOST }, body: Buffer.alloc(0) })).body as { token: string };
    expect(api.precheck({ ...base, headers: { host: HOST, "x-session-token": token } })).toBeNull();
  });

  it("desde otro equipo de la red, los ajustes no dicen el final de la clave; desde la cajita, sí", async () => {
    const { call, authed } = await setup({ mode: "lan" });
    await authed("PUT", "/api/settings", { apiKey: "sk-ant-ficticia-1234", accessCode: "codigo-ficticio-1" });
    const local = (await authed("GET", "/api/settings")).body as { apiKeyHint: string | null };
    expect(local.apiKeyHint).toBe("1234");
    const remote = "192.168.1.50";
    const { token } = (await call("POST", "/api/session", { accessCode: "codigo-ficticio-1" }, {}, remote)).body as { token: string };
    const fromLan = (await call("GET", "/api/settings", undefined, { "x-session-token": token }, remote)).body as { hasApiKey: boolean; apiKeyHint: string | null };
    expect(fromLan).toMatchObject({ hasApiKey: true, apiKeyHint: null });
    const saved = (await call("PUT", "/api/settings", { model: "claude-opus-5" }, { "x-session-token": token }, remote)).body as { apiKeyHint: string | null };
    expect(saved.apiKeyHint).toBeNull();
  });

  it("un 429 solo por intentos en curso dice «en unos segundos»; uno por fallos, minutos", async () => {
    const { call, authed } = await setup({ mode: "lan" });
    await authed("PUT", "/api/settings", { accessCode: "codigo-ficticio-1" });
    const responses = await Promise.all(Array.from({ length: 12 }, (_, k) => call("POST", "/api/session", { accessCode: `mal-${k}` }, {}, "192.168.1.33")));
    const busy = responses.filter((r) => r.status === 429);
    expect(busy.length).toBeGreaterThan(0);
    for (const r of busy) expect((r.body as { error: { message: string } }).error.message).toMatch(/en unos segundos/);
    const later = await call("POST", "/api/session", { accessCode: "mal" }, {}, "192.168.1.33");
    expect(later.status).toBe(429);
    expect((later.body as { error: { message: string } }).error.message).toMatch(/minuto/);
  });
});

describe("la clave cifrada de la aplicación de escritorio", () => {
  const KEY = "sk-ant-ficticia-0000000000";
  /** Un códec que no sabe descifrar nada: el archivo vino de otro equipo. */
  const foreign: SecretCodec = {
    encrypts: true,
    encrypt: async (plain) => `cifrado:${Buffer.from(plain).toString("base64")}`,
    decrypt: async () => {
      throw new SecretCodecError();
    },
  };

  it("los ajustes dicen si la clave va cifrada; con node, no", async () => {
    expect((await (await setup()).authed("GET", "/api/settings")).body).toMatchObject({ apiKeyProtected: false, apiKeyUnreadable: false });
    expect((await (await setup({ codec: foreign })).authed("GET", "/api/settings")).body).toMatchObject({ apiKeyProtected: true });
  });

  it("si la guardada no se puede leer: sin clave, lo dice y no envía nada", async () => {
    const { authed, sent } = await setup({ codec: foreign, settingsFile: { apiKeyEncrypted: "cifrado-en-otro-equipo" } });
    expect((await authed("GET", "/api/settings")).body).toMatchObject({ hasApiKey: false, apiKeyUnreadable: true, apiKeyHint: null });
    const preview = (await authed("POST", "/api/preview", { text: TEXT, instruction: "Resume." })).body as { prompt: string };
    const res = await authed("POST", "/api/send", { text: TEXT, instruction: "Resume.", expectedPrompt: preview.prompt });
    expect(res.status).toBe(400);
    expect((res.body as { error: { code: string; message: string } }).error).toMatchObject({ code: "key_unreadable" });
    expect((res.body as { error: { message: string } }).error.message).toMatch(/No se ha enviado nada.*otra vez/);
    expect(sent).toEqual([]);
    const log = (await authed("GET", "/api/log")).body as { entries: Record<string, unknown>[] };
    expect(log.entries[0]).toMatchObject({ status: "blocked", reason: "key_unreadable" });
  });

  it("si no se puede cifrar, no se guarda la clave y lo dice en español", async () => {
    const failing: SecretCodec = { ...foreign, encrypt: async () => Promise.reject(new SecretCodecError()) };
    const { authed, dir } = await setup({ codec: failing });
    const res = await authed("PUT", "/api/settings", { apiKey: KEY });
    expect(res.status).toBe(503);
    expect((res.body as { error: { message: string } }).error.message).toMatch(/cifrar/);
    let raw = "";
    try {
      raw = readFileSync(join(dir, "settings.json"), "utf8");
    } catch {
      raw = "";
    }
    expect(raw).not.toContain(KEY);
  });
});
