import {
  failClosed,
  PseudonymizationError,
  type FindingKind,
  type KnownEntityKind,
} from "./errors.js";
import {
  categoryOfKnownKind,
  createKnownValueMatcher,
  valueKey,
  type KnownEntity,
  type KnownValueMatcher,
} from "./known-values.js";
import { dropChars, INVISIBLE, mapBack } from "./mapped-text.js";
import { blankPlaceholders, findPlaceholders, formatPlaceholder } from "./placeholders.js";
import { findIdentifierCandidates, normalizeIdentifier, type IdentifierKind } from "./rules.js";
import { coverOverlapping } from "./spans.js";

export type PseudonymizerOptions = {
  knownEntities: readonly KnownEntity[];
  /** Los valores conocidos más cortos se ignoran: «Al» taparía media frase. Por defecto, 3. */
  minLength?: number;
};

export type SessionOptions = {
  /**
   * Valores conocidos solo de esta sesión (los nombres de una petición), además
   * de los del seudonimizador. Se preparan aparte: la base, que puede tener
   * miles de valores, no se reconstruye en cada petición. Con el mismo valor en
   * los dos sitios, manda el de la base.
   */
  extraEntities?: readonly KnownEntity[];
};

export type UnmaskResult = { text: string; unresolved: string[] };

export type PseudonymizationSession = {
  mask(text: string): string;
  unmask(text: string): UnmaskResult;
  maskDeep<T>(value: T): T;
  unmaskDeep<T>(value: T): { value: T; unresolved: string[] };
  /** Como `Pseudonymizer.assertClean`, contando también los valores de la sesión. */
  assertClean(textOrValue: unknown): void;
};

export type Pseudonymizer = {
  createSession(options?: SessionOptions): PseudonymizationSession;
  assertClean(textOrValue: unknown): void;
};

type Finding = { start: number; end: number; key: string; category: string; kind: FindingKind };

const CATEGORY_BY_IDENTIFIER: Readonly<Record<IdentifierKind, string>> = {
  dni: "TAX_ID",
  nie: "TAX_ID",
  nif: "TAX_ID",
  cif: "TAX_ID",
  nuss: "SOCIAL_SECURITY",
  iban: "IBAN",
  ccc: "BANK_ACCOUNT",
  email: "EMAIL",
  phone: "PHONE",
};

const KNOWN_KINDS: ReadonlySet<string> = new Set<KnownEntityKind>([
  "organization",
  "person",
  "tax_id",
  "email",
  "phone",
  "address",
  "other",
]);

/**
 * Tras sustituir, un número que antes iba pegado a otro puede quedar suelto y
 * pasar a ser un identificador; por eso se repite hasta que no queda nada. Si
 * no se estabiliza, se falla cerrado.
 */
const MAX_PASSES = 4;

const invalid = (detail: string) =>
  new PseudonymizationError("invalid_options", `Invalid pseudonymizer options: ${detail}.`);

function validateOptions(options: PseudonymizerOptions): { entities: KnownEntity[]; minLength: number } {
  if (typeof options !== "object" || options === null) throw invalid("options must be an object");
  const { knownEntities, minLength = 3 } = options;
  if (!Number.isInteger(minLength) || minLength < 1) throw invalid("minLength must be a positive integer");
  return { entities: validateEntities(knownEntities, "knownEntities"), minLength };
}

function validateEntities(knownEntities: unknown, field: string): KnownEntity[] {
  if (!Array.isArray(knownEntities)) throw invalid(`${field} must be an array`);
  return knownEntities.map((entity: unknown, index): KnownEntity => {
    // Los mensajes nombran la posición, nunca el valor.
    if (typeof entity !== "object" || entity === null) throw invalid(`entity ${index} is not an object`);
    const { kind, value, aliases, capitalizedAliases, capitalizedOnly, literal } = entity as Record<string, unknown>;
    if (typeof kind !== "string" || !KNOWN_KINDS.has(kind)) throw invalid(`entity ${index} has an unknown kind`);
    if (typeof value !== "string") throw invalid(`entity ${index} has a non-string value`);
    if (aliases !== undefined && (!Array.isArray(aliases) || aliases.some((a) => typeof a !== "string")))
      throw invalid(`entity ${index} has invalid aliases`);
    if (
      capitalizedAliases !== undefined &&
      (!Array.isArray(capitalizedAliases) || capitalizedAliases.some((a) => typeof a !== "string"))
    )
      throw invalid(`entity ${index} has invalid capitalized aliases`);
    if (capitalizedOnly !== undefined && typeof capitalizedOnly !== "boolean")
      throw invalid(`entity ${index} has an invalid capitalizedOnly flag`);
    if (literal !== undefined && typeof literal !== "boolean") throw invalid(`entity ${index} has an invalid literal flag`);
    return {
      kind: kind as KnownEntityKind,
      value,
      ...(aliases ? { aliases: aliases as string[] } : {}),
      ...(capitalizedAliases ? { capitalizedAliases: capitalizedAliases as string[] } : {}),
      ...(capitalizedOnly === true ? { capitalizedOnly: true } : {}),
      ...(literal === true ? { literal: true } : {}),
    };
  });
}

/** Busca con la base y con los valores de la sesión a la vez; la base, primero, gana los empates. */
function combineMatchers(base: KnownValueMatcher, extra: KnownValueMatcher): KnownValueMatcher {
  return {
    find: (text) => [...base.find(text), ...extra.find(text)],
    keyForIdentifier: (normalized) => base.keyForIdentifier(normalized) ?? extra.keyForIdentifier(normalized),
  };
}

/** Lo que encuentra `findAll`, contado sin valores, para la última pasada. */
function assertCleanWith(matcher: KnownValueMatcher, textOrValue: unknown, isIssued?: IsIssued): void {
  failClosed(() => {
    const kinds = new Set<FindingKind>();
    let count = 0;
    const tally = (text: string, scope: Scope) => {
      for (const f of findAll(text, matcher, scope, isIssued)) {
        kinds.add(f.kind);
        count++;
      }
      return text;
    };
    walk(
      textOrValue,
      (text) => tally(text, "all"),
      (key) => tally(key, keyScope(key)),
    );
    if (count > 0)
      throw new PseudonymizationError(
        "identifiers_remaining",
        `Pseudonymization check failed: ${count} identifier(s) remain (${[...kinds].join(", ")}).`,
        { kinds: [...kinds], count },
      );
  });
}

/**
 * Qué se busca: todo, o solo identificadores (por regla y los del registro:
 * NIF, teléfonos, correos), sin los nombres conocidos.
 */
type Scope = "all" | "identifiers";

const IDENTIFIER_KINDS: ReadonlySet<KnownEntityKind> = new Set<KnownEntityKind>(["tax_id", "phone", "email"]);

/**
 * Una clave con forma de nombre de campo: ASCII, empieza por minúscula, y
 * letras y cifras unidas por «_» o «-» (`content`, `max_tokens`,
 * `maxRetries`). Es estructura, no texto del correo: un nombre conocido que
 * coincida sin distinguir mayúsculas («Content S.L.») no la renombra, porque
 * rompería la petición. Un identificador sí, aunque tenga esa forma (un CIF
 * en minúscula). Las demás claves se tapan como cualquier texto.
 */
const FIELD_NAME = /^[a-z][A-Za-z0-9]*(?:[_-][A-Za-z0-9]+)*$/;
const keyScope = (key: string): Scope => (FIELD_NAME.test(key) ? "identifiers" : "all");

/** Lo que hay que tapar en `scan`, aunque se pise. */
function findIn(scan: string, matcher: KnownValueMatcher, scope: Scope): Finding[] {
  const findings: Finding[] = [];
  // Primero los conocidos: con la misma longitud, gana el tipo que dio quien llama.
  for (const m of matcher.find(scan)) {
    if (scope === "identifiers" && !IDENTIFIER_KINDS.has(m.kind)) continue;
    findings.push({ ...m, category: categoryOfKnownKind(m.kind) });
  }
  for (const d of findIdentifierCandidates(scan)) {
    const normalized = normalizeIdentifier(d.kind, scan.slice(d.start, d.end));
    const known = matcher.keyForIdentifier(normalized);
    const category = known ? categoryOfKnownKind(known.kind) : CATEGORY_BY_IDENTIFIER[d.kind];
    findings.push({
      start: d.start,
      end: d.end,
      key: known?.key ?? valueKey(category, normalized),
      category,
      kind: d.kind,
    });
  }
  return findings;
}

/** Si un marcador (`ORG_1`) lo dio la sesión. */
type IsIssued = (canonical: string) => boolean;

/**
 * Todo lo que hay que tapar en un texto, sin solapes: lo que se pisa en parte
 * va junto en un solo tramo.
 *
 * Solo no cuentan los marcadores que dio la sesión (`isIssued`): lo que solo
 * tiene forma de marcador («{{PHONE_600123456}}») se revisa como cualquier
 * texto, y también sin sus llaves («DNI {{TAX_ID_12345678}}Z» se lee «DNI
 * TAX_ID_12345678Z»). Sin sesión (`isIssued` sin dar) no se sabe cuáles son
 * de quién y cuentan como puestos todos los que tienen forma de marcador.
 *
 * Si el texto lleva caracteres invisibles, se busca también sin ellos: dentro
 * de una palabra o de un número («12345678\u200BZ», «600\u00AD123\u00AD456»)
 * los parten y ninguna regla ni valor conocido los reconocería.
 */
function findAll(text: string, matcher: KnownValueMatcher, scope: Scope = "all", isIssued?: IsIssued): Finding[] {
  const placeholders = findPlaceholders(text);
  const issued = isIssued === undefined ? placeholders : placeholders.filter((p) => isIssued(p.canonical));
  const scan = blankPlaceholders(text, issued);
  const findings = findIn(scan, matcher, scope);
  const foreign = placeholders.filter((p) => !issued.includes(p));
  if (INVISIBLE.test(scan) || foreign.length > 0) {
    const braces = new Set<number>();
    for (const p of foreign) for (let i = p.start; i < p.end; i++) if (text[i] === "{" || text[i] === "}") braces.add(i);
    const visible = dropChars(scan, (char, i) => INVISIBLE.test(char) || braces.has(i));
    for (const f of findIn(visible.text, matcher, scope)) findings.push({ ...f, ...mapBack(visible, f.start, f.end) });
  }
  return coverOverlapping(findings);
}

type Visit = (text: string) => string;

/**
 * Recorre objetos planos y arrays y aplica `visit` a cada cadena y `visitKey`
 * a cada clave (una clave puede llevar un nombre), sin tocar la entrada. Lo que no sabe recorrer (Map, clases, ciclos) lo rechaza: dejarlo
 * pasar sería enviar texto sin revisar. Si dos claves quedan iguales tras
 * `visit`, también: juntarlas perdería un valor.
 */
function walk(value: unknown, visit: Visit, visitKey: Visit = visit, seen: Set<object> = new Set()): unknown {
  if (typeof value === "string") return visit(value);
  if (value === null || typeof value !== "object") {
    if (typeof value === "function" || typeof value === "symbol")
      throw new PseudonymizationError("unsupported_value", "Unsupported value in pseudonymized data.");
    return value;
  }
  if (seen.has(value))
    throw new PseudonymizationError("unsupported_value", "Cyclic structures cannot be pseudonymized.");
  const proto = Object.getPrototypeOf(value) as unknown;
  const isArray = Array.isArray(value);
  if (!isArray && proto !== Object.prototype && proto !== null)
    throw new PseudonymizationError("unsupported_value", "Only plain objects and arrays can be pseudonymized.");
  seen.add(value);
  try {
    if (isArray) return value.map((item) => walk(item, visit, visitKey, seen));
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      const visited = visitKey(key);
      if (Object.prototype.hasOwnProperty.call(out, visited))
        throw new PseudonymizationError("unsupported_value", "Two object keys collide once pseudonymized.");
      // Como propiedad propia: una clave «__proto__» no puede cambiar el prototipo de la copia.
      Object.defineProperty(out, visited, {
        value: walk((value as Record<string, unknown>)[key], visit, visitKey, seen),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

export function createPseudonymizer(options: PseudonymizerOptions): Pseudonymizer {
  const { entities, minLength } = failClosed(() => validateOptions(options));
  const baseMatcher = failClosed(() => createKnownValueMatcher(entities, minLength));

  function createSession(sessionOptions: SessionOptions = {}): PseudonymizationSession {
    const matcher = failClosed(() => {
      if (typeof sessionOptions !== "object" || sessionOptions === null) throw invalid("session options must be an object");
      const extra = sessionOptions.extraEntities;
      if (extra === undefined || extra.length === 0) return baseMatcher;
      // El prefijo evita que la primera persona de la sesión comparta clave con la primera de la base.
      return combineMatchers(baseMatcher, createKnownValueMatcher(validateEntities(extra, "extraEntities"), minLength, "s"));
    });
    // Un marcador por forma escrita, no por valor: así lo restaurado es
    // exactamente lo que se tapó. Dos formas del mismo valor («Talleres
    // Inventados S.L.» y «TALLERES INVENTADOS») llevan marcadores distintos.
    const placeholderByKey = new Map<string, string>();
    const surfaceByPlaceholder = new Map<string, string>();
    const reserved = new Set<string>();
    const counters = new Map<string, number>();

    const isIssued: IsIssued = (canonical) => surfaceByPlaceholder.has(canonical);

    const placeholderFor = (finding: Finding, surface: string): string => {
      const formKey = `${finding.key} ${surface}`;
      let canonical = placeholderByKey.get(formKey);
      if (canonical === undefined) {
        let n = counters.get(finding.category) ?? 0;
        do n++;
        while (reserved.has(`${finding.category}_${n}`));
        counters.set(finding.category, n);
        canonical = `${finding.category}_${n}`;
        placeholderByKey.set(formKey, canonical);
        surfaceByPlaceholder.set(canonical, surface);
      }
      return formatPlaceholder(canonical);
    };

    const maskText = (input: string, scope: Scope = "all"): string => {
      if (typeof input !== "string")
        throw new PseudonymizationError("unsupported_value", "Only strings can be masked.");
      for (const p of findPlaceholders(input)) {
        // Un marcador generado que vuelve en la entrada no se puede distinguir del
        // valor que tapa: restaurarlo sería inventar un dato. Mejor no enviar.
        if (surfaceByPlaceholder.has(p.canonical))
          throw new PseudonymizationError(
            "placeholder_collision",
            "Input already contains a placeholder generated by this session.",
          );
        reserved.add(p.canonical);
      }
      let text = input;
      for (let pass = 0; pass < MAX_PASSES; pass++) {
        const findings = findAll(text, matcher, scope, isIssued);
        if (findings.length === 0) return text;
        let out = "";
        let last = 0;
        for (const f of findings) {
          out += text.slice(last, f.start) + placeholderFor(f, text.slice(f.start, f.end));
          last = f.end;
        }
        text = out + text.slice(last);
      }
      throw new PseudonymizationError(
        "identifiers_remaining",
        "Masking did not converge; the request must not be sent.",
      );
    };

    const unmaskText = (input: string, unresolved: Set<string>): string => {
      let out = "";
      let last = 0;
      for (const p of findPlaceholders(input)) {
        const surface = surfaceByPlaceholder.get(p.canonical);
        if (surface === undefined) {
          unresolved.add(p.raw);
          continue;
        }
        out += input.slice(last, p.start) + surface;
        last = p.end;
      }
      return out + input.slice(last);
    };

    return {
      mask: (text) => failClosed(() => maskText(text)),
      unmask: (text) =>
        failClosed(() => {
          if (typeof text !== "string")
            throw new PseudonymizationError("unsupported_value", "Only strings can be unmasked.");
          const unresolved = new Set<string>();
          return { text: unmaskText(text, unresolved), unresolved: [...unresolved] };
        }),
      maskDeep: <T>(value: T): T =>
        failClosed(() => walk(value, (text) => maskText(text), (key) => maskText(key, keyScope(key))) as T),
      unmaskDeep: <T>(value: T) =>
        failClosed(() => {
          const unresolved = new Set<string>();
          const out = walk(value, (s) => unmaskText(s, unresolved)) as T;
          return { value: out, unresolved: [...unresolved] };
        }),
      assertClean: (textOrValue) => assertCleanWith(matcher, textOrValue, isIssued),
    };
  }

  return { createSession, assertClean: (textOrValue) => assertCleanWith(baseMatcher, textOrValue) };
}
