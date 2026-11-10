# Producto pseudoanon (MVP)

Estado: MVP con P6 a P13 y el juicio final cerrados y subidos (10/11/2026). Repo: `Makishima09/pseudoanon` (privado), rama
`main` (repo nuevo).

## Objetivo

Un producto propio, separado de email-legaltech, para vender a asesorías y
despachos (con Adrián, 50/50). Es una aplicación local que corre en el PC de
la oficina o en una «cajita» (un mini servidor de enchufar y funcionar). La
persona escribe o sube un documento, ve qué datos se tapan, lo envía a la IA
con los datos tapados y recibe la respuesta con sus datos de vuelta, sin que
salgan de la oficina tal cual.

## Problema

Las asesorías usan la IA con nóminas, contratos e informes médicos, y los
datos de sus clientes salen tal cual. En email-legaltech la seudonimización
funciona, pero es invisible: no hay forma de enseñar qué se tapa.

## Por qué

Ver lo que se tapa es lo que se vende. La pantalla principal tiene que
enseñarlo de un vistazo.

## Alcance del MVP

- **Paquetes reutilizados:** se copian `pseudonymizer` y `name-detector` de
  email-legaltech (`C:\Users\Silver\Documents\Code\JAIZME\email-legaltech\packages\`)
  con sus tests, manteniendo los avisos de licencia (Reforma Digital, MIT;
  Rampart Edge, CC0). Nada de email, Graph, Outlook ni Hermes.
- **Un punto único de salida hacia la IA,** al estilo de `model-guard`:
  detecta, tapa, comprueba y, si algo falla, no sale nada.
- **Entrada:**
  - texto pegado;
  - documentos `.txt`, `.pdf` y `.docx`, con el texto extraído en local.
- **Registro de clientes:**
  - se importa desde un CSV (nombre, NIF/CIF, correo y teléfono, y los
    alias si los hay);
  - se guarda en local;
  - se puede ver y borrar.
- **Pantalla principal**, en tres partes:
  - **Original:** lo que se escribió o subió, con cada dato detectado
    resaltado por tipo. La persona puede marcar una palabra para que se tape
    o desmarcar una detección.
  - **Lo que sale a la IA:** el mismo texto con los marcadores, que es
    exactamente lo que se enviaría, más el número de datos tapados por tipo.
  - **Respuesta:** la instrucción («resume», «redacta», «revisa»…) y la
    respuesta de la IA con los datos restaurados, resaltando lo restaurado.
- **Ajustes:**
  - la clave de Anthropic y el modelo, guardados en local;
  - el modo de red: solo este equipo, o la red de la oficina con código de
    acceso.
- **Registro de envíos:** guarda en local qué se envió, ya tapado, cuándo y
  con qué modelo, para poder demostrarlo. Nunca guarda el original.
- **Números:** solo se tapan los que identifican a alguien (DNI, NIE, NIF,
  CIF, NUSS, IBAN, CCC y teléfonos). Importes y cifras quedan tal cual.

Fuera del MVP, para una fase siguiente: el dictado local (ya está hecho en
email-legaltech, en `packages/local-transcription`), las cuentas de usuario,
la «oficina virtual» y la imagen de la cajita.

## Diseño técnico

- **Base:** Node 22, TypeScript estricto y monorepo pnpm:
  - `packages/pseudonymizer`;
  - `packages/name-detector`;
  - `packages/guard` (el punto único de salida);
  - `apps/server` (un HTTP local que sirve la interfaz y la API);
  - `apps/web` (Vite + React + TypeScript).
- **Red:** el servidor escucha en `127.0.0.1` por defecto. El modo red de
  oficina escucha en la red local y pide un código de acceso, y las
  peticiones de la API llevan un token. Hay que comprobar el origen.
- **Datos:** todo en una carpeta `data/` local, ignorada por git.
- **Anthropic:** la llamada pasa solo por `packages/guard`. Hay un test, como
  el de «punto único» de email-legaltech, que comprueba que ningún otro
  archivo llama a la red.
- **Interfaz:** nueva y propia, sin parecido con email-legaltech.
  - Limpia, profesional y de confianza: sobria, con un único momento de
    movimiento con sentido. Por ejemplo, al pulsar «Ver lo que sale», los
    datos se convierten en marcadores.
  - Español en toda la interfaz.
  - Accesible.
  - Se adapta a pantalla pequeña.
- **Nombre provisional:** «pseudoanon». La marca se decide después.

## Restricciones

- Solo datos ficticios en tests, ejemplos y capturas.
- Es seudonimización, no anonimización: la interfaz y los textos nunca dicen
  «anónimo» ni «anonimizar».
- Fallar cerrado: si algo no se puede tapar o comprobar, no sale nada y se
  avisa.
- Sin llamadas reales a Anthropic en los tests.
- Commits convencionales en español, sin atribución a IA; rutas explícitas.
- Comentarios y documentación en español; identificadores en inglés.

## Tareas

- [x] P1. Monorepo y paquetes: estructura pnpm, TypeScript, vitest, y la copia
  de `pseudonymizer` y `name-detector` con sus tests en verde y sus avisos de
  licencia.
- [x] P2. Punto único de salida (`packages/guard`): detectar, tapar,
  comprobar, llamar a Anthropic (con el cliente inyectable para los tests) y
  restaurar. Incluye el test de punto único.
- [x] P3. Servidor local, con su API:
  - vista previa de lo que sale y extracción de documentos;
  - registro de clientes (importar CSV, listar, borrar);
  - ajustes, envío a la IA y registro de envíos;
  - código de acceso y comprobación de origen.
- [x] P4. Interfaz web: la pantalla de tres partes, con marcar y desmarcar,
  y las pantallas de registro de clientes, ajustes y registro de envíos.
- [x] P5. Cierre:
  - una orden para arrancar (`pnpm start`) y la guía para la cajita;
  - README de venta y técnico, con los límites dichos claramente;
  - una evaluación de fugas con datos ficticios.

- [x] P6. Correcciones de la verificación independiente (una ronda, un
  commit por punto):
  - [x] W1. Código de acceso: límite global de fallos con bloqueo
    exponencial además del de cada IP, mapa de intentos acotado, código de
    al menos 10 caracteres (o generado), y cambiar el código cierra todas
    las sesiones.
  - [x] W2. Modo red cifrado: HTTPS con certificado propio generado en
    `data/` y su huella en Ajustes (o, si no es proporcionado, HTTP
    documentado).
  - [x] W3. Extracción acotada: tamaño descomprimido de docx y pdf, texto
    de más de 200.000 caracteres rechazado, extracciones simultáneas
    limitadas.
  - [x] W4. Clientes nombrados en parte: nombre de pila, cada apellido (con
    mayúscula, sin partículas) y el orden «APELLIDOS, NOMBRE»; casos en la
    evaluación de fugas.
  - [x] W5. Registro de envíos: se apunta antes de llamar a la IA (si no se
    puede, no sale) y se completa con el resultado; `restore_failed`
    también.
  - [x] S. Sugerencias: DNI/NIE con letra equivocada también se tapan;
    `/api/status` sin token no dice si hay clave ni el modelo; el envío exige
    `expectedPrompt`.

- [x] P7. Lo que dejó salir una factura real (en inglés, con datos
  españoles); un commit por punto:
  - [x] 1. Caracteres raros del PDF (espacios finos o duros, rayas,
    glifos privados) normalizados en un único sitio tras extraer, y
    teléfonos internacionales («+1 415 555 0199») tapados.
  - [x] 2. Direcciones con código postal: el tramo del detector se alarga
    por las palabras con mayúscula de la misma línea, y una regla propia
    (5 cifras y palabras con mayúscula hasta el final de la línea).
  - [x] 3. Empresas con forma jurídica (S.L., SL, S.A., Ltd, GmbH…) que no
    están en el registro, también sin la forma jurídica; sin adivinar las
    que no la llevan.
  - [x] 4. Los casos anteriores, con datos ficticios, en la evaluación de
    fugas.
  - [x] 5. «Guardar en el registro» junto a «Tapar también».

- [x] P8. Interfaz de producto profesional (solo presentación: ni la API ni
  la lógica de tapar cambian); un commit por paso:
  - [x] 1. Marco: barra lateral fija con la marca (escudo en SVG), menú con
    iconos, bloque de entorno (procesado en este equipo, red, modelo, clave)
    y barra superior con título y miga de pan; grises pizarra con un acento
    azul marino; rejilla de 8 px; se pliega a iconos por debajo de 1100 px y
    es un cajón en el móvil.
  - [x] 2. Área de trabajo: contadores, pasos, leyenda de tipos, tarjetas
    con acciones a la derecha y el mensaje de confianza; se mantiene el
    movimiento de «Ver lo que sale».
  - [x] 3. Clientes e Historial como tablas de datos: cabecera fija,
    búsqueda, filtro por tipo, recuento, paginación, estados vacíos,
    confirmación al borrar y cajón de detalle del envío (solo lo tapado).
  - [x] 4. Ajustes por secciones con ayudas, validación en línea y avisos
    flotantes.
  - [x] 5. Comprobación con Chrome sin ventana a 1440 y 390 px, consola y
    desplazamiento lateral; capturas en el scratchpad.

- [x] P9. Ver cómo se ha encontrado cada dato y reglas por etiquetas del
  documento (nóminas, contratos, informes médicos, facturas); un commit por
  paso:
  - [x] 1. Reglas por etiquetas: el valor tras «Trabajador:», «D.», «Dña.»,
    «Paciente:», «Domicilio:», «NAF:», «Nº historia clínica:», «Empresa:»…
    y el nombre antes de «en adelante, EL TRABAJADOR», tapado en todo el
    texto (con las formas sueltas del nombre); casos en la evaluación de
    fugas.
  - [x] 2. Cada dato tapado lleva cómo se encontró (regla y motivo,
    registro, etiqueta, IA local con su confianza, marca manual), del
    guardián a la interfaz; nunca sale hacia la IA.
  - [x] 3. En la interfaz: ventana al pasar, enfocar o pulsar cada dato del
    original; sección «Cómo se ha detectado» con tabla, recuento por método
    y el orden; explicación del proceso en cuatro pasos.
  - [x] 4. Tipo por defecto de la marca manual: «Empresa» si parece una
    empresa; si no, «Persona».
  - [x] 5. Comprobación con Chrome sin ventana y una nómina ficticia;
    capturas.

- [x] P10. Lo que quedaba del juicio final; un commit por punto o grupo:
  - [x] 1. DNI con letra equivocada y un invisible (Cf) dentro y junto a la
    palabra («DNI», invisible, «12345678», invisible, «A, pendiente.»): se tapa también la forma tal cual
    está escrita; espacios Zs restantes, tabuladores y 4 o más espacios.
  - [x] 2. Valores de etiqueta de identificador de más de 32 caracteres: se
    toma el primer tramo con forma de identificador.
  - [x] 3. Más formas jurídicas: S.L.P., S.A.L., S.C.P., S.L.N.E., S.L.L.,
    minúsculas y «Sociedad Limitada/Anónima/Cooperativa», «Comunidad de
    Bienes».
  - [x] 4. Teléfonos: prefijo entre paréntesis, separador tras «00» y «00…»
    sin agrupar tras una palabra de teléfono.
  - [x] 5. CIF, NIF K/L/M y NUSS con el control equivocado, también tapados
    (nunca importes).
  - [x] 6. Valores de etiqueta en minúscula y en la línea siguiente a una
    etiqueta sola.
  - [x] 7. Las comprobaciones finales no miran el texto fijo del sistema
    contra el registro ni lo detectado.
  - [x] 8. Servidor: comprobar antes de leer el cuerpo y limitar conexiones;
    acotar el PDF; leer el final del registro de envíos; sin pista de la
    clave en red; 429 de intentos en curso en segundos.
  - [x] 9. Menores: «d.» en minúscula, nombre y apellidos en columnas del
    CSV, apellidos con guion, marcas que se reinician con otro documento y
    `org-names.ts` lineal.
  - [x] 10. Todos los casos en la evaluación de fugas y línea «Juicio final»
    en Progreso.

- [x] P11. Dos arreglos de la primera prueba real:
  - [x] A. La respuesta llega en Markdown: negrita, títulos y viñetas con
    elementos de React (también la negrita alrededor de un dato restaurado);
    «Copiar respuesta» sin símbolos.
  - [x] B. La instrucción y sus sugerencias, en la parte 1 (las dos vistas),
    encima de «Ver lo que sale»; la pista de envío pide escribirla arriba.

- [x] P12. Tablas en la respuesta:
  - [x] 1. Tablas de Markdown (con fila separadora) como `<table>`, con
    negrita y datos restaurados en las celdas.
  - [x] 2. Rayas (`---`, `***`, `___`) como `<hr>`.
  - [x] 3. «Copiar respuesta» en HTML con estilos en línea y escapado, y en
    texto (tabuladores entre celdas); si no se puede, solo texto.

- [x] P13. Dos hallazgos de la prueba E2E sin ventana:
  - [x] 1. Clientes del registro con signos entre las palabras («|», «´»,
    «–», «:», «;»…): se tapan escritos igual, sin la forma jurídica y en
    sus formas en parte, y vuelven exactos; lo que no se puede buscar es un
    error, no un valor que se ignora.
  - [x] 2. Importes de las tablas de la respuesta sin partir antes del «€»
    en el móvil.

## Criterios de aceptación

- `pnpm start` abre la aplicación en el navegador del propio equipo, sin
  configuración, salvo la clave de Anthropic para enviar.
- La vista previa enseña lo que saldría sin llamar a ningún servicio.
- La evaluación de fugas no encuentra ningún identificador válido ni ningún
  cliente registrado en lo que sale, y la vuelta es exacta.
- `pnpm test` y `pnpm build` en verde.

## TDD

Tests primero en la lógica (paquetes y servidor). Runner: vitest.

## Rutas y entrega

- Un escritor delegado, que lo construye en tareas, con un commit por tarea.
- Previsión: más de 3.000 líneas, porque se copian los paquetes. Repo nuevo y
  privado; push cuando lo decida el propietario.
- RDD: desactivada (global).

## Progreso

- 09/11/2026: repo creado (privado), README inicial y este documento.
- 09/11/2026, P1 (escritor delegado): monorepo pnpm (Node 22, TypeScript
  estricto, vitest) y copia de `pseudonymizer` y `name-detector` como
  `@pseudoanon/*`, con sus avisos (Reforma Digital MIT en
  `THIRD_PARTY_NOTICES.md`; Rampart Edge CC0 en `models/rampart-edge/LICENSE`)
  y la huella del modelo intacta. RED: no aplica (copia de código con sus
  tests ya escritos); GREEN: 128 tests en 5 ficheros, `pnpm build` en verde.
  Commit `cba9ea4`.
- 09/11/2026, P2 (escritor delegado): `packages/guard`, el punto único de
  salida. Vista previa sin red (`preview`) y envío (`send`) que detecta, tapa,
  comprueba (`assertClean`, lo detectado, vuelta exacta) y solo entonces llama
  a la IA con una petición que escribe el propio paquete; opciones reducidas a
  `signal`, `maxRetries` y `timeout` en una copia nueva; dirección de la API
  fija; cliente inyectable. Marcas con su sitio en el original, su tipo y si
  se pueden desmarcar (solo lo detectado y lo manual). Test de punto único:
  fuera del guardián, nada de SDK ni de red; solo `http-server.ts` escucha,
  solo `open-browser.ts` lanza procesos, solo `local-url.ts` escribe la
  dirección local y solo `apps/web/src/api.ts` usa `fetch`. RED: los 4
  ficheros de test fallaban (`Cannot find module './guard.js'`, y «encuentra
  el código del guardián» sin `guard.ts`); GREEN: 183 tests en 9 ficheros,
  `pnpm build` en verde. Commit `785cfc1`.
- 09/11/2026, P3 (escritor delegado): `apps/server` sobre `node:http`, sin
  framework. API: estado, sesión (token; código de acceso desde otro equipo
  en modo red, con límite de intentos), vista previa, envío (el modelo sale
  de los ajustes), extracción de `.txt` (UTF-8 o Windows-1252), `.pdf`
  (unpdf) y `.docx` (mammoth), registro de clientes (CSV con `,`, `;` o
  tabulador; listar, borrar uno o todos), ajustes (la clave nunca vuelve,
  solo sus 4 últimas cifras; el modo red exige código) y registro de envíos
  (`data/send-log.jsonl`: lo que salió tapado, o «bloqueado» sin texto).
  Host y origen comprobados en todo (DNS rebinding y otros sitios), cabeceras
  de seguridad (CSP), límite de 2 MB por petición y 10 MB por documento.
  Escucha en 127.0.0.1; el modo red se aplica al reiniciar. Modelo por
  defecto `claude-opus-5` (`DEFAULT_SUMMARY_MODEL` de email-legaltech). RED:
  los 6 ficheros de test fallaban (`Cannot find module './api.js'`, etc.);
  GREEN: 235 tests en 15 ficheros, `pnpm build` en verde. Prueba a mano del
  servidor compilado: estado, sesión, vista previa y rechazo de otro host.
  Hallazgo: el detector no marca nombres poco corrientes («Leocadio Quimera
  Prado») y sí los habituales («María Pérez Gómez»); por eso la marca manual
  y el registro importan. Commit `de64495`.
- 09/11/2026, P4 (escritor delegado): `apps/web` con Vite + React, sin
  librerías de interfaz. Pantalla principal en tres partes: original con lo
  detectado resaltado por tipo (lo detectado o marcado a mano se puede
  desmarcar pulsándolo; se tapa a mano seleccionando o escribiendo), «Lo que
  sale a la IA» con el texto exacto, la instrucción tal como sale y el
  recuento por tipo, y la respuesta con lo restaurado resaltado. El envío
  lleva el texto de la vista previa y el servidor se niega si ya no coincide.
  Un único movimiento: al pulsar «Ver lo que sale», cada dato se convierte en
  su marcador (nada con «reducir movimiento»). Pantallas de clientes (CSV en
  UTF-8 o Windows-1252, buscar, borrar uno o todos), ajustes (clave, modelo,
  red con código) y registro de envíos. Fuentes del sistema (nada se carga
  de fuera), CSP estricta, foco visible, etiquetas y avisos con `role`.
  `pnpm build` compila ya también la interfaz. RED: `api.test.ts` y
  `lib/text.test.ts` fallaban (`Cannot find module './api.js'` y
  `'./text.js'`); GREEN: 251 tests en 18 ficheros (más uno que comprueba que
  la interfaz nunca dice «anónimo»), `pnpm build` en verde. Prueba a mano
  con Chrome sin ventana por CDP sobre el servidor compilado: vista previa con
  8 datos tapados, movimiento, desmarcar «María Pérez Gómez», tapar a mano,
  instrucción tapada, envío desactivado sin clave, las otras pantallas, móvil
  de 390 px sin desplazamiento lateral y sin errores en la consola. Ojo: un
  test de rendimiento copiado del seudonimizador (2 s de reloj) falló una vez
  con el equipo cargado y pasó al repetir. Commit `d8f4d40`.
- 09/11/2026, P5 (escritor delegado): `pnpm start` (compila todo y arranca;
  abre el navegador salvo con `PSEUDOANON_NO_OPEN=1`), README de venta y
  técnico con los límites, guía de la cajita (`docs/cajita.md`: túnel SSH
  para el primer ajuste, systemd, cortafuegos) y evaluación de fugas
  (`packages/guard/src/evaluation/leak.test.ts`): 60 clientes y 200
  documentos ficticios, 3.400 marcadores, 0 identificadores válidos, 0
  valores de clientes o insertados, 0 vueltas inexactas, 200 de 200 importes
  intactos; con el detector de verdad (20 documentos), igual. RED: el
  evaluador no tenía nada en contra que probar (el guardián ya existía);
  como control, sin registro ve las fugas de nombres y las cuenta. GREEN:
  254 tests en 19 ficheros, `pnpm build` en verde. `pnpm start` probado con
  `PSEUDOANON_NO_OPEN=1` en otro puerto (página y API responden) y parado;
  la apertura del navegador no se ha probado para no dejar ventanas.
  Commit `dcc2fdf`.
- 09/11/2026, P6 W1: límite de fallos del código por dirección (5 por
  minuto) y global (20 en 10 minutos) con bloqueo de 1 minuto que se duplica
  hasta 1 hora; mapa acotado a 1.000 direcciones; código de al menos 10
  caracteres o generado (16, unos 80 bits, se enseña una vez); cambiarlo
  cierra todas las sesiones. RED: 6 tests de `auth.test.ts`
  (`createCodeLimiter is not a function`, `sessions.clear is not a
  function`…) y 4 de `api.test.ts` (100 intentos desde 50 direcciones no se
  bloqueaban, la sesión seguía tras cambiar el código, no había código
  generado, se aceptaban 9 caracteres). GREEN: 262 tests. Límite: quien falle
  a propósito puede bloquear a los demás un rato; un código de 6 caracteres
  ya guardado sigue valiendo hasta que se cambie. Commit `aac0ee8`.
- 09/11/2026, P6 W3: un `.docx` se mide descomprimido de verdad (con
  JSZip, a trozos) y se rechaza si pasa de 30 MB o de 2.000 partes; un PDF
  de más de 1.000 páginas se rechaza antes de leerlo y el resto se lee página
  a página, parando en cuanto pasa de 200.000 caracteres; cualquier texto de
  más de 200.000 caracteres se rechaza (`too_long`, 413, con el límite en el
  mensaje); como mucho dos extracciones a la vez (la tercera, 429). RED: 3
  tests de `extract.test.ts` (la bomba zip daba `unreadable` tras leerla, el
  texto largo no fallaba, el PDF de 3 páginas pasaba) y 2 de `api.test.ts`
  (la tercera extracción esperaba sin límite; sin mensaje con el límite).
  GREEN: 267 tests. Límite: una sola página de PDF enorme sigue costando lo
  que cueste a PDF.js. Commit `8a18568`.
- 09/11/2026, P6 W4: cada persona del registro lleva como alias con
  mayúscula su nombre de pila y cada apellido (sin partículas ni palabras de
  menos de tres letras), y, si está en el orden normal, el orden «APELLIDOS,
  NOMBRE» (el nombre con el primer apellido y los dos apellidos ya los cubría
  el seudonimizador). No hay propietario ni despacho en este producto: no
  hay palabras que proteger. La evaluación de fugas añade, por cliente,
  «Estimado Nombre», «el Sr. Apellido», «Nombre llamó», «APELLIDOS, NOMBRE»
  en mayúsculas y el segundo apellido suelto, con la mitad del registro en
  cada orden, y compara por palabra entera. RED: 4 tests de
  `known-entities.test.ts` y la evaluación con 804 fugas (55 con el
  detector). GREEN: 272 tests; evaluación con 0 fugas (4.968 marcadores en
  200 documentos; 492 en 20 con el detector). Límite: tapa de más (otra
  persona con el mismo nombre de pila o apellido, escrito con mayúscula).
  Commit `82e9573`.
- 09/11/2026, P6 W5: el guardián avisa con lo que va a salir (ya tapado y
  comprobado) justo antes de llamar a la IA (`beforeSend`); el servidor lo
  apunta como «pendiente» y, si no puede, no sale nada (`log_failed`, 503).
  Después se añade una línea con el resultado (enviado, o error con su
  motivo, también `restore_failed`); al leer se juntan. Si falla apuntar el
  resultado de un envío bueno, la respuesta llega igual y el envío consta
  como «pendiente». RED: 2 tests de `store.test.ts` (`startLog` no
  existía), 1 de `guard.test.ts` (sin aviso previo) y 3 de `api.test.ts`
  (`restore_failed` sin apuntar, envío sin registro previo, 500 si fallaba
  el registro tras enviar). GREEN: 277 tests. Commit `86aa021`.
- 09/11/2026, P6 W2: elegido HTTPS (no solo documentarlo). En modo red, la
  cajita crea la primera vez un certificado propio (EC P-256, 5 años, con su
  nombre y sus IP; librería `selfsigned`) en `data/tls/` (clave solo para el
  usuario), lo reutiliza mientras sea válido y case con su clave, sirve solo
  por HTTPS (TLS 1.2 o más) y exige origen `https`. La huella SHA-256 sale
  en la consola y en Ajustes → Red; la guía de la cajita explica cómo
  comprobarla en el navegador. El test de punto único admite `node:https`
  solo en `http-server.ts` y solo para escuchar. RED: `tls.test.ts` y el
  test HTTPS de `http-server.test.ts` sin `./tls.js`, el origen https
  rechazado en `auth.test.ts` y sin huella en `api.test.ts`. GREEN: 283
  tests. Prueba a mano del servidor compilado en modo red (puerto 4396,
  parado después): certificado creado, API por HTTPS, la huella servida es
  la de la consola y Ajustes, origen http rechazado (403). Límite: el
  navegador avisa la primera vez y la protección contra alguien en medio
  depende de que se compruebe la huella. Commit `eb007fa`.
- 09/11/2026, P6 S: lo que tiene forma de DNI o NIE aunque la letra no
  cuadre (7 u 8 cifras, letra pegada, tras guion o, si es mayúscula, tras
  espacio) se tapa como TAX_ID y no se puede desmarcar; `/api/status` sin
  token solo dice el modo y si hace falta código (la interfaz saca si hay
  clave de `/api/settings`, con sesión); `/api/send` exige `expectedPrompt`
  (sin él, 400 y no sale nada). La evaluación de fugas añade un DNI con
  errata por documento. RED: 1 test de `guard.test.ts` (las erratas salían) y
  2 de `api.test.ts` (el estado decía clave y modelo; el envío sin vista
  previa no se rechazaba); al añadir la errata a la evaluación salieron 43
  (los DNI de 7 cifras), corregido. GREEN: 285 tests en 20 ficheros;
  evaluación con 0 fugas (5.168 marcadores en 200 documentos; 512 en 20 con
  el detector). Prueba a mano de la interfaz con Chrome sin ventana (puerto
  4398, parado después): sin errores. Commit `cfaa987`.
- 09/11/2026, P7 punto 1: `apps/server/src/normalize.ts` cambia, en un único
  sitio, los separadores de espacio de Unicode por un espacio, las rayas,
  guiones raros y el signo menos por «-», los de línea y párrafo por un salto,
  y los glifos privados, sin asignar o de sustitución (las cajas) por un
  espacio. Pasa por ahí todo lo extraído y lo pegado (vista previa y envío);
  la vista previa devuelve el texto ya normal y la interfaz lo enseña. Las
  reglas de teléfono, además, aceptan esos espacios y rayas entre grupos
  (por si el texto llega sin normalizar). Los internacionales con «+» y de 8
  a 15 cifras ya se reconocían con separadores normales; lo que falló fue el
  espacio fino del PDF. RED: `normalize.test.ts` sin módulo, el teléfono con
  espacios finos sin encontrar en `rules.test.ts`, el texto extraído con rayas
  raras en `extract.test.ts` y la vista previa sin texto normalizado en
  `api.test.ts`. GREEN: 294 tests. Commit `b4609a7`.
- 09/11/2026, P7 punto 2: `packages/guard/src/addresses.ts`. Un tramo de
  dirección del detector que lleva un código postal se alarga por las
  palabras con mayúscula de la misma línea (con partículas, comas y
  paréntesis entre medias), y un código postal de 5 cifras seguido de
  palabras con mayúscula hasta el final de la línea es una dirección aunque
  el detector no la marque. Las dos formas se juntan en un solo marcador y la
  vuelta sigue siendo exacta (la comprueba el guardián en cada petición).
  RED: `addresses.test.ts` sin módulo y 2 tests de `guard.test.ts` («94103
  San Francisco Cádiz» salía como «{{ADDRESS_1}} Francisco Cádiz»; «41001
  Sevilla Este» sin detector, tal cual). GREEN: 301 tests. Límite: tapa de
  más (un número de 5 cifras seguido de palabras con mayúscula). Commit
  `c7062cf`.
- 09/11/2026, P7 punto 3: `packages/guard/src/org-names.ts`. Delante de una
  forma jurídica (S.L., SL, S.L.U., SLU, S.A., SA, S.A.U., S.Coop., C.B.,
  S.C., SLL, Ltd, Inc, GmbH, LLC) se toma la racha de palabras con mayúscula
  de la misma línea: si la palabra pegada a la forma va en mayúsculas, solo
  palabras en mayúsculas («Factura de DE PAZ FICTICIA SL» → «DE PAZ FICTICIA
  SL»); si no, palabras con mayúscula y partículas en minúscula, quitando
  del principio partículas y palabras de documento o de frase («Factura»,
  «Proveedor», «Emite»…). Si la racha junta dos nombres con «y» o «de»,
  también vale la parte pegada a la forma. Cada empresa se tapa con y sin la
  forma, en cualquier mayúscula, y se puede desmarcar. Las que no llevan
  forma no se adivinan (límite en el README). RED: `org-names.test.ts` sin
  módulo y el test de `guard.test.ts` con «DE PAZ FICTICIA SL» y «MB
  Ficticia Ltd» a la vista. GREEN: 308 tests. Commit `ade87ec`.
- 09/11/2026, P7 punto 5: junto a «Tapar también» (y al tapar una
  selección), «Guardar en el registro»: lo tapa ya y lo guarda en el
  registro de clientes local (`POST /api/clients`, con su tipo: persona o
  empresa), así se tapa en los textos siguientes. El tipo guardado manda: una
  empresa sin forma jurídica («MB Ficticia Solutions») no se parte en
  palabras sueltas. RED: 1 test de `known-entities.test.ts` (el tipo no se
  usaba), 1 de `store.test.ts` (no se guardaba) y 1 de `api.test.ts` (no
  existía la ruta). GREEN: 311 tests. Prueba a mano con Chrome sin ventana
  (puerto 4398, parado después) sobre una factura ficticia con caracteres
  raros: sin cajas en el original; teléfono, empresa con SL y dirección
  tapados; «Guardar en el registro» tapa «MB Ficticia Solutions» y aparece
  en Clientes; sin errores en la consola. Commit `1ddb3aa`.
- 09/11/2026, P7 punto 4: la evaluación de fugas añade 80 facturas en
  inglés con datos españoles y ficticios: teléfonos internacionales con
  espacios finos, duros o de cifra, puntos, guiones o paréntesis; rayas y
  guiones raros; dirección con código postal y población de varias palabras;
  empresas con forma jurídica fuera del registro (en mayúsculas y en
  minúsculas) con su nombre sin la forma más abajo en otras mayúsculas; y
  empresas sin forma jurídica, la mitad guardadas en el registro. RED: con el
  código de antes de P7 (`f03bffd`), 182 datos a la vista (41 con el
  detector). GREEN: 0 fugas (537 marcadores en 80 facturas; 137 en 20 con el
  detector) y vuelta exacta; las empresas sin forma jurídica y sin registrar
  salen (23 y 5) y se cuentan aparte como límite conocido. Las evaluaciones
  anteriores siguen en 0 (5.168 y 512 marcadores). 313 tests. Commit
  `140936d`.
- 09/11/2026, P8 paso 1 (marco): barra lateral fija con la marca (escudo
  con candado en SVG propio), «pseudoanon» y «Protección de datos para IA»,
  menú con iconos de trazo dibujados aquí (Área de trabajo, Clientes,
  Historial de envíos, Ajustes) y bloque de entorno con puntos de estado
  (procesado en este equipo, red, modelo y clave, sacados de `/api/status` y
  `/api/settings` sin tocar la API). Barra superior fija con miga de pan,
  título y el mensaje de confianza. Tokens de diseño: grises pizarra, un
  acento azul marino, rejilla de 8 px, radios de 6-8 px, bordes finos, cifras
  tabulares y fuentes del sistema (Inter si está instalada; nada de fuera).
  Por debajo de 1100 px la barra se queda en iconos; por debajo de 760 px es
  un cajón (`<dialog>`, con foco atrapado y Esc). Avisos flotantes listos
  para los pasos siguientes. RED: `lib/shell.test.ts` sin módulo. GREEN: 316
  tests, `pnpm build` en verde. Commit `74a1ed3`.
- 09/11/2026, P8 paso 2 (área de trabajo): franja de contadores (datos
  detectados, datos tapados, clientes en registro y envíos de hoy, de
  `/api/clients` y `/api/log`; con un hueco del mismo alto mientras cargan,
  para que no salte la página), pasos Original → Lo que sale a la IA →
  Respuesta con su estado, leyenda de los tipos de dato con el mismo color
  que el resaltado y las pastillas, y tarjetas con las acciones a la
  derecha de la cabecera («Subir documento», «Editar texto», el recuento de
  lo tapado, «Copiar respuesta»). Original y lo que sale, lado a lado desde
  1280 px. El movimiento de «Ver lo que sale» sigue igual; el estado ocupado
  de los botones es un aro fijo, sin girar. RED: `lib/workspace.test.ts` sin
  módulo. GREEN: 320 tests. Commit `0fa2889`.
- 09/11/2026, P8 paso 3 (tablas): Clientes e Historial como tablas de
  datos con cabecera fija al desplazar, búsqueda (sin mayúsculas ni
  tildes), filtro por tipo (persona, empresa, sin determinar) o por
  resultado, recuento, paginación (25 y 20 filas), filas de relleno del alto
  final mientras cargan, estados vacíos con icono y una línea, confirmación
  con `<dialog>` antes de borrar uno o todos, y avisos flotantes en lugar de
  mensajes sueltos. El historial enseña fecha, modelo, datos tapados y el
  resultado como distintivo, y un cajón lateral con el detalle: solo el
  texto tapado (o «No salió nada» si se bloqueó). En el móvil, cada fila es
  una ficha. El tipo de cliente que se enseña sale del tipo guardado o de
  las mismas pistas que usa el registro (solo presentación). RED:
  `lib/tables.test.ts` sin módulo. GREEN: 327 tests. Commit `a770bb3`.
- 09/11/2026, P8 paso 4 (ajustes): tres secciones, Conexión con la IA, Red
  de la oficina y Seguridad, con la explicación a la izquierda y el
  formulario a la derecha; estado con punto (clave configurada, código
  puesto), ayudas bajo cada campo, validación en línea con las mismas
  reglas que el servidor (clave sin espacios, modelo sin espacios, código de
  al menos 10 caracteres, red de la oficina solo con código), avisos
  flotantes al guardar, huella del certificado en Red y el código generado
  una sola vez con botón de copiar. La pantalla de acceso desde otro equipo
  lleva la marca. RED: `lib/settings.test.ts` sin módulo. GREEN: 330 tests.
  Commit `2629e13`.
- 09/11/2026, P8 paso 5 (comprobación y retoques): con Chrome sin ventana
  sobre el servidor compilado (puerto 4395, `PSEUDOANON_NO_OPEN=1`, parado
  después) y datos ficticios (una factura, cinco clientes, tres envíos en el
  historial), capturas de cada pantalla a 1440 y 390 px (y a 1024 px, con la
  barra en iconos) en `scratchpad/ui-p8/`: sin errores en la consola y sin
  desplazamiento lateral en ninguna. Retoques: los contadores sin vista
  previa enseñan «—» (no un hueco de carga), cifras alineadas a la derecha
  en la tabla, «Tapar también» con su ancho y búsqueda más corta en el
  móvil. README al día con los nombres nuevos. Tests: 330, `pnpm build` en
  verde. Commit `ad30922`.
- 09/11/2026, P9 paso 1 (reglas por etiquetas): `packages/guard/src/labels.ts`
  busca, sin mayúsculas ni tildes y con o sin dos puntos (sin ellos, solo al
  principio de línea), las etiquetas de persona («Trabajador/a», «Empleado»,
  «Nombre», «Apellidos y nombre», «Nombre y apellidos», «Paciente»,
  «Titular», «Representante», «Firmado»), los tratamientos («D.», «Dña.»,
  «D./Dª», «Don», «Doña»), el nombre antes de «en adelante, EL TRABAJADOR»,
  el domicilio («Domicilio», «Domicilio social», «Dirección»), afiliación,
  NAF, NUSS e historia clínica (otro dato), DNI/NIF (aunque no cuadre) y las
  de empresa («Empresa», «Razón social», «Cliente», «Proveedor»). El valor
  llega al final de la línea, a la siguiente etiqueta o a una columna; en
  las personas, a las palabras con mayúscula. Se tapa en todo el texto y, si
  es una persona, en sus formas sueltas (como las del registro). La
  evaluación de fugas añade 60 nóminas, contratos e informes ficticios con
  nombres raros sin registrar. RED: `labels.test.ts` sin módulo; la nueva
  evaluación con el guardián de antes, 337 fugas (54 con el detector).
  GREEN: 0 fugas (341 marcadores; 69 con el detector), vuelta exacta, 340
  tests. Commit `a4db638`.
- 09/11/2026, P9 paso 2 (cómo se encontró): cada marca de la vista previa
  lleva `method` (regla, registro, etiqueta, IA local o manual), `reason` en
  español («DNI con letra de control válida», «IBAN válido», «Teléfono»,
  «Correo», «Empresa con forma jurídica», «Código postal y población», «Forma
  de DNI o NIE», «Está en el registro de clientes», «Tras «Trabajador:»»,
  «IA local (confianza 87 %)», «Marcado a mano»), la etiqueta y la confianza
  del detector. Si varias cosas encontraron el mismo dato, se dice la más
  segura (`packages/guard/src/provenance.ts`). Solo viaja a la interfaz
  local: lo que sale hacia la IA y el registro de envíos llevan solo el
  texto tapado (comprobado en el guardián y en la API). RED: el test de
  `guard.test.ts` de métodos y motivos (las marcas no llevaban `method`).
  GREEN: 343 tests. Commit `6a29b87`.
- 09-10/11/2026, P9 paso 3 (interfaz): cada dato del original es un botón;
  al pasar por encima o llegar con el teclado aparece una ventanita con el
  tipo, el marcador, cómo se encontró y el motivo, y «Dejar a la vista» o
  «Quitar la marca» si se puede (si no, «se tapa siempre»). Pulsar o Intro la
  fija y lleva el foco dentro; Esc la cierra y devuelve el foco al dato.
  Sección «Cómo se ha detectado» con una fila por dato (valor, solo aquí;
  tipo; marcador; método como distintivo; motivo), el recuento por método y
  la frase del orden; y, junto a los pasos, el proceso en cuatro pasos
  (reglas, registro, etiquetas, IA local). Sin movimiento nuevo. Arreglo en
  el guardián (`1f41378`): el registro solo explica un dato si lo tapa
  entero. RED: `lib/detection.test.ts` sin módulo y, del arreglo, el test de
  `guard.test.ts` que daba «registro» para «Quimera Logística Supuesta».
  GREEN: 347 tests. Comprobado con Chrome sin ventana (foco dentro de la
  ventanita, Esc vuelve al dato, sin errores, sin desplazamiento lateral).
  Commit `77ae92b`.
- 10/11/2026, P9 paso 4 (tipo de la marca manual): al seleccionar o escribir
  un texto para taparlo, el tipo se propone solo: «Empresa» si acaba en
  forma jurídica (S.L., SL, S.A., Ltd, GmbH…) o lleva palabras de empresa
  («Solutions», «Consulting», «Talleres», «Servicios», «Grupo»…); si no,
  «Persona». Se puede cambiar antes de tapar. RED: el test de
  `lib/text.test.ts` (`suggestManualKind is not a function`). GREEN: 348
  tests; comprobado en el navegador sin ventana («MB Ficticia Solutions» →
  Empresa, «Herminia Supuesta» → Persona). Commit `c4236fb`.
- 10/11/2026, P9 paso 5 (comprobación): Chrome sin ventana sobre el servidor
  compilado (puerto 4395, `PSEUDOANON_NO_OPEN=1`, parado después) con una
  nómina ficticia («Trabajador: Eustaquio Imaginario Postizo», empresa sin
  forma jurídica, domicilio, NAF, IBAN, correo, móvil, un nombre corriente
  para la IA local y una marca manual): 5 por reglas, 2 del registro, 7 por
  etiqueta, 1 por IA local y 1 manual; ventanita con foco dentro y Esc de
  vuelta; sin errores en la consola y sin desplazamiento lateral a 1440 y
  390 px. Capturas en `scratchpad/ui-p9/`. El servidor del propietario
  (127.0.0.1:4317) no se ha tocado, pero sirve desde `apps/server/dist`, que
  se ha vuelto a compilar: necesita reiniciarse para ver P9.
- 10/11/2026, Juicio final (Judgment Day), arreglos confirmados sobre
  `617887d`, uno por commit:
  - JD-1: un DNI o NIE con la letra equivocada se tapa aunque lleve puntos
    de millar o espacios entre las cifras, un espacio tras la X/Y/Z, un punto
    antes de la letra o un carácter invisible (`packages/guard/src/guard.ts`).
    Los importes y las fechas siguen igual. RED: el test de `guard.test.ts`
    «… puntos de millar, espacios o un carácter invisible» («12.345.678-A»
    salía sin tapar). Commit `dce5b20`.
  - JD-2: los teléfonos internacionales con «00» en lugar del «+» (salvo el
    0034) se tapan, con las mismas cifras y separadores, y solo si van
    agrupados (`packages/pseudonymizer/src/rules.ts`). RED: el test de
    `rules.test.ts` «también con el prefijo 00…» («0044 20 7946 0958» no se
    encontraba). Commit `1b77c40`.
  - JD-3: el intento del código de acceso se reserva antes de comprobarlo
    con scrypt y cuenta para el límite por dirección y el global mientras
    está en curso (`apps/server/src/auth.ts`, `apps/server/src/api.ts`). RED:
    los tests de `api.test.ts` «muchos intentos a la vez…» (30 de 30 y 60 de
    60 intentos se comprobaban; ahora 5 y 20, el resto 429). Commit
    `9c353b7`.
  GREEN: 353 tests; `pnpm build` sin errores.
  - Ronda 2, JD-1 (resto): la forma admite de uno a tres espacios, también
    duros, de cifra o finos, como la regla del DNI, y los invisibles (Cf) ya
    no se quitan de todo el texto: van entre las cifras o en los separadores
    y, junto a una palabra, la separan («DNI», invisible, «12345678A»). Los
    códigos conocidos aceptan esos espacios, hasta tres seguidos
    (`packages/guard/src/guard.ts`,
    `packages/pseudonymizer/src/known-values.ts`). RED: el test de
    `guard.test.ts` «… varios espacios, espacios finos o un invisible junto a
    la palabra…» («DNI 12  345  678 A» fallaba al tapar y «NIE X  1234567  A»
    salía sin tapar). Commit `96bb3bf`. GREEN: 354 tests; `pnpm build` sin
    errores.
- 10/11/2026, P10-1 (crítico): un DNI o NIE con la letra equivocada y un
  invisible (Cf) dentro y junto a la palabra («DNI», invisible, «12345678»,
  invisible, «A») se tapa también tal cual está escrito: la forma se registra
  compacta (código) y escrita (`literal`, ahora admitido en los
  identificadores), así que la comprobación final la ve y la vuelta es
  exacta. En la forma y en los códigos conocidos cabe cualquier tramo de
  espacios de Unicode (Zs) o tabuladores, por largo que sea, y los invisibles
  ni cuentan ni cortan (`packages/guard/src/guard.ts`,
  `packages/pseudonymizer/src/known-values.ts`). RED: los dos tests
  «P10-1» de `guard.test.ts`: los casos con invisible bloqueaban el envío
  (`identifiers_remaining`) o tapaban de más («pendiente» dentro del
  marcador), «DNI», tabulador, «12345678», tabulador, «A» dejaba la «A» a
  la vista, «NIE X    1234567    A» salía entero y «NIF 0000     0000     T»
  se partía en dos marcadores. GREEN: 357 tests. Commit `a595f59`.
- 10/11/2026, P10-2 (crítico): tras una etiqueta de identificador (NAF,
  NUSS, afiliación, historia clínica, DNI/NIF) se toma el primer tramo con
  forma de identificador (letras, cifras, «/», «-», «.» y grupos de cifras
  separados por un espacio), en lugar de tirar todo el valor si la línea
  pasaba de 32 caracteres (`packages/guard/src/labels.ts`). RED: el test
  «P10-2» de `labels.test.ts` («NAF: 28/12345678/90 Grupo de cotización 7»
  y «Nº historia clínica: HC-2026-123456 Servicio de Cardiología» no daban
  nada). GREEN: 358 tests. Commit `b908f04`.
- 10/11/2026, P10-6: con dos puntos, el valor de «Domicilio:», «Dirección:»,
  «Empresa:» y las demás etiquetas de línea se toma aunque empiece en
  minúscula («c/ Inventada 7, 3º A», «avda. …», «talleres …»); sin dos
  puntos, solo si empieza por mayúscula o cifra («Proveedor habitual …» es
  una frase). Tras una etiqueta sola al final de la línea («Trabajador:»), el
  valor va en la línea de abajo, salvo que esa línea sea otra etiqueta
  (`packages/guard/src/labels.ts`). RED: los tests «P10-6» de
  `labels.test.ts` (los valores en minúscula y los de la línea siguiente no
  se encontraban). GREEN: 361 tests. Commit `d61451f`.
- 10/11/2026, P10-3 (crítico) y P10-9 (`org-names.ts` lineal): se detectan
  también S.L.P./SLP, S.A.L./SAL, S.C.P./SCP, S.L.N.E./SLNE, S.L.L., s.l. y
  s.a. en minúsculas con puntos, «Sociedad Limitada/Anónima/Cooperativa»
  (con «Laboral», «Unipersonal» o «Profesional») y «Comunidad de Bienes», con
  las mismas reglas (sin tragarse la palabra que abre la frase y también sin
  la forma). Se recorre línea a línea con un puntero que solo avanza
  (`packages/guard/src/org-names.ts`). RED: los tests «P10-3» y «P10-9» de
  `org-names.test.ts` (las formas nuevas no se encontraban; una línea de
  200.000 caracteres tardaba 21,5 s). GREEN: 364 tests; la misma línea, en
  milisegundos. Commit `c7b8453`.
- 10/11/2026, P10-4: teléfonos con el prefijo entre paréntesis («(91) 555
  12 34», «(+34) 91 555 12 34»; el paréntesis que encierra el número entero
  se queda fuera), con un separador tras el 00 («00 44 20 7946 0958»,
  «00-49 30 12345678») y sin agrupar tras una palabra de teléfono
  («Tel. 00442079460958»; `PHONE_CONTEXT` admite ahora también «Tel:»,
  «Phone» y «Mobile») (`packages/pseudonymizer/src/rules.ts`). RED: los
  tests «P10-4» de `rules.test.ts` (ninguna de esas formas se encontraba).
  GREEN: 369 tests. Commit `bdd87b6`.
- 10/11/2026, P10-5: como el DNI con la letra equivocada, se tapan también
  el CIF y el NIF K/L/M con el control equivocado (con guion, punto o
  espacios entre los trozos) y el NUSS (2, 8 y 2 cifras, juntas o con
  espacios, «/», «-» o «.»), escritos tal cual y compactos, sin poder
  desmarcarse; nunca un importe (ni pegado a una coma o punto decimal ni
  seguido de «€» o «euros») (`packages/guard/src/guard.ts`). RED: el test
  «P10-5» de `guard.test.ts` («La sociedad B12345679», «afiliado 28
  12345678 91» y los demás salían sin tapar). GREEN: 371 tests. Commit
  `3f62c50`.
- 10/11/2026, P10-7: la última pasada (`assertClean`) y la comprobación de
  lo detectado (`assertDetectedRemoved`) miran solo lo que viene de la
  persona (instrucción y documento), no el texto fijo del sistema; un test
  comprueba que ese texto no lleva marcadores ni identificadores
  (`packages/guard/src/guard.ts`). RED: el test «P10-7» de `guard.test.ts`
  (un cliente llamado «España» o «Despacho Profesional S.L.» bloqueaba todos
  los envíos con `identifiers_remaining`). GREEN: 373 tests. Commit
  `52744b7`.
- 10/11/2026, P10-8 (servidor), en tres commits:
  - a, d, e (`a905ac4`): host, origen y sesión se comprueban antes de leer
    el cuerpo (`Api.precheck`), que se descarta si la petición no vale; como
    mucho ocho cuerpos a la vez (el siguiente, 503 al momento), 128
    conexiones y plazos de 20 s para las cabeceras y 60 s para la petición.
    A otro equipo de la red, los ajustes ya no dicen el final de la clave
    (solo «configurada»); en la propia cajita, sí. Si a una dirección solo
    la frenan intentos que aún se están comprobando, el 429 dice «Inténtalo
    de nuevo en unos segundos». RED: los tests «P10-8» de
    `http-server.test.ts` (413 en lugar de 401 sin sesión; 200 en lugar de
    503; sin límites de conexión) y de `api.test.ts` (sin `precheck`; la
    pista «1234» llegaba a la red; el aviso decía minutos).
  - b (`917e7bf`): antes de abrir un PDF se cuentan sus objetos (hasta
    20.000), luego sus páginas (hasta 1.000); se lee página a página,
    parando en cuanto el texto de la página o el total pasan de 200.000
    caracteres, y con un plazo de 20 s que se mira entre operaciones
    (`too_slow`). Límite que queda, documentado en `extract.ts`: PDF.js
    descomprime cada flujo entero y no deja acotarlo; una página o un flujo
    de objetos muy comprimidos pueden ocupar memoria y procesador mientras
    se leen. RED: los tests «P10-8b» de `extract.test.ts`.
  - c: el registro de envíos se lee desde el final, a trozos, hasta tener
    las últimas líneas (como mucho 8 MB), en lugar de leer el fichero entero
    (`apps/server/src/store.ts`). RED: los tests «P10-8c» de `store.test.ts`
    (`readTailLines` no existía). Commit `5df2726`.
  GREEN: 383 tests.
- 10/11/2026, P10-9 (menores): una «d.» en minúscula ya no abre un nombre
  de una o dos letras ni uno que empieza por «el», «la», «de»…: hace falta
  un nombre de al menos tres letras («D. Leocadio» sigue valiendo)
  (`packages/guard/src/labels.ts`). En el CSV, «Apellidos», «Primer
  apellido» y «Segundo apellido» se juntan con «Nombre»
  (`apps/server/src/csv.ts`). Un apellido compuesto con guion da también
  cada parte como alias («Pérez-Gómez» tapa también «Pérez» y
  «Gómez»)
  (`packages/guard/src/known-entities.ts`). Las marcas a mano y lo dejado a
  la vista empiezan de cero al cargar otro documento o editar el texto
  (`apps/web/src/lib/workspace.ts`, `Workspace.tsx`). `org-names.ts` lineal:
  ya en P10-3. RED: los tests «P10-9» de `labels.test.ts` y `guard.test.ts`
  («apartado d. El plazo» bloqueaba el envío), el del guion de
  `known-entities.test.ts`, el de columnas de `csv.test.ts` y
  `workspace.test.ts` (`marksForText` no existía). GREEN: 390 tests.
  Commit `4b04420`.
- 10/11/2026, P10-10: la evaluación de fugas añade 84 documentos ficticios
  con un caso de cada punto de P10, cada uno rotando entre sus variantes:
  - DNI o NIE con la letra mal, con invisibles, espacios raros, tabuladores
    o muchos espacios;
  - identificadores con texto detrás;
  - las formas jurídicas nuevas, con y sin la forma;
  - los teléfonos nuevos;
  - CIF, K/L/M y NUSS con el control mal, junto a importes que tienen que
    salir igual;
  - etiquetas en minúscula o con el valor en la línea siguiente;
  - clientes «España» y «Despacho Profesional S.L.» en el registro;
  - apellidos con guion nombrados por una sola parte;
  - una «d.» de apartado
  (`packages/guard/src/evaluation/leak.test.ts`). RED, contra el código de
  antes de P10 (`c722b7b`): los 84 documentos, bloqueados
  (`identifiers_remaining`). Sin esos dos clientes ni la «d.», 48 seguían
  bloqueados y en los otros 36 salían 361 datos (punto 1: 24, 2: 26, 3: 99,
  4: 60, 5: 32, 6: 48, 8: 72). GREEN: 84 documentos sin detector, 0 fugas,
  0 bloqueos, 0 importes ni apartados cambiados, vuelta exacta, 1.106
  marcadores; con el detector, 14 documentos, igual, 184 marcadores. Las
  demás evaluaciones no cambian (5.168, 512, 537, 137, 341 y 69
  marcadores). GREEN: 393 tests. Commit `bdb3686`.
- 10/11/2026, Juicio final: cerrado. Lo que el juicio dejó escalado tras la
  ronda 2 y los hallazgos menores están arreglados en P10, un commit por
  punto o grupo:
  - `a595f59` y `b908f04` (puntos 1 y 2);
  - `d61451f` y `c7b8453` (puntos 6 y 3);
  - `bdd87b6`, `3f62c50` y `52744b7` (puntos 4, 5 y 7);
  - `a905ac4`, `917e7bf` y `5df2726` (punto 8);
  - `4b04420` (punto 9) y `bdb3686` (punto 10).
  Límite documentado, no arreglado: PDF.js descomprime cada flujo entero y
  no deja acotarlo. Una página o un flujo de objetos muy comprimidos pueden
  ocupar memoria y procesador mientras se leen, porque el plazo de 20 s
  solo se mira entre operaciones. Lo acotan el tamaño (10 MB), dos
  extracciones a la vez y el recuento de objetos (`apps/server/src/extract.ts`).
- 10/11/2026, primera prueba real: un envío a Claude con la clave de verdad
  funcionó de principio a fin (6 datos restaurados; en el registro, solo
  marcadores). Dejó dos arreglos, P11.
- 10/11/2026, P11 (escritor delegado, una ruta):
  - A: la respuesta se pinta con su formato. `**negrita**` en la misma línea,
    aunque cruce un dato restaurado (el `<mark>` queda dentro del
    `<strong>`); un `**` sin pareja se queda tal cual. Los títulos (`#` a
    `######` y un espacio) van sin almohadillas y en negrita; las viñetas
    `- ` y `* `, como `• `. Lo restaurado no se toca. Solo elementos de
    React, sin HTML ni librería de Markdown. «Copiar respuesta» copia lo que
    se ve, sin símbolos (`apps/web/src/lib/answer.ts`, `ResponsePanel.tsx`).
  - B: «Qué quieres que haga la IA» y sus sugerencias pasan a la parte 1, en
    las dos vistas, encima de «Ver lo que sale». En la revisión, cambiarla
    sigue rehaciendo la vista previa. Si falta, la pista de envío dice
    «Escribe arriba, en la parte 1, qué quieres que haga la IA.»
    (`OriginalPanel.tsx`, `Workspace.tsx`, `sendHint` en
    `apps/web/src/lib/workspace.ts`). Los pasos («Original», «Lo que sale a
    la IA», «Respuesta») siguen valiendo y no cambian. README al día.
  RED: `lib/answer.test.ts` sin módulo (`Cannot find module './answer.js'`)
  y el test «sendHint (P11)» de `lib/workspace.test.ts` (`sendHint is not a
  function`). GREEN: 404 tests en 30 ficheros; `pnpm build` sin errores.
  Commit `da4243a`.
- 10/11/2026, P12 (escritor delegado, una ruta): Claude respondió a
  «Redacta una respuesta formal para el cliente» con una tabla de Markdown,
  que salía con las barras a la vista.
  - Tablas: líneas seguidas que empiezan y acaban en `|`, con la segunda
    separadora (`|---|:--:|`), son una tabla de verdad, con la cabecera en
    `<thead>`. Dentro de las celdas siguen la negrita y los datos restaurados
    (un `|` dentro de un dato restaurado no parte la celda; `\|` se queda
    tal cual). La alineación de la separadora manda; si no la hay, las
    columnas de cifras van a la derecha. Sin fila separadora, texto.
  - Rayas: una línea con solo `---`, `***` o `___` es un `<hr>`.
  - Copia: `navigator.clipboard.write` con `text/html` (párrafos, `<br>`,
    `<strong>`, tabla con bordes en línea, sin resaltados, todo el texto
    escapado: `&`, `<`, `>`, `"` y `'`) y `text/plain` (una línea por fila,
    celdas con tabuladores; la raya, una línea vacía). Si no hay
    `ClipboardItem` o falla, `writeText` con el texto.
  (`apps/web/src/lib/answer.ts`, `ResponsePanel.tsx`, `styles.css`.) La
  API pasa de `answerPieces` a `answerBlocks`. RED: `answer.test.ts`
  reescrito con los casos nuevos, 17 fallos (`answerBlocks is not a
  function`). GREEN: 412 tests en 30 ficheros; `pnpm build` sin errores.
  Commit `c0a88ea`.
- 10/11/2026, P13 (escritor delegado, una ruta): dos hallazgos de la
  prueba E2E sin ventana.
  - 1, privacidad: con el cliente «Talleres Ribera | Norte S.L.» en el
    registro, «Empresa: Talleres Ribera | Norte S.L.» salía sin tapar.
    Causa: el buscador parte cada valor en palabras quitando todos los
    signos, pero en el texto solo une dos palabras si entre ellas hay
    signos de una lista fija (`GAP`, de uno a seis caracteres), así que un
    valor con otro signo entre sus palabras no se encontraba nunca, ni
    escrito igual (`packages/pseudonymizer/src/known-values.ts`, `GAP` y
    `joined` en `findPhrases`). Afectaba a todo signo fuera de la lista:
    `|`, `:`, `;`, `!`, `?`, `¡`, `¿`, `#`, `*`, `´` («O´Neill»), `‘`, la
    raya y el guion largo («García – López»), `…`, `€`, `>`… y a más de
    seis espacios. `&`, `()`, `'`, `+`, `/`, `,`, `.` y `-` ya unían.
    Arreglo: cada lista une también por los signos que llevan sus propios
    valores, con su largo (se tapa de más, nunca de menos); las formas
    `literal` no cambian. Un «\0» entre palabras (lo que tapa los
    marcadores) es una opción inválida, no un valor que se ignora. Además,
    una empresa que sin la forma jurídica queda por debajo de la longitud
    mínima («J&J S.L.») tampoco se encontraba nunca: ahora se busca con
    ella. El test «sin `literal` no se encuentran» pasa a «también se
    encuentran», porque recogía justo este fallo.
    RED: 16 fallos en los tests «P13» de `pseudonymizer.test.ts` (14
    empresas ficticias, todos los signos ASCII y unos cuantos Unicode,
    personas con «´» y «–», «J&J S.L.» y «MB S.L.», el «\0»),
    `known-entities.test.ts` (el camino del registro: escrito igual, sin
    la forma jurídica, personas con un solo marcador en cada forma) y
    `guard.test.ts` (envío sin etiqueta delante; la respuesta los devuelve).
    Cada caso comprueba que tapar y restaurar da el original. GREEN.
    Commit `30007c0`.
  - 2: `white-space: nowrap` en `.answer-table .align-right`
    (`apps/web/src/styles.css`): «1.450,00 €» ya no se parte a 375 px. Solo
    CSS, sin test. Commit `b3ed628`.
  GREEN: 444 tests en 30 ficheros; `pnpm build` sin errores; el guion de la
  prueba E2E da `{{ORG_1}}` con y sin `|`.

## Siguiente paso

Reiniciar el pseudoanon del propietario (127.0.0.1:4317) para que sirva la
versión con P13. El envío real a Claude ya está probado y funciona
(10/11/2026: 6 datos restaurados; el registro solo guarda marcadores).
Pendiente de probar con medios reales: el modo red desde otro equipo de la
oficina.
