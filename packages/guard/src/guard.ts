import Anthropic from "@anthropic-ai/sdk";
import { NameDetectorError, type NameDetector } from "@pseudoanon/name-detector";
import {
  createPseudonymizer,
  findIdentifiers,
  findPlaceholders,
  PseudonymizationError,
  type FindingKind,
  type KnownEntity,
  type PseudonymizationSession,
  type Pseudonymizer,
} from "@pseudoanon/pseudonymizer";
import { findPostalAddresses } from "./addresses.js";
import { findLabeledValues } from "./labels.js";
import { personForms } from "./known-entities.js";
import { identifierOrigin, Origins, REGISTRY_ORIGIN, type MarkMethod, type Origin } from "./provenance.js";
import { findLegalFormCompanies, withoutLegalForm } from "./org-names.js";
import { assertDetectedRemoved, entitiesFromDetections, normaliseText } from "./detected-names.js";
import { SYSTEM_PROMPT } from "./notices.js";

/*
 * El único sitio desde el que se llama a la IA (lo comprueba
 * `single-choke-point.test.ts`). Las ideas vienen de `model-guard`
 * (email-legaltech), simplificadas para una sola forma de petición:
 *
 * 1. el detector local busca nombres y direcciones que no están en el
 *    registro, en el documento y en la instrucción;
 * 2. la sesión del seudonimizador sustituye registro, identificadores,
 *    detecciones y marcas manuales por marcadores (`{{PERSON_1}}`);
 * 3. se comprueba lo que va a salir, tal cual: la última pasada del
 *    seudonimizador (`assertClean`), que no quede nada de lo detectado
 *    (`assertDetectedRemoved`) y que la vuelta sea exacta;
 * 4. solo entonces se llama a la IA, con una petición que construye este
 *    paquete (quien llama no puede añadir campos);
 * 5. la respuesta se restaura en local.
 *
 * Si algo falla antes de llamar, no sale nada (fallo cerrado). Los mensajes de
 * error nunca llevan los valores: acaban en los registros.
 */

export type MessageParams = Anthropic.MessageCreateParamsNonStreaming;
export type RequestOptions = NonNullable<Parameters<Anthropic["messages"]["create"]>[1]>;

/** Lo único del SDK que usa este paquete. El de verdad lo cumple; los tests pasan uno falso. */
export interface MessagesClient {
  readonly messages: {
    create(params: MessageParams, options?: RequestOptions): PromiseLike<Anthropic.Message>;
  };
}

export type GuardErrorCode =
  /** La petición no tiene la forma esperada: no ha salido nada. */
  | "invalid_request"
  /** No se pudo detectar, tapar o comprobar: no ha salido nada. */
  | "protection_failed"
  /** Lo que saldría ya no es lo que enseñó la vista previa: no ha salido nada. */
  | "preview_mismatch"
  /** Falta la clave de la IA: no ha salido nada. */
  | "not_configured"
  /** La petición salió (tapada) y la IA respondió con un error o no respondió. */
  | "model_failed"
  /** La respuesta llegó, pero no se pudo restaurar. */
  | "restore_failed"
  /** No se pudo apuntar el envío antes de hacerlo (`beforeSend`): no ha salido nada. */
  | "log_failed";

const MESSAGES: Readonly<Record<GuardErrorCode, string>> = {
  invalid_request: "Request not sent: invalid request.",
  protection_failed: "Request not sent: pseudonymization failed.",
  preview_mismatch: "Request not sent: the outgoing text differs from the preview.",
  not_configured: "Request not sent: no API key configured.",
  model_failed: "The model call failed.",
  restore_failed: "Response received but placeholders could not be restored.",
  log_failed: "Request not sent: it could not be logged first.",
};

export class GuardError extends Error {
  readonly code: GuardErrorCode;
  /** El motivo técnico, sin valores: el código del seudonimizador o del detector, si fueron ellos. */
  readonly reason: string;
  readonly kinds: readonly FindingKind[];
  readonly count: number;
  /** El código HTTP de la IA, si respondió con un error. */
  readonly status: number | undefined;
  /** Lo que salió, ya tapado, cuando la IA falló después de enviarlo (`model_failed`). */
  readonly sentPrompt: string | undefined;

  constructor(code: GuardErrorCode, cause?: unknown, sentPrompt?: string) {
    const reason =
      cause instanceof PseudonymizationError || cause instanceof NameDetectorError
        ? cause.code
        : cause instanceof Reason
          ? cause.reason
          : "unexpected";
    super(`${MESSAGES[code]} (${reason})`);
    this.name = "GuardError";
    this.code = code;
    this.reason = reason;
    this.kinds = cause instanceof PseudonymizationError ? cause.kinds : [];
    this.count = cause instanceof PseudonymizationError ? cause.count : 0;
    const status = (cause as { status?: unknown } | undefined)?.status;
    this.status = typeof status === "number" ? status : undefined;
    this.sentPrompt = sentPrompt;
  }
}

/** Un motivo interno con nombre, para que el error diga por qué sin llevar datos. */
class Reason extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

export type ManualKind = "person" | "organization" | "address" | "other";

/** Una palabra o frase que la persona marca para que se tape. */
export interface ManualMark {
  value: string;
  kind?: ManualKind;
}

export interface PreviewInput {
  text: string;
  instruction?: string;
  /** Lo que la persona marca a mano para taparlo. */
  manual?: readonly ManualMark[];
  /**
   * Lo detectado que la persona desmarca. Solo cuenta para lo que encontró el
   * detector o una marca manual: un identificador válido o un cliente del
   * registro siguen tapados aunque estén aquí.
   */
  ignored?: readonly string[];
}

export interface SendInput extends PreviewInput {
  instruction: string;
  model: string;
  maxTokens?: number;
  /** Lo que enseñó la vista previa (`Preview.prompt`). Si lo que saldría no es eso, no sale nada. */
  expectedPrompt?: string;
}

export interface SendOptions {
  apiKey: string;
  /**
   * Solo la señal (`signal`), los reintentos (`maxRetries`) y el tiempo de
   * espera (`timeout`), en un objeto plano; al SDK le llega una copia nueva con
   * esos tres valores. Cualquier otra (`body`, `query`, `headers`…) cambiaría
   * lo que sale sin pasar por el seudonimizador: la petición no sale.
   */
  requestOptions?: RequestOptions;
  /**
   * Se llama con lo que va a salir, ya comprobado, justo antes de llamar a la
   * IA (para apuntarlo en el registro de envíos). Si falla, no sale nada.
   */
  beforeSend?: (outgoing: Outgoing) => Promise<void>;
}

/** Lo que sale hacia la IA: solo texto tapado. */
export interface Outgoing {
  prompt: string;
  model: string;
  /** Cuántos marcadores de cada tipo lleva `prompt`. */
  counts: Record<string, number>;
}

export type MarkSource = "rule" | "registry" | "detected" | "manual";

/** Un dato tapado, con su sitio en el texto original. */
export interface Mark {
  start: number;
  end: number;
  value: string;
  category: string;
  placeholder: string;
  source: MarkSource;
  /** Si la persona puede desmarcarlo. Los identificadores y los clientes del registro, no. */
  removable: boolean;
  /** Cómo se encontró (solo para enseñarlo en este equipo; nunca sale hacia la IA). */
  method: MarkMethod;
  /** El motivo, en español: «DNI con letra de control válida», «Tras «Trabajador:»»… */
  reason: string;
  label?: string;
  confidence?: number;
}

export interface Preview {
  /** El documento tal como sale. */
  masked: string;
  /** La instrucción tal como sale. */
  maskedInstruction: string;
  /** El mensaje entero que saldría: instrucción y documento, ya tapados. */
  prompt: string;
  marks: Mark[];
  /** Cuántos datos se tapan de cada tipo (`PERSON`, `TAX_ID`…), contando cada aparición. */
  counts: Record<string, number>;
}

export interface RestoredMark {
  start: number;
  end: number;
  value: string;
  category: string;
}

export interface SendResult {
  model: string;
  prompt: string;
  masked: string;
  maskedInstruction: string;
  /** La respuesta con los datos de vuelta. */
  answer: string;
  restoredMarks: RestoredMark[];
  /** Marcadores de la respuesta que esta petición no generó: quedan tal cual. */
  unresolved: string[];
  stopReason: string | null;
}

export interface Guard {
  preview(input: PreviewInput): Promise<Preview>;
  send(input: SendInput, options: SendOptions): Promise<SendResult>;
}

export interface GuardOptions {
  /** Los valores del registro. Mientras devuelva el mismo array, se reutiliza lo ya preparado. */
  knownEntities: () => readonly KnownEntity[];
  /** El detector local de nombres. Si falla, no sale nada. */
  detector?: NameDetector;
  /** Lo que no se tapa aunque el detector lo marque (el nombre de la propia oficina). */
  isProtectedName?: (text: string) => boolean;
  /** Por defecto, el SDK de Anthropic. Los tests pasan uno falso. */
  createClient?: (apiKey: string) => MessagesClient;
}

export const MAX_TEXT_CHARS = 200_000;
export const MAX_INSTRUCTION_CHARS = 4_000;
export const DEFAULT_MAX_TOKENS = 4_096;
const MAX_TOKENS_LIMIT = 32_000;
const MAX_MARKS = 500;
const MAX_MARK_CHARS = 200;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,99}$/;
const API_KEY = /^[\x21-\x7e]{1,300}$/;
const MANUAL_KINDS: ReadonlySet<string> = new Set<ManualKind>(["person", "organization", "address", "other"]);
const PREVIEW_KEYS: ReadonlySet<string> = new Set(["text", "instruction", "manual", "ignored"]);
const SEND_KEYS: ReadonlySet<string> = new Set([...PREVIEW_KEYS, "model", "maxTokens", "expectedPrompt"]);
const REQUEST_OPTION_KEYS: ReadonlySet<PropertyKey> = new Set(["signal", "maxRetries", "timeout"]);
/** La dirección de la API, fija: una variable de entorno no puede desviar la petición. */
const ANTHROPIC_BASE_URL = "https://api.anthropic.com";

const invalid = (reason: string) => new GuardError("invalid_request", new Reason(reason));

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
};

const isString = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;

type Checked = { text: string; instruction: string; manual: ManualMark[]; ignored: Set<string> };

/** La entrada, revisada: solo campos conocidos y con la forma esperada. */
const checkInput = (input: unknown, allowed: ReadonlySet<string>): Checked => {
  if (!isPlainObject(input)) throw invalid("input");
  for (const key of Object.keys(input)) if (!allowed.has(key)) throw invalid("unknown_field");
  const { text, instruction = "", manual = [], ignored = [] } = input;
  if (!isString(text, MAX_TEXT_CHARS)) throw invalid("text");
  if (!isString(instruction, MAX_INSTRUCTION_CHARS)) throw invalid("instruction");
  if (!Array.isArray(manual) || manual.length > MAX_MARKS) throw invalid("manual");
  const marks = manual.map((m: unknown): ManualMark => {
    if (!isPlainObject(m) || !isString(m["value"], MAX_MARK_CHARS)) throw invalid("manual");
    const kind = m["kind"] ?? "other";
    if (typeof kind !== "string" || !MANUAL_KINDS.has(kind)) throw invalid("manual");
    return { value: m["value"], kind: kind as ManualKind };
  });
  if (!Array.isArray(ignored) || ignored.length > MAX_MARKS || !ignored.every((v) => isString(v, MAX_TEXT_CHARS)))
    throw invalid("ignored");
  return { text, instruction, manual: marks, ignored: new Set(ignored as string[]) };
};

/** Una señal de cancelación, también de otro contexto (por eso no `instanceof`): el SDK solo la escucha. */
const isAbortSignal = (value: unknown): boolean =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { aborted?: unknown }).aborted === "boolean" &&
  typeof (value as { addEventListener?: unknown }).addEventListener === "function";

/**
 * Las opciones que pasan al SDK: las que no llevan datos. El SDK mezcla las
 * demás con la petición (`body` la sustituye entera; `query` y `headers` se
 * suman) y las lee aunque estén en el prototipo o detrás de un getter. Por eso
 * solo se aceptan objetos planos con propiedades de datos conocidas, y al SDK
 * le llega un objeto nuevo, sin prototipo.
 */
const checkRequestOptions = (options: unknown): RequestOptions | undefined => {
  if (options === undefined) return undefined;
  if (!isPlainObject(options)) throw invalid("request_options");
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of Reflect.ownKeys(options)) {
    const descriptor = Object.getOwnPropertyDescriptor(options, key);
    if (!REQUEST_OPTION_KEYS.has(key) || descriptor === undefined || !("value" in descriptor)) throw invalid("request_options");
    const value: unknown = descriptor.value;
    if (value === undefined) continue;
    const ok = key === "signal" ? isAbortSignal(value) : typeof value === "number" && Number.isFinite(value) && value >= 0;
    if (!ok) throw invalid("request_options");
    out[key as string] = value;
  }
  return out as RequestOptions;
};

/** El mensaje que sale: la instrucción y, aparte, el documento. */
export const composePrompt = (instruction: string, text: string): string =>
  `${instruction.trim()}\n\n<documento>\n${text}\n</documento>`;

/**
 * Lo que tiene forma de DNI o NIE aunque su letra no cuadre («12345678A»):
 * una errata sigue identificando a alguien, y tapar de más se restaura. Con
 * siete cifras también: así se escriben los DNI sin el cero delante. La
 * letra va pegada, tras un guion o un punto o, si es mayúscula, tras un
 * espacio («12345678 a Hacienda» no). Las cifras pueden ir en grupos de millar
 * con puntos o espacios («12.345.678-A», «12 345 678 A») y la X, Y o Z, seguida
 * de un guion, un punto o un espacio («X 1234567 A»). Donde cabe un espacio
 * cabe cualquier tramo de espacios de Unicode (Zs) o tabuladores, por largo
 * que sea («12     345     678 A», «12345678», tabulador, «A»). Los
 * caracteres invisibles de formato (Cf) pueden ir entre las cifras o en los
 * separadores sin cortar la forma; junto a una palabra, la separan de ella
 * («DNI», invisible, «12345678A»).
 *
 * Se devuelve cada forma tal como está escrita (`raw`) y compacta y en
 * mayúsculas (`compact`): la escrita se tapa letra a letra, con sus
 * invisibles, y la compacta encuentra las demás apariciones con otros
 * separadores.
 */
const CF = "\\p{Cf}*";
const SHAPE_SPACES = `${CF}(?:[\\t\\p{Zs}]${CF})+`;
const SHAPE_THOUSANDS = `(?:${CF}\\.${CF}|${SHAPE_SPACES})`;
const SHAPE_GROUPS = `(?:${SHAPE_THOUSANDS}\\d(?:${CF}\\d){2}){2}`;
const TAX_ID_SHAPE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:\\d(?:${CF}\\d){6,7}|\\d(?:${CF}\\d)?${SHAPE_GROUPS}|` +
    `[XYZxyz](?:${CF}[-.]${CF}|${SHAPE_SPACES}|${CF})(?:\\d(?:${CF}\\d){6}|\\d${SHAPE_GROUPS}))` +
    `(?:${CF}(?:[-.]${CF})?[A-Za-z]|${SHAPE_SPACES}[A-Z])(?![\\p{L}\\p{N}])`,
  "gu",
);
const compactId = (value: string): string => value.replace(/[\s.\-/\p{Cf}]/gu, "").toUpperCase();

/**
 * Otras formas de identificador con el control equivocado (P10-5): una errata
 * sigue identificando. CIF (letra de sociedad, siete cifras y control) y NIF
 * de las letras K, L y M, con un guion, un punto o espacios entre los trozos;
 * NUSS (dos, ocho y dos cifras, juntas o separadas por espacios, «/», «-» o
 * «.»). Nunca un importe: no puede ir pegado a otra cifra, a una coma o punto
 * decimal ni seguido de «€» o «euros».
 */
const SHAPE_PART = `(?:${CF}[-./]${CF}|${SHAPE_SPACES}|${CF})`;
const CIF_SHAPE = new RegExp(
  `(?<![\\p{L}\\p{N}])[ABCDEFGHJNPQRSUVWabcdefghjnpqrsuvw]${SHAPE_PART}\\d(?:${CF}\\d){6}${SHAPE_PART}[0-9A-Ja-j](?![\\p{L}\\p{N}])`,
  "gu",
);
const KLM_SHAPE = new RegExp(
  `(?<![\\p{L}\\p{N}])[KLMklm]${SHAPE_PART}\\d(?:${CF}\\d){6}${SHAPE_PART}[A-Za-z](?![\\p{L}\\p{N}])`,
  "gu",
);
const NUSS_SHAPE = new RegExp(
  `(?<![\\p{L}\\p{N}]|\\p{N}[.,])\\d(?:${CF}\\d)${SHAPE_PART}\\d(?:${CF}\\d){7}${SHAPE_PART}\\d(?:${CF}\\d)(?![\\p{L}\\p{N}]|[.,]\\p{N})`,
  "gu",
);
const MONEY_AFTER = /^\s?(?:€|eur(?:os?)?(?!\p{L}))/iu;

export interface IdShape {
  /** Tal como está escrito, con sus espacios e invisibles. */
  raw: string;
  /** Sin separadores y en mayúsculas («12345678A»). */
  compact: string;
  kind: "tax_id" | "other";
  reason: string;
}

const SHAPES: readonly { pattern: RegExp; kind: IdShape["kind"]; reason: string }[] = [
  { pattern: TAX_ID_SHAPE, kind: "tax_id", reason: "Forma de DNI o NIE (también con la letra equivocada)" },
  { pattern: CIF_SHAPE, kind: "tax_id", reason: "Forma de CIF (también con el control equivocado)" },
  { pattern: KLM_SHAPE, kind: "tax_id", reason: "Forma de NIF (K, L o M; también con la letra equivocada)" },
  { pattern: NUSS_SHAPE, kind: "other", reason: "Forma de n.º de la Seguridad Social (también con el control equivocado)" },
];

/** Las formas de identificador del texto, aunque su control no cuadre. */
export const idShapes = (text: string): IdShape[] =>
  SHAPES.flatMap(({ pattern, kind, reason }) =>
    [...text.matchAll(pattern)]
      .filter((m) => !MONEY_AFTER.test(text.slice(m.index + m[0].length, m.index + m[0].length + 8)))
      .map((m) => ({ raw: m[0], compact: compactId(m[0]), kind, reason })),
  );

/**
 * Las entidades de las formas encontradas: la compacta como código (con otros
 * separadores también cuenta) y, si se escribió con separadores o invisibles,
 * también la escrita tal cual (`literal`), para taparla exacta aunque un
 * invisible la pegue a la palabra de al lado. La comprobación final busca las
 * dos.
 */
const shapeEntities = (shapes: readonly IdShape[]): KnownEntity[] => {
  const out: KnownEntity[] = [];
  const seen = new Set<string>();
  for (const { raw, compact, kind } of shapes) {
    const forms: KnownEntity[] = [{ kind, value: compact }];
    if (raw !== compact) forms.push({ kind, value: raw, literal: true });
    for (const entity of forms) {
      const key = `${entity.kind} ${entity.value} ${entity.literal === true ? "L" : "C"}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(entity);
    }
  }
  return out;
};

const FULL_PLACEHOLDER = /^\{\{[A-Z_]+_\d+\}\}$/;
const shapeOrigin = (reason: string): Origin => ({ method: "rule", reason, removable: false });

const categoryOf = (canonical: string): string => canonical.replace(/_\d+$/, "");

/** Cuántos marcadores de cada tipo lleva un texto. */
export const countPlaceholders = (text: string): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const p of findPlaceholders(text)) {
    const category = categoryOf(p.canonical);
    counts[category] = (counts[category] ?? 0) + 1;
  }
  return counts;
};

/**
 * Las marcas de un texto ya tapado, con su sitio en el original, y el original
 * reconstruido a partir de ellas. Un marcador que no dio la sesión (venía
 * escrito en la entrada) es texto normal.
 */
const marksOf = (masked: string, session: PseudonymizationSession): { marks: RestoredMark[]; placeholders: string[]; text: string } => {
  const marks: RestoredMark[] = [];
  const placeholders: string[] = [];
  let text = "";
  let last = 0;
  for (const p of findPlaceholders(masked)) {
    const restored = session.unmask(p.raw);
    if (restored.unresolved.length > 0) continue;
    text += masked.slice(last, p.start);
    const start = text.length;
    text += restored.text;
    marks.push({ start, end: text.length, value: restored.text, category: categoryOf(p.canonical) });
    placeholders.push(p.raw);
    last = p.end;
  }
  return { marks, placeholders, text: text + masked.slice(last) };
};

export const createGuard = (options: GuardOptions): Guard => {
  const createClient =
    options.createClient ??
    ((apiKey: string): MessagesClient => new Anthropic({ apiKey, authToken: null, baseURL: ANTHROPIC_BASE_URL }));

  // Preparar miles de valores cuesta decenas de milisegundos: una vez por versión del registro.
  let prepared: { entities: readonly KnownEntity[]; pseudonymizer: Pseudonymizer } | undefined;
  const pseudonymizerFor = (entities: readonly KnownEntity[]): Pseudonymizer => {
    if (prepared?.entities !== entities) prepared = { entities, pseudonymizer: createPseudonymizer({ knownEntities: entities }) };
    return prepared.pseudonymizer;
  };

  /** Lo que marca el detector, como valores de la petición, y su confianza para explicarlo. */
  const detectedIn = async (text: string, origins: Origins): Promise<KnownEntity[]> => {
    if (options.detector === undefined || text === "") return [];
    const spans = await options.detector.detect(text);
    const entities = entitiesFromDetections(text, spans, options.isProtectedName);
    // Cada tramo por separado, solo para saber qué confianza dio a cada valor.
    for (const span of spans) {
      const values = entitiesFromDetections(text, [span], options.isProtectedName).map((e) => e.value);
      origins.add(values, { method: "detector", reason: `IA local (confianza ${Math.round(span.score * 100)} %)`, confidence: span.score, removable: true });
    }
    return entities;
  };

  /** Cómo se encontró una marca: identificador con control, registro o lo apuntado al preparar la petición. */
  const originOf = (value: string, base: Pseudonymizer, origins: Origins, shapes: ReadonlyMap<string, string>): Origin => {
    const identifier = findIdentifiers(value)[0];
    if (identifier !== undefined) return identifierOrigin(identifier.kind);
    const shapeReason = shapes.get(compactId(value));
    if (shapeReason !== undefined) return shapeOrigin(shapeReason);
    // Del registro, si el registro tapa el dato entero; si solo tapa una parte («Quimera» de otro cliente), manda lo que lo encontró entero.
    const byRegistry = base.createSession().mask(value);
    if (FULL_PLACEHOLDER.test(byRegistry)) return REGISTRY_ORIGIN;
    const found = origins.of(value);
    if (found !== undefined) return found;
    return byRegistry !== value ? REGISTRY_ORIGIN : { method: "detector", reason: "Encontrado en este equipo", removable: true };
  };

  const prepare = async (input: Checked): Promise<{ session: PseudonymizationSession; preview: Preview }> => {
    try {
      const { text, instruction, manual, ignored } = input;
      const keep = (e: KnownEntity) => !ignored.has(e.value);
      const origins = new Origins();
      const detected = [...(await detectedIn(text, origins)), ...(await detectedIn(instruction, origins))].filter(keep);
      const manualEntities: KnownEntity[] = manual
        .filter((m) => m.value.trim() !== "")
        .map((m) => ({ kind: m.kind ?? "other", value: m.value.trim(), literal: true }))
        .filter(keep);
      origins.add(
        manualEntities.map((m) => m.value),
        { method: "manual", reason: "Marcado a mano", removable: true },
      );
      // Formas de identificador aunque su control no cuadre (DNI, NIE, CIF, NIF K/L/M y NUSS): no se pueden desmarcar.
      const shapeFound = [...idShapes(text), ...idShapes(instruction)];
      const shapes = new Map(shapeFound.map((f) => [f.compact, f.reason]));
      // Código postal y población: dirección, la marque o no el detector.
      const postal = [...findPostalAddresses(text), ...findPostalAddresses(instruction)]
        .map((value): KnownEntity => ({ kind: "address", value, literal: true }))
        .filter(keep);
      origins.add(
        postal.map((p) => p.value),
        { method: "rule", reason: "Código postal y población", removable: true },
      );
      // Lo que va tras una etiqueta del documento («Trabajador:», «D.», «NAF:»…), en todo el texto y, si es una persona, también en sus formas sueltas.
      const labeled = [...findLabeledValues(text), ...findLabeledValues(instruction)]
        .map((l): KnownEntity => {
          const origin: Origin = { method: "label", reason: `Tras «${l.label}»`, label: l.label, removable: true };
          if (l.kind !== "person") {
            origins.add([l.value], origin);
            return { kind: l.kind, value: l.value, literal: true };
          }
          const forms = personForms(l.value);
          origins.add([l.value, ...forms.aliases, ...forms.capitalizedAliases], origin);
          return {
            kind: "person",
            value: l.value,
            literal: true,
            ...(forms.aliases.length > 0 ? { aliases: forms.aliases } : {}),
            ...(forms.capitalizedAliases.length > 0 ? { capitalizedAliases: forms.capitalizedAliases } : {}),
          };
        })
        .filter(keep);
      // Empresas con forma jurídica que no están en el registro: con y sin la forma, en cualquier mayúscula.
      const companies = [...new Set([...findLegalFormCompanies(text), ...findLegalFormCompanies(instruction)])]
        .map((value): KnownEntity => {
          const bare = withoutLegalForm(value);
          origins.add([value, bare], { method: "rule", reason: "Empresa con forma jurídica", removable: true });
          return { kind: "organization", value, ...(bare !== value && bare.length >= 3 ? { aliases: [bare] } : {}) };
        })
        .filter(keep);
      const extra = [
        ...shapeEntities(shapeFound),
        ...manualEntities,
        ...detected,
        ...postal,
        ...companies,
        ...labeled,
      ];
      const base = pseudonymizerFor(options.knownEntities());
      const session = base.createSession({ extraEntities: extra });
      const masked = session.mask(text);
      const maskedInstruction = session.mask(instruction);
      const prompt = composePrompt(maskedInstruction, masked);
      // La última pasada, sobre exactamente lo que va a salir.
      // El texto del sistema es nuestro y fijo (un test comprueba que no lleva datos): se mira solo lo que viene
      // de la persona. Si no, un cliente llamado «España» bloquearía todos los envíos.
      session.assertClean([prompt]);
      assertDetectedRemoved([prompt], extra, (p) => session.unmask(p).unresolved.length === 0);
      // Y la vuelta: restaurar lo tapado tiene que dar el original, byte a byte.
      const doc = marksOf(masked, session);
      if (doc.text !== text || marksOf(maskedInstruction, session).text !== instruction) throw new Reason("round_trip");
      const counts: Record<string, number> = {};
      const marks = doc.marks.map((m, i): Mark => {
        counts[m.category] = (counts[m.category] ?? 0) + 1;
        const origin = originOf(m.value, base, origins, shapes);
        const source: MarkSource =
          origin.method === "rule" ? "rule" : origin.method === "registry" ? "registry" : origin.method === "manual" ? "manual" : "detected";
        return { ...m, placeholder: doc.placeholders[i] ?? "", source, ...origin };
      });
      return { session, preview: { masked, maskedInstruction, prompt, marks, counts } };
    } catch (error) {
      throw new GuardError("protection_failed", error);
    }
  };

  const restore = (answer: string, session: PseudonymizationSession): Pick<SendResult, "answer" | "restoredMarks" | "unresolved"> => {
    try {
      const { marks, text } = marksOf(answer, session);
      const { text: expected, unresolved } = session.unmask(answer);
      if (text !== expected) throw new Reason("restore_mismatch");
      return { answer: text, restoredMarks: marks, unresolved };
    } catch (error) {
      throw new GuardError("restore_failed", error);
    }
  };

  return {
    async preview(input) {
      return (await prepare(checkInput(input, PREVIEW_KEYS))).preview;
    },

    async send(input, sendOptions) {
      const checked = checkInput(input, SEND_KEYS);
      const { model, maxTokens = DEFAULT_MAX_TOKENS, expectedPrompt } = input as SendInput;
      if (typeof model !== "string" || !MODEL_ID.test(model)) throw invalid("model");
      if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > MAX_TOKENS_LIMIT) throw invalid("max_tokens");
      if (checked.instruction.trim() === "") throw invalid("instruction");
      if (expectedPrompt !== undefined && typeof expectedPrompt !== "string") throw invalid("expected_prompt");
      if (!isPlainObject(sendOptions)) throw invalid("options");
      const apiKey: unknown = sendOptions.apiKey;
      if (typeof apiKey !== "string" || !API_KEY.test(apiKey)) throw new GuardError("not_configured");
      const requestOptions = checkRequestOptions(sendOptions.requestOptions);

      const { session, preview } = await prepare(checked);
      if (expectedPrompt !== undefined && expectedPrompt !== preview.prompt) throw new GuardError("preview_mismatch");

      if (sendOptions.beforeSend !== undefined) {
        try {
          await sendOptions.beforeSend({ prompt: preview.prompt, model, counts: countPlaceholders(preview.prompt) });
        } catch (error) {
          throw new GuardError("log_failed", error);
        }
      }

      // La petición entera la escribe este paquete: nada de quien llama sale sin pasar por la sesión.
      const params: MessageParams = {
        model,
        max_tokens: maxTokens,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: preview.prompt }],
      };
      let response: Anthropic.Message;
      try {
        response = await createClient(apiKey).messages.create(params, requestOptions);
      } catch (error) {
        throw new GuardError("model_failed", error, preview.prompt);
      }
      const content: readonly unknown[] = Array.isArray(response?.content) ? response.content : [];
      const raw = content
        .flatMap((b) =>
          isPlainObject(b) && b["type"] === "text" && typeof b["text"] === "string" ? [b["text"]] : [],
        )
        .join("\n\n");
      return {
        model,
        prompt: preview.prompt,
        masked: preview.masked,
        maskedInstruction: preview.maskedInstruction,
        ...restore(raw, session),
        stopReason: typeof response?.stop_reason === "string" ? response.stop_reason : null,
      };
    },
  };
};
