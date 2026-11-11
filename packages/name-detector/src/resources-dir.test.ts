import { appendFileSync, copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { createRampartEdgeDetector, DEFAULT_MODEL_DIR, NameDetectorError } from "./index.js";

/*
 * El modelo y el WASM de ONNX Runtime desde una carpeta de recursos, como en
 * el servidor de un solo archivo que lleva el instalador. Va en un archivo
 * aparte: ONNX Runtime se inicia una vez por proceso con la carpeta que tenga.
 */

const temp = mkdtempSync(join(tmpdir(), "pseudoanon-recursos-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

const ortDist = dirname(createRequire(import.meta.url).resolve("onnxruntime-web"));
const folder = (path: string) => pathToFileURL(join(path, "/"));

const copyModel = (name: string): URL => {
  const dir = join(temp, name);
  cpSync(DEFAULT_MODEL_DIR, dir, { recursive: true });
  return folder(dir);
};

describe("createRampartEdgeDetector con una carpeta de recursos", () => {
  it("con la huella exigida, una copia del modelo con un byte cambiado no se carga", async () => {
    const modelDir = copyModel("modelo-cambiado");
    appendFileSync(new URL("config.json", modelDir), " ");
    const detector = createRampartEdgeDetector({ modelDir, pinned: true });
    const error = await detector.detect("Leocadio Ficticio Prado").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NameDetectorError);
    expect((error as NameDetectorError).code).toBe("model_unavailable");
  });

  it("carga el modelo y el WASM copiados en otra carpeta y encuentra un nombre ficticio", async () => {
    const modelDir = copyModel("modelo");
    const ort = join(temp, "ort");
    mkdirSync(ort);
    for (const file of ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) copyFileSync(join(ortDist, file), join(ort, file));
    const detector = createRampartEdgeDetector({ modelDir, wasmDir: folder(ort), pinned: true });
    const text = "Te paso el contacto de Leocadio Ficticio Prado, el gestor de mi cuñado.";
    const spans = (await detector.detect(text)).map((s) => text.slice(s.start, s.end));
    expect(spans).toContain("Leocadio Ficticio Prado");
  }, 30_000);
});
