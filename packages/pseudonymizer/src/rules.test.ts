import { describe, expect, it } from "vitest";
import { findIdentifiers } from "./rules.js";
import { createGenerators, createRandom } from "./test-generators.js";

const TIMES = 200;
const gen = createGenerators(createRandom(7112026));

/** Lo encontrado, como pares tipo-texto: así el fallo dice qué trozo y no solo dónde. */
const found = (text: string) =>
  findIdentifiers(text).map((d) => [d.kind, text.slice(d.start, d.end)] as const);

const formats = {
  dni: [
    (s: string) => s,
    (s: string) => s.toLowerCase(),
    (s: string) => `${s.slice(0, -1)}-${s.slice(-1)}`,
    (s: string) => `${s.slice(0, -1)} ${s.slice(-1)}`,
    (s: string) => `${s.slice(0, -1)}-${s.slice(-1).toLowerCase()}`,
    (s: string) => {
      const n = s.slice(0, -1);
      return `${n.slice(0, -6)}.${n.slice(-6, -3)}.${n.slice(-3)}-${s.slice(-1)}`;
    },
    (s: string) => {
      const n = s.slice(0, -1);
      return `${n.slice(0, -6)} ${n.slice(-6, -3)} ${n.slice(-3)} ${s.slice(-1)}`;
    },
    // Dos o tres espacios entre grupos: texto justificado o copiado de un PDF.
    (s: string) => `${s.slice(0, -1)}  ${s.slice(-1)}`,
    (s: string) => {
      const n = s.slice(0, -1);
      return `${n.slice(0, -6)}  ${n.slice(-6, -3)}  ${n.slice(-3)}   ${s.slice(-1)}`;
    },
  ],
  prefixed: [
    (s: string) => s,
    (s: string) => s.toLowerCase(),
    (s: string) => `${s[0]}-${s.slice(1, 8)}-${s[8]}`,
    (s: string) => `${s[0]} ${s.slice(1, 8)} ${s[8]}`,
    (s: string) => `${s[0]}.${s.slice(1, 8)}.${s[8]}`,
    (s: string) => `${s[0]}  ${s.slice(1, 8)}  ${s[8]}`,
  ],
  cif: [
    (s: string) => s,
    (s: string) => s.toLowerCase(),
    (s: string) => `${s[0]}-${s.slice(1)}`,
    (s: string) => `${s[0]} ${s.slice(1)}`,
    (s: string) => `${s[0]}-${s.slice(1, 3)}.${s.slice(3, 6)}.${s.slice(6)}`,
    (s: string) => `${s[0]}  ${s.slice(1, 3)}  ${s.slice(3, 6)}  ${s.slice(6)}`,
  ],
  nuss: [
    (s: string) => s,
    (s: string) => `${s.slice(0, 2)}/${s.slice(2, 10)}/${s.slice(10)}`,
    (s: string) => `${s.slice(0, 2)} ${s.slice(2, 10)} ${s.slice(10)}`,
    (s: string) => `${s.slice(0, 2)}-${s.slice(2, 10)}-${s.slice(10)}`,
    (s: string) => `${s.slice(0, 2)}.${s.slice(2, 10)}.${s.slice(10)}`,
    (s: string) => `${s.slice(0, 2)}  ${s.slice(2, 10)}  ${s.slice(10)}`,
  ],
  ccc: [
    (s: string) => s,
    (s: string) => `${s.slice(0, 4)} ${s.slice(4, 8)} ${s.slice(8, 10)} ${s.slice(10)}`,
    (s: string) => `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 10)}-${s.slice(10)}`,
    (s: string) => (s.match(/.{4}/g) ?? []).join(" "),
    (s: string) => (s.match(/.{4}/g) ?? []).join("."),
    (s: string) => (s.match(/.{4}/g) ?? []).join("  "),
  ],
  iban: [
    (s: string) => s,
    (s: string) => s.toLowerCase(),
    (s: string) => (s.match(/.{1,4}/g) ?? []).join(" "),
    (s: string) => (s.match(/.{1,4}/g) ?? []).join("  "),
    (s: string) => (s.match(/.{1,4}/g) ?? []).join("-"),
    (s: string) => `${s.slice(0, 4)} ${s.slice(4, 8)} ${s.slice(8, 12)} ${s.slice(12, 14)} ${s.slice(14)}`,
  ],
};

describe("findIdentifiers: identificadores con control", () => {
  const cases = [
    ["dni", gen.dni, formats.dni],
    ["nie", gen.nie, formats.prefixed],
    ["nif", gen.nifKlm, formats.prefixed],
    ["cif", gen.cif, formats.cif],
    ["nuss", gen.nuss, formats.nuss],
    ["ccc", gen.ccc, formats.ccc],
    ["iban", gen.ibanEs, formats.iban],
    ["iban", gen.ibanGb, formats.iban],
  ] as const;

  for (const [kind, generate, variants] of cases) {
    it(`${kind}: encuentra los válidos con cada formato y deja los de control cambiado`, () => {
      for (let i = 0; i < TIMES; i++) {
        const { valid, invalid } = generate();
        for (const format of variants) {
          const value = format(valid);
          expect(found(`El dato es ${value}, según consta.`), value).toEqual([[kind, value]]);
          const wrong = format(invalid);
          expect(
            found(`El dato es ${wrong}, según consta.`).filter(([k]) => k === kind),
            wrong,
          ).toEqual([]);
        }
      }
    });
  }

  it("un DNI de siete cifras también cuenta", () => {
    expect(found("DNI 1234567L")).toEqual([["dni", "1234567L"]]);
    expect(found("DNI 1.234.567-L")).toEqual([["dni", "1.234.567-L"]]);
  });

  it("una letra minúscula separada por un espacio no es la letra del DNI", () => {
    // «12.000.000 a» es un importe seguido de una preposición.
    expect(found("Son 12345678 z de lo pactado")).toEqual([]);
  });

  it("no se queda con un trozo de un número más largo", () => {
    const { valid } = gen.nuss();
    expect(found(`ref 9${valid}`)).toEqual([]);
    expect(found(`ref ${valid}9`)).toEqual([]);
  });

  it("el IBAN no se traga la palabra siguiente", () => {
    const text = "Cuenta ES91 2100 0418 4502 0005 1332 para el pago";
    expect(found(text)).toEqual([["iban", "ES91 2100 0418 4502 0005 1332"]]);
  });

  it("el IBAN escrito entero en minúscula y agrupado, con letras en el código del banco", () => {
    for (let i = 0; i < TIMES; i++) {
      const value = (gen.ibanGb().valid.match(/.{1,4}/g) ?? []).join(" ").toLowerCase();
      expect(found(`Cuenta ${value} para el pago`), value).toEqual([["iban", value]]);
    }
  });

  it("el IBAN gana a la cuenta que lleva dentro", () => {
    expect(found("IBAN ES9121000418450200051332.")).toEqual([["iban", "ES9121000418450200051332"]]);
  });
});

describe("findIdentifiers: correos", () => {
  it("encuentra correos normales", () => {
    expect(found("Escribe a lucia.perez+notas@ejemplo.es mañana.")).toEqual([
      ["email", "lucia.perez+notas@ejemplo.es"],
    ]);
  });

  it("acepta letras con tilde y eñe en la parte local y el dominio", () => {
    expect(found("de peña@ejemplo.es y de josé@bücher.de")).toEqual([
      ["email", "peña@ejemplo.es"],
      ["email", "josé@bücher.de"],
    ]);
  });

  it("encuentra correos deletreados de una transcripción", () => {
    expect(found("mándalo a juan arroba gmail punto com cuando puedas")).toEqual([
      ["email", "juan arroba gmail punto com"],
    ]);
    expect(found("es juan punto perez arroba ejemplo punto es")).toEqual([
      ["email", "juan punto perez arroba ejemplo punto es"],
    ]);
    expect(found("contacto: ana[at]ejemplo(dot)org")).toEqual([["email", "ana[at]ejemplo(dot)org"]]);
  });

  it("no toma «arroba» suelta por un correo", () => {
    expect(found("pesa una arroba de trigo")).toEqual([]);
  });
});

describe("findIdentifiers: teléfonos", () => {
  it("encuentra móviles y fijos españoles con y sin prefijo", () => {
    for (const text of [
      "612345678",
      "612 345 678",
      "612 34 56 78",
      "612-345-678",
      "612.34.56.78",
      "+34 612 345 678",
      "+34612345678",
      "0034 612345678",
      "912345678",
      "71 234 56 78",
      "612  345  678",
      "612   34   56   78",
      "+34  612  345  678",
    ]) {
      expect(found(`Llama al ${text} hoy.`), text).toEqual([["phone", text]]);
    }
  });

  it("encuentra números internacionales con su prefijo", () => {
    expect(found("Su número es +44 20 7946 0958.")).toEqual([["phone", "+44 20 7946 0958"]]);
    expect(found("Su número es +1 (415) 555-0123.")).toEqual([["phone", "+1 (415) 555-0123"]]);
  });

  it("no toma importes por teléfonos", () => {
    for (const text of [
      "Son 612345678 € de deuda",
      "Son 612345678€ de deuda",
      "Son 612345678 EUR de deuda",
      "Son 612345678 euros de deuda",
      "Son € 612345678 de deuda",
      "Son 612.345.678 de deuda",
      "Son 1.612.345.678 de deuda",
    ]) {
      expect(found(text), text).toEqual([]);
    }
  });

  it("con una palabra de teléfono delante, el formato con puntos sí cuenta", () => {
    expect(found("Teléfono: 612.345.678")).toEqual([["phone", "612.345.678"]]);
  });

  it("no toma por teléfono un número que no empieza por 6, 7, 8 o 9", () => {
    expect(found("Expediente 512345678 abierto")).toEqual([]);
  });

  it("dos teléfonos separados por una barra son dos", () => {
    expect(found("Tel. 612345678/912345678")).toEqual([
      ["phone", "612345678"],
      ["phone", "912345678"],
    ]);
  });
});

describe("findIdentifiers: solapes", () => {
  it("el correo gana al teléfono que lleva dentro", () => {
    expect(found("escribe a 612345678@ejemplo.es")).toEqual([["email", "612345678@ejemplo.es"]]);
  });

  it("devuelve los datos ordenados y sin solapes", () => {
    const { valid: dni } = gen.dni();
    const { valid: iban } = gen.ibanEs();
    const text = `DNI ${dni}, IBAN ${iban}, tel. 612345678, correo ana@ejemplo.es`;
    const result = findIdentifiers(text);
    expect(result.map((d) => d.kind)).toEqual(["dni", "iban", "phone", "email"]);
    for (let i = 1; i < result.length; i++) {
      expect(result[i]!.start).toBeGreaterThanOrEqual(result[i - 1]!.end);
    }
  });

  it("un texto sin datos no devuelve nada", () => {
    expect(found("Buenos días, adjunto la documentación pendiente del trimestre.")).toEqual([]);
  });
});

describe("findIdentifiers: teléfonos internacionales (factura en inglés)", () => {
  it("con prefijo y de 8 a 15 cifras, agrupadas por espacios, puntos, guiones o paréntesis", () => {
    for (const phone of ["+1 415 555 0199", "+1-415-555-0199", "+1 (415) 555-0199", "+44 (0)20 7946 0958", "+49.30.1234.5678", "+353 1 234 5678"]) {
      const found = findIdentifiers(`Phone: ${phone}. Thanks.`);
      expect(found.map((f) => f.kind), phone).toEqual(["phone"]);
      expect(`Phone: ${phone}. Thanks.`.slice(found[0]?.start, found[0]?.end), phone).toBe(phone);
    }
  });

  it("también si un PDF deja espacios finos o duros entre los grupos", () => {
    const phone = "+1\u2009415\u202F555\u00A00199";
    const found = findIdentifiers(`Tel ${phone}`);
    expect(found.map((f) => f.kind)).toEqual(["phone"]);
    expect(found[0]?.end).toBe(`Tel ${phone}`.length);
  });

  it("no toma por teléfono un importe con signo ni un número corto", () => {
    expect(findIdentifiers("Saldo +1 250 €")).toEqual([]);
    expect(findIdentifiers("Versión +12 345")).toEqual([]);
  });

  it("también con el prefijo 00 en lugar del +, agrupado como el +", () => {
    expect(found("Llamar a Mr. Smith al 0044 20 7946 0958")).toEqual([["phone", "0044 20 7946 0958"]]);
    for (const phone of ["0049 30 12345678", "0044 7700 900123", "001-415-555-0199", "00353 1 234 5678"]) {
      expect(found(`Phone: ${phone}. Thanks.`), phone).toEqual([["phone", phone]]);
    }
  });

  it("con el prefijo 00, no toma un número sin agrupar, corto o un importe", () => {
    for (const text of ["Referencia 004412345678 abierta", "Código 0044 123", "Saldo 0044 20 7946 0958 €", "Pedido 0034512345678"]) {
      expect(found(text), text).toEqual([]);
    }
  });
});

describe("findIdentifiers: más formas de escribir un teléfono (P10-4)", () => {
  const phoneIn = (text: string) => {
    const found = findIdentifiers(text).filter((f) => f.kind === "phone");
    return found.map((f) => text.slice(f.start, f.end));
  };

  it("con el prefijo entre paréntesis", () => {
    expect(phoneIn("Llamar al (91) 555 12 34 mañana.")).toEqual(["(91) 555 12 34"]);
    expect(phoneIn("Teléfono: (+34) 91 555 12 34.")).toEqual(["(+34) 91 555 12 34"]);
    expect(phoneIn("Oficina (954) 12 34 56.")).toEqual(["(954) 12 34 56"]);
  });

  it("con un separador tras el 00", () => {
    expect(phoneIn("Llamar al 00 44 20 7946 0958.")).toEqual(["00 44 20 7946 0958"]);
    expect(phoneIn("Fax 00-49 30 12345678.")).toEqual(["00-49 30 12345678"]);
  });

  it("sin agrupar, solo tras una palabra de teléfono", () => {
    expect(phoneIn("Tel. 00442079460958")).toEqual(["00442079460958"]);
    expect(phoneIn("Phone: 00442079460958")).toEqual(["00442079460958"]);
    expect(phoneIn("Móvil 00491711234567")).toEqual(["00491711234567"]);
    // Sin la palabra, una ristra de cifras es más a menudo una referencia.
    expect(phoneIn("Referencia 00442079460958")).toEqual([]);
  });

  it("los importes y las fechas siguen igual", () => {
    expect(phoneIn("Importe (91) € y 12 34 €; fecha 12-03-2024.")).toEqual([]);
  });
});

describe("findIdentifiers: un número entre paréntesis (P10-4)", () => {
  it("el paréntesis que encierra el número entero no entra en él", () => {
    const text = "Contacto (612 345 678) y (91) 555 12 34.";
    const found = findIdentifiers(text).filter((f) => f.kind === "phone").map((f) => text.slice(f.start, f.end));
    expect(found).toEqual(["612 345 678", "(91) 555 12 34"]);
  });
});
