import { describe, expect, it } from "vitest";
import { createRampartEdgeDetector, NameDetectorError } from "./index.js";

/*
 * Va en un archivo aparte: ONNX Runtime se inicia una vez por proceso, y aquí
 * se inicia mal a propósito.
 */
describe("createRampartEdgeDetector: fallo cerrado sin el WASM", () => {
  it("si la carpeta del WASM no lo tiene, detect falla con un error propio y no usa otro", async () => {
    const detector = createRampartEdgeDetector({ wasmDir: new URL("./no-existe-wasm/", import.meta.url) });
    const error = await detector.detect("Rosalía Inventada Fernández").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NameDetectorError);
    expect(String((error as Error).message)).not.toContain("Rosalía");
  }, 30_000);
});
