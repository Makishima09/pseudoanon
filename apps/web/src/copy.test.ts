import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/*
 * Es seudonimización: la interfaz nunca puede prometer otra cosa. Se revisa
 * todo el texto de la interfaz (y el HTML de entrada).
 */
const src = fileURLToPath(new URL(".", import.meta.url));
const files = readdirSync(src, { recursive: true, encoding: "utf8" })
  .filter((f) => /\.(tsx?|css)$/.test(f) && !/\.test\.tsx?$/.test(f))
  .map((f) => join(src, f));
files.push(fileURLToPath(new URL("../index.html", import.meta.url)));

describe("textos de la interfaz", () => {
  it("hay textos que revisar", () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it("nunca dicen «anónimo», «anonimizar» ni «anonimización»", () => {
    for (const file of files) expect(readFileSync(file, "utf8"), file).not.toMatch(/an[oó]nim/i);
  });
});
