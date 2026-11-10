import { createPseudonymizer } from "@pseudoanon/pseudonymizer";
import { describe, expect, it } from "vitest";
import { entitiesFromClients, type ClientRecord } from "./known-entities.js";

// Todos los clientes son ficticios. El NIF y el CIF llevan un control válido.
const CLIENTS: ClientRecord[] = [
  { name: "Talleres Inventados S.L.", taxId: "B00000000", email: "admin@talleres-inventados.es", phone: "954 000 000", aliases: ["TISL"] },
  { name: "RUIZ INVENTADA, ANA", taxId: "00000000T", email: "", phone: "", aliases: [] },
  { name: "Leocadio Quimera Prado", taxId: "", email: "leocadio@correo-ficticio.es", phone: "", aliases: ["Leo Quimera"] },
];

describe("entitiesFromClients", () => {
  it("cada cliente da su nombre (con alias), su NIF, su correo y su teléfono", () => {
    const entities = entitiesFromClients(CLIENTS);
    expect(entities).toContainEqual({ kind: "organization", value: "Talleres Inventados S.L.", aliases: ["TISL"] });
    expect(entities).toContainEqual({ kind: "tax_id", value: "B00000000" });
    expect(entities).toContainEqual({ kind: "email", value: "admin@talleres-inventados.es" });
    expect(entities).toContainEqual({ kind: "phone", value: "954 000 000" });
    expect(entities).toContainEqual({ kind: "person", value: "RUIZ INVENTADA, ANA", capitalizedAliases: ["RUIZ", "INVENTADA", "ANA"] });
    expect(entities).toContainEqual({ kind: "tax_id", value: "00000000T" });
    expect(entities).toContainEqual({
      kind: "person",
      value: "Leocadio Quimera Prado",
      aliases: ["Leo Quimera", "Quimera Prado, Leocadio"],
      capitalizedAliases: ["Leocadio", "Quimera", "Prado"],
    });
  });

  it("los campos vacíos no dan valores", () => {
    const entities = entitiesFromClients([{ name: "  ", taxId: " ", email: "", phone: "", aliases: ["", " "] }]);
    expect(entities).toEqual([]);
  });

  it("una persona se reconoce por su DNI o NIE, o por «APELLIDOS, NOMBRE»; una empresa, por su forma jurídica o su CIF", () => {
    const kindOf = (client: ClientRecord) => entitiesFromClients([client]).find((e) => e.value === client.name)?.kind;
    expect(kindOf({ name: "Cerámicas Ficticias", taxId: "B00000000" })).toBe("organization");
    expect(kindOf({ name: "Cerámicas Ficticias SL" })).toBe("organization");
    expect(kindOf({ name: "Prudencio Ficticio", taxId: "X0000000T" })).toBe("person");
    expect(kindOf({ name: "FICTICIO PRUEBA, PRUDENCIO" })).toBe("person");
    expect(kindOf({ name: "Ficticias, S.L." })).toBe("organization");
  });

  it("el mismo array de clientes da la misma lista, para no volver a prepararla", () => {
    expect(entitiesFromClients(CLIENTS)).toBe(entitiesFromClients(CLIENTS));
    expect(entitiesFromClients([...CLIENTS])).not.toBe(entitiesFromClients(CLIENTS));
  });

  it("lo que da se tapa con el seudonimizador", () => {
    const session = createPseudonymizer({ knownEntities: entitiesFromClients(CLIENTS) }).createSession();
    const masked = session.mask("Ana Ruiz Inventada (00000000T) trabaja para TISL; Leo Quimera escribe a admin@talleres-inventados.es.");
    expect(masked).not.toMatch(/Ana Ruiz|00000000T|TISL|Leo Quimera|talleres-inventados/);
  });
});

describe("entitiesFromClients: una persona nombrada solo en parte", () => {
  const maskWith = (clients: ClientRecord[], text: string) =>
    createPseudonymizer({ knownEntities: entitiesFromClients(clients) }).createSession().mask(text);

  it("el nombre de pila, cada apellido y el nombre con el primer apellido, escritos con mayúscula", () => {
    const clients = [{ name: "Leocadio Quimera Prado" }];
    for (const text of [
      "El Sr. Quimera llegó tarde.",
      "Leocadio llamó ayer.",
      "Estimado Leocadio:",
      "Firmado: Leocadio Quimera.",
      "Ver la ficha de PRADO.",
      "QUIMERA PRADO, LEOCADIO",
    ]) {
      expect(maskWith(clients, text), text).not.toMatch(/leocadio|quimera|prado/i);
    }
  });

  it("también si el registro lo escribe como «APELLIDOS, NOMBRE»", () => {
    const clients = [{ name: "QUIMERA PRADO, LEOCADIO" }];
    for (const text of ["Leocadio llamó ayer.", "El Sr. Prado firmó.", "Leocadio Quimera Prado y QUIMERA PRADO, LEOCADIO"]) {
      expect(maskWith(clients, text), text).not.toMatch(/leocadio|quimera|prado/i);
    }
  });

  it("el orden «APELLIDOS, NOMBRE» de un nombre registrado en el orden normal es otra forma suya", () => {
    const entities = entitiesFromClients([{ name: "Leocadio Quimera Prado" }]);
    expect(entities[0]?.aliases).toContain("Quimera Prado, Leocadio");
  });

  it("las palabras sueltas solo con mayúscula, y nunca las partículas", () => {
    const clients = [{ name: "Rosalía de la Fuente Blanco" }];
    expect(maskWith(clients, "El coche blanco está en la fuente de la plaza.")).toBe("El coche blanco está en la fuente de la plaza.");
    expect(maskWith(clients, "Habló con la Sra. Blanco.")).not.toContain("Blanco");
  });

  it("una empresa no se parte en palabras sueltas", () => {
    const clients = [{ name: "Talleres Inventados S.L." }];
    expect(maskWith(clients, "Los Talleres del barrio.")).toBe("Los Talleres del barrio.");
  });
});

describe("entitiesFromClients: el tipo guardado manda", () => {
  it("una empresa guardada como tal no se parte en palabras aunque no lleve forma jurídica", () => {
    expect(entitiesFromClients([{ name: "MB Ficticia Solutions", kind: "organization" }])).toEqual([
      { kind: "organization", value: "MB Ficticia Solutions" },
    ]);
    expect(entitiesFromClients([{ name: "Talleres Ficticios SL", kind: "person" }])[0]?.kind).toBe("person");
  });
});

describe("entitiesFromClients: apellidos compuestos con guion (P10-9)", () => {
  it("cada parte del apellido es también una forma suelta, con mayúscula", () => {
    const [person] = entitiesFromClients([{ name: "PÉREZ-GÓMEZ FICTICIA, ROSALÍA" }]);
    expect(person?.capitalizedAliases).toEqual(expect.arrayContaining(["PÉREZ-GÓMEZ", "PÉREZ", "GÓMEZ", "FICTICIA", "ROSALÍA"]));
    const session = createPseudonymizer({ knownEntities: entitiesFromClients([{ name: "Rosalía Pérez-Gómez Ficticia" }]) }).createSession();
    expect(session.mask("Habló con la Sra. Gómez y con Pérez.")).not.toMatch(/Gómez|Pérez/);
  });
});
