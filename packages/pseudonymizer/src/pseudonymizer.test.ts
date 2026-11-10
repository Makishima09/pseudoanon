import { describe, expect, it } from "vitest";
import {
  createPseudonymizer,
  PseudonymizationError,
  type KnownEntity,
} from "./index.js";
import { createGenerators, createRandom } from "./test-generators.js";

// Todos los nombres, empresas y datos son inventados.
const ORG = "Construcciones Ejemplo Norte S.L.";
const PERSON = "PRUEBAS EJEMPLO, LUCÍA";

const session = (knownEntities: readonly KnownEntity[] = [], minLength?: number) =>
  createPseudonymizer({ knownEntities, ...(minLength === undefined ? {} : { minLength }) }).createSession();

const thrown = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error("no lanzó ninguna excepción");
};

describe("valores conocidos", () => {
  it("no distingue mayúsculas, tildes ni espacios", () => {
    const s = session([{ kind: "organization", value: "Construcciones Pérez Ejemplo" }]);
    expect(s.mask("Factura de CONSTRUCCIONES  perez\nejemplo pendiente")).toBe(
      "Factura de {{ORG_1}} pendiente",
    );
  });

  it("respeta los límites de palabra con letras de cualquier alfabeto", () => {
    const s = session([
      { kind: "organization", value: "Acmé" },
      { kind: "person", value: "Peña" },
    ]);
    expect(s.mask("Acmeland y Peñalver no; Acme y peña sí")).toBe(
      "Acmeland y Peñalver no; {{ORG_1}} y {{PERSON_1}} sí",
    );
  });

  it("un valor partido entre dos renglones de una respuesta citada («> ») se tapa entero", () => {
    const s = session([
      { kind: "organization", value: ORG },
      { kind: "person", value: PERSON },
    ]);
    expect(s.mask("> Hola, Construcciones Ejemplo\n> Norte S.L.: adjunto")).toBe("> Hola, {{ORG_1}}: adjunto");
    expect(s.mask("> > Firma Lucía Pruebas\n> > Ejemplo")).toBe("> > Firma {{PERSON_1}}");
    // Un «>» que no abre renglón no es una cita: sigue cortando el valor.
    expect(s.mask("Construcciones Ejemplo > Norte")).not.toContain("{{ORG_1}}");
  });

  it("reconoce la empresa con y sin la forma jurídica", () => {
    // Una sesión por forma: cada forma escrita lleva su propio marcador.
    const s = () => session([{ kind: "organization", value: ORG }]);
    expect(s().mask("Construcciones Ejemplo Norte")).toBe("{{ORG_1}}");
    expect(s().mask("CONSTRUCCIONES EJEMPLO NORTE, SL")).toBe("{{ORG_1}}");
    expect(s().mask("Construcciones Ejemplo Norte S.L.U. paga")).toBe("{{ORG_1}} paga");
    expect(s().mask("Construcciones Ejemplo Norte, S.COOP.")).toBe("{{ORG_1}}");
  });

  it("añade la forma jurídica aunque el valor conocido no la lleve", () => {
    const s = session([{ kind: "organization", value: "Talleres Inventados" }]);
    expect(s.mask("Talleres Inventados S.A. firma")).toBe("{{ORG_1}} firma");
  });

  it("reconoce a la persona escrita como «Nombre Apellidos» si se dio como «APELLIDOS, NOMBRE»", () => {
    const s = session([{ kind: "person", value: PERSON }]);
    expect(s.mask("Hola, Lucía Pruebas Ejemplo:")).toBe("Hola, {{PERSON_1}}:");
    expect(s.mask("Titular: pruebas ejemplo, lucia")).toBe("Titular: {{PERSON_2}}");
  });

  it("reconoce los dos apellidos solos de una persona, nunca uno solo", () => {
    const s = session([{ kind: "person", value: PERSON }]);
    expect(s.mask("Quedo pendiente, Sr. Pruebas Ejemplo.")).toBe("Quedo pendiente, Sr. {{PERSON_1}}.");
    expect(s.mask("Para PRUEBAS EJEMPLO y pruebas\nejemplo")).toBe("Para {{PERSON_2}} y {{PERSON_3}}");
    expect(s.mask("Pruebas dijo y Ejemplo también")).toBe("Pruebas dijo y Ejemplo también");
  });

  it("los apellidos solos de «Nombre Apellido Apellido» también; con un solo apellido, no", () => {
    expect(session([{ kind: "person", value: "Óscar Inventado Ruiz" }]).mask("Sr. Inventado Ruiz")).toBe(
      "Sr. {{PERSON_1}}",
    );
    expect(session([{ kind: "person", value: "Óscar Inventado" }]).mask("Sr. Inventado")).toBe("Sr. Inventado");
    expect(session([{ kind: "person", value: "INVENTADO, ÓSCAR" }]).mask("Sr. Inventado")).toBe("Sr. Inventado");
  });

  it("los apellidos solos llevan su propio marcador y cada forma se restaura tal cual", () => {
    const s = session([{ kind: "person", value: PERSON }]);
    const masked = s.mask("Lucía Pruebas Ejemplo firma; el Sr. Pruebas Ejemplo paga");
    expect(masked).toBe("{{PERSON_1}} firma; el Sr. {{PERSON_2}} paga");
    expect(s.unmask(masked).text).toBe("Lucía Pruebas Ejemplo firma; el Sr. Pruebas Ejemplo paga");
  });

  it("se queda con el valor más largo", () => {
    const s = session([
      { kind: "person", value: "Ana" },
      { kind: "person", value: "Ana Ruiz Inventada" },
    ]);
    expect(s.mask("Firmado: Ana Ruiz Inventada. Ana también.")).toBe(
      "Firmado: {{PERSON_1}}. {{PERSON_2}} también.",
    );
  });

  it("si un valor más largo pisa parte de otro, el resto no sale: los dos van en un solo marcador", () => {
    // En los dos sentidos: gana la empresa y sobraba la persona, o al revés.
    const CASES: readonly (readonly [org: string, person: string, text: string, masked: string])[] = [
      [
        "Prado Hermanos Unidos del Sur S.L.",
        "Leocadio Quimera Prado",
        "Firmó Leocadio Quimera Prado Hermanos Unidos del Sur; luego, Leocadio Quimera Prado solo.",
        "Firmó {{ORG_1}}; luego, {{PERSON_1}} solo.",
      ],
      [
        "Prado Hermanos",
        "Leocadio Quimera Prado",
        "Firmó Leocadio Quimera Prado Hermanos; luego, Prado Hermanos sola.",
        "Firmó {{PERSON_1}}; luego, {{ORG_1}} sola.",
      ],
    ];
    for (const [org, person, text, expected] of CASES) {
      const s = createPseudonymizer({ knownEntities: [{ kind: "organization", value: org }] }).createSession({
        extraEntities: [{ kind: "person", value: person, literal: true }],
      });
      const masked = s.mask(text);
      expect(masked, org).toBe(expected);
      expect(s.unmask(masked).text).toBe(text);
      expect(() => s.assertClean(masked)).not.toThrow();
    }
  });

  it("un carácter invisible dentro del nombre, en el texto o en el registro, no lo deja sin tapar", () => {
    // Guion blando (U+00AD) dentro de una palabra; espacio de ancho cero (U+200B) entre dos.
    const s = session([{ kind: "organization", value: "Talleres Ficticios del Sur" }]);
    for (const written of ["Talleres Fic\u00ADticios del Sur", "Talleres\u200BFicticios del Sur", "Talleres \u200B Ficticios del Sur"]) {
      const text = `Factura de ${written}, pendiente.`;
      const masked = s.mask(text);
      expect(masked, JSON.stringify(written)).toMatch(/^Factura de \{\{ORG_\d+\}\}, pendiente\.$/);
      expect(s.unmask(masked).text).toBe(text);
    }
    for (const value of ["Talleres Fic\u00ADticios del Sur", "Talleres\u200BFicticios del Sur"]) {
      expect(session([{ kind: "organization", value }]).mask("Factura de Talleres Ficticios del Sur."), JSON.stringify(value)).toBe(
        "Factura de {{ORG_1}}.",
      );
    }
  });

  it("un carácter invisible dentro de un identificador no lo deja sin tapar, y la última pasada lo ve", () => {
    // DNI, móvil, IBAN (control válido) y correo inventados; el NIF está además en el registro.
    const p = createPseudonymizer({ knownEntities: [{ kind: "tax_id", value: "12345678Z" }] });
    const CASES = [
      "DNI 12345678\u200BZ, pendiente.",
      "Su móvil es 600\u00AD123\u00AD456, pendiente.",
      "IBAN ES82\u00AD0000\u00AD0000\u00AD0000\u00AD0000\u00AD0000, pendiente.",
      "Escribe a rosalia\u200B@inventadas.es, pendiente.",
      "NIF 1234\u00AD5678Z, pendiente.",
    ];
    for (const text of CASES) {
      const s = p.createSession();
      for (const check of [() => s.assertClean(text), () => p.assertClean(text)]) {
        expect((thrown(check) as PseudonymizationError).code, JSON.stringify(text)).toBe("identifiers_remaining");
      }
      const masked = s.mask(text);
      expect(masked, JSON.stringify(text)).toMatch(/^[^{]* \{\{(TAX_ID|PHONE|IBAN|EMAIL)_1\}\}, pendiente\.$/);
      expect(s.unmask(masked).text).toBe(text);
      expect(() => s.assertClean(masked)).not.toThrow();
    }
  });

  it("una persona del registro escrita solo con el nombre y el primer apellido también se tapa", () => {
    for (const value of [PERSON, "Lucía Pruebas Ejemplo"]) {
      const s = session([{ kind: "person", value }]);
      const text = "Firma Lucía Pruebas; luego, Lucía Pruebas Ejemplo.";
      const masked = s.mask(text);
      expect(masked, value).toBe("Firma {{PERSON_1}}; luego, {{PERSON_2}}.");
      expect(s.unmask(masked).text).toBe(text);
    }
    // Con un solo apellido, el nombre y el apellido ya son el valor entero; el nombre solo, no.
    expect(session([{ kind: "person", value: "PRUEBAS, LUCÍA" }]).mask("Lucía firma; Lucía Pruebas también.")).toBe(
      "Lucía firma; {{PERSON_1}} también.",
    );
  });

  it("salta los valores más cortos que minLength", () => {
    expect(session([{ kind: "organization", value: "Al" }]).mask("Al final")).toBe("Al final");
    expect(session([{ kind: "organization", value: "Al" }], 2).mask("Al final")).toBe("{{ORG_1}} final");
  });

  it("los alias se tapan como el valor, cada forma con su marcador", () => {
    const s = session([{ kind: "organization", value: ORG, aliases: ["CEN", "Ejemplo Norte"] }]);
    expect(s.mask("CEN, es decir, Ejemplo Norte, o sea Construcciones Ejemplo Norte, o CEN")).toBe(
      "{{ORG_1}}, es decir, {{ORG_2}}, o sea {{ORG_3}}, o {{ORG_1}}",
    );
  });

  it("compara NIF, teléfonos y correos sin separadores ni mayúsculas", () => {
    const s = session([
      { kind: "tax_id", value: "X9999999Z" }, // Control incorrecto: solo lo encuentra la lista.
      { kind: "phone", value: "+34 512 345 678" }, // Fuera del plan: solo lo encuentra la lista.
      { kind: "email", value: "Ana@Ejemplo.es" },
    ]);
    expect(s.mask("NIE x-9999999-z, tel. 512 345 678 o +34512345678")).toBe(
      "NIE {{TAX_ID_1}}, tel. {{PHONE_1}} o {{PHONE_2}}",
    );
    expect(s.mask("ana@ejemplo.es o ana arroba ejemplo punto es")).toBe("{{EMAIL_1}} o {{EMAIL_2}}");
  });

  it("un NIF conocido y el mismo CIF detectado se tapan; cada forma escrita, con su marcador", () => {
    const s = session([{ kind: "tax_id", value: "B12345674" }]);
    expect(s.mask("CIF b-12.345.674 y B12345674 y B12345674")).toBe("CIF {{TAX_ID_1}} y {{TAX_ID_2}} y {{TAX_ID_2}}");
  });

  describe("comillas y paréntesis entre las palabras", () => {
    const WRITTEN = [
      "Talleres Ficticio Ejemplo",
      'Talleres "Ficticio" Ejemplo',
      "Talleres “Ficticio” Ejemplo",
      "Talleres «Ficticio» Ejemplo",
      "Talleres ‹Ficticio› Ejemplo",
      "TALLERES (FICTICIO) EJEMPLO",
      "Talleres [Ficticio] Ejemplo",
    ];

    it.each(WRITTEN)("el valor conocido «%s» tapa todas las formas escritas", (value) => {
      for (const text of WRITTEN) {
        expect(session([{ kind: "organization", value }]).mask(`Factura de ${text} pendiente`)).toBe(
          "Factura de {{ORG_1}} pendiente",
        );
      }
    });

    it("las comillas que abren dentro del valor se cierran con él y se restauran tal cual", () => {
      const known: KnownEntity[] = [{ kind: "organization", value: "Ficticia La Prueba" }];
      for (const [text, surface] of [
        ["Pedido de Ficticia «La Prueba», S.L. ya", "Ficticia «La Prueba», S.L."],
        ['Pedido de "Ficticia La" Prueba ya', '"Ficticia La" Prueba'],
        ["Pedido de Ficticia La Prueba (S.L.) ya", "Ficticia La Prueba (S.L.)"],
        ["Pedido de Ficticia (La Prueba) ya", "Ficticia (La Prueba)"],
      ] as const) {
        // Una sesión por forma, para que cada una sea `{{ORG_1}}`.
        const s = session(known);
        expect(s.mask(text)).toBe("Pedido de {{ORG_1}} ya");
        expect(s.unmask("{{ORG_1}}").text).toBe(surface);
      }
    });

    it("las comillas de fuera se quedan fuera", () => {
      const s = session([{ kind: "organization", value: "Talleres Ficticio Ejemplo" }]);
      expect(s.mask("«Talleres Ficticio Ejemplo» y (Talleres Ficticio Ejemplo)")).toBe("«{{ORG_1}}» y ({{ORG_1}})");
    });

    it("no junta palabras que no son el valor", () => {
      const s = session([{ kind: "organization", value: "Talleres Ficticio Ejemplo" }]);
      expect(s.mask("Talleres (Ficticios) Ejemplo")).toBe("Talleres (Ficticios) Ejemplo");
    });
  });

  it("el correo gana a la empresa conocida que va en su dominio", () => {
    const s = session([{ kind: "organization", value: "Inventada" }]);
    expect(s.mask("Escribe a info@inventada.es o a Inventada")).toBe("Escribe a {{EMAIL_1}} o a {{ORG_1}}");
  });
});

describe("reglas en la sesión", () => {
  const gen = createGenerators(createRandom(11));

  it("cada tipo de dato lleva su marcador", () => {
    const { valid: dni } = gen.dni();
    const { valid: nuss } = gen.nuss();
    const { valid: iban } = gen.ibanEs();
    const { valid: ccc } = gen.ccc();
    const s = session();
    expect(
      s.mask(`DNI ${dni}; NUSS ${nuss}; IBAN ${iban}; CCC ${ccc}; ana@ejemplo.es; 612345678`),
    ).toBe(
      "DNI {{TAX_ID_1}}; NUSS {{SOCIAL_SECURITY_1}}; IBAN {{IBAN_1}}; CCC {{BANK_ACCOUNT_1}}; {{EMAIL_1}}; {{PHONE_1}}",
    );
  });

  it("la misma forma lleva el mismo marcador en llamadas distintas; otro formato, otro marcador", () => {
    const s = session();
    expect(s.mask("tel. 612345678")).toBe("tel. {{PHONE_1}}");
    expect(s.mask("o 612345678, o +34 612 34 56 78, o 699999999")).toBe("o {{PHONE_1}}, o {{PHONE_2}}, o {{PHONE_3}}");
  });

  it("deja igual el texto sin datos", () => {
    expect(session().mask("Adjunto el modelo 303 del trimestre.")).toBe(
      "Adjunto el modelo 303 del trimestre.",
    );
  });
});

describe("restauración exacta", () => {
  it("cada forma escrita lleva su marcador y la misma forma repetida reutiliza el suyo", () => {
    const s = session([{ kind: "organization", value: "Talleres Inventados S.L.", aliases: ["TISL"] }]);
    const text = "Talleres Inventados S.L., TALLERES INVENTADOS, TISL y otra vez Talleres Inventados S.L.";
    const masked = s.mask(text);
    expect(masked).toBe("{{ORG_1}}, {{ORG_2}}, {{ORG_3}} y otra vez {{ORG_1}}");
    expect(s.unmask(masked)).toEqual({ text, unresolved: [] });
  });

  it("devuelve el texto tal cual con los apellidos solos y el orden «Nombre Apellidos»", () => {
    const s = session([{ kind: "person", value: PERSON }]);
    const text = "Lucía Pruebas Ejemplo firma; PRUEBAS EJEMPLO, LUCÍA consta; Sr. Pruebas Ejemplo responde.";
    expect(s.unmask(s.mask(text))).toEqual({ text, unresolved: [] });
  });

  it("un identificador con otro formato es otra forma: vuelve como se escribió", () => {
    const s = session();
    const text = "tel. 612345678 o +34 612 34 56 78";
    expect(s.unmask(s.mask(text)).text).toBe(text);
  });
});

describe("alias que solo cuentan con mayúscula", () => {
  it("tapan la palabra escrita con mayúscula inicial, nunca la palabra corriente en minúscula", () => {
    const s = session([
      { kind: "person", value: "Rosalía Inventada", capitalizedAliases: ["Rosalía", "Inventada"] },
      { kind: "organization", value: "Banco Ficticio Atención", capitalizedAliases: ["Banco", "Atención"] },
    ]);
    const text = "Hola Rosalía, Sra. INVENTADA: lo del Banco y la atención al cliente del banco.";
    const masked = s.mask(text);
    expect(masked).not.toMatch(/Rosalía|INVENTADA|Banco/);
    expect(masked).toContain("la atención al cliente del banco.");
    expect(s.unmask(masked).text).toBe(text);
  });

  it("el nombre entero sigue sin distinguir mayúsculas", () => {
    const s = session([{ kind: "person", value: "Rosalía Inventada", capitalizedAliases: ["Rosalía"] }]);
    expect(s.mask("de rosalía inventada")).toBe("de {{PERSON_1}}");
  });

  it("con `capitalizedOnly`, el propio valor también cuenta solo con mayúscula", () => {
    const s = session([{ kind: "person", value: "Rocío", capitalizedOnly: true }]);
    const text = "Hola Rocío: el rocío de la mañana mojó los papeles.";
    const masked = s.mask(text);
    expect(masked).toBe("Hola {{PERSON_1}}: el rocío de la mañana mojó los papeles.");
    expect(s.unmask(masked).text).toBe(text);
  });
});

describe("valores que también se buscan tal como se escriben", () => {
  // Una raya, un «;» o muchos espacios cortaban la búsqueda por palabras; desde P13, los del propio valor ya no.
  const VALUES = [
    "Calle Inventada 3, 2º–B",
    "Calle Mayor Ficticia 5 – 28999 Villaficticia",
    "Rosalía; Inventada",
    "Rosalía\u200BInventada",
    "Rosa\u00ADlía Inventada",
    "Rosalía        Inventada",
  ];

  it("sin `literal` también se encuentran, por palabras (P13); con `literal`, igual, y vuelven exactos", () => {
    for (const value of VALUES) {
      const text = `Dato: ${value}. Otra vez: ${value}.`;
      expect(session([{ kind: "address", value }]).mask(text), value).toBe("Dato: {{ADDRESS_1}}. Otra vez: {{ADDRESS_1}}.");
      const s = session([{ kind: "address", value, literal: true }]);
      const masked = s.mask(text);
      expect(masked, value).toBe("Dato: {{ADDRESS_1}}. Otra vez: {{ADDRESS_1}}.");
      expect(s.unmask(masked).text).toBe(text);
    }
  });

  it("no se buscan dentro de otra palabra", () => {
    const s = session([
      { kind: "person", value: "Ana", capitalizedOnly: true, literal: true },
      { kind: "person", value: "Rosalía–Inventada", literal: true },
    ]);
    expect(s.mask("Ana, Anabel, MariAna; Rosalía–Inventada, XRosalía–Inventada, Rosalía–Inventadas.")).toBe(
      "{{PERSON_1}}, Anabel, MariAna; {{PERSON_2}}, XRosalía–Inventada, Rosalía–Inventadas.",
    );
  });

  it("una tilde separada de la letra (NFD) en el borde va con su letra y se tapa con ella", () => {
    // El valor acaba en «Jose» sin la tilde, como lo corta el detector; el texto lleva «José».
    for (const value of ["Rosalía; Jose", "María–Jose", "Jose"]) {
      const text = `Dato: ${value}́. Otra vez: ${value}́.`;
      const s = session([{ kind: "person", value, capitalizedOnly: true, literal: true }]);
      const masked = s.mask(text);
      expect(masked, value).toBe("Dato: {{PERSON_1}}. Otra vez: {{PERSON_1}}.");
      expect(s.unmask(masked).text).toBe(text);
    }
    // Una tilde suelta delante de la primera letra no impide encontrarlo.
    const s = session([{ kind: "person", value: "Rosalía; Jose", literal: true }]);
    expect(s.mask("(́Rosalía; Jose)")).toBe("(́{{PERSON_1}})");
  });

  it("la misma forma escrita en otra codificación (NFC o NFD) también se tapa, cada una con su marcador", () => {
    const nfc = "Rosalía; Quimera José".normalize("NFC");
    const nfd = nfc.normalize("NFD");
    for (const [value, other] of [
      [nfc, nfd],
      [nfd, nfc],
    ] as const) {
      const s = session([{ kind: "person", value, literal: true }]);
      const text = `Escribe ${value} y firma ${other}.`;
      const masked = s.mask(text);
      expect(masked, value === nfc ? "NFC" : "NFD").toBe("Escribe {{PERSON_1}} y firma {{PERSON_2}}.");
      expect(s.unmask(masked).text).toBe(text);
    }
    // La forma sin la tilde, como la corta el detector en un texto NFD, también donde va compuesta.
    const s = session([{ kind: "person", value: "Rosalía; Jose", literal: true }]);
    const text = `Firma ${"Rosalía; José".normalize("NFC")} hoy.`;
    const masked = s.mask(text);
    expect(masked).toBe("Firma {{PERSON_1}} hoy.");
    expect(s.unmask(masked).text).toBe(text);
  });

  it("con la tilde separada, sigue sin buscarse dentro de otra palabra", () => {
    const s = session([
      { kind: "person", value: "Jose", capitalizedOnly: true, literal: true },
      { kind: "person", value: "Rosalía; Jose", literal: true },
    ]);
    const text = "Josefa, Joséfa, XJose, MaríJose; Rosalía; Josefa, Rosalía; Joséfa.";
    expect(s.mask(text)).toBe(text);
  });

  it("la última pasada también los encuentra con la tilde separada", () => {
    const value = "Rosalía; Jose";
    const p = createPseudonymizer({ knownEntities: [] });
    const s = p.createSession({ extraEntities: [{ kind: "person", value, literal: true }] });
    const e = thrown(() => s.assertClean(`Vive con ${value}́.`));
    expect((e as PseudonymizationError).code).toBe("identifiers_remaining");
    expect(() => s.assertClean(s.mask(`Vive con ${value}́.`))).not.toThrow();
  });

  it("la última pasada también los busca tal como se escriben", () => {
    const value = "Calle Inventada 3, 2º–B";
    const p = createPseudonymizer({ knownEntities: [] });
    const s = p.createSession({ extraEntities: [{ kind: "address", value, literal: true }] });
    const e = thrown(() => s.assertClean(`Vive en ${value}.`));
    expect(e).toBeInstanceOf(PseudonymizationError);
    expect((e as PseudonymizationError).code).toBe("identifiers_remaining");
    expect(String((e as Error).message)).not.toContain("Inventada");
    expect(() => s.assertClean(s.mask(`Vive en ${value}.`))).not.toThrow();
  });

  it("un `literal` que no es booleano es una opción inválida", () => {
    const e = thrown(() =>
      createPseudonymizer({ knownEntities: [{ kind: "person", value: "Rosalía", literal: "sí" } as unknown as KnownEntity] }),
    );
    expect((e as PseudonymizationError).code).toBe("invalid_options");
  });
});

describe("direcciones postales", () => {
  it("una dirección conocida lleva {{ADDRESS_n}} y vuelve tal como estaba escrita", () => {
    const s = session([{ kind: "address", value: "Calle Inventada 12, 3º B" }]);
    const text = "Vive en Calle Inventada 12, 3º B y antes en calle inventada 12 3º B.";
    const masked = s.mask(text);
    expect(masked).toBe("Vive en {{ADDRESS_1}} y antes en {{ADDRESS_2}}.");
    expect(s.unmask(masked).text).toBe(text);
    expect(s.unmask("En {{ address_1 }}.").text).toBe("En Calle Inventada 12, 3º B.");
  });

  it("la última pasada también la encuentra", () => {
    const p = createPseudonymizer({ knownEntities: [{ kind: "address", value: "Calle Inventada 12, 3º B" }] });
    expect(thrown(() => p.assertClean("Vive en Calle Inventada 12, 3º B."))).toMatchObject({ kinds: ["address"] });
  });
});

describe("marcadores y restauración", () => {
  it("restaura los valores en la respuesta", () => {
    const s = session([{ kind: "organization", value: ORG }]);
    const text = "Construcciones Ejemplo Norte S.L. pide el IBAN; su correo es obra@ejemplo.es.";
    const masked = s.mask(text);
    expect(masked).toBe("{{ORG_1}} pide el IBAN; su correo es {{EMAIL_1}}.");
    expect(s.unmask(masked)).toEqual({ text, unresolved: [] });
  });

  it("tolera que el modelo cambie mayúsculas y espacios del marcador", () => {
    const s = session([{ kind: "organization", value: "Talleres Inventados" }]);
    s.mask("Talleres Inventados");
    expect(s.unmask("{{ org_1 }}, {{Org_1}}, {{ORG _ 1}}").text).toBe(
      "Talleres Inventados, Talleres Inventados, Talleres Inventados",
    );
  });

  it("cada forma vuelve tal como se escribió", () => {
    const s = session([{ kind: "organization", value: "Talleres Inventados" }]);
    s.mask("TALLERES INVENTADOS, S.L.");
    s.mask("talleres inventados");
    expect(s.unmask("{{ORG_1}} / {{ORG_2}}").text).toBe("TALLERES INVENTADOS, S.L. / talleres inventados");
  });

  it("deja los marcadores desconocidos y los lista; los que no son de este formato, ni eso", () => {
    const s = session();
    s.mask("tel. 612345678");
    expect(s.unmask("{{PHONE_1}} {{PERSON_9}} {{ person_9 }} {{nombre}} {{CLIENTE_1}}")).toEqual({
      text: "612345678 {{PERSON_9}} {{ person_9 }} {{nombre}} {{CLIENTE_1}}",
      unresolved: ["{{PERSON_9}}", "{{ person_9 }}"],
    });
  });

  it("reserva los marcadores que ya venían en el texto y no los restaura", () => {
    const s = session([{ kind: "organization", value: "Talleres Inventados" }]);
    expect(s.mask("Plantilla {{ORG_1}} para Talleres Inventados")).toBe(
      "Plantilla {{ORG_1}} para {{ORG_2}}",
    );
    expect(s.unmask("{{ORG_1}} y {{ORG_2}}")).toEqual({
      text: "{{ORG_1}} y Talleres Inventados",
      unresolved: ["{{ORG_1}}"],
    });
  });

  it("un marcador que ya venía en el texto, y no es de la sesión, se revisa como cualquier texto", () => {
    const s = session([{ kind: "other", value: "ORG" }]);
    const masked = s.mask("{{ORG_1}} y ORG");
    expect(masked).toBe("{{{{OTHER_1}}_1}} y {{OTHER_1}}");
    expect(s.unmask(masked).text).toBe("{{ORG_1}} y ORG");
  });

  it("un texto con forma de marcador que la sesión no dio se revisa como cualquier otro", () => {
    const p = createPseudonymizer({ knownEntities: [] });
    // Teléfono y DNI inventados escondidos en algo con forma de marcador.
    for (const text of ["Llama al {{PHONE_600123456}}, gracias.", "DNI {{TAX_ID_12345678}}Z, gracias."]) {
      const s = p.createSession();
      expect((thrown(() => s.assertClean(text)) as PseudonymizationError).code, text).toBe("identifiers_remaining");
      const masked = s.mask(text);
      expect(masked, text).not.toMatch(/600123456|12345678/);
      expect(s.unmask(masked).text).toBe(text);
      expect(() => s.assertClean(masked)).not.toThrow();
    }
  });

  it("falla si el texto trae un marcador que la sesión ya generó", () => {
    const s = session([{ kind: "organization", value: "Talleres Inventados" }]);
    s.mask("Talleres Inventados");
    const e = thrown(() => s.mask("Respuesta: {{ org_1 }}"));
    expect(e).toBeInstanceOf(PseudonymizationError);
    expect((e as PseudonymizationError).code).toBe("placeholder_collision");
  });
});

describe("objetos de petición y respuesta", () => {
  it("maskDeep transforma cada cadena sin tocar la entrada", () => {
    const s = session([{ kind: "organization", value: "Talleres Inventados" }]);
    const input = Object.freeze({
      model: "modelo-x",
      max_tokens: 100,
      stream: false,
      system: null,
      messages: Object.freeze([
        Object.freeze({ role: "user", content: Object.freeze([{ type: "text", text: "Talleres Inventados, tel. 612345678" }]) }),
      ]),
    });
    const copy = JSON.parse(JSON.stringify(input)) as unknown;
    const out = s.maskDeep(input);
    expect(input).toEqual(copy);
    expect(out).toEqual({
      model: "modelo-x",
      max_tokens: 100,
      stream: false,
      system: null,
      messages: [{ role: "user", content: [{ type: "text", text: "{{ORG_1}}, tel. {{PHONE_1}}" }] }],
    });
    expect(out).not.toBe(input);
  });

  it("unmaskDeep restaura y junta los marcadores sin resolver", () => {
    const s = session([{ kind: "organization", value: "Talleres Inventados" }]);
    s.mask("Talleres Inventados");
    const response = { content: [{ text: "{{ORG_1}}" }, { text: "{{PERSON_3}}" }], usage: { tokens: 5 } };
    expect(s.unmaskDeep(response)).toEqual({
      value: { content: [{ text: "Talleres Inventados" }, { text: "{{PERSON_3}}" }], usage: { tokens: 5 } },
      unresolved: ["{{PERSON_3}}"],
    });
    expect(response.content[0]!.text).toBe("{{ORG_1}}");
  });

  it("maskDeep, unmaskDeep y la última pasada miran también las claves de los objetos", () => {
    const s = session([{ kind: "person", value: PERSON }]);
    const input = { "Lucía Pruebas Ejemplo": "firma", lista: [{ "DNI 12345678Z": true }] };
    const masked = s.maskDeep(input);
    expect(JSON.stringify(masked)).not.toMatch(/Lucía|Pruebas|12345678Z/);
    expect(masked).toEqual({ "{{PERSON_1}}": "firma", lista: [{ "DNI {{TAX_ID_1}}": true }] });
    expect(s.unmaskDeep(masked).value).toEqual(input);
    const e = thrown(() => s.assertClean(input));
    expect((e as PseudonymizationError).code).toBe("identifiers_remaining");
    expect(() => s.assertClean(masked)).not.toThrow();
  });

  it("las claves con forma de campo no se renombran aunque coincidan con un cliente; con un nombre o un identificador, sí se tapan", () => {
    const s = session([
      { kind: "organization", value: "Content S.L.", aliases: ["Messages"] },
      { kind: "person", value: PERSON },
    ]);
    // El ejemplo del README, con un cliente «Content S.L.» y un alias «Messages».
    const request = { model: "modelo-x", messages: [{ role: "user", content: "Escribe Content S.L. y Messages." }] };
    const masked = s.maskDeep(request);
    expect(masked).toEqual({ model: "modelo-x", messages: [{ role: "user", content: "Escribe {{ORG_1}} y {{ORG_2}}." }] });
    expect(() => s.assertClean(masked)).not.toThrow();
    expect(s.unmaskDeep(masked).value).toEqual(request);
    // Una clave con un nombre, o con un identificador aunque tenga forma de campo (un CIF inventado en minúscula), no sale.
    const data = { "Lucía Pruebas Ejemplo": 1, b00000000: 2, content: 3 };
    const maskedData = s.maskDeep(data);
    expect(Object.keys(maskedData)).toEqual(["{{PERSON_1}}", "{{TAX_ID_1}}", "content"]);
    expect((thrown(() => s.assertClean({ b00000000: 1 })) as PseudonymizationError).code).toBe("identifiers_remaining");
  });

  it("dos claves que quedarían iguales al restaurar no se juntan en una: falla", () => {
    const s = session([{ kind: "organization", value: "Talleres Inventados" }]);
    s.mask("Talleres Inventados");
    const e = thrown(() => s.unmaskDeep({ "{{ORG_1}}": 1, "Talleres Inventados": 2 }));
    expect((e as PseudonymizationError).code).toBe("unsupported_value");
  });

  it("rechaza ciclos y objetos que no sabe recorrer", () => {
    const s = session();
    const cyclic: Record<string, unknown> = { a: "x" };
    cyclic.self = cyclic;
    for (const value of [cyclic, { m: new Map([["k", "612345678"]]) }]) {
      const e = thrown(() => s.maskDeep(value));
      expect(e).toBeInstanceOf(PseudonymizationError);
      expect((e as PseudonymizationError).code).toBe("unsupported_value");
    }
  });
});

describe("última pasada", () => {
  const known: KnownEntity[] = [
    { kind: "organization", value: "Talleres Inventados" },
    { kind: "other", value: "ORG" },
  ];

  it("pasa con el texto ya seudonimizado, aunque un valor conocido se parezca a un marcador", () => {
    const p = createPseudonymizer({ knownEntities: known });
    const s = p.createSession();
    const masked = s.maskDeep({ a: "ORG y Talleres Inventados, DNI 12345678Z", b: ["ana@ejemplo.es"] });
    expect(() => p.assertClean(masked)).not.toThrow();
  });

  it("falla con lo que quede, sin poner los valores en el mensaje", () => {
    const p = createPseudonymizer({ knownEntities: known });
    const e = thrown(() =>
      p.assertClean({ messages: ["Talleres Inventados", "DNI 12345678Z y 12.345.678-z", 3] }),
    ) as PseudonymizationError;
    expect(e).toBeInstanceOf(PseudonymizationError);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBe("identifiers_remaining");
    expect(e.count).toBe(3);
    expect([...e.kinds].sort()).toEqual(["dni", "organization"]);
    for (const leaked of ["Talleres", "12345678", "345.678"]) {
      expect(e.message).not.toContain(leaked);
      expect(String(e.stack)).not.toContain(leaked);
    }
  });

  it("encuentra el valor conocido aunque lleve comillas o paréntesis entre las palabras", () => {
    const p = createPseudonymizer({ knownEntities: [{ kind: "organization", value: 'Talleres "Ficticio" Ejemplo' }] });
    for (const text of ["Talleres «Ficticio» Ejemplo", "TALLERES (FICTICIO) EJEMPLO", "Talleres “Ficticio” Ejemplo"]) {
      const e = thrown(() => p.assertClean([text])) as PseudonymizationError;
      expect(e.code).toBe("identifiers_remaining");
      expect(e.kinds).toEqual(["organization"]);
    }
  });

  it("un error inesperado sale como PseudonymizationError y sin el contenido", () => {
    const p = createPseudonymizer({ knownEntities: known });
    const s = p.createSession();
    const hostile = {
      get text(): string {
        throw new Error("secreto 12345678Z");
      },
    };
    for (const run of [() => s.maskDeep(hostile), () => p.assertClean(hostile)]) {
      const e = thrown(run) as PseudonymizationError;
      expect(e).toBeInstanceOf(PseudonymizationError);
      expect(e.code).toBe("internal_error");
      expect(e.message).not.toContain("12345678Z");
    }
    const e = thrown(() => s.mask(42 as unknown as string));
    expect(e).toBeInstanceOf(PseudonymizationError);
  });

  it("rechaza opciones mal formadas sin repetir los valores", () => {
    const e = thrown(() =>
      createPseudonymizer({
        knownEntities: [{ kind: "client" as "organization", value: "Talleres Inventados" }],
      }),
    ) as PseudonymizationError;
    expect(e).toBeInstanceOf(PseudonymizationError);
    expect(e.code).toBe("invalid_options");
    expect(e.message).not.toContain("Talleres");
  });
});

describe("valores de una sola sesión", () => {
  const BASE: KnownEntity[] = [{ kind: "person", value: PERSON }];
  const EXTRA: KnownEntity[] = [{ kind: "person", value: "Óscar Inventado" }];

  it("se tapan en esa sesión, sin mezclarse con los de la base ni pasar a otras sesiones", () => {
    const p = createPseudonymizer({ knownEntities: BASE });
    const s = p.createSession({ extraEntities: EXTRA });
    expect(s.mask("Lucía Pruebas Ejemplo y Óscar Inventado")).toBe("{{PERSON_1}} y {{PERSON_2}}");
    expect(s.unmask("{{PERSON_2}} y {{PERSON_1}}").text).toBe("Óscar Inventado y Lucía Pruebas Ejemplo");
    expect(p.createSession().mask("Óscar Inventado")).toBe("Óscar Inventado");
  });

  it("con el mismo valor en la base y en la sesión, manda el de la base", () => {
    const s = createPseudonymizer({ knownEntities: BASE }).createSession({
      extraEntities: [{ kind: "organization", value: "Lucía Pruebas Ejemplo" }],
    });
    expect(s.mask("Lucía Pruebas Ejemplo")).toBe("{{PERSON_1}}");
  });

  it("la última pasada de la sesión los ve; la del seudonimizador, no", () => {
    const p = createPseudonymizer({ knownEntities: BASE });
    const s = p.createSession({ extraEntities: EXTRA });
    const e = thrown(() => s.assertClean({ text: "Firma: Óscar Inventado" })) as PseudonymizationError;
    expect(e).toBeInstanceOf(PseudonymizationError);
    expect(e.code).toBe("identifiers_remaining");
    expect(() => s.assertClean(s.mask("Firma: Óscar Inventado"))).not.toThrow();
    expect(() => p.assertClean("Firma: Óscar Inventado")).not.toThrow();
  });

  it("los valores mal formados se rechazan sin nombrarlos", () => {
    const p = createPseudonymizer({ knownEntities: BASE });
    const e = thrown(() =>
      p.createSession({ extraEntities: [{ kind: "nadie", value: "Óscar Inventado" } as unknown as KnownEntity] }),
    ) as PseudonymizationError;
    expect(e).toBeInstanceOf(PseudonymizationError);
    expect(e.code).toBe("invalid_options");
    expect(e.message).not.toContain("Óscar");
  });
});

describe("P13: cualquier separador del propio valor entre sus palabras", () => {
  // Razones sociales ficticias, tal como pueden venir del registro, y la misma sin la forma jurídica.
  const ORGS: readonly (readonly [value: string, withoutForm: string])[] = [
    ["Talleres Ribera | Norte S.L.", "Talleres Ribera | Norte"],
    ["Hermanos Ruiz & Asociados S.L.", "Hermanos Ruiz & Asociados"],
    ["Pérez (Asesores) S.L.", "Pérez (Asesores)"],
    ["O'Neill Consulting S.L.", "O'Neill Consulting"],
    ["O´Neill Consulting S.L.", "O´Neill Consulting"],
    ["D'Angelo S.L.", "D'Angelo"],
    ["Taller A+B S.L.", "Taller A+B"],
    ["Gestoría Sur/Norte S.L.", "Gestoría Sur/Norte"],
    ["Construcciones Ribera, S.A.", "Construcciones Ribera"],
    ["Ficticia Hnos. Gil-Prado S.L.", "Ficticia Hnos. Gil-Prado"],
    ["Construcciones García – López S.L.", "Construcciones García – López"],
    ["Reformas Sur: Obras y Más S.L.", "Reformas Sur: Obras y Más"],
    ["Asesores Ribera; Norte S.L.", "Asesores Ribera; Norte"],
    ["Ficticia #2 Norte S.L.", "Ficticia #2 Norte"],
  ];

  it.each(ORGS)("«%s» se tapa escrito igual, sin la forma jurídica y en mayúsculas, y vuelve exacto", (value, withoutForm) => {
    for (const written of [value, withoutForm, value.toUpperCase()]) {
      // Una sesión por forma: cada forma escrita lleva su propio marcador.
      const s = session([{ kind: "organization", value }]);
      const text = `Empresa: ${written}\nOtra línea.`;
      const masked = s.mask(text);
      expect(masked, written).toBe("Empresa: {{ORG_1}}\nOtra línea.");
      expect(s.unmask(masked).text).toBe(text);
    }
  });

  it("ningún separador escrito en el registro deja el valor sin tapar", () => {
    const SEPARATORS = [
      ..."!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~",
      ..."¡¿´‘’‚„–—‐‑−…•·§°€®™→",
      "  |  ",
      " -- | -- ",
      "        ",
      "\t",
    ];
    for (const separator of SEPARATORS) {
      const value = `Talleres Ribera${separator}Norte S.L.`;
      const s = session([{ kind: "organization", value }]);
      const text = `Empresa: ${value}\nOtra línea.`;
      const masked = s.mask(text);
      expect(masked, JSON.stringify(separator)).toBe("Empresa: {{ORG_1}}\nOtra línea.");
      expect(s.unmask(masked).text).toBe(text);
    }
  });

  it("también las personas, con sus formas en parte", () => {
    const s = () => session([{ kind: "person", value: "Ana O´Neill Ruiz" }]);
    for (const [text, expected] of [
      ["Firma Ana O´Neill Ruiz.", "Firma {{PERSON_1}}."],
      ["Hola, Ana O´Neill:", "Hola, {{PERSON_1}}:"],
      ["Firma ANA O´NEILL RUIZ.", "Firma {{PERSON_1}}."],
    ] as const) {
      const one = s();
      const masked = one.mask(text);
      expect(masked, text).toBe(expected);
      expect(one.unmask(masked).text).toBe(text);
    }
    const reversed = session([{ kind: "person", value: "PÉREZ–GÓMEZ FICTICIA, ROSALÍA" }]);
    const masked = reversed.mask("Firma Rosalía Pérez–Gómez Ficticia; el Sr. Pérez–Gómez Ficticia paga.");
    expect(masked).toBe("Firma {{PERSON_1}}; el Sr. {{PERSON_2}} paga.");
    expect(reversed.unmask(masked).text).toBe("Firma Rosalía Pérez–Gómez Ficticia; el Sr. Pérez–Gómez Ficticia paga.");
  });

  it("una empresa de nombre corto se tapa escrita como en el registro, con su forma jurídica", () => {
    for (const value of ["J&J S.L.", "MB S.L."]) {
      const s = session([{ kind: "organization", value }]);
      const text = `Empresa: ${value}\nOtra línea.`;
      const masked = s.mask(text);
      expect(masked, value).not.toContain(value.slice(0, 2));
      expect(s.unmask(masked).text).toBe(text);
    }
    // Sin la forma jurídica, demasiado corto: «MB» sola no se busca.
    expect(session([{ kind: "organization", value: "MB S.L." }]).mask("Envío MB por correo.")).toBe("Envío MB por correo.");
  });

  it("un valor con un carácter que no se puede buscar es una opción inválida, sin el valor en el mensaje", () => {
    const e = thrown(() => createPseudonymizer({ knownEntities: [{ kind: "organization", value: "Talleres Ribera\u0000Norte S.L." }] }));
    expect(e).toBeInstanceOf(PseudonymizationError);
    expect((e as PseudonymizationError).code).toBe("invalid_options");
    expect((e as Error).message).not.toContain("Ribera");
  });
});

describe("rendimiento", () => {
  it("una sesión con sus propios valores no paga el tamaño de la base: 50 sesiones con 3.000 de base", () => {
    const knownEntities: KnownEntity[] = [];
    for (let i = 0; i < 1000; i++) {
      knownEntities.push({ kind: "organization", value: `Empresa Inventada ${i} S.L.` });
      knownEntities.push({ kind: "person", value: `APELLIDO${i} FICTICIO, NOMBRE${i}` });
      knownEntities.push({ kind: "email", value: `persona${i}@inventada.es` });
    }
    const extraEntities: KnownEntity[] = Array.from({ length: 200 }, (_, i) => ({
      kind: "person",
      value: `Remitente${i} Supuesto`,
    }));
    const p = createPseudonymizer({ knownEntities });
    const started = performance.now();
    for (let i = 0; i < 50; i++) {
      const s = p.createSession({ extraEntities });
      const masked = s.mask(`Hola, Nombre${i} Apellido${i} Ficticio y Remitente${i} Supuesto: adjunto la factura.`);
      s.assertClean(masked);
      expect(masked).toBe("Hola, {{PERSON_1}} y {{PERSON_2}}: adjunto la factura.");
    }
    // Antes, cada petición reconstruía la base: unos 50 ms con 3.000 valores.
    expect(performance.now() - started).toBeLessThan(750);
  }, 30_000);

  it("las formas `literal` no se disparan con textos largos: 1.000 en 400.000 caracteres, en menos de 5 segundos", () => {
    // Como lo que encuentra un detector: cada forma lleva un «;» que corta la búsqueda por palabras.
    const extraEntities: KnownEntity[] = Array.from({ length: 1000 }, (_, i) => ({
      kind: "person",
      value: `Nombre${i}; Apellido${i} Supuesto`,
      literal: true,
    }));
    let text = "";
    for (let i = 0; text.length < 400_000; i++)
      text += `Escribe Nombre${i % 1000}; Apellido${i % 1000} Supuesto sobre la factura del trimestre, con la tilde de José.\n`;
    const s = createPseudonymizer({ knownEntities: [] }).createSession({ extraEntities });
    const started = performance.now();
    const masked = s.mask(text);
    s.assertClean(masked);
    const elapsed = performance.now() - started;
    expect(masked).not.toMatch(/Nombre\d|Apellido\d/);
    // Margen amplio: con los tests del detector en paralelo tarda hasta 2,5 s; solo, unos 0,5 s.
    // El test vigila que no crezca sin control, no mide el tiempo fino.
    expect(elapsed).toBeLessThan(5000);
  }, 30_000);

  it("400.000 caracteres con 3.000 valores conocidos en menos de 5 segundos", () => {
    const gen = createGenerators(createRandom(3000));
    const knownEntities: KnownEntity[] = [];
    for (let i = 0; i < 1000; i++) {
      knownEntities.push({ kind: "organization", value: `Empresa Inventada ${i} S.L.` });
      knownEntities.push({ kind: "person", value: `APELLIDO${i} FICTICIO, NOMBRE${i}` });
      knownEntities.push({ kind: "tax_id", value: gen.cif().valid });
    }
    const paragraph = (i: number) =>
      `Estimado Nombre${i % 1000} Apellido${i % 1000} Ficticio: le escribimos en nombre de ` +
      `Empresa Inventada ${i % 1000}, S.L. sobre la factura ${i} del trimestre, con CIF ` +
      `${knownEntities[(i % 1000) * 3 + 2]!.value} y teléfono 6${String(i).padStart(8, "0")}. ` +
      `Quedamos a la espera de su respuesta y de la documentación pendiente.\n`;
    let text = "";
    for (let i = 0; text.length < 400_000; i++) text += paragraph(i);

    const p = createPseudonymizer({ knownEntities });
    const s = p.createSession();
    const started = performance.now();
    const masked = s.mask(text);
    const elapsed = performance.now() - started;

    expect(masked).not.toContain("Empresa Inventada");
    expect(masked).not.toContain("Apellido1 ");
    // Margen amplio: con los tests del detector en paralelo tarda hasta 2,5 s; solo, unos 0,5 s.
    // El test vigila que no crezca sin control, no mide el tiempo fino.
    expect(elapsed).toBeLessThan(5000);
  }, 30_000);
});
