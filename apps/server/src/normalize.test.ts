import { describe, expect, it } from "vitest";
import { normalizeText } from "./normalize.js";

// Lo que deja un PDF real al extraer su texto. Todo ficticio.
describe("normalizeText", () => {
  it("cualquier espacio raro (duro, fino, de cifra, estrecho) es un espacio normal", () => {
    expect(normalizeText("+1\u00A0415\u2009555\u202F0199 y 12\u20070 €\u3000fin")).toBe("+1 415 555 0199 y 12 0 € fin");
  });

  it("las rayas y guiones raros son un guion", () => {
    expect(normalizeText("Oct 4\u2013Nov 4, 2026; RYTFORKV\u20110008; 3\u20145; \u2212 2; a\u2010b")).toBe("Oct 4-Nov 4, 2026; RYTFORKV-0008; 3-5; - 2; a-b");
  });

  it("los glifos privados o sin asignar (los que salen como cajas) son un espacio", () => {
    expect(normalizeText("Invoice\uE000number\uF8FF1 \uDB80\uDC00x \uFFFDy")).toBe("Invoice number 1  x  y");
  });

  it("los separadores de línea y de párrafo son saltos de línea; lo demás no se toca", () => {
    expect(normalizeText("uno\u2028dos\u2029tres")).toBe("uno\ndos\ntres");
    const plain = "Factura nº 12, José Ficticio \u2014 no: de Cádiz.\n\tTotal: 1.250,00 €";
    expect(normalizeText(plain.replace("\u2014", "-"))).toBe(plain.replace("\u2014", "-"));
  });
});
