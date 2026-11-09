import { describe, expect, it } from "vitest";
import { environmentItems, SCREENS, screenById } from "./shell.js";

describe("pantallas", () => {
  it("cuatro, con su título y su miga de pan, en español", () => {
    expect(SCREENS.map((s) => s.label)).toEqual(["Área de trabajo", "Clientes", "Historial de envíos", "Ajustes"]);
    expect(screenById("log").breadcrumb).toEqual(["pseudoanon", "Historial de envíos"]);
  });
});

describe("environmentItems", () => {
  it("dice dónde se procesa, la red, el modelo y si hay clave, con su estado", () => {
    expect(environmentItems({ mode: "local", model: "claude-opus-5", hasApiKey: false })).toEqual([
      { label: "Procesado en este equipo", value: "Activo", state: "ok" },
      { label: "Red", value: "Solo este equipo", state: "ok" },
      { label: "Modelo", value: "claude-opus-5", state: "neutral" },
      { label: "Clave de Anthropic", value: "Sin configurar", state: "warn" },
    ]);
    const lan = environmentItems({ mode: "lan", model: "claude-opus-5", hasApiKey: true });
    expect(lan[1]).toEqual({ label: "Red", value: "Red de la oficina (cifrada)", state: "info" });
    expect(lan[3]).toEqual({ label: "Clave de Anthropic", value: "Configurada", state: "ok" });
  });

  it("mientras no se sabe, lo dice sin inventar", () => {
    expect(environmentItems({ mode: "local", model: null, hasApiKey: null }).slice(2)).toEqual([
      { label: "Modelo", value: "—", state: "neutral" },
      { label: "Clave de Anthropic", value: "Comprobando…", state: "neutral" },
    ]);
  });
});
