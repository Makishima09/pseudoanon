import { describe, expect, it } from "vitest";
import { desktopApi } from "./desktop.js";

describe("desktopApi", () => {
  it("en el navegador (o en otro equipo de la red) no hay aplicación de escritorio", () => {
    expect(desktopApi({})).toBeNull();
  });

  it("con el puente de la aplicación de escritorio, lo devuelve", () => {
    const bridge = { getOpenAtLogin: async () => true, setOpenAtLogin: async (v: boolean) => v };
    expect(desktopApi({ pseudoanonDesktop: bridge })).toBe(bridge);
  });

  it("algo con ese nombre pero sin las funciones no cuenta", () => {
    expect(desktopApi({ pseudoanonDesktop: null })).toBeNull();
    expect(desktopApi({ pseudoanonDesktop: "sí" })).toBeNull();
    expect(desktopApi({ pseudoanonDesktop: { getOpenAtLogin: () => true } })).toBeNull();
  });
});
