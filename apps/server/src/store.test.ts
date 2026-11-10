import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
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
