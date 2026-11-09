import { describe, expect, it } from "vitest";
import { validateAccessCode, validateApiKey, validateModel } from "./settings.js";

describe("validación en línea de Ajustes (las mismas reglas que el servidor)", () => {
  it("la clave: vacía vale (se mantiene la que haya); con espacios o caracteres raros, no", () => {
    expect(validateApiKey("")).toBeNull();
    expect(validateApiKey("sk-ant-ficticia-0000")).toBeNull();
    expect(validateApiKey("sk-ant ficticia")).toMatch(/espacios/);
    expect(validateApiKey("x".repeat(301))).toMatch(/larga/);
  });

  it("el modelo: obligatorio, sin espacios", () => {
    expect(validateModel("claude-opus-5")).toBeNull();
    expect(validateModel("")).toMatch(/modelo/);
    expect(validateModel("claude opus")).toMatch(/espacios/);
  });

  it("el código: al menos 10 caracteres; obligatorio para abrir a la red si no hay uno", () => {
    expect(validateAccessCode("", { lan: false, hasExisting: false })).toBeNull();
    expect(validateAccessCode("", { lan: true, hasExisting: true })).toBeNull();
    expect(validateAccessCode("", { lan: true, hasExisting: false })).toMatch(/código/);
    expect(validateAccessCode("123456789", { lan: true, hasExisting: true })).toMatch(/10/);
    expect(validateAccessCode("codigo-ficticio-1", { lan: true, hasExisting: false })).toBeNull();
  });
});
