import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applyDefaultOnce, defaultFlag, LOGIN_ITEM_NAME, memoryLoginItem, usesSystemLoginItem, type LoginItem } from "./autostart.js";

const dirs: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "pseudoanon-arranque-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Un arranque de sesión de mentira que apunta cada cambio. */
const recordingItem = (initial = false): LoginItem & { calls: boolean[] } => {
  let value = initial;
  const calls: boolean[] = [];
  return {
    calls,
    get: () => value,
    set: (next) => {
      calls.push(next);
      value = next;
    },
  };
};

describe("usesSystemLoginItem", () => {
  it("solo la aplicación instalada toca el arranque de Windows", () => {
    expect(usesSystemLoginItem(true, {})).toBe(true);
    expect(usesSystemLoginItem(false, {})).toBe(false);
  });

  it("con PSEUDOANON_NO_AUTOSTART=1 (las pruebas) no se toca", () => {
    expect(usesSystemLoginItem(true, { PSEUDOANON_NO_AUTOSTART: "1" })).toBe(false);
    expect(usesSystemLoginItem(true, { PSEUDOANON_NO_AUTOSTART: "0" })).toBe(true);
  });
});

describe("applyDefaultOnce", () => {
  it("la primera vez lo activa y lo apunta en la carpeta de datos", () => {
    const dir = tempDir();
    const item = recordingItem();
    applyDefaultOnce(item, defaultFlag(join(dir, "arranque.json")));
    expect(item.calls).toEqual([true]);
    expect(JSON.parse(readFileSync(join(dir, "arranque.json"), "utf8"))).toEqual({ defaultApplied: true });
  });

  it("después respeta lo que haya elegido la persona, aunque sea desactivado", () => {
    const dir = tempDir();
    const flag = defaultFlag(join(dir, "arranque.json"));
    const item = recordingItem();
    applyDefaultOnce(item, flag);
    item.set(false);
    applyDefaultOnce(item, defaultFlag(join(dir, "arranque.json")));
    expect(item.calls).toEqual([true, false]);
    expect(item.get()).toBe(false);
  });

  it("si la persona ya eligió antes del primer arranque con valor por defecto, no se pisa", () => {
    const dir = tempDir();
    const flag = defaultFlag(join(dir, "arranque.json"));
    flag.markApplied();
    const item = recordingItem();
    applyDefaultOnce(item, flag);
    expect(item.calls).toEqual([]);
  });

  it("un archivo de marca roto cuenta como aplicado: mejor no activar de más", () => {
    const dir = tempDir();
    const path = join(dir, "arranque.json");
    writeFileSync(path, "{roto");
    const item = recordingItem();
    applyDefaultOnce(item, defaultFlag(path));
    expect(item.calls).toEqual([]);
  });
});

describe("memoryLoginItem", () => {
  it("guarda el valor en memoria (desarrollo y pruebas)", () => {
    const item = memoryLoginItem();
    expect(item.get()).toBe(false);
    item.set(true);
    expect(item.get()).toBe(true);
  });
});

describe("el desinstalador", () => {
  it("quita la misma entrada de arranque que crea la aplicación", () => {
    const nsh = readFileSync(join(__dirname, "..", "build", "installer.nsh"), "utf8");
    const removed = nsh.split("\n").filter((line) => line.includes("DeleteRegValue HKCU") && line.trim().endsWith(`"${LOGIN_ITEM_NAME}"`));
    expect(removed).toHaveLength(2);
    expect(nsh).toContain("${ifNot} ${isUpdated}");
  });
});
