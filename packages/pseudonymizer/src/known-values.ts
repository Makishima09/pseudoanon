import { PseudonymizationError, type KnownEntityKind } from "./errors.js";
import { normalizeEmail, normalizePhone } from "./rules.js";
import { INVISIBLE, type MappedText } from "./mapped-text.js";

export type KnownEntity = {
  kind: KnownEntityKind;
  value: string;
  /** Otras formas del mismo valor; se buscan como él. */
  aliases?: readonly string[];
  /**
   * Otras formas que solo cuentan si en el texto cada palabra empieza por
   * mayúscula («Banco» sí, «banco» no). Para palabras sueltas de un nombre que
   * también son palabras corrientes. Solo en nombres (`organization`,
   * `person`, `other`).
   */
  capitalizedAliases?: readonly string[];
  /**
   * El valor y sus alias también cuentan solo con mayúscula inicial. Para un
   * nombre de una palabra que no viene del registro (lo que encuentra un
   * detector): «Rocío» sí, «el rocío de la mañana» no. Solo en nombres y
   * direcciones.
   */
  capitalizedOnly?: boolean;
  /**
   * El valor y sus alias se buscan también tal como se escriben, carácter a
   * carácter, además de por palabras. Para lo que encuentra un detector: entre
   * sus palabras puede haber una raya, un «;», un carácter invisible o muchos
   * espacios, que cortan la búsqueda por palabras. No cuenta dentro de otra
   * palabra («Ana» no tapa «Anabel»). Solo en nombres y direcciones, y para
   * pocos valores: cada uno se busca por separado.
   */
  literal?: boolean;
};

/** Un valor conocido encontrado en el texto. `key` identifica el valor, no la forma escrita. */
export type KnownMatch = { start: number; end: number; key: string; kind: KnownEntityKind };

type TrieNode = {
  children: Map<string, TrieNode>;
  key?: string;
  kind?: KnownEntityKind;
  /** Lo mismo, para las formas que solo cuentan escritas con mayúscula. */
  capitalizedKey?: string;
  capitalizedKind?: KnownEntityKind;
};

const newNode = (): TrieNode => ({ children: new Map() });

/** Letras (con sus marcas combinadas) y cifras: lo que forma una palabra en cualquier alfabeto. */
const TOKEN = /[\p{L}\p{N}\p{M}]+/gu;
/**
 * Lo que puede haber entre dos palabras de un mismo valor: espacios, saltos de
 * línea y la puntuación con la que se escriben nombres y razones sociales
 * («Pérez-Gómez», «Ejemplo, S.L.», «ana@ejemplo.es»). También comillas y
 * paréntesis: «Talleres "Ficticio" Ejemplo» y «Talleres (Ficticio) Ejemplo» son
 * la misma empresa, y si cortaran el valor saldría entero hacia el modelo.
 * Las llaves no: son las de los marcadores. Los caracteres invisibles (de
 * formato, como el espacio de ancho cero) tampoco cortan el valor. Además,
 * cada lista une también por los signos que llevan sus propios valores
 * (`createKnownValueMatcher`).
 */
const GAP_CHARS = String.raw`[\s.,\-'’&/·@_+"“”«»‹›()[\]\p{Cf}]`;
const MAX_GAP = 6;
const GAP = new RegExp(String.raw`^${GAP_CHARS}{1,${MAX_GAP}}$`, "u");
const GAP_CHAR = new RegExp(GAP_CHARS, "u");
/**
 * Las marcas de cita al empezar renglón («> », «> > »): una respuesta citada
 * parte en renglones lo que se escribió seguido, y el nombre partido saldría
 * entero hacia el modelo. Un «>» en medio de la línea no es una cita y sigue
 * cortando el valor.
 */
const QUOTE_MARKS = /\n[ \t]*(?:>[ \t]*)+/g;
const isGap = (between: string): boolean => GAP.test(between.replace(QUOTE_MARKS, "\n"));

/** Comillas y paréntesis que abren y cierran; las rectas son a la vez lo uno y lo otro. */
const ENCLOSERS: readonly (readonly [open: string, close: string])[] = [
  ['"', '"'],
  ["“", "”"],
  ["«", "»"],
  ["‹", "›"],
  ["(", ")"],
  ["[", "]"],
];

const countOf = (text: string, char: string, start: number, end: number): number => {
  let n = 0;
  for (let i = text.indexOf(char, start); i >= 0 && i < end; i = text.indexOf(char, i + 1)) n++;
  return n;
};

/**
 * Amplía el tramo encontrado con la comilla o el paréntesis que cierra (o
 * abre) uno que ha quedado dentro: «Ficticia «La Prueba»» tapado sin el «»»
 * final dejaría una comilla suelta junto al marcador, y al restaurar el valor
 * ya no sería el que se escribió.
 */
function balanceEnclosers(text: string, start: number, end: number): [number, number] {
  for (const [open, close] of ENCLOSERS) {
    if (open === close) {
      if (countOf(text, open, start, end) % 2 === 0) continue;
      if (text.charAt(end) === close) end++;
      else if (text.charAt(start - 1) === open) start--;
      continue;
    }
    const unbalanced = countOf(text, open, start, end) - countOf(text, close, start, end);
    if (unbalanced > 0 && text.charAt(end) === close) end++;
    else if (unbalanced < 0 && text.charAt(start - 1) === open) start--;
  }
  return [start, end];
}
const ASCII_FOLDED = /^[a-z0-9]+$/;

const fold = (token: string): string => {
  if (ASCII_FOLDED.test(token)) return token;
  const lower = token.toLowerCase();
  if (ASCII_FOLDED.test(lower)) return lower;
  return token.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
};

type Token = { start: number; end: number; folded: string };

function tokenize(text: string, cache?: Map<string, string>): Token[] {
  const tokens: Token[] = [];
  for (const m of text.matchAll(TOKEN)) {
    let folded = cache?.get(m[0]);
    if (folded === undefined) {
      folded = fold(m[0]);
      cache?.set(m[0], folded);
    }
    tokens.push({ start: m.index, end: m.index + m[0].length, folded });
  }
  return tokens;
}

const tokensOf = (value: string): string[] => tokenize(value).map((t) => t.folded);

/**
 * Formas jurídicas que se escriben o se omiten detrás del nombre de una
 * empresa. Se guardan como palabras porque «S.L.», «SL» y «S. L.» dan
 * palabras distintas.
 */
const LEGAL_FORMS: readonly string[][] = [
  "s l", "sl", "s l u", "slu", "s l l", "sll", "s l p", "slp", "s l n e", "slne",
  "s a", "sa", "s a u", "sau", "s a l", "sal", "s c", "sc", "s c p", "scp",
  "s coop", "scoop", "s coop and", "c b", "cb", "s r l", "srl",
  "sociedad limitada", "sociedad anonima", "sociedad cooperativa", "comunidad de bienes",
].map((f) => f.split(" "));

const legalFormTrie = (() => {
  const root = newNode();
  for (const form of LEGAL_FORMS) {
    let node = root;
    for (const t of form) {
      let next = node.children.get(t);
      if (!next) node.children.set(t, (next = newNode()));
      node = next;
    }
    node.key = "legal";
  }
  return root;
})();

/** Quita una forma jurídica del final, si la hay. */
function stripLegalForm(tokens: readonly string[]): string[] {
  for (let cut = 1; cut < tokens.length; cut++) {
    let node: TrieNode | undefined = legalFormTrie;
    for (const t of tokens.slice(cut)) {
      node = node?.children.get(t);
      if (!node) break;
    }
    if (node?.key) return tokens.slice(0, cut);
  }
  return [...tokens];
}

/** Partículas de los apellidos compuestos: «de la Fuente» es un solo apellido. */
const SURNAME_PARTICLES: ReadonlySet<string> = new Set(["de", "del", "la", "las", "los", "y", "i", "da", "das", "do", "dos", "van", "von"]);

/**
 * Si unas palabras son dos apellidos o más: así se escribe a alguien sin el
 * nombre («Sr. García López») y bastan para identificarlo. Uno solo no se
 * tapa por su cuenta: un apellido común taparía a media bandeja.
 */
const isTwoSurnames = (tokens: readonly string[]): boolean =>
  tokens.filter((t) => !SURNAME_PARTICLES.has(t)).length >= 2;

/** El primer apellido, con las partículas que lleve delante: «de la Fuente» de «de la Fuente García». */
const firstSurname = (surnames: readonly string[]): string[] =>
  surnames.slice(0, surnames.findIndex((t) => !SURNAME_PARTICLES.has(t)) + 1);

/** Identificador sin separadores, como se compara con el texto. */
const compactCode = (value: string): string => value.replace(/[^\p{L}\p{N}]/gu, "").toUpperCase();

/** Un DNI de siete cifras es el mismo que con el cero delante; así se comparan los NIF. */
const canonicalTaxId = (value: string): string => {
  const c = compactCode(value);
  return /^\d{7}[A-Z]$/.test(c) ? `0${c}` : c;
};

const CATEGORY_BY_KIND: Readonly<Record<KnownEntityKind, string>> = {
  organization: "ORG",
  person: "PERSON",
  tax_id: "TAX_ID",
  email: "EMAIL",
  phone: "PHONE",
  address: "ADDRESS",
  other: "OTHER",
};

export const categoryOfKnownKind = (kind: KnownEntityKind): string => CATEGORY_BY_KIND[kind];

/** Clave de un identificador por su valor normalizado: la misma para una regla y para la lista. */
export const valueKey = (category: string, normalized: string): string => `${category}:${normalized}`;

export type KnownValueMatcher = {
  find(text: string): KnownMatch[];
  /**
   * La clave del valor conocido que corresponde a un identificador detectado
   * por una regla (`normalized` ya normalizado), para que ambos cuenten como
   * el mismo valor y del mismo tipo.
   */
  keyForIdentifier(normalized: string): { key: string; kind: KnownEntityKind } | undefined;
};

/**
 * Lo que puede separar los trozos de un código sin cortarlo: puntos, guiones
 * o barras, hasta tres seguidos, y cualquier tramo de espacios de Unicode
 * (Zs) o tabuladores, por largo que sea (una tabla copiada de un PDF deja
 * muchos). Los invisibles de formato (Cf) no cuentan ni cortan: un código
 * escrito con uno dentro se encuentra igual y, junto a una palabra, la
 * separan de ella.
 */
const SPACE_SEPARATOR = /[\t\p{Zs}]/u;
const FORMAT_CHAR = /\p{Cf}/u;
const SOFT_SEPARATOR = /[.\-/]/;
const MAX_SOFT_SEPARATORS = 3;
const ALNUM = /[\p{L}\p{N}]/u;
/** Lo que forma palabra, como en `TOKEN`. */
const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;

/** El carácter (punto de código) que acaba justo antes de `index`, o "" al principio. */
const charBefore = (text: string, index: number): string => [...text.slice(Math.max(0, index - 2), index)].at(-1) ?? "";
/** El carácter (punto de código) que empieza en `index`, o "" al final. */
const charAt = (text: string, index: number): string => {
  const cp = text.codePointAt(index);
  return cp === undefined ? "" : String.fromCodePoint(cp);
};
const MARK = /\p{M}/u;
/**
 * Pasa por encima de las marcas combinantes (una tilde escrita aparte, NFD)
 * desde `index`: hacia delante devuelve dónde acaban; hacia atrás, dónde
 * empiezan. Una marca va con la letra que tiene delante.
 */
const skipMarks = (text: string, index: number, direction: "forward" | "backward"): number => {
  let i = index;
  for (;;) {
    const c = direction === "forward" ? charAt(text, i) : charBefore(text, i);
    if (c === "" || !MARK.test(c)) return i;
    i += direction === "forward" ? c.length : -c.length;
  }
};

/**
 * El texto con cada carácter descompuesto (NFD) y sin marcas combinantes
 * (tildes, diéresis): «José» compuesto (NFC), «José» con la tilde aparte
 * (NFD) y «Jose» quedan igual. Es lo que hace `fold` con las palabras, sin
 * pasar a minúsculas. `starts` y `ends` dicen de qué carácter del original
 * sale cada uno: así lo encontrado se tapa en el texto tal como se escribió.
 */
function unmark(text: string): MappedText {
  const parts: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  const cache = new Map<string, string>();
  for (let i = 0; i < text.length; ) {
    const char = text.charCodeAt(i) < 0x80 ? text.charAt(i) : charAt(text, i);
    let base = char.length === 1 && char < "\u0080" ? char : cache.get(char);
    if (base === undefined) {
      base = char.normalize("NFD").replace(/\p{M}/gu, "");
      cache.set(char, base);
    }
    for (let k = 0; k < base.length; k++) {
      parts.push(base.charAt(k));
      starts.push(i);
      ends.push(i + char.length);
    }
    i += char.length;
  }
  return { text: parts.join(""), starts, ends };
}

const INVISIBLES = /\p{Cf}/gu;

/**
 * Los tipos que admiten `literal`: los que se buscan por palabras y los
 * identificadores (un DNI escrito con un invisible dentro se tapa tal cual).
 */
const LITERAL_KINDS: ReadonlySet<KnownEntityKind> = new Set<KnownEntityKind>(["organization", "person", "address", "other", "tax_id"]);

/** Los tipos que se buscan por palabras, en el árbol. */
const PHRASE_KINDS: ReadonlySet<KnownEntityKind> = new Set<KnownEntityKind>(["organization", "person", "address", "other"]);

/** `form` va ya sin marcas (`unmark`), como el texto en el que se busca. */
type Literal = { form: string; key: string; kind: KnownEntityKind; wordStart: boolean; wordEnd: boolean };

/** Corta el flujo compacto: ningún código conocido puede saltar por encima. */
const BREAK = "\u0000";

/**
 * Busca los valores conocidos en una sola pasada por el texto: palabras
 * normalizadas recorridas sobre un árbol de valores (nombres) y un flujo de
 * letras y cifras sin separadores consultado en un índice (códigos). Una
 * expresión regular por valor sería O(valores × texto) y con miles de clientes
 * no cabe en el tiempo de una petición.
 */
export function createKnownValueMatcher(
  entities: readonly KnownEntity[],
  minLength: number,
  /** Distingue las claves por posición de dos listas que se buscan juntas (la base y la de una sesión). */
  keyPrefix = "",
): KnownValueMatcher {
  const trie = newNode();
  const codes = new Map<string, { key: string; kind: KnownEntityKind }>();
  const identifiers = new Map<string, { key: string; kind: KnownEntityKind }>();
  const literals: Literal[] = [];

  /*
   * Los signos que un valor lleva entre sus palabras («Talleres Ribera | Norte
   * S.L.», «O´Neill», «García – López») también unen, aunque no estén en
   * `GAP`, y el tramo entre dos palabras puede ser tan largo como el del valor.
   * Si no, ese valor no se encontraría nunca, ni escrito igual que en la
   * lista, y saldría entero. Valen para toda la lista: con ellos se tapa de
   * más, nunca de menos. Las formas `literal` no los necesitan: ya se buscan
   * tal como se escriben.
   */
  const ownGapChars = new Set<string>();
  let maxGap = MAX_GAP;
  const learnGaps = (form: string, index: number) => {
    const tokens = tokenize(form);
    for (let k = 1; k < tokens.length; k++) {
      const between = form.slice(tokens[k - 1]!.end, tokens[k]!.start).replace(QUOTE_MARKS, "\n");
      if (GAP.test(between)) continue;
      // El «\0» es lo que tapa los marcadores ya puestos: unir por él metería un marcador dentro de otro valor.
      if (between.includes(BREAK))
        throw new PseudonymizationError(
          "invalid_options",
          `Invalid pseudonymizer options: entity ${index} has a character that cannot be matched.`,
        );
      maxGap = Math.max(maxGap, between.length);
      for (const char of between) if (!GAP_CHAR.test(char)) ownGapChars.add(char);
    }
  };
  const isJoin = (between: string): boolean => {
    if (isGap(between)) return true;
    if (ownGapChars.size === 0 && maxGap === MAX_GAP) return false;
    const gap = between.replace(QUOTE_MARKS, "\n");
    if (gap === "" || gap.length > maxGap) return false;
    for (const char of gap) if (!GAP_CHAR.test(char) && !ownGapChars.has(char)) return false;
    return true;
  };

  const longEnough = (value: string) => compactCode(value).length >= minLength;

  const addPhrase = (tokens: readonly string[], key: string, kind: KnownEntityKind, capitalized = false) => {
    if (tokens.length === 0 || tokens.join("").length < minLength) return;
    let node = trie;
    for (const t of tokens) {
      let next = node.children.get(t);
      if (!next) node.children.set(t, (next = newNode()));
      node = next;
    }
    // Con dos entidades iguales manda la primera: el marcador no puede depender de cuál gane.
    if (capitalized) {
      if (node.capitalizedKey === undefined) {
        node.capitalizedKey = key;
        node.capitalizedKind = kind;
      }
    } else if (node.key === undefined) {
      node.key = key;
      node.kind = kind;
    }
  };
  const addCode = (code: string, key: string, kind: KnownEntityKind) => {
    if (code.length >= minLength && !codes.has(code)) codes.set(code, { key, kind });
  };
  const addIdentifier = (normalized: string, key: string, kind: KnownEntityKind) => {
    if (normalized && !identifiers.has(normalized)) identifiers.set(normalized, { key, kind });
  };

  /**
   * Cada forma, y también sin sus caracteres invisibles si los lleva: «Talleres
   * Fic\u00ADticios» en el registro tiene que tapar «Talleres Ficticios».
   */
  const visibleToo = (forms: readonly string[]): string[] => [
    ...forms,
    ...forms.filter((f) => INVISIBLE.test(f)).map((f) => f.replace(INVISIBLES, "")),
  ];

  entities.forEach((entity, index) => {
    const category = CATEGORY_BY_KIND[entity.kind];
    const forms = visibleToo([entity.value, ...(entity.aliases ?? [])]).filter(longEnough);
    const capitalizedOnly = entity.capitalizedOnly === true;
    if (entity.literal !== true && PHRASE_KINDS.has(entity.kind)) {
      for (const form of [...forms, ...visibleToo(entity.capitalizedAliases ?? []).filter(longEnough)]) learnGaps(form, index);
    }
    switch (entity.kind) {
      case "tax_id": {
        const key = valueKey(category, canonicalTaxId(entity.value));
        for (const form of forms) {
          addCode(compactCode(form), key, entity.kind);
          addIdentifier(canonicalTaxId(form), key, entity.kind);
        }
        break;
      }
      case "phone": {
        const key = valueKey(category, normalizePhone(entity.value));
        for (const form of forms) {
          const normalized = normalizePhone(form);
          addIdentifier(normalized, key, entity.kind);
          const digits = normalized.replace(/\D/g, "");
          addCode(digits, key, entity.kind);
          // El mismo número con el prefijo pegado: «+34600…» empieza la palabra en «34».
          if (/^\d{9}$/.test(normalized)) {
            addCode(`34${digits}`, key, entity.kind);
            addCode(`0034${digits}`, key, entity.kind);
          }
        }
        break;
      }
      case "email": {
        const key = valueKey(category, normalizeEmail(entity.value));
        // Basta con el índice: la regla de correos encuentra cualquier correo,
        // también deletreado. Buscarlo por palabras uniría «Ana, ejemplo es».
        for (const form of forms) addIdentifier(normalizeEmail(form), key, entity.kind);
        break;
      }
      case "organization": {
        const key = `${category}#${keyPrefix}${index}`;
        // Se guarda sin la forma jurídica; al encontrarlo se añade la que lleve detrás. Si sin
        // ella queda demasiado corto («J&J S.L.»), con ella: escrito como en la lista se encuentra.
        for (const form of forms) {
          const tokens = tokensOf(form);
          const name = stripLegalForm(tokens);
          addPhrase(name.join("").length >= minLength ? name : tokens, key, entity.kind, capitalizedOnly);
        }
        break;
      }
      case "person": {
        const key = `${category}#${keyPrefix}${index}`;
        // Los apellidos solos llevan su propia clave: comparten persona, pero no
        // forma escrita, y al restaurar cada marcador tiene que volver como estaba.
        const surnamesKey = `${key}:surnames`;
        for (const form of forms) {
          const tokens = tokensOf(form);
          addPhrase(tokens, key, entity.kind, capitalizedOnly);
          const parts = form.split(",");
          // Con dos apellidos, también el nombre con el primero solo («Lucía
          // Pruebas»): así se suele escribir a alguien, y basta para reconocerlo.
          if (parts.length === 2) {
            // «APELLIDOS, NOMBRE», como suele venir de un registro, se escribe «Nombre Apellidos».
            const surnames = tokensOf(parts[0] ?? "");
            const given = tokensOf(parts[1] ?? "");
            addPhrase([...given, ...surnames], key, entity.kind, capitalizedOnly);
            if (isTwoSurnames(surnames)) {
              addPhrase(surnames, surnamesKey, entity.kind, capitalizedOnly);
              if (given.length > 0) addPhrase([...given, ...firstSurname(surnames)], key, entity.kind, capitalizedOnly);
            }
          } else if (tokens.length >= 3 && isTwoSurnames(tokens.slice(-2))) {
            // «Nombre Apellido Apellido»: los dos últimos, por la costumbre española.
            addPhrase(tokens.slice(-2), surnamesKey, entity.kind, capitalizedOnly);
            addPhrase(tokens.slice(0, -1), key, entity.kind, capitalizedOnly);
          }
        }
        break;
      }
      // Una dirección postal se busca como un nombre: por palabras, con la puntuación de en medio.
      case "address":
      case "other": {
        const key = `${category}#${keyPrefix}${index}`;
        for (const form of forms) addPhrase(tokensOf(form), key, entity.kind, capitalizedOnly);
        break;
      }
    }
    if (entity.kind === "organization" || entity.kind === "person" || entity.kind === "other") {
      const key = `${category}#${keyPrefix}${index}`;
      for (const form of visibleToo(entity.capitalizedAliases ?? []).filter(longEnough)) {
        addPhrase(tokensOf(form), key, entity.kind, true);
      }
    }
    if (entity.literal === true && LITERAL_KINDS.has(entity.kind)) {
      // La misma clave que por palabras: una forma encontrada por los dos caminos es el mismo valor.
      const key = `${category}#${keyPrefix}${index}`;
      for (const written of forms) {
        const form = unmark(written).text;
        // Con dos entidades con la misma forma manda la primera, como en el árbol.
        if (form === "" || literals.some((l) => l.form === form)) continue;
        const wordStart = WORD_CHAR.test(charAt(form, 0));
        const wordEnd = WORD_CHAR.test([...form].at(-1) ?? "");
        literals.push({ form, key, kind: entity.kind, wordStart, wordEnd });
      }
    }
  });

  const codeLengths = [...new Set([...codes.keys()].map((c) => c.length))].sort((a, b) => b - a);

  function findPhrases(text: string, matches: KnownMatch[]): void {
    if (trie.children.size === 0) return;
    const tokens = tokenize(text, new Map());
    const joined = (a: Token, b: Token) => isJoin(text.slice(a.end, b.start));
    // Dentro de una dirección de correo las palabras van en minúscula
    // («rosalia.inventada@…»), y una cortada (sin dominio completo) no la
    // encuentra la regla de correos: ahí también cuentan.
    const inAddress = (t: Token) =>
      /^[\p{L}\p{N}._%+-]*@/u.test(text.slice(t.end, t.end + 80)) ||
      /@[\p{L}\p{N}.-]*$/u.test(text.slice(Math.max(0, t.start - 80), t.start));
    const capitalized = (t: Token) => /\p{Lu}/u.test(text.charAt(t.start)) || inAddress(t);
    for (let i = 0; i < tokens.length; i++) {
      let node: TrieNode | undefined = trie.children.get(tokens[i]!.folded);
      if (!node) continue;
      let best: { last: number; key: string; kind: KnownEntityKind } | undefined;
      let allCapitalized = capitalized(tokens[i]!);
      for (let j = i; node; ) {
        if (node.key !== undefined) best = { last: j, key: node.key, kind: node.kind! };
        else if (node.capitalizedKey !== undefined && allCapitalized)
          best = { last: j, key: node.capitalizedKey, kind: node.capitalizedKind! };
        const next = tokens[j + 1];
        if (!next || !joined(tokens[j]!, next)) break;
        node = node.children.get(next.folded);
        allCapitalized &&= capitalized(next);
        j++;
      }
      if (!best) continue;
      let end = tokens[best.last]!.end;
      if (best.kind === "organization") {
        let legal: TrieNode | undefined = legalFormTrie;
        let lastLegal = -1;
        for (let j = best.last + 1; j < tokens.length && joined(tokens[j - 1]!, tokens[j]!); j++) {
          legal = legal.children.get(tokens[j]!.folded);
          if (!legal) break;
          if (legal.key) lastLegal = j;
        }
        if (lastLegal >= 0) {
          end = tokens[lastLegal]!.end;
          // El punto de «S.L.» es parte de la forma jurídica, no el final de la frase.
          if (text.charAt(end) === ".") end++;
        }
      }
      const [start, closed] = balanceEnclosers(text, tokens[i]!.start, end);
      matches.push({ start, end: closed, key: best.key, kind: best.kind });
    }
  }

  /**
   * Las formas `literal`, tal como se escribieron salvo las tildes: se buscan
   * en el texto sin marcas combinantes (`unmark`), así que la misma forma en
   * otra codificación (NFC o NFD), o sin la tilde que cortó el detector
   * («Jose» en un texto con «José»), también cuenta. Si el borde de la forma
   * es letra o cifra, el carácter de al lado no puede serlo: «Ana» no cuenta
   * dentro de «Anabel» ni de «MariAna». Las marcas que siguen a la última
   * letra (una tilde escrita aparte) son de esa letra y se tapan con ella.
   */
  function findLiterals(text: string, matches: KnownMatch[]): void {
    if (literals.length === 0) return;
    const unmarked = unmark(text);
    const plain = unmarked.text;
    for (const { form, key, kind, wordStart, wordEnd } of literals) {
      for (let at = plain.indexOf(form); at >= 0; at = plain.indexOf(form, at + 1)) {
        const after = at + form.length;
        if (wordStart && WORD_CHAR.test(charBefore(plain, at))) continue;
        if (wordEnd && WORD_CHAR.test(charAt(plain, after))) continue;
        const end = unmarked.ends[after - 1]!;
        matches.push({ start: unmarked.starts[at]!, end: wordEnd ? skipMarks(text, end, "forward") : end, key, kind });
      }
    }
  }

  function findCodes(text: string, matches: KnownMatch[]): void {
    if (codes.size === 0) return;
    // Se construye como array y se une al final: concatenar y consultar la
    // cadena a medias obliga al motor a aplanarla una y otra vez.
    const parts: string[] = [];
    const offsets: number[] = [];
    const starts: number[] = [];
    let separators = 0;
    let previousAlnum = false;
    let broken = true;
    for (let i = 0; i < text.length; i++) {
      const c = text.charAt(i);
      const alnum = ALNUM.test(c);
      if (alnum) {
        if (!previousAlnum) starts.push(parts.length);
        parts.push(c >= "a" && c <= "z" ? c.toUpperCase() : c);
        offsets.push(i);
        separators = 0;
        broken = false;
      } else if (SPACE_SEPARATOR.test(c) || FORMAT_CHAR.test(c)) {
        // Ni cuentan ni cortan.
      } else if (SOFT_SEPARATOR.test(c) && separators < MAX_SOFT_SEPARATORS) {
        separators++;
      } else if (!broken) {
        parts.push(BREAK);
        offsets.push(i);
        broken = true;
      }
      previousAlnum = alnum;
    }
    const chars = parts.join("");
    for (const s of starts) {
      for (const length of codeLengths) {
        const lastIndex = s + length - 1;
        if (lastIndex >= chars.length) continue;
        const hit = codes.get(chars.slice(s, s + length));
        if (!hit) continue;
        const end = offsets[lastIndex]! + 1;
        if (ALNUM.test(text.charAt(end))) continue;
        let start = offsets[s]!;
        // El «+» del prefijo es parte del número: si se queda fuera, el marcador lo arrastra.
        if (hit.kind === "phone" && text.charAt(start - 1) === "+") start--;
        matches.push({ start, end, key: hit.key, kind: hit.kind });
        break;
      }
    }
  }

  return {
    find(text) {
      const matches: KnownMatch[] = [];
      findPhrases(text, matches);
      findLiterals(text, matches);
      findCodes(text, matches);
      return matches;
    },
    keyForIdentifier(normalized) {
      return identifiers.get(normalized);
    },
  };
}
