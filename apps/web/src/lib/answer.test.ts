import { describe, expect, it } from "vitest";
import { answerPieces, answerPlainText } from "./answer.js";
import { segmentByMarks } from "./text.js";

// Todo ficticio.
const pieces = (text: string, marks: { start: number; end: number; category: string }[] = []) =>
  answerPieces(segmentByMarks(text, marks));

describe("answerPieces (P11)", () => {
  it("sin Markdown, el texto sale igual, en los mismos trozos", () => {
    const text = "Hola, Ana Ficticia.\nUn saludo.";
    const mark = { start: 6, end: 18, category: "PERSON" };
    expect(pieces(text, [mark])).toEqual([
      { text: "Hola, ", bold: false },
      { text: "Ana Ficticia", mark, bold: false },
      { text: ".\nUn saludo.", bold: false },
    ]);
  });

  it("**negrita** quita los asteriscos y marca el tramo", () => {
    expect(pieces("Total **1.000 €** al mes")).toEqual([
      { text: "Total ", bold: false },
      { text: "1.000 €", bold: true },
      { text: " al mes", bold: false },
    ]);
  });

  it("la negrita cruza los trozos: el dato restaurado queda dentro", () => {
    const text = "Para **Ana Ficticia**: nómina de **octubre de {{x}}**.";
    const name = { start: 7, end: 19, category: "PERSON" };
    expect(pieces(text, [name])).toEqual([
      { text: "Para ", bold: false },
      { text: "Ana Ficticia", mark: name, bold: true },
      { text: ": nómina de ", bold: false },
      { text: "octubre de {{x}}", bold: true },
      { text: ".", bold: false },
    ]);

    const mixed = "**Nómina de Ana Ficticia en octubre**";
    const inside = { start: 12, end: 24, category: "PERSON" };
    expect(pieces(mixed, [inside])).toEqual([
      { text: "Nómina de ", bold: true },
      { text: "Ana Ficticia", mark: inside, bold: true },
      { text: " en octubre", bold: true },
    ]);
  });

  it("un ** sin pareja se queda tal cual", () => {
    expect(pieces("Base **1.000 € y fin")).toEqual([{ text: "Base **1.000 € y fin", bold: false }]);
    expect(pieces("**Uno** y **dos")).toEqual([
      { text: "Uno", bold: true },
      { text: " y **dos", bold: false },
    ]);
    // La pareja va en la misma línea.
    expect(pieces("**abre\ncierra**")).toEqual([{ text: "**abre\ncierra**", bold: false }]);
  });

  it("los títulos (# a ######) pierden las almohadillas y van en negrita", () => {
    expect(pieces("## Resumen de la nómina — Octubre 2026\nTexto normal.")).toEqual([
      { text: "Resumen de la nómina — Octubre 2026", bold: true },
      { text: "\nTexto normal.", bold: false },
    ]);
    expect(pieces("# **Resumen**")).toEqual([{ text: "Resumen", bold: true }]);
    expect(pieces("###### Seis")).toEqual([{ text: "Seis", bold: true }]);
    // Siete almohadillas, sin espacio o no al principio: no es un título.
    expect(pieces("####### Siete\n#sin espacio\nNota # dos")).toEqual([
      { text: "####### Siete\n#sin espacio\nNota # dos", bold: false },
    ]);
  });

  it("las viñetas «- » y «* » salen como «• », también sangradas", () => {
    expect(pieces("- uno\n* dos\n  - tres\n-sin espacio")).toEqual([
      { text: "• uno\n• dos\n  • tres\n-sin espacio", bold: false },
    ]);
    expect(pieces("- **Bruto:** 1.000 €")).toEqual([
      { text: "• ", bold: false },
      { text: "Bruto:", bold: true },
      { text: " 1.000 €", bold: false },
    ]);
  });

  it("lo restaurado no se toca, aunque lleve símbolos de Markdown", () => {
    const text = "# **Ficticia** - S.L.";
    const mark = { start: 0, end: text.length, category: "ORG" };
    expect(pieces(text, [mark])).toEqual([{ text, mark, bold: false }]);
  });

  it("un texto vacío no da trozos", () => {
    expect(pieces("")).toEqual([]);
  });
});

describe("answerPlainText (P11)", () => {
  it("lo que se copia es lo que se ve, sin símbolos de Markdown", () => {
    const text = "## Nómina de Ana Ficticia\n- **Bruto:** 1.000 €\n* Neto: **900 €**\nUn ** suelto.";
    const mark = { start: 13, end: 25, category: "PERSON" };
    expect(answerPlainText(pieces(text, [mark]))).toBe("Nómina de Ana Ficticia\n• Bruto: 1.000 €\n• Neto: 900 €\nUn ** suelto.");
  });
});
