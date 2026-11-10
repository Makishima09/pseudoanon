/*
 * Empresas que no están en el registro pero se delatan por su forma jurídica
 * («DE PAZ FICTICIA SL», «Desguaces de Paz Ficticia, S.L.», «MB Ficticia
 * Ltd», «Talleres Supuestos Sociedad Limitada»). Se toma la racha de
 * palabras con mayúscula que va justo delante de la forma, en la misma línea:
 *
 * - si la palabra pegada a la forma va toda en mayúsculas, solo palabras en
 *   mayúsculas (también «DE», «Y», «&»): así «Factura de DE PAZ FICTICIA SL»
 *   se queda en «DE PAZ FICTICIA SL»;
 * - si no, palabras que empiezan por mayúscula, con partículas en minúscula
 *   entre ellas («de», «la», «y»…) y «&»;
 * - sin las partículas ni las palabras de documento o de frase («Factura»,
 *   «Proveedor», «Emite»…) del principio.
 *
 * Lo que no lleva forma jurídica («MB Solutions») no se adivina: lo cubren el
 * registro y la marca manual.
 *
 * Se recorre línea a línea y cada línea una sola vez: con miles de formas en
 * una línea larga el tiempo crece con el texto, no con su cuadrado.
 */

/**
 * Las formas jurídicas: con puntos, en mayúsculas o minúsculas (S.L., s.l.,
 * S.L.U., S.L.L., S.L.P., S.L.N.E., S.A., S.A.U., S.A.L., S.C., S.C.P.,
 * S.Coop., C.B.); sin puntos, solo en mayúsculas (SL, SLU, SLL, SLP, SLNE,
 * SA, SAU, SAL, SCP); las extranjeras (Ltd, Inc, GmbH, LLC); y escritas con
 * todas sus letras («Sociedad Limitada», «Sociedad Anónima», «Sociedad
 * Cooperativa», con «Laboral», «Unipersonal» o «Profesional» detrás, y
 * «Comunidad de Bienes»).
 */
const WORDS_FORM = String.raw`(?:[Ss]ociedad|SOCIEDAD)\s+(?:[Ll]imitada|LIMITADA|[Aa]n[oó]nima|AN[OÓ]NIMA|[Cc]ooperativa|COOPERATIVA)(?:\s+(?:[Ll]aboral|LABORAL|[Uu]nipersonal|UNIPERSONAL|[Pp]rofesional|PROFESIONAL))?|(?:[Cc]omunidad|COMUNIDAD)\s+(?:de|DE)\s+(?:[Bb]ienes|BIENES)`;
const DOTTED_FORM = String.raw`[Ss]\.\s?[Ll]\.(?:\s?[UuLlPp]\.|\s?[Nn]\.\s?[Ee]\.)?|[Ss]\.\s?[Aa]\.(?:\s?[UuLl]\.)?|[Ss]\.\s?[Cc]\.(?:\s?[Pp]\.)?|[Ss]\.\s?[Cc]oop\.?|S\.\s?COOP\.?|[Cc]\.\s?[Bb]\.`;
const CAPS_FORM = String.raw`SLNE|SLU|SLL|SLP|SL|SAU|SAL|SA|SCP`;
const FOREIGN_FORM = String.raw`Ltd\.?|LTD\.?|Inc\.?|INC\.?|GmbH|LLC|L\.L\.C\.`;
const FORM_SOURCE = `(?:${WORDS_FORM}|${DOTTED_FORM}|${CAPS_FORM}|${FOREIGN_FORM})`;
const FORM = new RegExp(String.raw`(?<=[ \t,])${FORM_SOURCE}(?![\p{L}\p{N}])`, "gu");
const TRAILING_FORM = new RegExp(String.raw`[ \t]*,?[ \t]*${FORM_SOURCE}$`, "u");

const PARTICLES: ReadonlySet<string> = new Set(["de", "del", "la", "las", "los", "y", "e", "i", "&"]);
/** Palabras de documento o de principio de frase que nunca abren el nombre de una empresa. */
const NOT_A_START: ReadonlySet<string> = new Set([
  "factura", "facturas", "invoice", "bill", "billed", "cliente", "client", "customer", "proveedor", "supplier", "vendor",
  "empresa", "company", "contrato", "contract", "presupuesto", "pedido", "order", "albaran", "recibo", "receipt", "pago",
  "payment", "pagar", "paga", "pagado", "emite", "emitida", "emisor", "receptor", "destinatario", "remitente", "para", "to",
  "from", "con", "por", "en", "entre", "segun", "sr", "sra", "senores", "estimado", "estimada", "estimados", "atentamente",
  "total", "importe", "fecha", "date", "datos", "ver", "the", "and", "nota", "hoy", "ayer", "hola", "dear", "attn", "att",
  "saludos", "gracias", "un", "una", "unos", "dice",
]);
const MAX_WORDS = 8;
const MAX_NAME = 120;

const plain = (word: string): string =>
  word
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z&]/g, "");
const ALL_CAPS = /^[\p{Lu}\p{N}&][\p{Lu}\p{N}'’.&-]*$/u;
const CAPITALIZED = /^\p{Lu}[\p{L}\p{M}\p{N}'’.&-]*$/u;
const lettersIn = (word: string): number => word.match(/\p{L}/gu)?.length ?? 0;

/** El nombre de una empresa sin su forma jurídica. */
export const withoutLegalForm = (name: string): string => name.replace(TRAILING_FORM, "").trim();

type Word = { text: string; start: number; end: number };

/** Las empresas de una línea. `words` son las palabras de la línea, una sola vez. */
const collectLine = (line: string, offset: number, text: string, out: Set<string>): void => {
  const words: Word[] = [...line.matchAll(/\S+/g)].map((m) => ({ text: m[0], start: m.index, end: m.index + m[0].length }));
  let next = 0;
  for (const m of line.matchAll(FORM)) {
    // Delante de la forma, sin el espacio ni la coma que la separan del nombre.
    let prefixEnd = m.index;
    while (prefixEnd > 0 && /[ \t]/.test(line.charAt(prefixEnd - 1))) prefixEnd--;
    if (line.charAt(prefixEnd - 1) === ",") prefixEnd--;
    while (prefixEnd > 0 && /[ \t]/.test(line.charAt(prefixEnd - 1))) prefixEnd--;
    // Las formas van en orden: el puntero solo avanza.
    while (next < words.length && (words[next] as Word).start < prefixEnd) next++;
    const lastIndex = next - 1;
    const lastWord = words[lastIndex];
    if (lastWord === undefined || lastWord.end > prefixEnd + 1) continue;
    // La palabra pegada a la forma, sin la coma que la separa de ella («Ficticia,»).
    const last = lastWord.end > prefixEnd ? lastWord.text.slice(0, prefixEnd - lastWord.start) : lastWord.text;
    if (last === "") continue;
    const allCaps = lettersIn(last) >= 2 && ALL_CAPS.test(last);
    const accept = (word: string): boolean => (allCaps ? ALL_CAPS.test(word) : CAPITALIZED.test(word) || PARTICLES.has(word));
    if (!accept(last)) continue;
    let first = lastIndex;
    while (first > 0 && lastIndex - first + 1 < MAX_WORDS && accept((words[first - 1] as Word).text)) first--;
    let run = words.slice(first, lastIndex + 1);
    // Fuera lo que abre la frase y no es del nombre: partículas en minúscula y palabras de documento.
    while (run.length > 0) {
      const head = (run[0] as Word).text;
      const lowerParticle = PARTICLES.has(head) && !allCaps;
      if (!lowerParticle && head !== "&" && !NOT_A_START.has(plain(head))) break;
      run = run.slice(1);
    }
    if (!run.some((w) => !PARTICLES.has(plain(w.text)) && lettersIn(w.text) >= 2)) continue;
    const end = offset + m.index + m[0].length;
    const add = (from: number) => {
      const value = text.slice(offset + from, end);
      if (value.length <= MAX_NAME) out.add(value);
    };
    add((run[0] as Word).start);
    // Una racha que junta dos nombres («Paz Ficticia y de MB Ficticia Ltd»): también la parte pegada a la forma.
    if (!allCaps) {
      for (let i = 1; i < run.length; i++) {
        const before = (run[i - 1] as Word).text;
        const word = (run[i] as Word).text;
        if (PARTICLES.has(before) && CAPITALIZED.test(word) && lettersIn(word) >= 2) add((run[i] as Word).start);
      }
    }
  }
};

/** Las empresas con forma jurídica del texto, tal como están escritas (con la forma). */
export const findLegalFormCompanies = (text: string): string[] => {
  const out = new Set<string>();
  let offset = 0;
  for (const line of text.split("\n")) {
    collectLine(line, offset, text, out);
    offset += line.length + 1;
  }
  return [...out];
};
