import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// El paquete se quiere vender aparte: si importa algo de la aplicación o
// arrastra dependencias, deja de poder separarse sin reescribirlo.
const srcDir = fileURLToPath(new URL(".", import.meta.url));
const packageDir = join(srcDir, "..");

const sources = readdirSync(srcDir, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".ts"))
  .map((f) => ({ file: f, text: readFileSync(join(srcDir, f), "utf8") }));

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g;
const specifiers = (text: string) => [...text.matchAll(IMPORT)].map((m) => m[1]!);

describe("límites del paquete", () => {
  it("hay código que comprobar", () => {
    expect(sources.some((s) => s.file === "index.ts")).toBe(true);
  });

  it("el código del paquete solo importa rutas relativas", () => {
    for (const { file, text } of sources.filter((s) => !s.file.endsWith(".test.ts"))) {
      for (const spec of specifiers(text)) {
        expect(spec.startsWith("./") || spec.startsWith("../"), `${file}: ${spec}`).toBe(true);
      }
    }
  });

  it("los tests solo importan rutas relativas, módulos node: o vitest", () => {
    for (const { file, text } of sources.filter((s) => s.file.endsWith(".test.ts"))) {
      for (const spec of specifiers(text)) {
        const allowed = spec.startsWith("./") || spec.startsWith("node:") || spec === "vitest";
        expect(allowed, `${file}: ${spec}`).toBe(true);
      }
    }
  });

  it("package.json no declara dependencias", () => {
    const pkg = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as Record<
      string,
      unknown
    >;
    for (const field of ["dependencies", "peerDependencies", "optionalDependencies", "devDependencies"]) {
      const deps = (pkg[field] ?? {}) as Record<string, string>;
      expect(Object.keys(deps).filter((d) => d.startsWith("@pseudoanon/")), field).toEqual([]);
    }
    expect(Object.keys((pkg.dependencies ?? {}) as object)).toEqual([]);
  });
});
