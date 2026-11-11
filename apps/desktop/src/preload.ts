import { contextBridge, ipcRenderer } from "electron";

/*
 * El puente entre la página y la aplicación de escritorio. La página no tiene
 * Node ni acceso a Electron (aislamiento de contexto y sandbox): solo ve
 * `window.pseudoanonDesktop`, con el interruptor de arranque de Ajustes. El
 * proceso principal comprueba que quien pregunta es la propia aplicación.
 *
 * Con sandbox, este archivo no puede importar nada del proyecto: los nombres
 * de los canales se repiten aquí (`autostart.ts`; lo comprueba preload.test.ts).
 */

contextBridge.exposeInMainWorld("pseudoanonDesktop", {
  getOpenAtLogin: (): Promise<boolean> => ipcRenderer.invoke("pseudoanon:open-at-login:get") as Promise<boolean>,
  // El valor va tal cual: el proceso principal rechaza lo que no sea true o false.
  setOpenAtLogin: (value: boolean): Promise<boolean> => ipcRenderer.invoke("pseudoanon:open-at-login:set", value) as Promise<boolean>,
});
