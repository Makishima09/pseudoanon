import { describe, expect, it } from "vitest";
import { legendItems, marksForText, sendHint, steps, workspaceKpis } from "./workspace.js";

const NOW = new Date(2026, 10, 9, 18, 30);
const at = (y: number, m: number, d: number, h = 10) => new Date(y, m, d, h).toISOString();

describe("workspaceKpis", () => {
  it("detectados (también los dejados a la vista), tapados, clientes y envíos de hoy", () => {
    const k = workspaceKpis({
      counts: { PERSON: 2, TAX_ID: 1 },
      ignoredCount: 1,
      clientsCount: 5,
      log: [
        { status: "sent", at: at(2026, 10, 9) },
        { status: "error", at: at(2026, 10, 9, 8) },
        { status: "pending", at: at(2026, 10, 9, 9) },
        { status: "blocked", at: at(2026, 10, 9) },
        { status: "sent", at: at(2026, 10, 8) },
      ],
      now: NOW,
    });
    expect(k).toEqual({ detected: 4, masked: 3, clients: 5, sentToday: 3 });
  });

  it("sin vista previa ni datos cargados, null (la interfaz enseña un hueco del mismo tamaño)", () => {
    expect(workspaceKpis({ counts: null, ignoredCount: 0, clientsCount: null, log: null, now: NOW })).toEqual({
      detected: null,
      masked: null,
      clients: null,
      sentToday: null,
    });
  });
});

describe("steps", () => {
  it("el paso actual y los hechos", () => {
    expect(steps({ reviewing: false, hasResult: false }).map((s) => s.state)).toEqual(["current", "upcoming", "upcoming"]);
    expect(steps({ reviewing: true, hasResult: false }).map((s) => s.state)).toEqual(["done", "current", "upcoming"]);
    expect(steps({ reviewing: true, hasResult: true }).map((s) => s.state)).toEqual(["done", "done", "done"]);
    expect(steps({ reviewing: false, hasResult: false }).map((s) => s.label)).toEqual(["Original", "Lo que sale a la IA", "Respuesta"]);
  });
});

describe("legendItems", () => {
  it("un tipo por color, con su nombre en mayúscula inicial; IBAN y cuenta comparten color", () => {
    const items = legendItems();
    expect(items.map((i) => i.label)).toEqual([
      "Persona",
      "Empresa",
      "DNI, NIE, NIF o CIF",
      "N.º de la Seguridad Social",
      "IBAN y cuenta bancaria",
      "Correo",
      "Teléfono",
      "Dirección",
      "Otro dato",
    ]);
    expect(items[4]?.category).toBe("IBAN");
  });
});

describe("marksForText (P10-9)", () => {
  const marks = { manual: [{ value: "Quercus", kind: "other" as const }], ignored: ["María Pérez Gómez"] };

  it("con otro documento o el texto editado, las marcas manuales y lo dejado a la vista empiezan de cero", () => {
    expect(marksForText("Contrato de Quercus.", "Contrato de Quercus, revisado.", marks)).toEqual({ manual: [], ignored: [] });
    expect(marksForText("Contrato de Quercus.", "Otra nómina.", marks)).toEqual({ manual: [], ignored: [] });
  });

  it("si el texto no cambia, se quedan", () => {
    expect(marksForText("Contrato de Quercus.", "Contrato de Quercus.", marks)).toBe(marks);
  });
});

describe("sendHint (P11)", () => {
  it("dice lo que falta para enviar, en el orden de la parte 1", () => {
    expect(sendHint({ instruction: " ", reviewing: false, ready: false })).toBe("Escribe arriba, en la parte 1, qué quieres que haga la IA.");
    expect(sendHint({ instruction: "", reviewing: true, ready: true })).toBe("Escribe arriba, en la parte 1, qué quieres que haga la IA.");
    expect(sendHint({ instruction: "Resume.", reviewing: false, ready: false })).toBe("Primero, «Ver lo que sale».");
    expect(sendHint({ instruction: "Resume.", reviewing: true, ready: false })).toBe("Actualizando lo que sale…");
    expect(sendHint({ instruction: "Resume.", reviewing: true, ready: true })).toBe("Sale exactamente el texto de la parte 2.");
  });
});
