import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { dataDirOverride, serverEntry, serverEnv, startsHidden } from "./launch.js";

describe("startsHidden", () => {
  it("con --oculto arranca sin ventana (el arranque al iniciar sesión)", () => {
    expect(startsHidden(["C:\\programa\\pseudoanon.exe", "--oculto"])).toBe(true);
  });

  it("sin el argumento, o con otro parecido, enseña la ventana", () => {
    expect(startsHidden(["C:\\programa\\pseudoanon.exe"])).toBe(false);
    expect(startsHidden(["pseudoanon.exe", "--oculto=no", "oculto", "--OCULTOS"])).toBe(false);
  });
});

describe("dataDirOverride", () => {
  it("sin PSEUDOANON_DATA_DIR (o vacía) no cambia nada: la carpeta de la aplicación", () => {
    expect(dataDirOverride({})).toBeUndefined();
    expect(dataDirOverride({ PSEUDOANON_DATA_DIR: "" })).toBeUndefined();
  });

  it("con ella, esa carpeta en ruta absoluta (las pruebas usan una temporal)", () => {
    expect(dataDirOverride({ PSEUDOANON_DATA_DIR: "datos-de-prueba" })).toBe(resolve("datos-de-prueba"));
  });
});

describe("serverEnv", () => {
  it("el servidor guarda en la carpeta de datos, no abre el navegador y conserva el puerto pedido", () => {
    const datos = resolve("/datos-ficticios");
    const env = serverEnv({ PSEUDOANON_PORT: "4393", PSEUDOANON_NO_OPEN: "0", PATH: "x" }, datos);
    expect(env).toMatchObject({ PSEUDOANON_DATA_DIR: datos, PSEUDOANON_NO_OPEN: "1", PSEUDOANON_PORT: "4393", PATH: "x" });
  });

  it("no lleva las variables sin valor", () => {
    expect(Object.values(serverEnv({ VACIA: undefined }, resolve("/d")))).not.toContain(undefined);
  });
});

describe("serverEntry", () => {
  it("instalada, el servidor va en resources/server, fuera del asar", () => {
    const resources = resolve("/programa/resources");
    expect(serverEntry({ packaged: true, resourcesPath: resources, appDir: resolve("/programa/resources/app.asar") })).toBe(
      join(resources, "server", "server.mjs"),
    );
  });

  it("en desarrollo, el que deja `pnpm bundle:server` en apps/server/standalone", () => {
    const desktop = resolve("/repo/apps/desktop");
    expect(serverEntry({ packaged: false, resourcesPath: resolve("/electron/resources"), appDir: desktop })).toBe(
      join(resolve("/repo/apps/server"), "standalone", "server.mjs"),
    );
  });
});
