import { dirname, join, resolve } from "node:path";

/*
 * Lo que decide cómo arranca la aplicación de escritorio, sin Electron: así se
 * prueba con vitest.
 */

/** El argumento del arranque al iniciar sesión: solo el servidor y el icono junto al reloj, sin ventana. */
export const HIDDEN_ARG = "--oculto";

export const startsHidden = (argv: readonly string[]): boolean => argv.includes(HIDDEN_ARG);

type Env = Readonly<Record<string, string | undefined>>;

/**
 * La carpeta de datos pedida con `PSEUDOANON_DATA_DIR` (las pruebas usan una
 * temporal). Sin ella, la de la aplicación (`%APPDATA%\pseudoanon`).
 */
export const dataDirOverride = (env: Env): string | undefined => {
  const dir = env["PSEUDOANON_DATA_DIR"];
  return dir === undefined || dir === "" ? undefined : resolve(dir);
};

/** El entorno del servidor: guarda en la carpeta de datos y no abre el navegador (ya está la ventana). */
export const serverEnv = (env: Env, dataDir: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) if (value !== undefined) out[key] = value;
  return { ...out, PSEUDOANON_DATA_DIR: dataDir, PSEUDOANON_NO_OPEN: "1" };
};

/**
 * El servidor en un solo archivo. Instalado, va en `resources/server` (fuera
 * del asar, ver `electron-builder.yml`); en desarrollo, el que deja
 * `pnpm bundle:server`.
 */
export const serverEntry = (where: { packaged: boolean; resourcesPath: string; appDir: string }): string =>
  where.packaged
    ? join(where.resourcesPath, "server", "server.mjs")
    : join(dirname(where.appDir), "server", "standalone", "server.mjs");
