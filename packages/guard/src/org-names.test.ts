import { describe, expect, it } from "vitest";
import { findLegalFormCompanies, withoutLegalForm } from "./org-names.js";

// Todas las empresas son ficticias.
describe("findLegalFormCompanies", () => {
  it("toma las palabras con mayúscula delante de la forma jurídica", () => {
    expect(findLegalFormCompanies("Proveedor: DE PAZ FICTICIA SL, con NIF B00000000.")).toEqual(["DE PAZ FICTICIA SL"]);
    // También «Paz Ficticia, S.L.», por si la racha juntara dos nombres: tapar de más es el lado seguro.
    expect(findLegalFormCompanies("Emite Desguaces de Paz Ficticia, S.L. el recibo")).toEqual([
      "Desguaces de Paz Ficticia, S.L.",
      "Paz Ficticia, S.L.",
    ]);
    expect(findLegalFormCompanies("Talleres & Motores Inventados S.A.U.")).toContain("Talleres & Motores Inventados S.A.U.");
  });

  it("todas las formas jurídicas de la lista", () => {
    const forms = ["S.L.", "SL", "S.L.U.", "SLU", "S.A.", "SA", "S.A.U.", "S.Coop.", "C.B.", "S.C.", "SLL", "Ltd", "Ltd.", "Inc", "Inc.", "GmbH", "LLC"];
    for (const form of forms) {
      expect(findLegalFormCompanies(`Pagar a Quimera Ficticia ${form} hoy.`), form).toEqual([`Quimera Ficticia ${form}`]);
    }
  });

  it("no se traga la palabra que empieza la frase («Factura de …»)", () => {
    expect(findLegalFormCompanies("Factura de DE PAZ FICTICIA SL")).toEqual(["DE PAZ FICTICIA SL"]);
    expect(findLegalFormCompanies("Factura de Construcciones Ficticias S.L.")).toEqual(["Construcciones Ficticias S.L."]);
    expect(findLegalFormCompanies("Invoice to MB Ficticia Ltd")).toEqual(["MB Ficticia Ltd"]);
    expect(findLegalFormCompanies("Contratamos a Talleres Inventados SL ayer")).toEqual(["Talleres Inventados SL"]);
  });

  it("si la racha junta dos nombres con «y» o «de», también vale la empresa más corta, la pegada a la forma", () => {
    const found = findLegalFormCompanies("Saludos de Paz Ficticia y de MB Ficticia Ltd");
    expect(found).toContain("MB Ficticia Ltd");
    expect(found).toContain("Paz Ficticia y de MB Ficticia Ltd");
  });

  it("sin forma jurídica o sin nombre delante, nada (no se adivina)", () => {
    expect(findLegalFormCompanies("Trabajamos con MB Ficticia Solutions y CRM Desguaces Ficticios.")).toEqual([]);
    expect(findLegalFormCompanies("una empresa SL cualquiera; SA al principio")).toEqual([]);
    expect(findLegalFormCompanies("Línea uno Ficticia\nSL suelta")).toEqual([]);
  });

  it("el nombre sin la forma jurídica", () => {
    expect(withoutLegalForm("DE PAZ FICTICIA SL")).toBe("DE PAZ FICTICIA");
    expect(withoutLegalForm("Desguaces de Paz Ficticia, S.L.")).toBe("Desguaces de Paz Ficticia");
    expect(withoutLegalForm("MB Ficticia Ltd.")).toBe("MB Ficticia");
  });
});
