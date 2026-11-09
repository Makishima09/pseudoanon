import { describe, expect, it } from "vitest";
import { createGenerators, createRandom } from "./test-generators.js";
import {
  isValidCcc,
  isValidCif,
  isValidDni,
  isValidIban,
  isValidNie,
  isValidNifKlm,
  isValidNuss,
} from "./validators.js";

const TIMES = 300;
const gen = createGenerators(createRandom(20261107));

describe("validadores oficiales", () => {
  const cases = [
    ["DNI", gen.dni, isValidDni],
    ["NIE", gen.nie, isValidNie],
    ["NIF K, L o M", gen.nifKlm, isValidNifKlm],
    ["CIF", gen.cif, isValidCif],
    ["NUSS", gen.nuss, isValidNuss],
    ["CCC", gen.ccc, isValidCcc],
    ["IBAN español", gen.ibanEs, isValidIban],
    ["IBAN británico", gen.ibanGb, isValidIban],
  ] as const;

  for (const [name, generate, validate] of cases) {
    it(`${name}: acepta los válidos y rechaza el control cambiado`, () => {
      for (let i = 0; i < TIMES; i++) {
        const { valid, invalid } = generate();
        expect(validate(valid), valid).toBe(true);
        expect(validate(invalid), invalid).toBe(false);
      }
    });
  }

  it("ignora separadores y mayúsculas", () => {
    expect(isValidDni("12.345.678-z")).toBe(true);
    expect(isValidDni("1234567-l")).toBe(true);
    expect(isValidNie("x-1234567-l")).toBe(true);
    expect(isValidCif("b-12.345.674")).toBe(true);
    expect(isValidNuss("28/12345678/40")).toBe(true);
    expect(isValidCcc("2100-0418-45-0200051332")).toBe(true);
    expect(isValidIban("es91 2100 0418 4502 0005 1332")).toBe(true);
  });

  it("rechaza formas que no son del tipo", () => {
    expect(isValidDni("123456Z")).toBe(false);
    expect(isValidNie("A1234567L")).toBe(false);
    expect(isValidNifKlm("X1234567L")).toBe(false);
    expect(isValidCif("I1234567J")).toBe(false);
    expect(isValidNuss("2812345678")).toBe(false);
    expect(isValidCcc("2100041845")).toBe(false);
    expect(isValidIban("ES91")).toBe(false);
  });

  it("un IBAN español solo vale con 24 caracteres", () => {
    // Mismo resto entre 97 que un IBAN válido, pero con un carácter de más.
    expect(isValidIban("ES9121000418450200051332")).toBe(true);
    expect(isValidIban("ES91210004184502000513320")).toBe(false);
  });

  it("CIF: A, B, E y H solo acaban en cifra; N, P, Q, R, S y W solo en letra", () => {
    // Cuerpo 1234567: suma de control 2+2+6+4+1+6+5 → 26 → cifra 4, letra D.
    expect(isValidCif("B12345674")).toBe(true);
    expect(isValidCif("B1234567D")).toBe(false);
    expect(isValidCif("P1234567D")).toBe(true);
    expect(isValidCif("P12345674")).toBe(false);
    expect(isValidCif("G12345674")).toBe(true);
    expect(isValidCif("G1234567D")).toBe(true);
  });
});
