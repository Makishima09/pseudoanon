/*
 * Empresas que no están en el registro pero se delatan por su forma jurídica
 * («DE PAZ FICTICIA SL», «Desguaces de Paz Ficticia, S.L.», «MB Ficticia
 * Ltd»). Se toma la racha de palabras con mayúscula que va justo delante de
 * la forma, en la misma línea:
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
 */

const FORM_SOURCE = String.raw`(?:S\.\s?L\.(?:\s?[UL]\.)?|S\.\s?A\.(?:\s?U\.)?|S\.\s?Coop\.?|S\.\s?C\.|C\.\s?B\.|SLU|SLL|SL|SAU|SA|Ltd\.?|LTD\.?|Inc\.?|INC\.?|GmbH|LLC|L\.L\.C\.)`;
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
  "saludos", "gracias", "un", "una", "unos", "dice", "segun",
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

/** Las empresas con forma jurídica del texto, tal como están escritas (con la forma). */
export const findLegalFormCompanies = (text: string): string[] => {
  const out = new Set<string>();
  for (const m of text.matchAll(FORM)) {
    const lineStart = text.lastIndexOf("\n", m.index - 1) + 1;
    const prefix = text.slice(lineStart, m.index).replace(/[ \t]*,?[ \t]*$/, "");
    const words = [...prefix.matchAll(/\S+/g)];
    const last = words.at(-1)?.[0];
    if (last === undefined) continue;
    const allCaps = lettersIn(last) >= 2 && ALL_CAPS.test(last);
    const accept = (word: string): boolean =>
      allCaps ? ALL_CAPS.test(word) : CAPITALIZED.test(word) || PARTICLES.has(word);
    let first = words.length;
    while (first > 0 && words.length - first < MAX_WORDS && accept(words[first - 1]?.[0] ?? "")) first--;
    let run = words.slice(first);
    // Fuera lo que abre la frase y no es del nombre: partículas en minúscula y palabras de documento.
    for (;;) {
      const head = run[0]?.[0];
      if (head === undefined) break;
      const lowerParticle = PARTICLES.has(head) && !allCaps;
      if (!lowerParticle && head !== "&" && !NOT_A_START.has(plain(head))) break;
      run = run.slice(1);
    }
    if (!run.some((w) => !PARTICLES.has(plain(w[0])) && lettersIn(w[0]) >= 2)) continue;
    const end = m.index + m[0].length;
    const add = (from: number) => {
      const value = text.slice(lineStart + from, end);
      if (value.length <= MAX_NAME) out.add(value);
    };
    add(run[0]?.index ?? 0);
    // Una racha que junta dos nombres («Paz Ficticia y de MB Ficticia Ltd»): también la parte pegada a la forma.
    if (!allCaps) {
      for (let i = 1; i < run.length; i++) {
        const before = run[i - 1]?.[0] ?? "";
        const word = run[i]?.[0] ?? "";
        if (PARTICLES.has(before) && CAPITALIZED.test(word) && lettersIn(word) >= 2) add(run[i]?.index ?? 0);
      }
    }
  }
  return [...out];
};
