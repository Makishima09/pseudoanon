import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SecretCodecError, type SecretCodec } from "./secret-codec.js";
import { createStore, DEFAULT_MODEL, readTailLines } from "./store.js";

const dirs: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "pseudoanon-store-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// Todo ficticio.
describe("store", () => {
  it("sin nada guardado, da los ajustes por defecto", async () => {
    const store = await createStore(tempDir());
    expect(store.settings()).toEqual({ apiKey: null, model: DEFAULT_MODEL, networkMode: "local", accessCode: null });
  });

  it("guarda los ajustes en settings.json y los vuelve a leer", async () => {
    const dir = tempDir();
    const store = await createStore(dir);
    await store.updateSettings({ apiKey: "sk-ant-ficticia", model: "claude-opus-5" });
    const again = await createStore(dir);
    expect(again.settings().apiKey).toBe("sk-ant-ficticia");
    expect(JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")).model).toBe("claude-opus-5");
  });

  it("el registro de clientes: añade, mantiene el mismo array entre cambios y borra", async () => {
    const dir = tempDir();
    const store = await createStore(dir);
    await store.addClients([{ name: "Ana Ficticia", taxId: "00000000T", email: "", phone: "", aliases: [] }]);
    const list = store.clients();
    expect(list).toBe(store.clients());
    expect(list).toHaveLength(1);
    const id = store.clientList()[0]?.id ?? "";
    expect(id).not.toBe("");
    expect(await store.removeClient(id)).toBe(true);
    expect(await store.removeClient(id)).toBe(false);
    expect(store.clients()).toHaveLength(0);
    expect(store.clients()).not.toBe(list);
    await store.addClients([{ name: "Leo Ficticio", aliases: [] }]);
    expect((await createStore(dir)).clientList().map((c) => c.name)).toEqual(["Leo Ficticio"]);
    await store.clearClients();
    expect(store.clientList()).toEqual([]);
  });

  it("guarda el tipo de un cliente si se le da", async () => {
    const dir = tempDir();
    const store = await createStore(dir);
    await store.addClients([{ name: "MB Ficticia Solutions", kind: "organization" }]);
    expect((await createStore(dir)).clientList()[0]).toMatchObject({ name: "MB Ficticia Solutions", kind: "organization" });
  });

  it("no duplica un cliente que ya está (mismo nombre y NIF)", async () => {
    const store = await createStore(tempDir());
    const ana = { name: "Ana Ficticia", taxId: "00000000T", aliases: [] };
    expect(await store.addClients([ana, ana])).toEqual({ added: 1, duplicated: 1 });
    expect(await store.addClients([ana])).toEqual({ added: 0, duplicated: 1 });
  });

  it("el registro de envíos se añade línea a línea y se lee del más nuevo al más viejo", async () => {
    const dir = tempDir();
    const store = await createStore(dir);
    const id = await store.startLog({ model: "m", prompt: "uno {{PERSON_1}}", counts: { PERSON: 1 } });
    await store.appendLog({ status: "blocked", reason: "protection_failed" });
    const log = await store.readLog();
    expect(log.map((e) => e.status)).toEqual(["blocked", "pending"]);
    expect(log[1]).toMatchObject({ id, prompt: "uno {{PERSON_1}}", model: "m" });
    expect(typeof log[0]?.at).toBe("string");
    expect(readFileSync(join(dir, "send-log.jsonl"), "utf8").trim().split("\n")).toHaveLength(2);
  });

  it("un envío se apunta antes de salir y luego se completa con su resultado, sin perder lo que salió", async () => {
    const dir = tempDir();
    const store = await createStore(dir);
    const ok = await store.startLog({ model: "m", prompt: "uno {{PERSON_1}}", counts: { PERSON: 1 } });
    const ko = await store.startLog({ model: "m", prompt: "dos {{TAX_ID_1}}", counts: { TAX_ID: 1 } });
    await store.finishLog(ok, { status: "sent" });
    await store.finishLog(ko, { status: "error", reason: "restore_failed" });
    const log = await store.readLog();
    expect(log).toHaveLength(2);
    expect(log[0]).toMatchObject({ id: ko, status: "error", reason: "restore_failed", prompt: "dos {{TAX_ID_1}}" });
    expect(log[1]).toMatchObject({ id: ok, status: "sent", prompt: "uno {{PERSON_1}}", counts: { PERSON: 1 } });
  });

  it("los ficheros no los puede leer otro usuario (donde el sistema lo permite)", async () => {
    const dir = tempDir();
    const store = await createStore(dir);
    await store.updateSettings({ apiKey: "sk-ant-ficticia" });
    if (process.platform !== "win32") expect(statSync(join(dir, "settings.json")).mode & 0o077).toBe(0);
  });
});

describe("registro de envíos: se lee el final, no el fichero entero (P10-8c)", () => {
  const writeLog = (dir: string, entries: number) => {
    const lines: string[] = [];
    for (let i = 0; i < entries; i++) {
      const at = new Date(Date.UTC(2026, 10, 10, 0, 0, i)).toISOString();
      lines.push(JSON.stringify({ id: `e${i}`, at, status: "pending", model: "m", prompt: `Envío ${i} de {{PERSON_1}}: año, señal, 1.250,00 €`, counts: { PERSON: 1 } }));
      lines.push(JSON.stringify({ id: `e${i}`, at, update: true, status: i % 2 === 0 ? "sent" : "error", ...(i % 2 === 0 ? {} : { reason: "model_failed" }) }));
    }
    writeFileSync(join(dir, "send-log.jsonl"), `${lines.join("\n")}\n`);
  };

  it("los más nuevos, ya con su resultado, sin leer todo el fichero", async () => {
    const dir = tempDir();
    writeLog(dir, 3000);
    const store = await createStore(dir);
    const log = await store.readLog(50);
    expect(log).toHaveLength(50);
    expect(log[0]).toMatchObject({ id: "e2999", status: "error", reason: "model_failed" });
    expect(log[49]).toMatchObject({ id: "e2950", status: "sent" });
    const tail = await readTailLines(join(dir, "send-log.jsonl"), 100);
    expect(tail.lines).toHaveLength(100);
    expect(tail.bytesRead).toBeLessThan(statSync(join(dir, "send-log.jsonl")).size / 4);
  });

  it("con trozos pequeños y letras de varios bytes, las líneas salen enteras", async () => {
    const dir = tempDir();
    writeLog(dir, 20);
    const all = readFileSync(join(dir, "send-log.jsonl"), "utf8").trim().split("\n");
    const tail = await readTailLines(join(dir, "send-log.jsonl"), 7, { chunkSize: 5 });
    expect(tail.lines).toEqual(all.slice(-7));
    const everything = await readTailLines(join(dir, "send-log.jsonl"), 10_000, { chunkSize: 13 });
    expect(everything.lines).toEqual(all);
  });
});

/*
 * La clave cifrada (aplicación de escritorio). Un códec de mentira hace de
 * proceso principal: «cifra» dando la vuelta al texto y pasándolo a base64.
 */
const fakeCodec = (options: { failDecrypt?: boolean; failEncrypt?: boolean } = {}): SecretCodec & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    encrypts: true,
    encrypt: async (plain) => {
      calls.push("encrypt");
      if (options.failEncrypt === true) throw new SecretCodecError();
      return `cifrado:${Buffer.from([...plain].reverse().join(""), "utf8").toString("base64")}`;
    },
    decrypt: async (cipher) => {
      calls.push("decrypt");
      if (options.failDecrypt === true || !cipher.startsWith("cifrado:")) throw new SecretCodecError();
      return [...Buffer.from(cipher.slice("cifrado:".length), "base64").toString("utf8")].reverse().join("");
    },
  };
};

const KEY = "sk-ant-ficticia-0000000000";
const settingsFile = (dir: string) => readFileSync(join(dir, "settings.json"), "utf8");

describe("store con la clave cifrada", () => {
  it("la guarda cifrada, nunca en claro, y la vuelve a leer", async () => {
    const dir = tempDir();
    const store = await createStore(dir, { codec: fakeCodec() });
    await store.updateSettings({ apiKey: KEY });
    const raw = settingsFile(dir);
    expect(raw).not.toContain(KEY);
    expect(JSON.parse(raw)).not.toHaveProperty("apiKey");
    expect(JSON.parse(raw).apiKeyEncrypted).toMatch(/^cifrado:/);
    const again = await createStore(dir, { codec: fakeCodec() });
    expect(again.settings().apiKey).toBe(KEY);
    expect(again.apiKeyState()).toEqual({ protected: true, unreadable: false });
  });

  it("cambiar otro ajuste no vuelve a cifrar la clave ni la deja en claro", async () => {
    const dir = tempDir();
    const codec = fakeCodec();
    const store = await createStore(dir, { codec });
    await store.updateSettings({ apiKey: KEY });
    await store.updateSettings({ model: "claude-sonnet-5-5" });
    expect(codec.calls).toEqual(["encrypt"]);
    expect(settingsFile(dir)).not.toContain(KEY);
    expect(store.settings()).toMatchObject({ apiKey: KEY, model: "claude-sonnet-5-5" });
  });

  it("una clave antigua en claro se cifra al cargarla y se reescribe el archivo", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "settings.json"), JSON.stringify({ apiKey: KEY, model: "claude-opus-5" }));
    const store = await createStore(dir, { codec: fakeCodec() });
    expect(store.settings()).toMatchObject({ apiKey: KEY, model: "claude-opus-5" });
    const raw = settingsFile(dir);
    expect(raw).not.toContain(KEY);
    expect(JSON.parse(raw)).toMatchObject({ model: "claude-opus-5", apiKeyEncrypted: expect.stringMatching(/^cifrado:/) });
  });

  it("si no se puede descifrar (otro equipo): sin clave, avisa y no pierde lo guardado hasta que se escriba otra", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "settings.json"), JSON.stringify({ apiKeyEncrypted: "cifrado-en-otro-equipo", model: "claude-opus-5" }));
    const store = await createStore(dir, { codec: fakeCodec({ failDecrypt: true }) });
    expect(store.settings().apiKey).toBeNull();
    expect(store.apiKeyState()).toEqual({ protected: true, unreadable: true });
    await store.updateSettings({ model: "claude-sonnet-5-5" });
    expect(JSON.parse(settingsFile(dir))).toMatchObject({ apiKeyEncrypted: "cifrado-en-otro-equipo", model: "claude-sonnet-5-5" });
    expect(store.apiKeyState().unreadable).toBe(true);
  });

  it("escribir otra clave o borrarla quita el aviso", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "settings.json"), JSON.stringify({ apiKeyEncrypted: "cifrado-en-otro-equipo" }));
    const store = await createStore(dir, { codec: fakeCodec() });
    expect(store.apiKeyState().unreadable).toBe(true);
    await store.updateSettings({ apiKey: KEY });
    expect(store.apiKeyState().unreadable).toBe(false);
    expect(store.settings().apiKey).toBe(KEY);

    const other = tempDir();
    writeFileSync(join(other, "settings.json"), JSON.stringify({ apiKeyEncrypted: "cifrado-en-otro-equipo" }));
    const cleared = await createStore(other, { codec: fakeCodec() });
    await cleared.updateSettings({ apiKey: null });
    expect(cleared.apiKeyState().unreadable).toBe(false);
    expect(JSON.parse(settingsFile(other))).not.toHaveProperty("apiKeyEncrypted");
  });

  it("si no se puede cifrar, no se guarda nada en claro: falla y se queda como estaba", async () => {
    const dir = tempDir();
    const store = await createStore(dir, { codec: fakeCodec({ failEncrypt: true }) });
    await expect(store.updateSettings({ apiKey: KEY })).rejects.toBeInstanceOf(SecretCodecError);
    expect(store.settings().apiKey).toBeNull();
    let raw = "";
    try {
      raw = settingsFile(dir);
    } catch {
      raw = "";
    }
    expect(raw).not.toContain(KEY);
  });

  it("sin cifrado (con node), una clave cifrada en otro sitio no se usa como si fuera la clave", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "settings.json"), JSON.stringify({ apiKeyEncrypted: "cifrado:abc" }));
    const store = await createStore(dir);
    expect(store.settings().apiKey).toBeNull();
    expect(store.apiKeyState()).toEqual({ protected: false, unreadable: true });
  });

  it("sin cifrado, todo como siempre: la clave en el archivo", async () => {
    const dir = tempDir();
    const store = await createStore(dir);
    await store.updateSettings({ apiKey: KEY });
    expect(JSON.parse(settingsFile(dir)).apiKey).toBe(KEY);
    expect(store.apiKeyState()).toEqual({ protected: false, unreadable: false });
  });
});
