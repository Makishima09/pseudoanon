import { describe, expect, it } from "vitest";
import { clientsFromCsv, parseCsv } from "./csv.js";

// Todos los clientes son ficticios.
describe("parseCsv", () => {
  it("lee comas, punto y coma o tabuladores, con comillas y saltos dentro", () => {
    expect(parseCsv('a,b\n"1,5","dice ""hola"""\n')).toEqual([["a", "b"], ["1,5", 'dice "hola"']]);
    expect(parseCsv("a;b\r\n1;2")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseCsv("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseCsv('a,b\n"línea\notra",2')).toEqual([["a", "b"], ["línea\notra", "2"]]);
  });

  it("quita el BOM de Excel y las líneas vacías", () => {
    expect(parseCsv("\uFEFFa,b\n\n1,2\n\n")).toEqual([["a", "b"], ["1", "2"]]);
  });
});

describe("clientsFromCsv", () => {
  it("reconoce las columnas en español, con o sin tildes ni mayúsculas", () => {
    const csv = [
      "Nombre;NIF/CIF;Correo electrónico;Teléfono;Alias",
      "Talleres Inventados S.L.;B00000000;admin@talleres-inventados.es;954 000 000;TISL | Talleres Inv",
      "RUIZ INVENTADA, ANA;00000000T;;;",
    ].join("\n");
    const { clients, skipped } = clientsFromCsv(csv);
    expect(skipped).toBe(0);
    expect(clients).toEqual([
      { name: "Talleres Inventados S.L.", taxId: "B00000000", email: "admin@talleres-inventados.es", phone: "954 000 000", aliases: ["TISL", "Talleres Inv"] },
      { name: "RUIZ INVENTADA, ANA", taxId: "00000000T", email: "", phone: "", aliases: [] },
    ]);
  });

  it("acepta otros nombres de columna habituales", () => {
    const { clients } = clientsFromCsv("razón social,dni,email,móvil\nCerámicas Ficticias,X0000000T,c@ficticias.es,600000000");
    expect(clients[0]).toEqual({ name: "Cerámicas Ficticias", taxId: "X0000000T", email: "c@ficticias.es", phone: "600000000", aliases: [] });
  });

  it("salta las filas sin nombre ni NIF y cuenta cuántas", () => {
    const { clients, skipped } = clientsFromCsv("nombre,nif,correo\n,,suelto@ficticio.es\nAna Ficticia,,\n,00000000T,");
    expect(clients.map((c) => c.name)).toEqual(["Ana Ficticia", ""]);
    expect(skipped).toBe(1);
  });

  it("sin columna de nombre, falla con un mensaje claro", () => {
    expect(() => clientsFromCsv("foo,bar\n1,2")).toThrow(/nombre/);
    expect(() => clientsFromCsv("")).toThrow(/vacío/);
  });

  it("no acepta más de 20.000 clientes", () => {
    const csv = ["nombre", ...Array.from({ length: 20_001 }, (_, i) => `Cliente Ficticio ${i}`)].join("\n");
    expect(() => clientsFromCsv(csv)).toThrow(/20\.000/);
  });
});

describe("clientsFromCsv: nombre y apellidos en columnas (P10-9)", () => {
  it("junta «Nombre» con «Apellidos», o con «Primer apellido» y «Segundo apellido»", () => {
    expect(clientsFromCsv("Nombre;Apellidos;NIF\nRosalía;Pérez Ficticia;00000000T").clients[0]).toMatchObject({ name: "Rosalía Pérez Ficticia", taxId: "00000000T" });
    expect(clientsFromCsv("nombre,primer apellido,segundo apellido\nLeocadio,Quimera,Prado").clients[0]?.name).toBe("Leocadio Quimera Prado");
    expect(clientsFromCsv("nombre,primer apellido,segundo apellido\nTalleres Ficticios S.L.,,").clients[0]?.name).toBe("Talleres Ficticios S.L.");
  });
});
