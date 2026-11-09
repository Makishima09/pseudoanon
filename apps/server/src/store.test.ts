import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createStore, DEFAULT_MODEL } from "./store.js";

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
