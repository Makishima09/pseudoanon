/*
 * Lo que la aplicación de escritorio añade a la página (`apps/desktop/src/preload.ts`).
 * En el navegador, o desde otro equipo de la red, no existe: lo que depende de
 * ello no se enseña.
 */

export interface DesktopApi {
  /** Si pseudoanon se abre (en segundo plano) al iniciar sesión en Windows. */
  getOpenAtLogin(): Promise<boolean>;
  /** Lo cambia y devuelve cómo queda. */
  setOpenAtLogin(value: boolean): Promise<boolean>;
}

export const desktopApi = (host: object = globalThis): DesktopApi | null => {
  const candidate: unknown = (host as { pseudoanonDesktop?: unknown }).pseudoanonDesktop;
  if (typeof candidate !== "object" || candidate === null) return null;
  const api = candidate as Partial<Record<keyof DesktopApi, unknown>>;
  return typeof api.getOpenAtLogin === "function" && typeof api.setOpenAtLogin === "function" ? (candidate as DesktopApi) : null;
};
