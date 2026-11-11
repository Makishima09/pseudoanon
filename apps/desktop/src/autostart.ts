import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { HIDDEN_ARG } from "./launch.js";

/*
 * Abrir pseudoanon al iniciar sesión en Windows, en segundo plano (con
 * `--oculto`). Viene activado: la primera vez que arranca la aplicación
 * instalada se activa y se apunta en la carpeta de datos; desde entonces
 * manda lo que elija la persona en Ajustes (o en el Administrador de tareas).
 */

/** Los argumentos con los que Windows la abre al iniciar sesión. */
export const LOGIN_ARGS: readonly string[] = [HIDDEN_ARG];
/** Los canales del interruptor de Ajustes; `preload.ts` los repite (no puede importar nada). */
export const OPEN_AT_LOGIN_CHANNELS = { get: "pseudoanon:open-at-login:get", set: "pseudoanon:open-at-login:set" } as const;
/** El nombre de la entrada en `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` (lo borra el desinstalador, `build/installer.nsh`). */
export const LOGIN_ITEM_NAME = "pseudoanon";

export interface LoginItem {
  get(): boolean;
  set(openAtLogin: boolean): void;
}

/**
 * Solo la aplicación instalada toca el arranque de Windows: en desarrollo
 * apuntaría al Electron del repositorio, y las pruebas lo apagan con
 * `PSEUDOANON_NO_AUTOSTART=1`.
 */
export const usesSystemLoginItem = (packaged: boolean, env: Readonly<Record<string, string | undefined>>): boolean =>
  packaged && env["PSEUDOANON_NO_AUTOSTART"] !== "1";

/** Un arranque de sesión que solo vive en memoria: el interruptor funciona, pero Windows no se entera. */
export const memoryLoginItem = (): LoginItem => {
  let value = false;
  return {
    get: () => value,
    set: (next) => {
      value = next;
    },
  };
};

export interface DefaultFlag {
  applied(): boolean;
  markApplied(): void;
}

/** La marca de «ya se activó una vez», en un archivo de la carpeta de datos. */
export const defaultFlag = (path: string): DefaultFlag => ({
  applied: () => {
    try {
      readFileSync(path, "utf8");
      // Existe: aunque esté roto, alguien ya pasó por aquí. Mejor no activar de más.
      return true;
    } catch {
      return false;
    }
  },
  markApplied: () => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify({ defaultApplied: true })}\n`, "utf8");
  },
});

/** La primera vez, activado; después, nunca se vuelve a tocar solo. */
export const applyDefaultOnce = (item: LoginItem, flag: DefaultFlag): void => {
  if (flag.applied()) return;
  item.set(true);
  flag.markApplied();
};
