/*
 * Adaptado de reforma-digital (packages/agent/src/rampart-edge.ts y la
 * función `enMayuscula`/`fiable` de packages/agent/src/detector.ts),
 * https://github.com/samuelcorsan/reforma-digital
 * Copyright (c) 2026 Reforma Digital contributors. Licencia MIT; texto
 * completo en THIRD_PARTY_NOTICES.md.
 *
 * Cambios respecto al original: nombres en inglés, carga perezosa y una sola
 * vez, huella SHA-256 del modelo comprobada al cargar, inferencias en fila
 * (una sesión de ONNX Runtime no admite dos a la vez), errores sin el texto
 * analizado, sin zod y solo nombres y direcciones (los identificadores, los
 * correos y los teléfonos los cubren las reglas del seudonimizador).
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import * as ort from "onnxruntime-web";
import { NameDetectorError, type DetectedKind, type DetectedSpan, type NameDetector } from "./detector.js";

/**
 * Rampart Edge (CC0, National Design Studio): un modelo de 1,45 MB que marca
 * datos personales en un texto. Corre en este equipo con ONNX Runtime en
 * WebAssembly, sin binarios nativos ni descargas: el modelo va en el paquete.
 *
 * Sigue su ficha (huggingface.co/nationaldesignstudio/rampart-edge):
 * tokenizador BERT en minúsculas y sin tildes, ventanas de 384 posiciones con
 * 96 de solape y, en cada token, la etiqueta más probable.
 */

/** La carpeta del modelo que va con el paquete. Vale igual desde `src` (tests) que desde `dist`. */
export const DEFAULT_MODEL_DIR = new URL("../models/rampart-edge/", import.meta.url);

/**
 * Huellas de la revisión `69a99a3f0d3cbdb8db11f2ac97899f654be109bf` del
 * repositorio oficial. Si el archivo cambia, no se carga: un modelo distinto
 * hay que evaluarlo antes de confiarle los datos.
 */
const PINNED_SHA256: Readonly<Record<string, string>> = {
  "config.json": "01e20d1a4acb7af422d9182c8d3ff2d506c6cd6b0ca26bead3697f5e380ae00a",
  "vocab.txt": "ee0684683c7fb15744d0136e671cd7def76ae4d4ddafb72ced864e94c8d32c9a",
  "onnx/model_q4.onnx": "73fce00c229d8318d7e1f8decccc5ad2dbf7aa45a872364b54d632c38a9eb16c",
};

/** Una pieza del tokenizador, con dónde está ella y dónde está la palabra a la que pertenece. */
export type Piece = { id: number; start: number; end: number; word: readonly [number, number] };

/** Un tramo tal como sale del modelo, con su etiqueta sin el prefijo B-/I-. */
export type RawSpan = { label: string; start: number; end: number; score: number };

/**
 * Lo que BERT trata como palabra suelta: la puntuación, los signos ASCII
 * (`$`, `+`, `<`, `|`…) y cada ideograma chino. Los demás símbolos (emojis,
 * `€`, `½`) van pegados a su palabra.
 */
const STANDALONE = /[\p{P}!-/:-@[-`{-~\p{Unified_Ideograph}]/u;
/** BERT da por desconocida una palabra más larga que esto. */
const MAX_WORD = 100;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

export const readVocabulary = (text: string): ReadonlyMap<string, number> =>
  new Map(text.split("\n").map((token, index) => [token.trim(), index]));

const charAt = (text: string, index: number): string => String.fromCodePoint(text.codePointAt(index) ?? 0);

/**
 * Tokenizador WordPiece de BERT (minúsculas, sin tildes) que conserva, para
 * cada pieza, su posición en el texto original: hace falta saber qué parte
 * del texto tapar.
 */
export function tokenize(text: string, vocab: ReadonlyMap<string, number>): Piece[] {
  const unknown = vocab.get("[UNK]");
  if (unknown === undefined) throw new Error("vocabulary without [UNK]");
  // Palabras con su texto normalizado y, para cada carácter normalizado, su posición original.
  type Word = { t: string; pos: number[]; start: number; end: number };
  const words: Word[] = [];
  let current: Word | null = null;
  for (let i = 0; i < text.length; ) {
    const c = charAt(text, i);
    const next = i + c.length;
    // Los caracteres de control y de formato se quitan sin separar: «a​b» es «ab».
    if (/[\t\n\r\p{Zs}]/u.test(c)) {
      current = null;
    } else if (!/[\p{Cc}\p{Cf}]/u.test(c)) {
      const n = c.toLowerCase().normalize("NFD").replace(/\p{Mn}/gu, "");
      if (STANDALONE.test(c)) {
        words.push({ t: n, pos: [...n].map(() => i), start: i, end: next });
        current = null;
      } else if (n) {
        if (!current) {
          current = { t: "", pos: [], start: i, end: i };
          words.push(current);
        }
        for (const _ of n) current.pos.push(i);
        current.t += n;
        current.end = next;
      }
    }
    i = next;
  }
  const pieces: Piece[] = [];
  for (const w of words) {
    const word = [w.start, w.end] as const;
    const letters = [...w.t];
    const endOf = (k: number): number => {
      const i = w.pos[k] ?? w.end;
      return i + charAt(text, i).length;
    };
    const sub: Piece[] = [];
    let from = 0;
    while (letters.length <= MAX_WORD && from < letters.length) {
      let to = letters.length;
      let id: number | undefined;
      // La pieza más larga que esté en el vocabulario; las que siguen a otra llevan «##».
      for (; to > from; to--) {
        id = vocab.get((from ? "##" : "") + letters.slice(from, to).join(""));
        if (id !== undefined) break;
      }
      if (id === undefined) break;
      sub.push({ id, start: w.pos[from] ?? w.start, end: endOf(to - 1), word });
      from = to;
    }
    // Si no se puede trocear entera, la palabra es desconocida.
    pieces.push(...(from === letters.length && sub.length ? sub : [{ id: unknown, start: w.start, end: w.end, word }]));
  }
  return pieces;
}

const KIND_BY_LABEL: Readonly<Record<string, DetectedKind>> = { NAME: "person", ADDRESS: "address" };

/**
 * Lo que el modelo marca y no suele ser un nombre o una dirección: un trozo
 * de palabra o un «nombre» sin ninguna palabra en mayúscula («hijo»). Y el
 * modelo a veces se lleva las palabras de al lado («Elija la oficina»): un
 * nombre se queda de la primera a la última palabra en mayúscula, con los
 * «de la» de en medio. Los demás tipos del modelo (identificadores, correos,
 * teléfonos) se descartan: las reglas del seudonimizador los cubren mejor.
 */
export function refineSpans(text: string, spans: readonly RawSpan[]): DetectedSpan[] {
  const out: DetectedSpan[] = [];
  for (const s of spans) {
    const kind = KIND_BY_LABEL[s.label];
    if (kind === undefined) continue;
    if (LETTER_OR_DIGIT.test(text.charAt(s.start - 1)) || LETTER_OR_DIGIT.test(text.charAt(s.end))) continue;
    if (kind === "address") {
      out.push({ kind, start: s.start, end: s.end, score: s.score });
      continue;
    }
    const capitalised = [...text.slice(s.start, s.end).matchAll(/\S+/g)].filter((m) => /^\p{Lu}/u.test(m[0]));
    const first = capitalised[0];
    const last = capitalised.at(-1);
    if (first === undefined || last === undefined) continue;
    out.push({ kind, start: s.start + first.index, end: s.start + last.index + last[0].length, score: s.score });
  }
  return out;
}

const sha256 = (data: Uint8Array | string): string => createHash("sha256").update(data).digest("hex");

type Config = { labels: readonly string[]; maxTokens: number; stride: number };

const readConfig = (raw: string): Config => {
  const c = JSON.parse(raw) as { span_labels?: unknown; max_tokens?: unknown; stride?: unknown };
  const labels = c.span_labels;
  if (!Array.isArray(labels) || labels.length === 0 || labels.some((l) => typeof l !== "string"))
    throw new Error("invalid span_labels");
  if (!Number.isInteger(c.max_tokens) || (c.max_tokens as number) <= 2) throw new Error("invalid max_tokens");
  if (!Number.isInteger(c.stride) || (c.stride as number) < 0) throw new Error("invalid stride");
  return { labels: labels as string[], maxTokens: c.max_tokens as number, stride: c.stride as number };
};

type Classifier = (text: string) => Promise<RawSpan[]>;

/** Los dos archivos de ONNX Runtime que carga en Node: el código que arranca el WASM y el propio WASM. */
const ORT_WASM_FILES = { mjs: "ort-wasm-simd-threaded.mjs", wasm: "ort-wasm-simd-threaded.wasm" } as const;

/** Carga el modelo de una carpeta local (nunca de internet) y devuelve con qué analizar un texto. */
async function loadClassifier(modelDir: URL, pinned: boolean, wasmDir: URL | undefined): Promise<Classifier> {
  const [model, vocabText, configText] = await Promise.all([
    readFile(new URL("onnx/model_q4.onnx", modelDir)),
    readFile(new URL("vocab.txt", modelDir), "utf8"),
    readFile(new URL("config.json", modelDir), "utf8"),
  ]);
  if (pinned) {
    const actual: Record<string, string> = {
      "config.json": sha256(configText),
      "vocab.txt": sha256(vocabText),
      "onnx/model_q4.onnx": sha256(model),
    };
    for (const [file, expected] of Object.entries(PINNED_SHA256))
      if (actual[file] !== expected) throw new Error(`unexpected hash for ${file}`);
  }
  const config = readConfig(configText);
  const vocab = readVocabulary(vocabText);
  const cls = vocab.get("[CLS]");
  const sep = vocab.get("[SEP]");
  if (cls === undefined || sep === undefined || !vocab.has("[UNK]")) throw new Error("unexpected vocabulary");
  // Un hilo y sin workers: no hacen falta para un modelo tan pequeño y así no hay procesos aparte.
  ort.env.wasm.numThreads = 1;
  // Fuera del repositorio no hay node_modules: los archivos de ONNX Runtime van en su propia carpeta.
  if (wasmDir !== undefined)
    ort.env.wasm.wasmPaths = { mjs: new URL(ORT_WASM_FILES.mjs, wasmDir).href, wasm: new URL(ORT_WASM_FILES.wasm, wasmDir).href };
  const session = await ort.InferenceSession.create(model);
  const labels = config.labels;
  const content = config.maxTokens - 2;
  const step = Math.max(1, content - config.stride);
  const tensor = (values: readonly number[]) =>
    new ort.Tensor("int64", BigInt64Array.from(values, (v) => BigInt(v)), [1, values.length]);

  return async (text) => {
    const pieces = tokenize(text, vocab);
    if (pieces.length === 0) return [];
    // Cada token se queda con la etiqueta de la ventana en la que está más lejos del borde.
    const chosen = pieces.map(() => ({ label: 0, prob: 0, margin: -1 }));
    for (let from = 0; from < pieces.length; from += step) {
      const window = pieces.slice(from, from + content);
      const ids = [cls, ...window.map((p) => p.id), sep];
      const output = await session.run({ input_ids: tensor(ids), attention_mask: tensor(ids.map(() => 1)) });
      const logits = output["token_logits"]?.data;
      if (!(logits instanceof Float32Array)) throw new Error("model returned no token logits");
      window.forEach((_, k) => {
        const row = logits.subarray((k + 1) * labels.length, (k + 2) * labels.length);
        const max = Math.max(...row);
        const total = row.reduce((sum, x) => sum + Math.exp(x - max), 0);
        const margin = Math.min(k, window.length - 1 - k);
        const c = chosen[from + k];
        if (c !== undefined && margin > c.margin) Object.assign(c, { label: row.indexOf(max), prob: 1 / total, margin });
      });
      if (from + content >= pieces.length) break;
    }
    // Tokens seguidos con el mismo tipo (B- y sus I-) son un dato, ampliado a palabras enteras.
    const spans: (RawSpan & { probs: number[] })[] = [];
    pieces.forEach((p, k) => {
      const c = chosen[k];
      const label = labels[c?.label ?? 0] ?? "O";
      if (label === "O" || c === undefined) return;
      const type = label.slice(2);
      const previous = spans.at(-1);
      const before = labels[chosen[k - 1]?.label ?? 0] ?? "O";
      const continues =
        previous !== undefined &&
        previous.label === type &&
        (label.startsWith("I-") || previous.end >= p.word[0]) &&
        before !== "O";
      if (continues) {
        previous.end = p.word[1];
        previous.probs.push(c.prob);
      } else spans.push({ label: type, start: p.word[0], end: p.word[1], score: 0, probs: [c.prob] });
    });
    return spans.map(({ probs, ...s }) => ({ ...s, score: probs.reduce((a, b) => a + b, 0) / probs.length }));
  };
}

/** Cuántos textos analizados se recuerdan: las instrucciones de las tres llamadas y algo más. */
const RECENT_TEXTS = 16;

export interface RampartEdgeOptions {
  /**
   * Otra carpeta con un modelo de la misma forma (config.json, vocab.txt y
   * onnx/model_q4.onnx). Sin ella, el que va en el paquete, con su huella
   * comprobada.
   */
  modelDir?: URL;
  /**
   * Si se comprueba la huella del modelo. Por defecto, solo con el modelo del
   * paquete; una copia del mismo modelo en otra carpeta (la de recursos del
   * instalador) la pide con `true`.
   */
  pinned?: boolean;
  /**
   * La carpeta con `ort-wasm-simd-threaded.mjs` y `.wasm` de ONNX Runtime,
   * para cuando no hay `node_modules`. Sin ella, los del paquete
   * `onnxruntime-web`. Afecta a todo el proceso: ONNX Runtime se inicia una vez.
   */
  wasmDir?: URL;
}

/**
 * El detector con Rampart Edge. El modelo se carga la primera vez que hace
 * falta y se reutiliza; si no se puede cargar, esa petición falla y la
 * siguiente lo vuelve a intentar.
 */
export function createRampartEdgeDetector(options: RampartEdgeOptions = {}): NameDetector {
  const modelDir = options.modelDir ?? DEFAULT_MODEL_DIR;
  const pinned = options.pinned ?? options.modelDir === undefined;
  let loading: Promise<Classifier> | undefined;
  // Las inferencias van de una en una: la sesión de ONNX Runtime no admite dos a la vez.
  let queue: Promise<unknown> = Promise.resolve();
  // Los últimos textos analizados: las instrucciones de cada llamada se repiten
  // en todas sus peticiones y analizarlas otra vez costaría hasta un segundo.
  // Pocos y solo en memoria: no se guarda nada en disco.
  const recent = new Map<string, readonly DetectedSpan[]>();
  const copy = (spans: readonly DetectedSpan[]): DetectedSpan[] => spans.map((s) => ({ ...s }));

  const classifier = (): Promise<Classifier> => {
    if (loading === undefined) {
      loading = loadClassifier(modelDir, pinned, options.wasmDir).catch(() => {
        loading = undefined;
        throw new NameDetectorError("model_unavailable");
      });
    }
    return loading;
  };

  return {
    async detect(text) {
      if (typeof text !== "string") throw new NameDetectorError("inference_failed");
      const cached = recent.get(text);
      if (cached !== undefined) return copy(cached);
      const classify = await classifier();
      const run = queue.then(() => classify(text));
      queue = run.catch(() => undefined);
      let spans: DetectedSpan[];
      try {
        spans = refineSpans(text, await run);
      } catch {
        throw new NameDetectorError("inference_failed");
      }
      recent.set(text, copy(spans));
      if (recent.size > RECENT_TEXTS) recent.delete(recent.keys().next().value as string);
      return spans;
    },
  };
}
