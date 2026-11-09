import { spawn } from "node:child_process";

/*
 * Abre la aplicación en el navegador del equipo. Es el único fichero que lanza
 * procesos (lo comprueba el test de punto único) y solo lanza el abridor del
 * sistema con la dirección local.
 */
export const openBrowser = (url: string): void => {
  // Solo la dirección local de la aplicación: nada que el sistema pudiera interpretar como otra orden.
  if (!/^https?:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}\/$/.test(url)) return;
  const [command, args] =
    process.platform === "win32"
      ? ["cmd", ["/c", "start", "", url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  try {
    const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });
    child.on("error", () => undefined);
    child.unref();
  } catch {
    // Sin navegador (la cajita): la dirección ya se ha escrito en la consola.
  }
};
