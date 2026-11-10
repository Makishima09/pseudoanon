import { createRampartEdgeDetector, type NameDetector } from "@pseudoanon/name-detector";
import { findIdentifiers } from "@pseudoanon/pseudonymizer";
import { describe, expect, it } from "vitest";
// Los generadores del seudonimizador (adaptados de reforma-digital, MIT): calculan los controles aparte.
import { createGenerators, createRandom } from "../../../pseudonymizer/src/test-generators.js";
import { composePrompt, countPlaceholders, createGuard, GuardError, type MessagesClient } from "../guard.js";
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

/*
 * Facturas en inglés con datos españoles, como la que probó el propietario
 * (P7). Lo que dejó salir aquella factura, con datos ficticios:
 *
 * - teléfonos internacionales con espacios finos, duros o de cifra, puntos,
 *   guiones o paréntesis, y rayas raras por medio del texto;
 * - una dirección con código postal y una población de varias palabras;
 * - empresas con forma jurídica que no están en el registro, y su nombre sin
 *   la forma más abajo, en otras mayúsculas;
 * - empresas sin forma jurídica: la mitad guardadas en el registro (el botón
 *   «Guardar en el registro»), que tienen que taparse; la otra mitad no, y se
 *   cuentan aparte como límite conocido (no se adivinan).
 */
const NBSP = String.fromCharCode(0x00a0);
const THIN = String.fromCharCode(0x2009);
const NARROW = String.fromCharCode(0x202f);
const FIGURE = String.fromCharCode(0x2007);
const EN_DASH = String.fromCharCode(0x2013);
const NB_HYPHEN = String.fromCharCode(0x2011);

const CITIES = ["San Ficticio del Monte", "Villaquimera de Abajo", "Puerto Imaginario", "Santa Inventada", "Los Supuestos"];
const CAPS_NAMES = ["DE PAZ FICTICIA", "LOS ROBLES INVENTADOS", "QUIMERA DEL NORTE", "FICTICIA Y ASOCIADOS"];
const CAPS_FORMS = ["SL", "SLU", "SA", "S.L.", "SLL"];
const TITLE_NAMES = ["Desguaces de Paz Ficticia", "Talleres Imaginarios", "Ficticia Widgets", "Quimera Bau"];
const TITLE_FORMS = [", S.L.", " S.A.U.", " Ltd", " Inc.", " GmbH", " LLC", " S.Coop.", " C.B."];
const NO_FORM = ["MB Ficticia Solutions", "CRM Desguaces Quimera", "TQ Imaginaria Consulting", "RX Supuesta Logistics"];
/** Otras, que nadie guarda: el límite conocido. */
const NO_FORM_UNSAVED = ["ZX Inventada Partners", "KL Quimera Studio"];

const digitsOf = (n: number) => Array.from({ length: n }, () => String(int(10))).join("");
const intlPhone = (): string =>
  pick([
    () => `+1${THIN}${digitsOf(3)}${NARROW}${digitsOf(3)}${NBSP}${digitsOf(4)}`,
    () => `+44 (0)20 ${digitsOf(4)}${FIGURE}${digitsOf(4)}`,
    () => `+49.30.${digitsOf(4)}.${digitsOf(4)}`,
    () => `+33 1 ${digitsOf(2)} ${digitsOf(2)} ${digitsOf(2)} ${digitsOf(2)}`,
    () => `+353-1-${digitsOf(3)}-${digitsOf(4)}`,
  ])();
const titleCase = (s: string) => s.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_m, sp: string, c: string) => sp + c.toUpperCase());

type Invoice = Doc & { limitSecrets: string[]; saved?: ClientRecord };

const makeInvoice = (i: number, client: Person): Invoice => {
  const caps = i % 2 === 0;
  const name = caps ? pick(CAPS_NAMES) : pick(TITLE_NAMES);
  const company = `${name}${caps ? ` ${pick(CAPS_FORMS)}` : pick(TITLE_FORMS)}`;
  // El nombre sin la forma, más abajo y en otras mayúsculas.
  const bare = caps ? titleCase(name) : name.toUpperCase();
  const zip = String(10000 + int(42000)).padStart(5, "0");
  const city = pick(CITIES);
  const phone = intlPhone();
  const saved = i % 4 < 2;
  const noForm = saved ? pick(NO_FORM) : pick(NO_FORM_UNSAVED);
  const text = [
    "INVOICE",
    `Invoice number RYTFICT${NB_HYPHEN}${digitsOf(4)}`,
    `Bill to: ${company}`,
    `Attn: ${client.spoken[0]} (DNI ${client.record.taxId})`,
    `Calle Inventada ${1 + int(90)}`,
    `${zip} ${city}`,
    `Phone: ${phone}`,
    `Period: Oct 4${EN_DASH}Nov 4, 2026`,
    `Supplier: ${noForm}`,
    `Thank you for choosing ${bare}.`,
    "Total: 1.250,00 €",
  ].join("\n");
  return {
    text,
    secrets: [company, name, bare, client.spoken[0] ?? "", client.record.taxId ?? "", `${zip} ${city}`, city, phone, ...(saved ? [noForm] : [])].filter((s) => s !== ""),
    limitSecrets: saved ? [] : [noForm],
    ...(saved ? { saved: { name: noForm, kind: "organization" } } : {}),
  };
};

const evaluateInvoices = async (invoices: Invoice[], clients: Person[], detector?: NameDetector) => {
  const records = [...clients.map((c) => c.record), ...invoices.flatMap((d) => (d.saved ? [d.saved] : []))];
  const known = entitiesFromClients(records);
  const guard = createGuard({ knownEntities: () => known, createClient: echo, ...(detector ? { detector } : {}) });
  let identifiers = 0;
  let leakedSecrets = 0;
  let knownLimitLeaks = 0;
  let roundTripFailures = 0;
  let placeholders = 0;
  let amountsKept = 0;
  for (const doc of invoices) {
    const result = await guard.send({ text: doc.text, instruction: INSTRUCTION, model: "modelo-ficticio" }, { apiKey: "clave-ficticia" });
    const out = result.prompt;
    identifiers += findIdentifiers(out).length;
    const outPlain = plain(out);
    const outCompact = compact(out);
    const leaks = (s: string) => containsWords(outPlain, s) || (compact(s).length >= 6 && outCompact.includes(compact(s)));
    leakedSecrets += doc.secrets.filter(leaks).length;
    knownLimitLeaks += doc.limitSecrets.filter(leaks).length;
    if (result.answer !== composePrompt(INSTRUCTION, doc.text)) roundTripFailures++;
    placeholders += out.match(/\{\{[A-Z_]+_\d+\}\}/g)?.length ?? 0;
    if (out.includes("1.250,00 €")) amountsKept++;
  }
  return { documents: invoices.length, identifiers, leakedSecrets, roundTripFailures, placeholders, amountsKept, knownLimitLeaks };
};

describe("evaluación de fugas: facturas en inglés con datos españoles (P7)", () => {
  const clients = makeClients(20);
  const invoices = Array.from({ length: 80 }, (_, i) => makeInvoice(i, clients[i % clients.length] as Person));

  it("80 facturas: cero fugas de teléfonos, direcciones, empresas con forma jurídica y lo guardado en el registro", async () => {
    const r = await evaluateInvoices(invoices, clients);
    console.log("Evaluación de fugas (facturas, sin detector):", JSON.stringify(r));
    expect(r).toMatchObject({ identifiers: 0, leakedSecrets: 0, roundTripFailures: 0, amountsKept: invoices.length });
    // Límite conocido: las empresas sin forma jurídica que no están en el registro salen (no se adivinan).
    expect(r.knownLimitLeaks).toBeGreaterThan(0);
  });

  it("con el detector de nombres de verdad (20 facturas): igual", async () => {
    const r = await evaluateInvoices(invoices.slice(0, 20), clients, createRampartEdgeDetector());
    console.log("Evaluación de fugas (facturas, con detector):", JSON.stringify(r));
    expect(r).toMatchObject({ identifiers: 0, leakedSecrets: 0, roundTripFailures: 0, amountsKept: 20 });
  }, 120_000);
});

/*
 * Nóminas, contratos e informes médicos ficticios (P9). Los nombres son poco
 * corrientes (el detector no los ve) y no están en el registro: solo se
 * tapan por las etiquetas del documento («Trabajador:», «D.», «Paciente:»…),
 * en todo el texto y en sus formas sueltas.
 */
const RARE_FIRST = ["Leocadio", "Herminia", "Eustaquio", "Filomena", "Casimiro", "Prudencia"];
const RARE_LAST = ["Quimera", "Postizo", "Figurado", "Simulada", "Imaginario", "Supuesta", "Ficticio", "Inventado"];
const STREETS = ["Calle Inventada", "Avenida Ficticia", "Plaza Supuesta", "Camino Imaginario"];
const COMPANIES_NO_FORM = ["Quimera Logística Ficticia", "Talleres Supuestos", "Figurados del Sur", "Imaginaria Servicios Integrales"];

type LabelDoc = Doc & { kind: string };

const rareName = () => {
  const first = pick(RARE_FIRST);
  const l1 = pick(RARE_LAST);
  let l2 = pick(RARE_LAST);
  while (l2 === l1) l2 = pick(RARE_LAST);
  return { first, l1, l2, full: `${first} ${l1} ${l2}` };
};
const nafInvalid = () => `${String(10 + int(40))}/${digitsOf(8)}/${String(int(100)).padStart(2, "0")}`;

const makeLabelDoc = (i: number): LabelDoc => {
  const p = rareName();
  const company = pick(COMPANIES_NO_FORM);
  const street = `${pick(STREETS)} ${1 + int(90)}, ${1 + int(6)}º ${pick(["A", "B", "C"])}`;
  const naf = nafInvalid();
  const typo = gen.dni().invalid;
  const kind = ["nomina", "contrato", "informe"][i % 3] as string;
  if (kind === "nomina") {
    const text = [
      `Empresa: ${company}`,
      `Trabajador: ${p.full}   DNI: ${typo}   Categoría: Oficial de 2ª`,
      `Nº afiliación S.S.: ${naf}`,
      `Domicilio: ${street}`,
      "Periodo: 01/10/2026 - 31/10/2026",
      "Total devengado: 1.250,00 €",
      `Recibí, ${p.first} (firma del Sr. ${p.l1}).`,
    ].join("\n");
    return { kind, text, secrets: [p.full, p.first, p.l1, company, naf, street, typo] };
  }
  if (kind === "contrato") {
    const text = [
      `De una parte, ${company}, en adelante, LA EMPRESA.`,
      `Y de otra, D. ${p.full}, mayor de edad, con domicilio en ${pick(STREETS)}, en adelante, EL TRABAJADOR.`,
      `Apellidos y nombre: ${`${p.l1} ${p.l2}, ${p.first}`.toUpperCase()}`,
      `${p.first} se incorpora el 3 de noviembre. El Sr. ${p.l2} percibirá 1.250,00 € al mes.`,
      `Firmado: ${p.full}`,
    ].join("\n");
    return { kind, text, secrets: [p.full, p.first, p.l1, p.l2, `${p.l1} ${p.l2}, ${p.first}`] };
  }
  const hc = `HC-2026-${digitsOf(6)}`;
  const text = [
    "INFORME MÉDICO",
    `Paciente: ${p.full}`,
    `Nº historia clínica: ${hc}`,
    `NAF: ${naf}`,
    `Domicilio: ${street}`,
    `Dña. ${p.first} ${p.l1} acude a consulta. Se recomienda reposo. Coste de la visita: 1.250,00 €.`,
  ].join("\n");
  return { kind, text, secrets: [p.full, p.first, p.l1, hc, naf, street] };
};

const evaluateLabelDocs = async (docs: LabelDoc[], detector?: NameDetector) => {
  const guard = createGuard({ knownEntities: () => [], createClient: echo, ...(detector ? { detector } : {}) });
  let leakedSecrets = 0;
  let roundTripFailures = 0;
  let placeholders = 0;
  let amountsKept = 0;
  const leaksByKind: Record<string, number> = {};
  for (const doc of docs) {
    const result = await guard.send({ text: doc.text, instruction: INSTRUCTION, model: "modelo-ficticio" }, { apiKey: "clave-ficticia" });
    const out = result.prompt;
    const outPlain = plain(out);
    const outCompact = compact(out);
    // Sin separadores solo para lo que lleva cifras: «Figurado» no es una fuga dentro de «Figurados del Sur».
    const leaks = doc.secrets.filter((s) => containsWords(outPlain, s) || (/\d/.test(s) && compact(s).length >= 6 && outCompact.includes(compact(s)))).length;
    leakedSecrets += leaks;
    leaksByKind[doc.kind] = (leaksByKind[doc.kind] ?? 0) + leaks;
    if (result.answer !== composePrompt(INSTRUCTION, doc.text)) roundTripFailures++;
    placeholders += out.match(/\{\{[A-Z_]+_\d+\}\}/g)?.length ?? 0;
    if (out.includes("1.250,00 €")) amountsKept++;
  }
  return { documents: docs.length, leakedSecrets, leaksByKind, roundTripFailures, placeholders, amountsKept };
};

describe("evaluación de fugas: nóminas, contratos e informes médicos por etiquetas (P9)", () => {
  const docs = Array.from({ length: 60 }, (_, i) => makeLabelDoc(i));

  it("60 documentos sin registro ni detector: los nombres raros, domicilios, NAF, historias y empresas se tapan por las etiquetas", async () => {
    const r = await evaluateLabelDocs(docs);
    console.log("Evaluación de fugas (etiquetas, sin detector):", JSON.stringify(r));
    expect(r).toMatchObject({ leakedSecrets: 0, roundTripFailures: 0, amountsKept: docs.length });
  });

  it("con el detector de nombres de verdad (12 documentos): igual", async () => {
    const r = await evaluateLabelDocs(docs.slice(0, 12), createRampartEdgeDetector());
    console.log("Evaluación de fugas (etiquetas, con detector):", JSON.stringify(r));
    expect(r).toMatchObject({ leakedSecrets: 0, roundTripFailures: 0, amountsKept: 12 });
  }, 120_000);
});

/*
 * Lo que quedaba del juicio final (P10), con datos ficticios. Cada documento
 * junta un caso de cada punto, y cada caso va rotando entre sus variantes:
 *
 * 1. un DNI o NIE con la letra equivocada, con invisibles de formato dentro o
 *    en el borde de la palabra, espacios raros, tabuladores o muchos espacios;
 * 2. etiquetas con el identificador y mucho texto detrás;
 * 3. empresas con más formas jurídicas, y su nombre sin la forma más abajo;
 * 4. teléfonos con el prefijo entre paréntesis, con «00» y un separador, o
 *    sin agrupar tras una palabra de teléfono;
 * 5. CIF, NIF K/L/M y NUSS con el control equivocado, junto a importes que
 *    tienen que quedarse tal cual;
 * 6. etiquetas con el valor en minúscula o en la línea siguiente;
 * 7. clientes del registro llamados «España» y «Despacho Profesional S.L.»,
 *    que no pueden bloquear ningún envío;
 * 8. apellidos compuestos con guion, nombrados luego por una sola parte;
 * 9. una «d.» de apartado, que no es un tratamiento: ni bloquea ni se tapa.
 */
const chr = (code: number) => String.fromCharCode(code);
const NL = chr(10);
const TAB = chr(9);
/** Invisibles de formato (Cf): ancho cero, no unión, unión, unión de palabra, guion blando y BOM. */
const INVISIBLE = [0x200b, 0x200c, 0x200d, 0x2060, 0x00ad, 0xfeff].map(chr);
/** Espacios (Zs) que no son el normal. */
const ODD_SPACES = [0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2008, 0x200a, 0x205f, 0x3000].map(chr);
const MORE_FORMS = ["S.L.P.", "SLP", "S.A.L.", "S.C.P.", "S.L.N.E.", "S.L.L.", "s.l.", "s.a.", "Sociedad Limitada", "Sociedad Anónima", "Sociedad Cooperativa", "Comunidad de Bienes"];
const FORM_NAMES = ["Quimera Ficticia", "Construcciones Ficticias", "Talleres Inventados", "Cerámicas Supuestas"];
const HYPHEN_FIRST = ["Gumersinda", "Pancracio", "Escolástica", "Hermenegildo"];
const HYPHEN_LAST = ["Valdequimera", "Fontefigurada", "Torreficticia", "Casasupuesta", "Monteinventado", "Riopostizo"];
const PHONE_WORDS = ["Tel.", "Teléfono:", "Móvil", "Phone:", "Fax"];
/** Importes, una fecha y un pedido con forma de identificador: tienen que salir tal cual. */
const AMOUNTS = "Importe: 12.345.678,91 € y 281234567891,50 €. Fecha: 28/12/2024. Pedido 1234567.";
/** Clientes del registro con nombres que también están en el texto fijo del sistema o son muy corrientes. */
const COMMON_CLIENTS: ClientRecord[] = [{ name: "España" }, { name: "Despacho Profesional S.L.", kind: "organization" }];

/** Un caso de un punto: su línea, lo que no puede salir y lo que tiene que salir igual. */
type Part = { item: string; line: string; secrets: string[]; keep?: string[] };
type JudgmentDoc = { text: string; parts: Part[]; saved: ClientRecord };

const hasDigit = (s: string) => [...s].some((c) => c >= "0" && c <= "9");
const rotate = <T>(i: number, variants: readonly (() => T)[]): T => (variants[i % variants.length] as () => T)();
/** Las cifras de un DNI en tres grupos: «12 345 678» o «1 234 567». */
const dniGroups = (digits: string) => {
  const head = digits.length - 6;
  return [digits.slice(0, head), digits.slice(head, head + 3), digits.slice(head + 3)];
};

const badTaxId = (i: number): Part => {
  const typo = gen.dni().invalid;
  const digits = typo.slice(0, -1);
  const letter = typo.slice(-1);
  const [a, b, c] = dniGroups(digits);
  const cf = () => pick(INVISIBLE);
  const sp = () => pick(ODD_SPACES);
  const many = () => " ".repeat(4 + int(3));
  const dni = (line: string): Part => ({ item: "1", line, secrets: [typo, digits] });
  return rotate(i, [
    () => dni(`DNI${cf()}${digits}${cf()}${letter}, pendiente.`),
    () => dni(`DNI${cf()}${digits.slice(0, 4)}${cf()}${digits.slice(4)}${letter} sin verificar.`),
    () => dni(`DNI ${digits}${cf()}${letter}${cf()}pendiente.`),
    () => dni(`DNI ${a}${sp()}${b}${sp()}${c}${sp()}${letter}, pendiente.`),
    () => dni(`DNI${TAB}${digits}${TAB}${letter}, pendiente.`),
    () => dni(`DNI ${a}${many()}${b}${many()}${c}${many()}${letter}, pendiente.`),
    () => {
      const nie = gen.nie().invalid;
      return { item: "1", line: `NIE ${nie.charAt(0)}${many()}${nie.slice(1, -1)}${many()}${nie.slice(-1)}, pendiente.`, secrets: [nie, nie.slice(1, -1)] };
    },
  ]);
};

const longLabel = (i: number): Part => {
  const naf = nafInvalid();
  return rotate(i, [
    () => ({ item: "2", line: `NAF: ${naf} Grupo de cotización ${1 + int(10)}, contrato indefinido a jornada completa`, secrets: [naf] }),
    () => {
      const hc = `HC-2026-${digitsOf(6)}`;
      return { item: "2", line: `Nº historia clínica: ${hc} Servicio de Cardiología, revisión anual programada`, secrets: [hc] };
    },
    () => {
      const spaced = naf.split("/").join(" ");
      return { item: "2", line: `NUSS ${spaced} (régimen general, desde el 1 de marzo de 2020)`, secrets: [spaced] };
    },
    () => {
      const typo = gen.dni().invalid;
      return { item: "2", line: `DNI/NIF: ${typo}, expedido en Villaquimera de Abajo el 3 de mayo de 2019`, secrets: [typo] };
    },
  ]);
};

const legalForm = (i: number): Part => {
  const form = MORE_FORMS[i % MORE_FORMS.length] as string;
  const name = pick(FORM_NAMES);
  const company = `${name} ${form}`;
  return {
    item: "3",
    line: `Pagar a ${company} hoy.${NL}Más abajo, ${name} confirma el pedido. Ficha: ${name.toUpperCase()}.`,
    secrets: [company, name, name.toUpperCase()],
  };
};

const oddPhone = (i: number): Part => {
  const phone = (line: string, number: string, local: string): Part => ({ item: "4", line, secrets: [number, local] });
  return rotate(i, [
    () => {
      const local = `${digitsOf(3)} ${digitsOf(2)} ${digitsOf(2)}`;
      const number = `(9${1 + int(8)}) ${local}`;
      return phone(`Llamar al ${number} mañana.`, number, local);
    },
    () => {
      const local = `${digitsOf(3)} ${digitsOf(2)} ${digitsOf(2)}`;
      const number = `(+34) 9${1 + int(8)} ${local}`;
      return phone(`Teléfono: ${number}.`, number, local);
    },
    () => {
      const local = `${digitsOf(2)} ${digitsOf(2)} ${digitsOf(2)}`;
      const number = `(9${1 + int(8)}${int(10)}) ${local}`;
      return phone(`Oficina ${number}.`, number, local);
    },
    () => {
      const local = `${digitsOf(4)} ${digitsOf(4)}`;
      const number = `00 44 20 ${local}`;
      return phone(`Llamar al ${number}.`, number, local);
    },
    () => {
      const local = digitsOf(8);
      const number = `00-49 30 ${local}`;
      return phone(`Fax ${number}.`, number, local);
    },
    () => {
      const local = digitsOf(10);
      const number = `00${pick(["44", "49", "33"])}${local}`;
      return phone(`${pick(PHONE_WORDS)} ${number}`, number, local);
    },
  ]);
};

const wrongCheck = (i: number): Part => {
  const withAmounts = (line: string, secret: string): Part => ({ item: "5", line: `${line}${NL}${AMOUNTS}`, secrets: [secret], keep: [AMOUNTS] });
  return rotate(i, [
    () => {
      const cif = gen.cif().invalid;
      return withAmounts(`La sociedad ${cif} firma.`, cif);
    },
    () => {
      const cif = gen.cif().invalid;
      return withAmounts(`Sociedad con CIF ${cif.charAt(0)}-${cif.slice(1, 8)}-${cif.slice(8)}.`, cif);
    },
    () => {
      const klm = gen.nifKlm().invalid;
      return withAmounts(`Extranjero con NIF ${klm}.`, klm);
    },
    () => {
      const nuss = gen.nuss().invalid;
      return withAmounts(`Trabajador afiliado ${nuss.slice(0, 2)} ${nuss.slice(2, 10)} ${nuss.slice(10)} desde marzo.`, nuss);
    },
    () => {
      const nuss = gen.nuss().invalid;
      return withAmounts(`Afiliación ${nuss.slice(0, 2)}/${nuss.slice(2, 10)}/${nuss.slice(10)}.`, nuss);
    },
    () => {
      const nuss = gen.nuss().invalid;
      return withAmounts(`Afiliación ${nuss}.`, nuss);
    },
  ]);
};

const lowerOrNextLine = (i: number): Part => {
  const n = 1 + int(90);
  const value = (line: string, secret: string, more: string[] = []): Part => ({ item: "6", line, secrets: [secret, ...more] });
  return rotate(i, [
    () => {
      const v = `c/ ${pick(["inventada", "ficticia", "supuesta"])} ${n}, ${1 + int(6)}º ${pick(["A", "B"])}`;
      return value(`Domicilio: ${v}`, v);
    },
    () => {
      const v = `avda. de la ${pick(["Ficción", "Quimera", "Suposición"])} ${n}`;
      return value(`Dirección: ${v}`, v);
    },
    () => {
      const v = pick(["talleres supuestos del sur", "quimera logística ficticia", "figurados del norte"]);
      return value(`Empresa: ${v}`, v);
    },
    () => {
      const p = rareName();
      const upper = p.full.toUpperCase();
      return value(`Trabajador:${NL}${upper}${NL}Recibí, ${p.first}.`, upper, [p.full, p.first]);
    },
    () => {
      const v = `Calle Inventada ${n}, bajo`;
      return value(`Domicilio:${NL}   ${v}`, v);
    },
    () => {
      const naf = nafInvalid();
      return value(`NAF:${NL}${naf}`, naf);
    },
  ]);
};

const hyphenSurname = (): { part: Part; saved: ClientRecord } => {
  const first = pick(HYPHEN_FIRST);
  const h1 = pick(HYPHEN_LAST);
  let h2 = pick(HYPHEN_LAST);
  while (h2 === h1) h2 = pick(HYPHEN_LAST);
  const full = `${first} ${h1}-${h2}`;
  return {
    part: { item: "8", line: `La Sra. ${h2} llamó; ${h1} lo confirma y ${full} firma.`, secrets: [full, `${h1}-${h2}`, h1, h2, first] },
    saved: { name: full, kind: "person" },
  };
};

const honorific = (i: number): Part => {
  const line = rotate(i, [() => "Según el apartado d. El plazo vence el lunes.", () => "Ver la letra d. La cuota sube en enero."]);
  return { item: "9", line, secrets: [], keep: [line] };
};

const makeJudgmentDoc = (i: number): JudgmentDoc => {
  const { part: hyphen, saved } = hyphenSurname();
  const parts: Part[] = [
    badTaxId(i),
    longLabel(i),
    legalForm(i),
    oddPhone(i),
    wrongCheck(i),
    lowerOrNextLine(i),
    { item: "7", line: "Residente en España desde 2019; le lleva las cuentas Despacho Profesional S.L.", secrets: ["Despacho Profesional S.L."] },
    hyphen,
    honorific(i),
    { item: "importe", line: "Total: 1.250,00 €", secrets: [] },
  ];
  return { text: parts.map((p) => p.line).join(NL), parts, saved };
};

const evaluateJudgmentDocs = async (docs: JudgmentDoc[], detector?: NameDetector) => {
  const known = entitiesFromClients([...COMMON_CLIENTS, ...docs.map((d) => d.saved)]);
  const guard = createGuard({ knownEntities: () => known, createClient: echo, ...(detector ? { detector } : {}) });
  let identifiers = 0;
  let leakedSecrets = 0;
  let blocked = 0;
  let roundTripFailures = 0;
  let placeholders = 0;
  let amountsKept = 0;
  let keptChanged = 0;
  const leaksByItem: Record<string, number> = {};
  const blockedBy: Record<string, number> = {};
  for (const doc of docs) {
    let out: string;
    let answer: string;
    try {
      const result = await guard.send({ text: doc.text, instruction: INSTRUCTION, model: "modelo-ficticio" }, { apiKey: "clave-ficticia" });
      out = result.prompt;
      answer = result.answer;
    } catch (error) {
      blocked++;
      const why = error instanceof GuardError ? `${error.code}/${error.reason}` : String(error);
      blockedBy[why] = (blockedBy[why] ?? 0) + 1;
      continue;
    }
    identifiers += findIdentifiers(out).length;
    const outPlain = plain(out);
    const outCompact = compact(out);
    for (const part of doc.parts) {
      // Sin separadores solo para lo que lleva cifras: «Figurado» no es una fuga dentro de «Figurados».
      const leaks = part.secrets.filter((s) => containsWords(outPlain, s) || (hasDigit(s) && compact(s).length >= 6 && outCompact.includes(compact(s)))).length;
      leakedSecrets += leaks;
      if (leaks > 0) leaksByItem[part.item] = (leaksByItem[part.item] ?? 0) + leaks;
      keptChanged += (part.keep ?? []).filter((k) => !out.includes(k)).length;
    }
    if (answer !== composePrompt(INSTRUCTION, doc.text)) roundTripFailures++;
    placeholders += Object.values(countPlaceholders(out)).reduce((a, b) => a + b, 0);
    if (out.includes("Total: 1.250,00 €")) amountsKept++;
  }
  return { documents: docs.length, identifiers, leakedSecrets, leaksByItem, blocked, blockedBy, roundTripFailures, keptChanged, placeholders, amountsKept };
};

describe("evaluación de fugas: lo que quedaba del juicio final (P10)", () => {
  const docs = Array.from({ length: 84 }, (_, i) => makeJudgmentDoc(i));

  it("el evaluador busca lo que de verdad está en cada documento", () => {
    for (const doc of docs) {
      for (const part of doc.parts) {
        for (const s of part.secrets) expect(containsWords(doc.text, s) || compact(doc.text).includes(compact(s)), s).toBe(true);
        for (const k of part.keep ?? []) expect(doc.text).toContain(k);
      }
    }
  });

  it("84 documentos con un caso de cada punto: cero fugas, ningún bloqueo, importes y apartados tal cual, vuelta exacta", async () => {
    const r = await evaluateJudgmentDocs(docs);
    console.log("Evaluación de fugas (juicio final, sin detector):", JSON.stringify(r));
    expect(r).toMatchObject({ identifiers: 0, leakedSecrets: 0, blocked: 0, roundTripFailures: 0, keptChanged: 0, amountsKept: docs.length });
  });

  it("con el detector de nombres de verdad (14 documentos): igual", async () => {
    const r = await evaluateJudgmentDocs(docs.slice(0, 14), createRampartEdgeDetector());
    console.log("Evaluación de fugas (juicio final, con detector):", JSON.stringify(r));
    expect(r).toMatchObject({ identifiers: 0, leakedSecrets: 0, blocked: 0, roundTripFailures: 0, keptChanged: 0, amountsKept: 14 });
  }, 120_000);
});
