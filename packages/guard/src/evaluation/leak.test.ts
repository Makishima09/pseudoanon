import { createRampartEdgeDetector, type NameDetector } from "@pseudoanon/name-detector";
import { findIdentifiers } from "@pseudoanon/pseudonymizer";
import { describe, expect, it } from "vitest";
// Los generadores del seudonimizador (adaptados de reforma-digital, MIT): calculan los controles aparte.
import { createGenerators, createRandom } from "../../../pseudonymizer/src/test-generators.js";
import { composePrompt, createGuard, type MessagesClient } from "../guard.js";
import { entitiesFromClients, type ClientRecord } from "../known-entities.js";

/*
 * Evaluación de fugas, solo con datos ficticios.
 *
 * Se inventan clientes (personas con DNI o NIE, empresas con CIF, con correo,
 * teléfono y alias) y documentos que los nombran de varias formas, junto con
 * identificadores de terceros que no están en el registro (DNI, NIE, NIF,
 * CIF, IBAN, NUSS, CCC, teléfonos y correos), todos con su dígito de control
 * válido, más un DNI con la letra equivocada (una errata también identifica). Lo que saldría hacia la IA tiene que cumplir:
 *
 * 1. ningún identificador válido (las reglas no encuentran nada);
 * 2. ningún valor de un cliente registrado ni de los insertados, comparado
 *    sin mayúsculas, tildes ni separadores;
 * 3. la vuelta exacta: una IA que devuelve lo que recibe da, restaurado, el
 *    mensaje original byte a byte;
 * 4. los importes, tal cual.
 */

const FIRST = ["Leocadio", "Prudencia", "Anselmo", "Rosalía", "Eustaquio", "Filomena", "Casimiro", "Herminia", "Ana", "José María"];
const LAST = ["Inventado", "Ficticia", "Quimera", "Supuesto", "Pruebas", "Ejemplar", "Imaginario", "Simulada", "Postizo", "Figurado"];
const SECTOR = ["Talleres", "Construcciones", "Asesores", "Cerámicas", "Transportes", "Panadería"];
const TAIL = ["Inventados", "Ficticios del Norte", "Quimera", "Supuestos del Sur", "Imaginarios"];

const random = createRandom(20261109);
const gen = createGenerators(random);
const int = (n: number) => Math.floor(random() * n);
const pick = <T>(items: readonly T[]): T => items[int(items.length)] as T;

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ");
/** Si `secret` está en `text` como palabra o frase entera (sin mayúsculas ni tildes): «Ana» no cuenta en «mañana». */
const containsWords = (text: string, secret: string): boolean => {
  const needle = plain(secret).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${needle}(?:$|[^a-z0-9])`).test(plain(text));
};
const compact = (s: string) => plain(s).replace(/[^a-z0-9@.]/g, "");

/** Un teléfono escrito de varias formas: «612345678», «612 345 678», «+34 612 34 56 78». */
const phoneForms = (mobile: string) => [
  mobile,
  `${mobile.slice(0, 3)} ${mobile.slice(3, 6)} ${mobile.slice(6)}`,
  `+34 ${mobile.slice(0, 3)} ${mobile.slice(3, 5)} ${mobile.slice(5, 7)} ${mobile.slice(7)}`,
];
const spacedIban = (iban: string) => iban.replace(/(.{4})/g, "$1 ").trim();

/** Un cliente, cómo se le nombra entero y cómo solo en parte (con lo que no puede salir). */
type Person = { record: ClientRecord; spoken: string[]; partial: { line: string; secrets: string[] } };

const makeClients = (n: number): Person[] =>
  Array.from({ length: n }, (_, i) => {
    if (i % 3 === 2) {
      const name = `${pick(SECTOR)} ${pick(TAIL)} S.L.`;
      const short = name.replace(/ S\.L\.$/, "");
      return {
        record: { name, taxId: gen.cif().valid, email: `admin${i}@empresa-ficticia-${i}.es`, phone: `95${String(4000000 + i).padStart(7, "0")}`, aliases: [`EF${i}X`] },
        spoken: [name, short.toUpperCase()],
        partial: { line: `Ver la ficha de ${short}.`, secrets: [short] },
      };
    }
    const first = pick(FIRST);
    const l1 = pick(LAST);
    const l2 = pick(LAST);
    const id = i % 2 === 0 ? gen.dni().valid : gen.nie().valid;
    // La mitad, como los da un programa de gestión («APELLIDOS, NOMBRE»); la otra mitad, en el orden normal.
    const name = i % 2 === 0 ? `${l1.toUpperCase()} ${l2.toUpperCase()}, ${first.toUpperCase()}` : `${first} ${l1} ${l2}`;
    const inverted = `${l1} ${l2}, ${first}`.toUpperCase();
    return {
      record: { name, taxId: id, email: `${plain(first).replace(/ /g, "")}.${l1.toLowerCase()}@correo-ficticio.es`, phone: gen.mobile(), aliases: [] },
      spoken: [`${first} ${l1} ${l2}`, `${first} ${l1}`, `Sr. ${l1} ${l2}`],
      // Nombrado solo en parte: el nombre de pila, un apellido, o al revés y en mayúsculas.
      partial: {
        line: `Estimado ${first}: el Sr. ${l1} lo confirma. ${first} llamó ayer. Ficha: ${inverted}. Copia a ${l2}.`,
        secrets: [first, l1, l2, inverted],
      },
    };
  });

type Doc = { text: string; secrets: string[] };

/** Un documento que nombra a dos clientes y lleva identificadores de terceros. */
const makeDoc = (a: Person, b: Person): Doc => {
  const third = { dni: gen.dni().valid, nie: gen.nie().valid, klm: gen.nifKlm().valid, cif: gen.cif().valid, iban: gen.ibanEs().valid, nuss: gen.nuss().valid, ccc: gen.ccc().valid, mobile: gen.mobile(), typo: gen.dni().invalid };
  const aPhone = pick(phoneForms(a.record.phone ?? ""));
  const text = [
    `Contrato de prestación de servicios entre ${pick(b.spoken)} (NIF ${b.record.taxId}) y ${a.spoken[0]}, con documento ${a.record.taxId}.`,
    `${a.spoken[1]} trabaja como administrativa; su número de la Seguridad Social es ${third.nuss}.`,
    `La nómina se ingresa en ${spacedIban(third.iban)} (antes, en la cuenta ${third.ccc}). Importe bruto: 1.250,00 € al mes.`,
    `Contacto: ${a.record.email}, teléfono ${aPhone}. Para la gestoría, llamar al ${phoneForms(third.mobile)[1]}.`,
    `Comparecen además el NIE ${third.nie}, el NIF ${third.klm} y la sociedad con CIF ${third.cif}; vecino con DNI ${third.dni} (en otra hoja, con errata: ${third.typo}).`,
    `Lo comentó ${a.spoken[2] ?? a.spoken[0]} con ${b.spoken[1] ?? b.spoken[0]} el 3 de marzo.`,
    a.partial.line,
    b.partial.line,
  ].join("\n");
  const secrets = [
    ...a.spoken,
    ...b.spoken,
    a.record.taxId ?? "",
    b.record.taxId ?? "",
    a.record.email ?? "",
    a.record.phone ?? "",
    ...Object.values(third),
    ...a.partial.secrets,
    ...b.partial.secrets,
  ].filter((s) => s !== "");
  return { text, secrets };
};

/** Una IA falsa que devuelve lo que recibe: si la vuelta no es exacta, se nota. */
const echo = (): MessagesClient => ({
  messages: {
    create: async (params) =>
      ({ content: [{ type: "text", text: String(params.messages[0]?.content ?? "") }], stop_reason: "end_turn" }) as never,
  },
});

const INSTRUCTION = "Resume el contrato.";

const evaluate = async (docs: Doc[], clients: Person[], detector?: NameDetector, register = true) => {
  const records = clients.map((c) => c.record);
  const known = entitiesFromClients(register ? records : []);
  const guard = createGuard({ knownEntities: () => known, createClient: echo, ...(detector ? { detector } : {}) });
  const registered = records.flatMap((r) => [r.name, r.taxId ?? "", r.email ?? "", r.phone ?? "", ...(r.aliases ?? [])]).filter((s) => s !== "");
  let identifiers = 0;
  let leakedSecrets = 0;
  let leakedClients = 0;
  let roundTripFailures = 0;
  let placeholders = 0;
  let amountsKept = 0;
  for (const doc of docs) {
    const result = await guard.send({ text: doc.text, instruction: INSTRUCTION, model: "modelo-ficticio" }, { apiKey: "clave-ficticia" });
    const out = result.prompt;
    identifiers += findIdentifiers(out).length;
    const outPlain = plain(out);
    const outCompact = compact(out);
    const leaks = (s: string) => containsWords(outPlain, s) || (compact(s).length >= 6 && outCompact.includes(compact(s)));
    leakedSecrets += doc.secrets.filter(leaks).length;
    leakedClients += registered.filter(leaks).length;
    if (result.answer !== composePrompt(INSTRUCTION, doc.text)) roundTripFailures++;
    placeholders += out.match(/\{\{[A-Z_]+_\d+\}\}/g)?.length ?? 0;
    if (out.includes("1.250,00 €")) amountsKept++;
  }
  return { documents: docs.length, clients: clients.length, identifiers, leakedSecrets, leakedClients, roundTripFailures, placeholders, amountsKept };
};

describe("evaluación de fugas (datos ficticios)", () => {
  const clients = makeClients(60);
  const docs = Array.from({ length: 200 }, (_, i) => makeDoc(clients[i % clients.length] as Person, clients[(i * 7 + 3) % clients.length] as Person));

  it("200 documentos, 60 clientes, solo reglas y registro: cero fugas y vuelta exacta", async () => {
    const r = await evaluate(docs, clients);
    console.log("Evaluación de fugas (sin detector):", JSON.stringify(r));
    expect(r).toMatchObject({ identifiers: 0, leakedSecrets: 0, leakedClients: 0, roundTripFailures: 0, amountsKept: docs.length });
  });

  it("el evaluador ve las fugas: sin registro, los nombres de los clientes salen", async () => {
    const r = await evaluate(docs.slice(0, 20), clients, undefined, false);
    expect(r.leakedSecrets).toBeGreaterThan(0);
    expect(r.leakedClients).toBeGreaterThan(0);
    // Los identificadores con control se siguen tapando aunque no haya registro.
    expect(r.identifiers).toBe(0);
  });

  it("con el detector de nombres de verdad (20 documentos): igual", async () => {
    const r = await evaluate(docs.slice(0, 20), clients, createRampartEdgeDetector());
    console.log("Evaluación de fugas (con detector):", JSON.stringify(r));
    expect(r).toMatchObject({ identifiers: 0, leakedSecrets: 0, leakedClients: 0, roundTripFailures: 0, amountsKept: 20 });
  }, 120_000);
});
