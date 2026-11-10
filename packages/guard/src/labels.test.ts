import { describe, expect, it } from "vitest";
import { findLabeledValues } from "./labels.js";

// Nóminas, contratos e informes ficticios.
const values = (text: string) => findLabeledValues(text).map((v) => [v.kind, v.value, v.label]);

describe("findLabeledValues: personas", () => {
  it("el nombre tras las etiquetas de una nómina, con o sin dos puntos, sin mayúsculas ni tildes en la etiqueta", () => {
    expect(values("Trabajador: Leocadio Quimera Prado")).toEqual([["person", "Leocadio Quimera Prado", "Trabajador:"]]);
    expect(values("TRABAJADOR/A:   Herminia Ficticia Simulada")).toEqual([["person", "Herminia Ficticia Simulada", "TRABAJADOR/A:"]]);
    expect(values("Empleado  Eustaquio Imaginario Postizo")).toEqual([["person", "Eustaquio Imaginario Postizo", "Empleado"]]);
    expect(values("Apellidos y nombre: QUIMERA PRADO, LEOCADIO")).toEqual([["person", "QUIMERA PRADO, LEOCADIO", "Apellidos y nombre:"]]);
    expect(values("nombre y apellidos: Rosalía de la Fuente Ficticia.")).toEqual([["person", "Rosalía de la Fuente Ficticia", "nombre y apellidos:"]]);
    expect(values("Paciente: Casimiro Supuesto Figurado")).toEqual([["person", "Casimiro Supuesto Figurado", "Paciente:"]]);
    expect(values("Titular: Filomena Postiza\nRepresentante: Anselmo Ficticio\nFirmado: Prudencia Inventada")).toEqual([
      ["person", "Filomena Postiza", "Titular:"],
      ["person", "Anselmo Ficticio", "Representante:"],
      ["person", "Prudencia Inventada", "Firmado:"],
    ]);
  });

  it("los tratamientos: D., Dña., D./Dª, Don, Doña, seguidos de palabras con mayúscula", () => {
    expect(values("De una parte, D. Leocadio Quimera Prado, mayor de edad")).toContainEqual(["person", "Leocadio Quimera Prado", "D."]);
    expect(values("y Dña. Herminia Ficticia, vecina")).toContainEqual(["person", "Herminia Ficticia", "Dña."]);
    expect(values("D./Dª Rosalía Inventada")).toContainEqual(["person", "Rosalía Inventada", "D./Dª"]);
    expect(values("Firma don Anselmo Postizo Figurado y doña Filomena Supuesta")).toEqual([
      ["person", "Anselmo Postizo Figurado", "don"],
      ["person", "Filomena Supuesta", "doña"],
    ]);
  });

  it("el nombre antes de «en adelante, EL TRABAJADOR»", () => {
    const text = "Y de otra, Eustaquio Imaginario Postizo, mayor de edad, con DNI 00000000T, en adelante, EL TRABAJADOR.";
    expect(values(text)).toContainEqual(["person", "Eustaquio Imaginario Postizo", "en adelante, EL TRABAJADOR"]);
  });

  it("el valor acaba en el final de la línea, en la siguiente etiqueta o en una columna (dos espacios)", () => {
    expect(values("Trabajador: Leocadio Quimera Prado   DNI: 12345678A   Categoría: Oficial")).toEqual([
      ["person", "Leocadio Quimera Prado", "Trabajador:"],
      ["tax_id", "12345678A", "DNI:"],
    ]);
  });

  it("sin dos puntos, una etiqueta en medio de una frase no cuenta; y sin valor con mayúscula, tampoco", () => {
    expect(values("Escribe el nombre de la empresa y la dirección de envío.")).toEqual([]);
    expect(values("Nombre: \nTrabajador: sin asignar")).toEqual([]);
  });
});

describe("findLabeledValues: direcciones, identificadores y empresas", () => {
  it("domicilio y dirección hasta el final de la línea", () => {
    expect(values("Domicilio: Calle Inventada 12, 3º B, 41001 Sevilla.\nDirección: Avda. Ficticia 4")).toEqual([
      ["address", "Calle Inventada 12, 3º B, 41001 Sevilla", "Domicilio:"],
      ["address", "Avda. Ficticia 4", "Dirección:"],
    ]);
    expect(values("Domicilio social: Polígono Imaginario, nave 7")).toEqual([["address", "Polígono Imaginario, nave 7", "Domicilio social:"]]);
  });

  it("afiliación a la Seguridad Social, NAF, NUSS e historia clínica como otro dato; DNI/NIF como identificador aunque no cuadre", () => {
    expect(values("Nº afiliación S.S.: 28/12345678/90")).toEqual([["other", "28/12345678/90", "Nº afiliación S.S.:"]]);
    expect(values("NAF: 281234567890\nNUSS 28 12345678 91")).toEqual([
      ["other", "281234567890", "NAF:"],
      ["other", "28 12345678 91", "NUSS"],
    ]);
    expect(values("Nº historia clínica: HC-2026-004512")).toEqual([["other", "HC-2026-004512", "Nº historia clínica:"]]);
    expect(values("DNI/NIF: 12345678A")).toEqual([["tax_id", "12345678A", "DNI/NIF:"]]);
  });

  it("empresa, razón social, cliente y proveedor, aunque no lleven forma jurídica", () => {
    expect(values("Empresa: Quimera Logística Ficticia\nRazón social: Talleres Supuestos\nCliente: MB Imaginaria\nProveedor: Figurados del Sur")).toEqual([
      ["organization", "Quimera Logística Ficticia", "Empresa:"],
      ["organization", "Talleres Supuestos", "Razón social:"],
      ["organization", "MB Imaginaria", "Cliente:"],
      ["organization", "Figurados del Sur", "Proveedor:"],
    ]);
  });
});

describe("findLabeledValues: identificadores con texto detrás (P10-2)", () => {
  it("se toma el primer tramo con forma de identificador, aunque la línea siga", () => {
    expect(values("NAF: 28/12345678/90 Grupo de cotización 7")).toEqual([["other", "28/12345678/90", "NAF:"]]);
    expect(values("Nº historia clínica: HC-2026-123456 Servicio de Cardiología")).toEqual([
      ["other", "HC-2026-123456", "Nº historia clínica:"],
    ]);
    expect(values("NUSS 28 12345678 91 (régimen general, desde el 1 de marzo de 2020)")).toEqual([["other", "28 12345678 91", "NUSS"]]);
    expect(values("DNI/NIF: 12345678A, expedido en Sevilla el 3 de mayo")).toEqual([["tax_id", "12345678A", "DNI/NIF:"]]);
  });
});

describe("findLabeledValues: valores en minúscula y en la línea siguiente (P10-6)", () => {
  it("domicilio, dirección y empresa aunque empiecen en minúscula", () => {
    expect(values("Domicilio: c/ Inventada 7, 3º A")).toEqual([["address", "c/ Inventada 7, 3º A", "Domicilio:"]]);
    expect(values("Dirección: avda. de la Ficción 12")).toEqual([["address", "avda. de la Ficción 12", "Dirección:"]]);
    expect(values("Empresa: talleres supuestos del sur")).toEqual([["organization", "talleres supuestos del sur", "Empresa:"]]);
  });

  it("tras una etiqueta sola al final de la línea, el valor de la línea siguiente", () => {
    expect(values("Trabajador:\nLEOCADIO QUIMERA")).toEqual([["person", "LEOCADIO QUIMERA", "Trabajador:"]]);
    expect(values("Domicilio:\n   Calle Inventada 4, bajo")).toEqual([["address", "Calle Inventada 4, bajo", "Domicilio:"]]);
    expect(values("NAF:\n28/12345678/90")).toEqual([["other", "28/12345678/90", "NAF:"]]);
  });

  it("si la línea siguiente es otra etiqueta, no se toma como valor", () => {
    expect(values("Nombre:\nTrabajador: Leocadio Ficticio")).toEqual([["person", "Leocadio Ficticio", "Trabajador:"]]);
  });
});

describe("findLabeledValues: tratamientos sin nombre detrás (P10-9)", () => {
  it("una «d.» en minúscula o un tratamiento seguido de un artículo no dan una persona de una o dos letras", () => {
    expect(values("Ver el apartado d. El plazo vence el lunes.")).toEqual([]);
    expect(values("Según la letra d. Al respecto, nada.")).toEqual([]);
    expect(values("Firma D. Al")).toEqual([]);
  });

  it("la «D.» en mayúscula con un nombre sigue funcionando", () => {
    expect(values("Comparece D. Leocadio Quimera Prado.")).toContainEqual(["person", "Leocadio Quimera Prado", "D."]);
    expect(values("y Dña. Ana Ficticia")).toContainEqual(["person", "Ana Ficticia", "Dña."]);
  });
});
