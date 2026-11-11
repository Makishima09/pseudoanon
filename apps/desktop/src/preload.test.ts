import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OPEN_AT_LOGIN_CHANNELS } from "./autostart.js";

/*
 * El preload corre con sandbox: solo puede traer "electron", nada del propio
 * proyecto. Por eso repite los nombres de los canales; aquí se comprueba que
 * son los mismos que escucha el proceso principal.
 */
const source = readFileSync(join(__dirname, "preload.ts"), "utf8");

describe("preload", () => {
  it("usa los mismos canales que el proceso principal", () => {
    expect(source).toContain(`"${OPEN_AT_LOGIN_CHANNELS.get}"`);
    expect(source).toContain(`"${OPEN_AT_LOGIN_CHANNELS.set}"`);
  });

  it("no importa nada más que electron", () => {
    const imports = [...source.matchAll(/\bfrom\s*["']([^"']+)["']|\brequire\(\s*["']([^"']+)["']/g)].map((m) => m[1] ?? m[2]);
    expect(imports).toEqual(["electron"]);
  });

  it("solo expone el interruptor de arranque, sin ipcRenderer ni nada de Node", () => {
    expect(source).toMatch(/exposeInMainWorld\(\s*"pseudoanonDesktop"/);
    expect(source).not.toMatch(/exposeInMainWorld\([^)]*ipcRenderer\s*[,)]/);
    expect(source).not.toMatch(/\bprocess\b|\bBuffer\b/);
  });
});
