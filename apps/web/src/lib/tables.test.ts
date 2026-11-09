import { describe, expect, it } from "vitest";
import { clientKind, filterClients, filterLog, maskedTotal, paginate } from "./tables.js";

// Todo ficticio.
const client = (name: string, taxId = "", kind?: "person" | "organization") => ({
  id: name,
  name,
  taxId,
  email: "",
  phone: "",
  aliases: [] as string[],
  ...(kind === undefined ? {} : { kind }),
});

describe("clientKind", () => {
  it("el tipo guardado manda; si no, se deduce como en el registro", () => {
    expect(clientKind(client("MB Ficticia Solutions", "", "organization"))).toBe("organization");
    expect(clientKind(client("Talleres Inventados S.L."))).toBe("organization");
    expect(clientKind(client("Cerámicas Ficticias", "B00000000"))).toBe("organization");
    expect(clientKind(client("RUIZ INVENTADA, ANA"))).toBe("person");
    expect(clientKind(client("Prudencio Ficticio", "X0000000T"))).toBe("person");
    expect(clientKind(client("Leocadio Quimera Prado"))).toBe("unknown");
  });
});

describe("filterClients", () => {
  const list = [client("RUIZ INVENTADA, ANA", "00000000T"), client("Talleres Inventados S.L.", "B00000000"), client("José Ficticio")];

  it("busca sin mayúsculas ni tildes en nombre, NIF, correo, teléfono y alias", () => {
    expect(filterClients(list, "jose", "all").map((c) => c.name)).toEqual(["José Ficticio"]);
    expect(filterClients(list, "b0000", "all").map((c) => c.name)).toEqual(["Talleres Inventados S.L."]);
    expect(filterClients(list, "  ", "all")).toHaveLength(3);
  });

  it("filtra por tipo", () => {
    expect(filterClients(list, "", "person").map((c) => c.name)).toEqual(["RUIZ INVENTADA, ANA"]);
    expect(filterClients(list, "", "organization").map((c) => c.name)).toEqual(["Talleres Inventados S.L."]);
    expect(filterClients(list, "", "unknown").map((c) => c.name)).toEqual(["José Ficticio"]);
  });
});

describe("paginate", () => {
  const items = Array.from({ length: 53 }, (_, i) => i);

  it("parte en páginas y dice qué se ve", () => {
    expect(paginate(items, 1, 25)).toMatchObject({ page: 1, pages: 3, from: 1, to: 25, total: 53 });
    expect(paginate(items, 3, 25)).toMatchObject({ items: [50, 51, 52], from: 51, to: 53 });
  });

  it("una página fuera de rango se lleva a la última o a la primera", () => {
    expect(paginate(items, 9, 25).page).toBe(3);
    expect(paginate(items, 0, 25).page).toBe(1);
    expect(paginate([], 1, 25)).toMatchObject({ page: 1, pages: 1, from: 0, to: 0, total: 0, items: [] });
  });
});

describe("historial", () => {
  const entries = [
    { id: "1", at: "2026-11-09T10:00:00.000Z", status: "sent" as const, model: "claude-opus-5", prompt: "Hola {{PERSON_1}}", counts: { PERSON: 2, TAX_ID: 1 } },
    { id: "2", at: "2026-11-09T11:00:00.000Z", status: "blocked" as const, reason: "preview_mismatch" },
    { id: "3", at: "2026-11-09T12:00:00.000Z", status: "error" as const, model: "otro-modelo", prompt: "x", counts: {} },
  ];

  it("cuenta lo tapado de un envío", () => {
    expect(maskedTotal(entries[0] as never)).toBe(3);
    expect(maskedTotal(entries[1] as never)).toBe(0);
  });

  it("filtra por resultado y busca en el modelo y en el texto tapado", () => {
    expect(filterLog(entries, "", "blocked").map((e) => e.id)).toEqual(["2"]);
    expect(filterLog(entries, "otro", "all").map((e) => e.id)).toEqual(["3"]);
    expect(filterLog(entries, "person_1", "all").map((e) => e.id)).toEqual(["1"]);
  });
});
