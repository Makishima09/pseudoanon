import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/*
 * Dónde está cada cosa que el servidor necesita del disco: la interfaz
 * compilada, el modelo y el WASM del detector de nombres y la carpeta de
 * datos. Hay dos formas de arrancar:
 *
 * - desde el repositorio (`pnpm start`): todo sale de la raíz del repositorio,
 *   como siempre;
 * - el servidor en un solo archivo (`server.mjs`, el que lleva el instalador):
 *   no hay repositorio ni `node_modules`, y lo demás está en una carpeta
 *   `resources` junto al archivo (o en la que diga `PSEUDOANON_RESOURCES_DIR`).
 */

export interface Layout {
  dataDir: string;
  staticDir: string;
  /** Solo con carpeta de recursos: de dónde carga el detector su modelo y el WASM de ONNX Runtime. */
  detector?: { modelDir: URL; wasmDir: URL };
}

export interface LayoutInput {
  env: Readonly<Record<string, string | undefined>>;
  /** `import.meta.url` del archivo que arranca: `dist/main.js` o `server.mjs`. */
  moduleUrl: string;
  /** Si es el servidor en un solo archivo. */
  bundled: boolean;
}

const nonEmpty = (value: string | undefined): string | undefined => (value === undefined || value === "" ? undefined : value);

/** Una carpeta como URL acabada en barra, para que `new URL("x", carpeta)` quede dentro. */
const folderUrl = (path: string): URL => {
  const url = pathToFileURL(path);
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url;
};

export const resolveLayout = ({ env, moduleUrl, bundled }: LayoutInput): Layout => {
  const dataEnv = nonEmpty(env["PSEUDOANON_DATA_DIR"]);
  const resourcesEnv = nonEmpty(env["PSEUDOANON_RESOURCES_DIR"]);
  const repoRoot = bundled ? undefined : fileURLToPath(new URL("../../../", moduleUrl));

  let dataDir = dataEnv;
  if (dataDir === undefined) {
    // Fuera del repositorio no hay un sitio razonable por defecto: quien lo arranca dice dónde.
    if (repoRoot === undefined) throw new Error("Falta PSEUDOANON_DATA_DIR: la carpeta donde guardar los ajustes y los registros.");
    dataDir = join(repoRoot, "data");
  }

  if (resourcesEnv === undefined && repoRoot !== undefined) {
    return { dataDir, staticDir: join(repoRoot, "apps", "web", "dist") };
  }

  const resources = resourcesEnv === undefined ? join(dirname(fileURLToPath(moduleUrl)), "resources") : resolve(resourcesEnv);
  return {
    dataDir,
    staticDir: join(resources, "web"),
    detector: { modelDir: folderUrl(join(resources, "models", "rampart-edge")), wasmDir: folderUrl(join(resources, "ort")) },
  };
};
