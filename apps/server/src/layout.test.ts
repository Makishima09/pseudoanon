import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveLayout } from "./layout.js";

// Rutas inventadas: no se crea ni se lee nada.
const repo = resolve("/proyecto-ficticio");
const repoMain = pathToFileURL(join(repo, "apps", "server", "dist", "main.js")).href;
const programa = resolve("/programa-ficticio/resources/server");
const bundleMain = pathToFileURL(join(programa, "server.mjs")).href;

describe("resolveLayout en el repositorio", () => {
  it("sin variables, la interfaz compilada y data/ salen de la raíz del repositorio", () => {
    const layout = resolveLayout({ env: {}, moduleUrl: repoMain, bundled: false });
    expect(layout).toEqual({ dataDir: join(repo, "data"), staticDir: join(repo, "apps", "web", "dist") });
  });

  it("PSEUDOANON_DATA_DIR cambia solo la carpeta de datos; vacía es como si no estuviera", () => {
    const datos = resolve("/datos-ficticios");
    expect(resolveLayout({ env: { PSEUDOANON_DATA_DIR: datos }, moduleUrl: repoMain, bundled: false }).dataDir).toBe(datos);
    expect(resolveLayout({ env: { PSEUDOANON_DATA_DIR: "" }, moduleUrl: repoMain, bundled: false }).dataDir).toBe(join(repo, "data"));
  });

  it("con PSEUDOANON_RESOURCES_DIR, la interfaz y el detector salen de esa carpeta y los datos siguen en data/", () => {
    const recursos = resolve("/recursos-ficticios");
    const layout = resolveLayout({ env: { PSEUDOANON_RESOURCES_DIR: recursos }, moduleUrl: repoMain, bundled: false });
    expect(layout.dataDir).toBe(join(repo, "data"));
    expect(layout.staticDir).toBe(join(recursos, "web"));
    expect(layout.detector?.modelDir.href).toBe(pathToFileURL(join(recursos, "models", "rampart-edge")).href + "/");
  });
});

describe("resolveLayout en el servidor de un solo archivo", () => {
  const env = { PSEUDOANON_DATA_DIR: resolve("/datos-ficticios") };

  it("los recursos están en la carpeta resources junto al archivo", () => {
    const layout = resolveLayout({ env, moduleUrl: bundleMain, bundled: true });
    const recursos = join(programa, "resources");
    expect(layout.staticDir).toBe(join(recursos, "web"));
    expect(layout.dataDir).toBe(env.PSEUDOANON_DATA_DIR);
    expect(fileURLToPath(layout.detector?.modelDir ?? "file:///")).toBe(join(recursos, "models", "rampart-edge") + (process.platform === "win32" ? "\\" : "/"));
    expect(fileURLToPath(layout.detector?.wasmDir ?? "file:///")).toBe(join(recursos, "ort") + (process.platform === "win32" ? "\\" : "/"));
  });

  it("las carpetas del detector acaban en barra: lo de dentro se resuelve dentro y no al lado", () => {
    const layout = resolveLayout({ env, moduleUrl: bundleMain, bundled: true });
    expect(layout.detector?.modelDir.href.endsWith("/")).toBe(true);
    expect(layout.detector?.wasmDir.href.endsWith("/")).toBe(true);
    expect(new URL("vocab.txt", layout.detector?.modelDir).href).toBe(pathToFileURL(join(programa, "resources", "models", "rampart-edge", "vocab.txt")).href);
  });

  it("PSEUDOANON_RESOURCES_DIR manda sobre la carpeta de al lado, y una ruta relativa se hace absoluta", () => {
    const layout = resolveLayout({ env: { ...env, PSEUDOANON_RESOURCES_DIR: "recursos-relativos" }, moduleUrl: bundleMain, bundled: true });
    expect(layout.staticDir).toBe(join(resolve("recursos-relativos"), "web"));
  });

  it("sin PSEUDOANON_DATA_DIR no arranca: no hay repositorio donde dejar los datos", () => {
    expect(() => resolveLayout({ env: {}, moduleUrl: bundleMain, bundled: true })).toThrow(/PSEUDOANON_DATA_DIR/);
  });
});
