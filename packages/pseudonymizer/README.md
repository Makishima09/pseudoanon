# @pseudoanon/pseudonymizer

Sustituye los datos identificativos de un texto por marcadores antes de
enviarlo a un modelo de lenguaje, y los restaura en local en la respuesta.

Es **seudonimización, no anonimización**. Reduce lo que sale del equipo, pero
no convierte el texto en dato anónimo: quien tenga la sesión puede deshacerlo,
y el contexto puede bastar para saber de quién se habla.

No tiene dependencias, no lee ficheros y no usa la red. Pensado para textos en
español y para los identificadores españoles.

## Uso

```ts
import { createPseudonymizer, PseudonymizationError } from "@pseudoanon/pseudonymizer";

// Una vez: la lista base puede tener miles de valores y se prepara aquí.
const pseudonymizer = createPseudonymizer({
  knownEntities: [
    { kind: "organization", value: "Talleres Inventados S.L.", aliases: ["TISL"] },
    { kind: "person", value: "RUIZ INVENTADA, ANA" },
    { kind: "tax_id", value: "00000000T" },
  ],
  minLength: 3, // Por defecto, 3. Los valores más cortos se ignoran.
});

// Una sesión por petición y su respuesta.
const session = pseudonymizer.createSession({
  extraEntities: [{ kind: "person", value: "Luis Prueba Ficticio" }],
});

try {
  const request = session.maskDeep({ messages: [{ role: "user", content: text }] });
  session.assertClean(request); // Última pasada: si queda algo, lanza y no se envía.
  const response = await callModel(request);
  const { value, unresolved } = session.unmaskDeep(response);
  if (unresolved.length > 0) warnUser(unresolved);
} catch (error) {
  if (error instanceof PseudonymizationError) {
    // No se ha enviado nada. error.code, error.kinds y error.count dicen por qué,
    // sin los valores.
  }
  throw error;
}
```

## API

| Función | Qué hace |
|---|---|
| `createPseudonymizer({ knownEntities, minLength? })` | Prepara los valores conocidos de base. Opciones inválidas lanzan `PseudonymizationError` con `invalid_options`. |
| `pseudonymizer.createSession({ extraEntities? })` | Una sesión: guarda qué marcador corresponde a qué valor. `extraEntities` son valores solo de esta sesión. |
| `pseudonymizer.assertClean(textOrValue)` | Última pasada con la lista base. Lanza si encuentra algo. Da por buenos todos los marcadores (no sabe cuáles dio cada sesión). |
| `session.mask(text)` | Devuelve el texto con los marcadores. |
| `session.unmask(text)` | Devuelve `{ text, unresolved }`: el texto restaurado y los marcadores que la sesión no generó. |
| `session.maskDeep(value)` / `session.unmaskDeep(value)` | Lo mismo sobre objetos planos y arrays, también en las claves de los objetos (una clave puede llevar un nombre). No modifican la entrada. Si dos claves quedan iguales, fallan (`unsupported_value`) en vez de juntarlas. `unmaskDeep` devuelve `{ value, unresolved }`. `assertClean` mira las claves igual. Una clave con forma de nombre de campo (ASCII, empieza por minúscula, letras y cifras unidas por `_` o `-`: `content`, `max_tokens`, `maxRetries`) solo se tapa si lleva un identificador: así un cliente «Content S.L.» o un alias «Messages» no renombran `content` ni `messages`. El precio: un nombre conocido escrito así en una clave («fictisa») sale tal cual. Las demás claves se tapan como cualquier texto. |
| `session.assertClean(textOrValue)` | Última pasada contando también los valores de la sesión, y fiándose solo de sus propios marcadores. Es la que hay que usar antes de enviar. |
| `findIdentifiers(text)` | Las detecciones por regla, con su tipo y posiciones (`end` exclusivo). Sirve para evaluar fugas. |
| `findPlaceholders(text)` / `blankPlaceholders(text, placeholders)` | Los marcadores con forma de este paquete, y el texto con ellos tapados conservando las posiciones. Sirven para que una comprobación aparte no cuente lo que hay dentro de un marcador. |

Un `KnownEntity` es `{ kind, value, aliases?, capitalizedAliases?,
capitalizedOnly?, literal? }`. `kind` es `organization`, `person`, `tax_id`, `email`,
`phone`, `address` (una dirección postal, que se busca por palabras como un
nombre) u `other`. Los alias
son otras formas del mismo valor y se buscan igual que él.
`capitalizedAliases` (solo en nombres) son formas que solo cuentan si en el
texto cada palabra empieza por mayúscula, o si van dentro de una dirección de
correo («rosalia.inventada@…»). Sirven para palabras sueltas de un nombre que
también son palabras corrientes: el alias «Banco» tapa «Banco» y «BANCO», no
«banco».
`capitalizedOnly: true` (solo en nombres y direcciones) hace lo mismo con el
propio valor y sus alias: «Rocío» tapa «Rocío», no «el rocío de la mañana».
Sirve para un nombre de una palabra que no viene de un registro, como lo que
encuentra un detector de nombres.
`literal: true` (solo en nombres y direcciones) busca además el valor y sus
alias tal como se escriben, carácter a carácter salvo las tildes: así se tapan
aunque entre sus palabras haya una raya, un «;», un carácter invisible o muchos
espacios, que cortan la búsqueda por palabras. Las tildes no cuentan: la misma
forma escrita en otra codificación (NFC o NFD), o sin la tilde que cortó un
detector, también se tapa, y una tilde escrita aparte de la última letra (NFD)
se tapa con ella. Sí distingue mayúsculas. No cuenta dentro de otra palabra
(«Ana» no tapa «Anabel»). Cada valor se busca por separado, así que es para pocos
valores, como los de una sesión.

**Por qué la lista base y la de la sesión van aparte.** Preparar miles de
valores cuesta decenas de milisegundos. La base se prepara una vez; los nombres
de cada petición, que son pocos, van en la sesión. Si un valor está en las dos,
manda el de la base.

## Qué detecta

**Por reglas, con validación oficial.** Un identificador solo cuenta si su
dígito de control cuadra; así un número cualquiera no se confunde con un DNI.

- DNI, NIE, NIF de las letras K, L y M, y CIF.
- NUSS (número de la Seguridad Social).
- IBAN (en mayúscula o minúscula) y CCC.
- Correos electrónicos, también deletreados en un dictado («ana arroba
  ejemplo punto es»).
- Teléfonos españoles e internacionales, sin confundirlos con importes.

Se aceptan con separadores, con varios espacios entre grupos o sin ellos.

Si el texto lleva caracteres invisibles de formato (espacio de ancho cero,
guion blando, marcas de dirección), se busca también en el texto sin ellos,
con las reglas y con los valores conocidos: «12345678\u200BZ»,
«600\u00AD123\u00AD456» o un correo con un invisible antes de la «@» se
tapan, y la última pasada los ve. Partido por cualquier otro carácter (uno
visible que no sea de esos separadores), sigue sin reconocerse.

**Por valores conocidos.** Lo que le pasa quien lo usa. Las reglas de
coincidencia:

- Sin distinguir mayúsculas ni tildes, y respetando los límites de palabra.
- Entre dos palabras de un mismo valor puede haber espacios, saltos de línea,
  puntuación habitual en nombres («Pérez-Gómez», «Inventados, S.L.»),
  comillas y paréntesis. «Talleres "Inventados"» es la misma empresa que
  «Talleres Inventados». Un nombre partido entre dos renglones de una
  respuesta citada («> ») también se encuentra.
- Los caracteres invisibles de formato (espacio de ancho cero, guion blando,
  marcas de dirección) no esconden un nombre: «Talleres\u200BFicticios» y
  «Talleres Fic\u00ADticios» son «Talleres Ficticios», en el texto y en el
  valor conocido.
- Empresas con y sin forma jurídica: S.L., S.L.U., S.A., S.COOP., C.B.,
  «sociedad limitada» y otras, escritas con o sin puntos.
- Personas dadas como «APELLIDOS, NOMBRE» se encuentran también como «Nombre
  Apellidos».
- De una persona con dos apellidos se tapa también el nombre con el primer
  apellido solo («Lucía Pruebas» de «PRUEBAS EJEMPLO, LUCÍA» o de «Lucía
  Pruebas Ejemplo»), con su propio marcador.
- De una persona con dos apellidos o más se tapan también los dos apellidos
  solos («Sr. Ruiz Inventada»), con su propio marcador. **Un apellido suelto,
  nunca**: un apellido común taparía media bandeja.
- Los DNI de siete cifras se comparan como si llevaran el cero delante.
- Los valores más cortos que `minLength` se ignoran.

Si una detección queda entera dentro de otra, va tapada con ella. Si dos se
pisan solo en parte, van juntas en un solo marcador, del principio de la
primera al final de la última y con la categoría de la más larga: si ganara
solo la más larga, el resto de la otra saldría a la vista («Leocadio Quimera»
de «Leocadio Quimera Prado» cuando gana «Prado Hermanos Unidos del Sur»).

## Marcadores

`{{ORG_1}}`, `{{PERSON_1}}`, `{{TAX_ID_1}}`, `{{SOCIAL_SECURITY_1}}`,
`{{IBAN_1}}`, `{{BANK_ACCOUNT_1}}`, `{{EMAIL_1}}`, `{{PHONE_1}}`,
`{{ADDRESS_1}}` y `{{OTHER_1}}`.

- **Uno por forma escrita.** Dentro de una sesión, la misma forma escrita
  lleva siempre el mismo marcador. Otra forma del mismo valor (otras
  mayúsculas, con o sin forma jurídica, un alias, los apellidos solos, otro
  formato del mismo identificador) lleva el suyo. Así `unmask` devuelve
  exactamente lo que se tapó: si el modelo copia los marcadores, el texto
  vuelve byte a byte.
- **Restauración tolerante.** Los modelos a veces devuelven el marcador con
  otras mayúsculas o con espacios (`{{ org_1 }}`); se restaura igual.
- **`unresolved`.** Un marcador que la sesión no generó (el modelo lo cambió o
  se lo inventó) se deja tal cual en el texto y se devuelve en `unresolved`.
  No lleva ningún dato: quien llama decide cómo avisar.
- **Marcadores que ya venían en la entrada.** Se reservan: la sesión no usa
  ese número y no los restaura. Si en la entrada vuelve un marcador que la
  sesión ya generó, `mask` falla, porque restaurarlo sería inventar un dato.
- **Solo se fían los marcadores de la sesión.** `mask`, `maskDeep` y
  `session.assertClean` no miran dentro de los marcadores que dio la propia
  sesión. Lo que solo tiene forma de marcador («{{PHONE_600123456}}», «DNI
  {{TAX_ID_12345678}}Z») se revisa como cualquier texto, y también sin sus
  llaves. `pseudonymizer.assertClean` no sabe qué marcadores dio cada sesión:
  da por buenos todos los que tienen forma de marcador. Para lo que va a
  salir, `session.assertClean`.

Conviene decir al modelo, en sus instrucciones, que copie los marcadores tal
cual y que no invente otros. Si en ese texto se pone un ejemplo, mejor
`{{ORG_n}}` que `{{ORG_1}}`: un marcador con número en la entrada reserva ese
número.

## Fallo cerrado

El paquete solo lanza `PseudonymizationError`. Cualquier error inesperado sale
también así, para que quien llama pueda bloquear la petición sin distinguir
casos. El mensaje **nunca lleva los valores encontrados**: acaba en los
registros, y un registro con un DNI dentro es la fuga que se quiere evitar.

| `code` | Cuándo |
|---|---|
| `identifiers_remaining` | `assertClean` encontró algo, o `mask` no se estabilizó (repite hasta cuatro pasadas, porque al sustituir puede quedar suelto un número que antes iba pegado a otro). |
| `placeholder_collision` | La entrada trae un marcador que la sesión ya generó. |
| `unsupported_value` | Algo que no es texto, objeto plano ni array, o una estructura cíclica. |
| `invalid_options` | Opciones de `createPseudonymizer` o `extraEntities` inválidas. |
| `internal_error` | Cualquier otro fallo. |

`kinds` dice qué tipos se encontraron (`dni`, `iban`, `person`…) y `count`
cuántos.

Más estricto que limpiar y enviar: la última pasada bloquea, no corrige. Si
queda algo después de tapar, es que algo ha ido mal, y lo seguro es no enviar.

## Límites

- **Sigue siendo dato personal.** El contrato de tratamiento de datos con el
  proveedor del modelo sigue haciendo falta.
- **No oculta el significado.** «`{{PERSON_1}}` está de baja por depresión»
  sigue siendo sensible.
- **Un nombre que no esté en los valores conocidos puede escaparse.** No hay
  detector de nombres ni de direcciones postales dentro de este paquete: solo
  se tapa lo que se le pasa y lo que siguen las reglas. El nombre de alguien
  que solo aparece en una firma, por ejemplo, sale si nadie lo ha pasado. Un
  detector aparte (en este proyecto, `@pseudoanon/name-detector`) puede
  pasar lo que encuentre como valores de la sesión; este paquete sigue sin
  depender de él.
- Los identificadores sin dígito de control (teléfonos, correos) se reconocen
  por su forma; un formato muy raro puede no reconocerse.
- Un valor conocido corto o muy común tapa también sus apariciones como
  palabra corriente. Es el lado seguro del error: no filtra nada y se
  restaura, pero empobrece el texto que ve el modelo.
- `maskDeep` recorre todas las cadenas. No se debe pasar un base64 (una
  imagen, un adjunto): lo alteraría.

## Licencia de terceros

Parte del código está adaptado de `reforma-digital`, con licencia MIT: los
algoritmos de control de los identificadores, ideas de las reglas y los
generadores de los tests. El detalle y el texto de la licencia, en
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
