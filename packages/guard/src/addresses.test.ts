import { describe, expect, it } from "vitest";
import { extendAddressEnd, findPostalAddresses } from "./addresses.js";

// Direcciones ficticias.
describe("findPostalAddresses", () => {
  it("un código postal de 5 cifras y las palabras con mayúscula que le siguen en la línea son una dirección", () => {
    expect(findPostalAddresses("Ship to: 94103 San Francisco Cádiz\nTotal: 1.250,00 €")).toEqual(["94103 San Francisco Cádiz"]);
    expect(findPostalAddresses("Calle Inventada 3, 41001 Sevilla.")).toEqual(["41001 Sevilla"]);
    expect(findPostalAddresses("28703 San Sebastián de los Reyes (Madrid)")).toEqual(["28703 San Sebastián de los Reyes (Madrid)"]);
  });

  it("sin palabras con mayúscula detrás, o con más o menos cifras, no", () => {
    expect(findPostalAddresses("Pedido 94103 de ayer")).toEqual([]);
    expect(findPostalAddresses("Importe 1250 Euros; ref 123456 Madrid")).toEqual([]);
    expect(findPostalAddresses("Código 94103\nSan Francisco")).toEqual([]);
  });

  it("no se queda con las partículas del final", () => {
    expect(findPostalAddresses("41001 Sevilla de la")).toEqual(["41001 Sevilla"]);
  });
});

describe("extendAddressEnd", () => {
  it("un tramo de dirección con código postal se alarga por las palabras con mayúscula de la misma línea", () => {
    const text = "Bill to: 94103 San Francisco Cádiz\nNext line";
    const start = text.indexOf("94103");
    expect(text.slice(start, extendAddressEnd(text, start, start + "94103 San".length))).toBe("94103 San Francisco Cádiz");
  });

  it("sin código postal en el tramo, o sin nada que añadir, no cambia", () => {
    const text = "Vive en Calle Inventada 3 Francisco.";
    const start = text.indexOf("Calle");
    const end = start + "Calle Inventada 3".length;
    expect(extendAddressEnd(text, start, end)).toBe(end);
  });
});
