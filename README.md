# pseudoanon

**Usa la IA con los documentos de tus clientes sin que sus datos salgan de la
oficina tal cual.**

pseudoanon es una aplicación que corre en el ordenador de la oficina (o en una
cajita conectada a la red). Pegas un texto o subes un documento, ves de un
vistazo qué datos se tapan, lo envías a la IA con los datos tapados y recibes
la respuesta con los datos de vuelta en su sitio.

Es seudonimización: lo que sale sigue siendo dato personal. Reduce mucho lo que
sale, pero no lo convierte en dato que no se pueda atribuir a nadie (ver
[Límites](#límites)).

## Para quién

Asesorías, gestorías y despachos pequeños que ya usan la IA (o quieren usarla)
con nóminas, contratos, escrituras, informes y correos de sus clientes.

## Lo que ve la persona

El **área de trabajo** enseña arriba los contadores (datos detectados, datos
tapados, clientes en registro y envíos de hoy), los pasos y la leyenda de los
tipos de dato, y luego tres partes:

1. **Original.** El texto, con cada dato detectado resaltado por tipo
   (personas, empresas, DNI/NIE/NIF/CIF, n.º de la Seguridad Social, IBAN,
   cuentas, correos, teléfonos, direcciones). Se puede tapar una palabra más
   (seleccionándola o escribiéndola) o dejar a la vista un nombre que el
   detector marcó por error. Debajo va la instrucción («resume», «redacta»,
   «revisa»…), con las habituales a un clic.
2. **Lo que sale a la IA.** El texto exacto que se enviaría, con marcadores
   como `{{PERSON_1}}` o `{{TAX_ID_2}}`, y cuántos datos se tapan de cada tipo.
   Al pulsar «Ver lo que sale», cada dato se convierte en su marcador delante
   de quien mira.
3. **Respuesta.** El envío y la respuesta de la IA, con los datos
   restaurados y resaltados, y con su formato (negrita, títulos, viñetas,
   tablas y rayas). «Copiar respuesta» la copia con formato y en texto, sin
   símbolos, lista para pegarla en un correo (Outlook, Gmail).

Además: **Clientes** (el registro: se importa un CSV y se tapa siempre lo que
hay en él), **Historial de envíos** (qué salió, cuándo y con qué modelo, ya
tapado, para poder demostrarlo, con el detalle de cada envío) y **Ajustes**
(conexión con la IA, red de la oficina y seguridad). La barra lateral resume
el entorno: procesado en este equipo, red, modelo y si hay clave. Se adapta a
pantallas pequeñas y no carga nada de internet (fuentes del sistema).

## Por qué fiarse

- **Todo se hace en el equipo.** La detección (reglas y un modelo de nombres
  de 1,45 MB que va dentro), la lectura de PDF y Word y el registro de
  clientes. A internet solo sale la petición a la IA, ya tapada.
- **Un único punto de salida.** Solo `packages/guard` puede hablar con la IA.
  Un test revisa todo el código y falla si cualquier otro fichero importa el
  SDK, abre una conexión o escribe una dirección de internet.
- **Falla cerrado.** Antes de enviar se vuelve a revisar exactamente lo que va
  a salir: si queda un identificador, un cliente del registro o un nombre
  detectado, o si la vuelta no sería exacta, no sale nada y la pantalla lo
  dice.
- **Lo que ves es lo que sale.** El envío exige el texto de la vista previa; si
  falta o lo que saldría ya no es eso, no se envía.
- **Los números que no identifican se quedan.** Solo se tapan DNI, NIE, NIF,
  CIF, NUSS, IBAN, CCC y teléfonos (con su dígito de control cuando lo
  tienen; un DNI o NIE con la letra equivocada también, porque una errata
  sigue identificando). Importes, fechas y cifras quedan tal cual.
- **Evaluación de fugas** con datos ficticios (200 documentos, 60 clientes,
  más de 5.000 datos tapados): **cero** identificadores válidos y **cero**
  valores de clientes registrados en lo que sale, y la vuelta es exacta en
  todos. Ver [Evaluación de fugas](#evaluación-de-fugas).

## Límites

Dicho claro, para venderlo bien:

- **Sigue siendo dato personal.** El contrato de encargo de tratamiento con el
  proveedor de la IA sigue haciendo falta.
- **No oculta el significado.** «`{{PERSON_1}}` está de baja por depresión»
  sigue siendo información sensible, y el contexto (un cargo, un pueblo, una
  fecha) puede bastar para saber de quién se habla.
- **Un nombre que no está en el registro puede escaparse.** El detector de
  nombres encuentra los habituales («María Pérez Gómez») pero no todos: según
  su ficha, cerca de la mitad de los nombres completos cuando son el único
  dato, y no marca nombres de pila ni apellidos sueltos. En nuestras pruebas
  no marcó «Leocadio Quimera Prado». Por eso existen el registro de clientes y
  la marca manual, y por eso hay que mirar la parte 2 antes de enviar.
- **Empresas fuera del registro:** se tapan las que llevan forma jurídica
  (S.L., SL, S.L.U., S.A., S.A.U., S.Coop., C.B., S.C., SLL, Ltd, Inc, GmbH,
  LLC), también sin ella en el resto del texto. Las que no la llevan («MB
  Solutions», un nombre comercial) no se adivinan: hay que tenerlas en el
  registro (botón «Guardar en el registro») o taparlas a mano. Una palabra de
  principio de frase puede quedarse dentro del nombre tapado; es tapar de
  más y vuelve en la respuesta.
- **Etiquetas del documento:** en nóminas, contratos, informes y facturas se
  tapa lo que va tras «Trabajador:», «D.», «Dña.», «Paciente:», «Titular:»,
  «Domicilio:», «NAF:», «Nº historia clínica:», «DNI/NIF:», «Empresa:»,
  «Cliente:» y otras, y el nombre antes de «en adelante, EL TRABAJADOR»,
  aunque el detector no lo vea; después, en todo el texto y en sus formas
  sueltas. Un dato sin etiqueta ni patrón sigue dependiendo del registro, del
  detector o de la marca manual.
- **Direcciones postales:** las que marca el detector, alargadas hasta el
  final de la población si llevan código postal, y cualquier código postal de
  5 cifras seguido de palabras con mayúscula. Una calle sin código postal que
  el detector no vea hay que taparla a mano.
- **PDF escaneados:** no tienen texto; no hay reconocimiento de imagen. Se
  avisa y hay que pegar el texto.
- **La clave de Anthropic** se guarda en `data/settings.json`, en claro, solo
  legible por el usuario del sistema (donde el sistema lo permite).
- **El certificado del modo red es propio**, no de una autoridad: el
  navegador avisa la primera vez y la protección contra alguien en medio
  depende de que cada persona compruebe la huella. En «solo este equipo» no
  hay cifrado porque no sale de la máquina.
- **Sin cuentas de usuario.** En modo red hay un único código de acceso para
  toda la oficina. Quien falle el código muchas veces a propósito puede
  dejar a los demás sin entrar un rato (desde la propia cajita no se pide).

## Arrancar

Necesitas [Node.js 22](https://nodejs.org/) o más nuevo y `pnpm`
(`corepack enable` lo activa).

```sh
pnpm install
pnpm start
```

`pnpm start` compila y abre el navegador en **http://127.0.0.1:4317/**. No hay
que configurar nada para ver lo que sale; para enviar a la IA, pon la clave de
Anthropic en Ajustes. Para cerrarlo, `Ctrl+C` en la ventana donde se arrancó.

Variables opcionales:

| Variable | Para qué | Por defecto |
|---|---|---|
| `PSEUDOANON_PORT` | Otro puerto | `4317` |
| `PSEUDOANON_DATA_DIR` | Otra carpeta de datos | `data/` en la raíz |
| `PSEUDOANON_NO_OPEN=1` | No abrir el navegador (la cajita) | se abre |
| `PSEUDOANON_RESOURCES_DIR` | Carpeta con la interfaz, el modelo y el WASM del detector | la del repositorio |

`pnpm bundle:server` compila y deja el servidor en un solo archivo en
`apps/server/standalone/` (`server.mjs` y su carpeta `resources/`): arranca con
`node server.mjs` sin `node_modules` ni el repositorio. Ahí
`PSEUDOANON_DATA_DIR` es obligatoria. Es lo que lleva el instalador.

### Aplicación de escritorio e instalador de Windows

`pnpm dist:desktop` compila, empaqueta el servidor y deja
`apps/desktop/release/pseudoanon-setup-<versión>.exe` (unos 120 MB, sin firmar:
Windows avisa la primera vez). El instalador es de un clic, en español y por
usuario: va a `%LOCALAPPDATA%\Programs\pseudoanon` sin pedir administrador, con
accesos en el escritorio y en el menú Inicio, y se desinstala desde
«Aplicaciones instaladas».

- La aplicación abre pseudoanon en su propia ventana y deja un icono junto al
  reloj (Abrir pseudoanon / Salir). Cerrar la ventana no la para.
- Se abre sola al iniciar sesión en Windows, sin ventana (`--oculto`). Viene
  activado la primera vez; se cambia en Ajustes > Arranque, que solo sale en
  la aplicación. Al desinstalar se quita. `PSEUDOANON_NO_AUTOSTART=1` (pruebas)
  no toca el arranque de Windows.
- Sus datos van en `%APPDATA%\pseudoanon` (ajustes, clientes, registro de
  envíos y `pseudoanon.log`). Empieza vacía: no usa la carpeta `data/` del
  repositorio. Desinstalar no borra los datos.
- La clave de Anthropic se guarda cifrada con la protección de datos de
  Windows (`apiKeyEncrypted` en `settings.json`): solo se lee en ese equipo y
  con ese usuario. Una clave antigua en claro se cifra al arrancar. Si no se
  puede leer (datos copiados de otro equipo), cuenta como «sin clave»: no se
  envía nada y Ajustes pide escribirla otra vez.
- Usa el puerto 4317, como `pnpm start`: si hay uno en marcha, avisa de que
  el puerto está ocupado. Para probarla a la vez, `PSEUDOANON_PORT` y
  `PSEUDOANON_DATA_DIR` (con ella, toda la carpeta de la aplicación va ahí).
- En desarrollo: `pnpm bundle:server` y `pnpm --filter @pseudoanon/desktop start`.
- El icono sale de `apps/web/public/favicon.svg` con
  `pnpm --filter @pseudoanon/desktop icons`.
- `.npmrc` acorta los nombres de `node_modules/.pnpm`: NSIS no abre rutas de
  más de 260 caracteres. Aun así, compila desde una carpeta de ruta corta.

Para la cajita (un mini servidor para toda la oficina), ver
[docs/cajita.md](docs/cajita.md).

### El registro de clientes

Un CSV con una primera fila de nombres de columna: `nombre` (o `razón
social`), y si los hay `NIF`, `correo`, `teléfono` y `alias` (varios,
separados por `|`). Vale con comas, punto y coma o tabuladores, en UTF-8 o
como lo guarda Excel. De cada persona se tapan también el nombre con el primer
apellido, los dos apellidos solos, el orden «APELLIDOS, NOMBRE» y, escritos con
mayúscula, el nombre de pila y cada apellido sueltos («Estimado Leocadio», «el
Sr. Quimera»; nunca «de» o «la»). Es tapar de más a propósito: otro «Quimera»
que no sea el cliente también se tapa, y vuelve en la respuesta.

## Técnico

Monorepo `pnpm` con TypeScript estricto y Node 22:

| Carpeta | Qué es |
|---|---|
| `packages/pseudonymizer` | Reglas con dígito de control, valores conocidos, sesiones y marcadores. Copiado de email-legaltech. |
| `packages/name-detector` | Rampart Edge (ONNX en WebAssembly) con sus huellas SHA-256 fijadas. Copiado de email-legaltech. |
| `packages/guard` | El punto único de salida: detecta, tapa, comprueba, llama a Anthropic y restaura. |
| `apps/server` | Servidor local (`node:http`): API, extracción de documentos, datos en `data/`. |
| `apps/web` | Interfaz (Vite + React). La sirve el propio servidor. |
| `apps/desktop` | Aplicación de escritorio (Electron) y su instalador NSIS. El servidor corre en un proceso aparte. |

**Seguridad del servidor.** Escucha en `127.0.0.1` por defecto. El modo red
(Ajustes) escucha en la red de la oficina solo si hay código de acceso, se
aplica al reiniciar y va **cifrado (HTTPS)** con un certificado propio que la
cajita crea la primera vez en `data/tls/`; su huella SHA-256 sale en Ajustes y
en la consola para comprobarla en el navegador. Cada llamada a la API lleva un token de sesión; se
comprueban el `Host` y el `Origin` (contra el DNS rebinding y otras webs), hay
límite de tamaño (2 MB por petición, 10 MB por documento), límite de intentos
del código (por equipo y para toda la oficina, con bloqueo que se duplica;
un código de al menos 10 caracteres o generado; cambiarlo cierra todas las
sesiones) y cabeceras de seguridad (CSP sin nada de fuera). La petición a
Anthropic la escribe entera el guardián, con una dirección fija, y solo deja
pasar `signal`, `maxRetries` y `timeout` como opciones.

**Modelo.** Por defecto `claude-opus-5-5`; en Ajustes se elige en un desplegable
entre Opus 5.5, Sonnet 5.5 y Haiku 5.5.

**Datos.** En `data/` (fuera de git): `settings.json`, `clients.json` y
`send-log.jsonl`. El registro de envíos guarda solo lo que salió, tapado, o
«bloqueado» sin texto cuando no salió nada; nunca el original ni la respuesta
restaurada. Cada envío se apunta antes de salir (si no se puede apuntar, no
sale) y después se completa con el resultado, también cuando la respuesta no
se pudo restaurar.

**Comprobaciones.**

```sh
pnpm test    # vitest: paquetes, servidor, interfaz, punto único y fugas
pnpm build   # TypeScript de todo y la interfaz con Vite
```

Los tests no llaman a Anthropic: el cliente se inyecta. Los del servidor HTTP
escuchan solo en `127.0.0.1`, en un puerto libre.

### Evaluación de fugas

`packages/guard/src/evaluation/leak.test.ts` inventa 60 clientes (personas con
DNI o NIE, empresas con CIF, con correo, teléfono y alias) y 200 documentos que
los nombran de varias formas («Nombre Apellido», «Sr. Apellido Apellido», en
mayúsculas…) y también solo en parte («Estimado Nombre», «el Sr. Apellido»,
«APELLIDO APELLIDO, NOMBRE»), con la mitad del registro como «APELLIDOS,
NOMBRE» y la otra mitad en el orden normal, junto con identificadores de terceros que no están en el registro
(DNI, NIE, NIF K/L/M, CIF, IBAN con espacios, NUSS, CCC, móviles en varios
formatos y correos), todos con control válido, más un DNI con la letra
equivocada. Una IA falsa devuelve lo que
recibe. Resultado:

| | Solo reglas y registro | Con el detector de nombres |
|---|---:|---:|
| Documentos | 200 | 20 |
| Datos tapados (marcadores) | 5.168 | 512 |
| Identificadores válidos en lo que sale | 0 | 0 |
| Valores insertados o de clientes en lo que sale | 0 | 0 |
| Vueltas que no son exactas | 0 | 0 |
| Importes conservados | 200 de 200 | 20 de 20 |

Un control del propio evaluador comprueba que sí ve las fugas: sin registro,
los nombres de los clientes salen y los cuenta.

Además, 80 facturas en inglés con datos españoles (el caso que probó el
propietario): teléfonos internacionales con espacios finos o duros, puntos,
guiones o paréntesis; rayas raras; una dirección con código postal y
población de varias palabras; empresas con forma jurídica que no están en el
registro y su nombre sin la forma más abajo; y empresas sin forma jurídica,
la mitad guardadas en el registro.

| Facturas | Sin detector (80) | Con detector (20) |
|---|---:|---:|
| Marcadores | 537 | 137 |
| Identificadores válidos en lo que sale | 0 | 0 |
| Teléfonos, direcciones, empresas o guardados en lo que sale | 0 | 0 |
| Vueltas que no son exactas | 0 | 0 |
| Empresas sin forma jurídica y sin registrar que salen (límite conocido) | 23 | 5 |

Antes de estos cambios, la misma evaluación dejaba salir 182 de esos datos
(41 con el detector).

## Licencias de terceros

- Parte del código de `packages/pseudonymizer` y `packages/name-detector` está
  adaptado de [reforma-digital](https://github.com/samuelcorsan/reforma-digital)
  (MIT, Copyright (c) 2026 Reforma Digital contributors). Detalle y texto de
  la licencia en el `THIRD_PARTY_NOTICES.md` de cada paquete.
- El modelo Rampart Edge, de National Design Studio, es CC0 1.0
  (`packages/name-detector/models/rampart-edge/LICENSE`).
