# Instalador de Windows para pseudoanon

## Objetivo

Que pseudoanon se instale en un ordenador de la oficina como cualquier programa
(«pseudoanon-setup.exe», doble clic), se abra en su propia ventana, arranque
solo al iniciar sesión y guarde la clave de Anthropic cifrada.

## Problema

Hoy pseudoanon necesita Node instalado y un comando en una terminal. Un cliente
no puede usarlo así, ni dejarlo en marcha sin que alguien lo arranque.

## Por qué así

- Modelo: Clonify Studio (Electron + electron-builder NSIS, por usuario, sin
  administrador, iconos, arranque al iniciar sesión, actualizaciones desde un
  repositorio público de descargas). Electron ya lleva Node 22 y pseudoanon no
  tiene módulos nativos.
- Decisiones del dueño (10–11/11/2026): ventana propia (no el navegador); solo
  software por ahora, instalado en cada ordenador. La futura cajita será este
  mismo programa en un miniordenador con inicio de sesión automático.
- La clave cifrada con la protección de datos de Windows (DPAPI): un archivo de
  datos copiado a otro equipo no sirve.

## Alcance

- Dentro: el servidor empaquetado, la aplicación de escritorio (ventana, icono
  junto al reloj, una sola instancia, arranque oculto), el instalador NSIS en
  español por usuario, el interruptor de arranque en Ajustes y la clave cifrada.
- Fuera por ahora: la firma de código (los pilotos van sin firmar), la
  publicación de actualizaciones (hace falta crear un repositorio público:
  decisión del dueño), el servicio de Windows y la cajita.

## Restricciones

- Fallar cerrado. La única salida a la IA sigue siendo el guard.
- Solo datos ficticios en pruebas y ejemplos. Ninguna llamada real a Anthropic
  en las pruebas.
- No abrir `.env`, `data/`, `reports/`, `export/` ni `exportacion.json`. El
  programa instalado empieza con sus datos vacíos en `%APPDATA%\pseudoanon`; no
  se migra `data/` sin que el dueño lo pida.
- No parar ni reiniciar la instancia del dueño en 127.0.0.1:4317. Las pruebas
  usan otro puerto (`PSEUDOANON_PORT`) y una carpeta de datos temporal
  (`PSEUDOANON_DATA_DIR`).
- No instalar el programa en el equipo del dueño durante las pruebas: se prueba
  la carpeta desempaquetada; la instalación la prueba el dueño.
- Ventana segura: aislamiento de contexto, sin Node en la página, navegación
  limitada al propio servidor, enlaces externos al navegador.
- Commits convencionales en español, sin atribución a IA. Comentarios y
  documentos en español; identificadores en inglés.
- Nunca llamarlo anonimización.

## TDD

Tests primero en la lógica (paquetes, servidor y lo que se pueda separar de
Electron). Runner: vitest. Fuente: `odd/tasks/producto-pseudoanon.md`.

## Ruta y entrega

- Ruta: un escritor delegado (varias piezas no triviales). El padre revisa,
  hace una comprobación puntual y actualiza la copia en Engram.
- Previsión: unas 1.000 líneas. Rama `feat/instalador-windows`, un commit (o
  más) por tarea, subida al remoto. Se une a `main` cuando el dueño haya
  instalado y probado el programa.

## Tareas

- [x] I1. Servidor en un solo archivo: empaquetar `apps/server` con sus paquetes
  para que arranque sin `node_modules`, con los modelos y el WASM del detector
  de nombres resueltos desde una carpeta de recursos. Prueba: arranca desde una
  carpeta temporal, fuera del repositorio, con datos temporales.
- [x] I2. Aplicación de escritorio (`apps/desktop`): el servidor en un proceso
  aparte, la ventana en la dirección local, el icono junto al reloj (Abrir /
  Salir), cerrar la ventana no lo para, una sola instancia, arranque oculto con
  un argumento, datos en `%APPDATA%\pseudoanon`.
- [x] I3. Instalador NSIS por usuario, en español, con icono, accesos en el
  escritorio y en el menú Inicio, desinstalador y «abrir al terminar».
  Prueba: la carpeta desempaquetada arranca y responde.
- [x] I4. Arranque al iniciar sesión (oculto), activado de inicio, con un
  interruptor en Ajustes que solo sale en la aplicación de escritorio.
- [x] I5. Clave de Anthropic cifrada con DPAPI en la aplicación de escritorio.
  Si no se puede descifrar (otro equipo), se trata como sin clave y se pide de
  nuevo; una clave antigua en claro se cifra al cargarla.
- [ ] I6. (Pendiente del dueño) Actualizaciones automáticas desde un
  repositorio público de descargas.

## Criterios de aceptación

- `pnpm build` y `pnpm test` en verde.
- Sale `pseudoanon-setup-<versión>.exe`. La carpeta desempaquetada arranca con
  datos temporales y la página responde con 200 en el puerto de prueba.
- Ninguna petición de la ventana sale fuera del servidor local.
- La clave guardada por la aplicación de escritorio no está en claro en el
  archivo de ajustes.

## Progreso

- 11/11/2026: rama `feat/instalador-windows` en un worktree aparte
  (`../pseudoanon-instalador`), para no tocar la instancia del dueño. Plan en
  `76ae2a8`.
- 11/11/2026, I1 (escritor delegado): `pnpm bundle:server` compila y empaqueta
  con esbuild `dist/main.js` en `apps/server/standalone/server.mjs` (4,7 MB,
  ESM, sin `node_modules`), con `resources/web`, `resources/models/rampart-edge`
  y `resources/ort` (el `.mjs` y el `.wasm` de ONNX Runtime). `layout.ts` decide
  las rutas: en el repositorio, igual que antes; en el archivo único, la
  carpeta `resources` de al lado o `PSEUDOANON_RESOURCES_DIR`, y
  `PSEUDOANON_DATA_DIR` obligatoria (sin ella no arranca). El detector admite
  `wasmDir` y `pinned`: la copia del modelo en recursos se carga con su huella
  comprobada. RED: `layout.test.ts` sin módulo; la copia con un byte cambiado
  se cargaba y un `wasmDir` inexistente se ignoraba. GREEN: `pnpm build` en
  verde; `pnpm test` 454 tests en 33 ficheros. Humo: copia en una carpeta
  temporal, `node server.mjs` en 4392 con datos temporales: `GET /` 200 y la
  vista previa de «Leocadio Ficticio Prado» sale como `{{PERSON_1}}`; proceso
  parado. Commit `466ec2f`.
- 11/11/2026, I2 (escritor delegado): `apps/desktop` (Electron 45.3, el
  último estable; el 38 de Clonify ya no recibe parches de seguridad). El
  servidor corre en un `utilityProcess` y habla con la aplicación por
  `process.parentPort` (`desktop-bridge.ts`): «en marcha» con su dirección,
  «puerto ocupado» o «no arranca», y «para» al salir. Sin respuesta en un
  minuto o si se para después, aviso en español y se cierra; lo que escribe el
  servidor queda en `pseudoanon.log` de la carpeta de datos. Ventana
  «pseudoanon» sin menú, `contextIsolation`, sin Node, `sandbox`; solo navega
  y pide (`webRequest`) a su propio servidor; `setWindowOpenHandler` manda los
  enlaces http(s) al navegador y deniega lo demás; permisos: solo
  `clipboard-sanitized-write` desde la propia aplicación. En modo red se acepta
  solo el certificado propio, por su huella. Icono junto al reloj (Abrir
  pseudoanon / Salir), cerrar esconde, una sola instancia, `--oculto`. Con
  `PSEUDOANON_DATA_DIR` toda la carpeta de la aplicación (también la de
  Chromium) va ahí. El test de punto único vigila `utilityProcess` (solo
  `server-process.ts`), `loadURL`/`openExternal` (solo `main.ts`) y la red de
  Electron (en ningún sitio). Icono `build/icon.ico` (16–256 px) hecho del
  favicon con `scripts/icons.mjs`, sin dependencias. RED: los tres tests de
  escritorio y `desktop-bridge.test.ts` sin módulo. GREEN: `pnpm build` en
  verde; `pnpm test` 480 tests en 37 ficheros. Comprobado en desarrollo
  (`electron .`, puerto 4394, datos temporales): con `--oculto`, `GET /` 200 y
  vista previa tapada; una segunda instancia sale y enseña la ventana de la
  primera («pseudoanon»); por el protocolo de depuración: sin `require` ni
  `process` en la página, `window.open` y la navegación a un archivo
  bloqueadas, ubicación y cámara denegadas, una petición a otra web
  bloqueada y `navigator.clipboard.write` con html y texto funciona (leído
  del portapapeles de Windows). Con el puerto ocupado sale el aviso
  «pseudoanon no puede arrancar» con el puerto. `%APPDATA%\pseudoanon` no se
  creó. Commit `2d3b509`.
- 11/11/2026, I3 (escritor delegado): `apps/desktop/electron-builder.yml`
  (electron-builder 26.18): NSIS de un clic, `perMachine: false`, solo
  `es_ES`, accesos en el escritorio y el menú Inicio, desinstalador, abrir al
  terminar, `deleteAppDataOnUninstall: false`, icono `build/icon.ico`. El
  servidor (`standalone/`) y el icono del reloj van en `extraResources`, fuera
  del asar. Fusibles: sin `runAsNode`, sin `NODE_OPTIONS` ni `--inspect`, solo
  el asar y con su integridad comprobada. Sin firma (no hay certificado; la
  versión instalada no admite `win.sign`). Problema encontrado: NSIS no abría
  una plantilla de electron-builder porque la ruta de pnpm pasaba de 260
  caracteres (278); `.npmrc` con `virtual-store-dir-max-length=60` lo
  arregla (sin cambios en el lockfile). Las descargas de electron-builder no
  dieron problemas de enlaces simbólicos. `pnpm dist:desktop` deja
  `apps/desktop/release/pseudoanon-setup-0.1.0.exe` (125.643.309 bytes). No se
  ha ejecutado el instalador. Humo de `release/win-unpacked/pseudoanon.exe
  --oculto` en 4393 con datos temporales: `GET /` 200 y vista previa tapada;
  una segunda instancia enseña la ventana; por el protocolo de depuración, lo
  mismo que en I2 (sin Node, navegación y `window.open` bloqueados, permisos
  denegados, nada hacia fuera y el portapapeles con html y texto). Procesos
  parados; ni rastro en `HKCU\...\Run` ni en `%APPDATA%`. `pnpm build` en
  verde; `pnpm test` 480 tests en 37 ficheros. Commit `66e66ec`.
- 11/11/2026, I4 (escritor delegado): `autostart.ts`. La aplicación instalada
  se apunta en `HKCU\...\Run` como «pseudoanon» con `--oculto` la primera vez
  (marca `arranque.json` en la carpeta de datos) y después manda lo que se
  elija. Sin instalar o con `PSEUDOANON_NO_AUTOSTART=1`, el interruptor vive en
  memoria y Windows no se entera. El preload expone `window.pseudoanonDesktop
  = { getOpenAtLogin, setOpenAtLogin }` (contextBridge + `ipcRenderer.invoke`);
  el proceso principal solo contesta a la página principal de su propio
  origen (`isTrustedSender`) y rechaza lo que no sea true o false. Ajustes >
  «Arranque» con «Abrir pseudoanon al iniciar sesión en Windows (en segundo
  plano)», solo si existe el puente. El desinstalador (`build/installer.nsh`)
  borra la entrada, salvo al actualizar. RED: `autostart`, `isTrustedSender`,
  `preload.test.ts` y `lib/desktop` fallaban sin código. GREEN: `pnpm build` en
  verde; `pnpm test` 496 tests en 40 ficheros. Humo del desempaquetado en 4393
  con `PSEUDOANON_NO_AUTOSTART=1`: 200, vista previa tapada, el puente con sus
  dos funciones, la sección y el interruptor en Ajustes, el cambio funciona,
  un valor que no es true/false se rechaza, sin `arranque.json` y nada en el
  registro. Prueba real una vez (4396, datos temporales, sin la variable): el
  primer arranque dejó `pseudoanon` = `"…\win-unpacked\pseudoanon.exe"
  --oculto` en `Run` y el interruptor salió activado; al desactivarlo en
  Ajustes la entrada desapareció. Después: nada de pseudoanon ni de Electron
  en `Run` ni en `StartupApproved\Run`, procesos parados. Commit `f80129e`.
- 11/11/2026, I5 (escritor delegado): `secret-codec.ts` en el servidor
  (`plainCodec` con `node`, como siempre; `brokerCodec` en la aplicación, que
  pide cifrar y descifrar por `process.parentPort`) y `secret-broker.ts` en el
  proceso principal (`safeStorage`, DPAPI; responde solo «sí + valor» o «no»).
  `settings.json` guarda `apiKeyEncrypted` y nunca la clave en claro; una
  antigua en claro se cifra y se reescribe al cargar; si no se puede cifrar,
  no se guarda (503 «No se ha podido cifrar la clave…»). Si no se puede
  descifrar: sin clave, `apiKeyUnreadable` en Ajustes («La clave guardada no
  se puede leer en este equipo… Escríbela otra vez»), el envío se bloquea con
  `key_unreadable` y queda apuntado como bloqueado; lo cifrado se conserva
  hasta que se escriba o se borre otra. Nada registra la clave. Hallazgo en
  las pruebas: la llave de `safeStorage` vive en «Local State», que Chromium
  escribe unos 10 s después de crearla, y una segunda instancia que se cerraba
  normal reescribía ese archivo con otra llave; ahora la llave se crea al
  arrancar y la segunda instancia sale con `app.exit(0)` (comprobado: sigue
  enseñando la ventana de la primera y ya no toca «Local State»). RED:
  `secret-codec`, el store, la API y `secret-broker` fallaban sin código.
  GREEN: `pnpm build` en verde; `pnpm test` 517 tests en 42 ficheros. Humo del
  desempaquetado en 4393 (datos temporales, `PSEUDOANON_NO_AUTOSTART=1`): 200,
  vista previa tapada, `PUT /api/settings` con `sk-ant-ficticia-0000000000`
  → `settings.json` con `apiKeyEncrypted` y sin la clave en claro (ningún
  archivo de la carpeta la tiene); tras parar y volver a abrir, la clave se
  lee (termina en 0000); con lo cifrado cambiado por otro, `apiKeyUnreadable`
  y el envío da 400 `key_unreadable` sin salir nada; una clave antigua en
  claro (`…1111`) se cifra al arrancar. Las comprobaciones de la ventana de I2
  e I4 siguen igual. Registro y `%APPDATA%` limpios, procesos parados. Commit
  `46cc775`. Instalador final: `apps/desktop/release/pseudoanon-setup-0.1.0.exe`,
  125.647.435 bytes, SHA-256 `FF8720C3…369DB670`; no se ha ejecutado.

## Siguiente paso

Que el dueño pare la instancia de `pnpm start` (usa el mismo puerto 4317),
instale `pseudoanon-setup-0.1.0.exe` y lo pruebe: arranque, Ajustes > Arranque,
clave, un envío real y reiniciar sesión. Después, unir a `main`. I6 sigue
pendiente de su decisión.
