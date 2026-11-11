/*
 * El servidor en un solo archivo, para el instalador: arranca con `node` (o
 * Electron) sin `node_modules` y sin el repositorio. Antes hay que compilar
 * (`pnpm build`): se empaqueta `dist/main.js` con los paquetes ya compilados.
 *
 * Sale en `apps/server/standalone/`:
 *
 *   server.mjs                 el servidor con todas sus dependencias
 *   resources/web/             la interfaz compilada (apps/web/dist)
 *   resources/models/          el modelo del detector de nombres, con su licencia
 *   resources/ort/             el WASM de ONNX Runtime y el código que lo arranca
 *
 * Uso: `pnpm --filter @pseudoanon/server bundle`.
 */
import { build } from "esbuild";
import { access, copyFile, cp, mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const serverDir = fileURLToPath(new URL("../", import.meta.url));
const repoRoot = join(serverDir, "..", "..");
const out = join(serverDir, "standalone");
const resources = join(out, "resources");

const mustExist = async (path, hint) => {
  try {
    await access(path);
  } catch {
    throw new Error(`Falta ${path}. ${hint}`);
  }
};

const entry = join(serverDir, "dist", "main.js");
const webDist = join(repoRoot, "apps", "web", "dist");
await mustExist(entry, "Compila antes con «pnpm build».");
await mustExist(join(webDist, "index.html"), "Compila antes con «pnpm build».");

await rm(out, { recursive: true, force: true });
await mkdir(resources, { recursive: true });

await build({
  entryPoints: [entry],
  outfile: join(out, "server.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  // Así sabe main.ts que no está en el repositorio (ver layout.ts).
  define: { __PSEUDOANON_BUNDLE__: "true" },
  // Las dependencias en CommonJS (mammoth, jszip…) piden `require`, que en un módulo ES no existe.
  banner: { js: 'import { createRequire as __pseudoanonCreateRequire } from "node:module";\nconst require = __pseudoanonCreateRequire(import.meta.url);' },
  logLevel: "warning",
});

await cp(webDist, join(resources, "web"), { recursive: true });
await cp(join(repoRoot, "packages", "name-detector", "models", "rampart-edge"), join(resources, "models", "rampart-edge"), { recursive: true });

// ONNX Runtime, desde el paquete que usa el detector.
const fromDetector = createRequire(join(repoRoot, "packages", "name-detector", "package.json"));
const ortDist = dirname(fromDetector.resolve("onnxruntime-web"));
await mkdir(join(resources, "ort"));
for (const file of ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) await copyFile(join(ortDist, file), join(resources, "ort", file));

console.log(`Servidor en un solo archivo: ${join(out, "server.mjs")}`);
