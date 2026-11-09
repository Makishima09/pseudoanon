# @pseudoanon/name-detector

Detector local de nombres de personas y direcciones postales en un texto. No
envía nada fuera del equipo: el modelo va dentro del paquete y corre con ONNX
Runtime en WebAssembly.

Existe para lo que el seudonimizador no puede saber: el nombre de un tercero
que no está en el registro de clientes ni entre los participantes de la
petición y que solo aparece en el texto («Lo comenté con Leocadio Quimera, el
notario»). Quien lo usa decide qué hacer con lo que encuentra; en este
proyecto, `@pseudoanon/guard` lo tapa antes de llamar al modelo.

No importa nada de la aplicación.

## Contrato

```ts
interface NameDetector {
  detect(text: string): Promise<DetectedSpan[]>;
}

type DetectedSpan = {
  kind: "person" | "address";
  start: number; // posiciones de JavaScript: text.slice(start, end)
  end: number;
  score: number; // confianza entre 0 y 1, sin calibrar
};
```

Si no puede analizar el texto (falta el modelo, su huella no coincide, falla
la inferencia), `detect` rechaza con `NameDetectorError` (`code`:
`model_unavailable` o `inference_failed`). El mensaje nunca lleva el texto.
Quien llama debe tratarlo como fallo y no enviar nada.

Cambiar de modelo es escribir otra implementación de `NameDetector`; quien lo
usa no cambia.

## Implementación: Rampart Edge

```ts
import { createRampartEdgeDetector } from "@pseudoanon/name-detector";

const detector = createRampartEdgeDetector();
const spans = await detector.detect(text);
```

- **Modelo:** [Rampart Edge](https://huggingface.co/nationaldesignstudio/rampart-edge)
  de National Design Studio, licencia CC0 1.0. Un modelo de 1,45 MB
  (cuantizado a 4 bits) que marca nombres completos, direcciones,
  identificadores, correos y teléfonos. De aquí solo salen nombres
  (`person`) y direcciones (`address`); lo demás lo cubren mejor las reglas
  del seudonimizador.
- **Origen y huellas:** copiado sin cambios de la revisión
  `69a99a3f0d3cbdb8db11f2ac97899f654be109bf` del repositorio oficial, en
  `models/rampart-edge/`:

  | Archivo | SHA-256 |
  |---|---|
  | `onnx/model_q4.onnx` | `73fce00c229d8318d7e1f8decccc5ad2dbf7aa45a872364b54d632c38a9eb16c` |
  | `vocab.txt` | `ee0684683c7fb15744d0136e671cd7def76ae4d4ddafb72ced864e94c8d32c9a` |
  | `config.json` | `01e20d1a4acb7af422d9182c8d3ff2d506c6cd6b0ca26bead3697f5e380ae00a` |
  | `LICENSE` (CC0 1.0) | `a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499` |
  | `README.md` (ficha) | `6db45a845fed7cda8c40011acfe91e3877a0339a7882481be14c82cd83618254` |

  El código comprueba las tres primeras al cargar: un modelo distinto no se
  usa hasta que se evalúa y se actualizan las huellas en `rampart-edge.ts`.
  `models/.gitattributes` impide que git cambie los finales de línea.
- **Sin red:** el modelo va en el repositorio, así que una instalación desde
  git funciona sin conexión. Ni el código ni ONNX Runtime descargan nada al
  usarlo (comprobado sin `fetch` ni conexiones durante la carga).
- **Carga:** perezosa y una sola vez, la primera vez que se llama a
  `detect`. Si falla, esa llamada falla y la siguiente lo vuelve a intentar.
- **Textos largos:** ventanas de 384 tokens con 96 de solape, como dice la
  ficha; cada token se queda con la etiqueta de la ventana en la que está más
  lejos del borde.
- **Una inferencia cada vez:** una sesión de ONNX Runtime no admite dos a la
  vez; las llamadas simultáneas esperan su turno.
- **Limpieza de lo que marca el modelo** (como la referencia): se descartan
  los trozos de palabra y los «nombres» sin ninguna palabra en mayúscula, y un
  nombre se recorta de la primera a la última palabra en mayúscula.
- **Runtime:** `onnxruntime-web` 1.30.0 (WebAssembly, un hilo). Se eligió
  frente a `onnxruntime-node` porque es igual en Windows, Linux y macOS, no
  tiene binarios nativos (unos 260 MB) y su instalación no descarga nada
  fuera del registro de npm; `onnxruntime-node`, en Linux x64, descarga en su
  `postinstall` binarios de CUDA desde NuGet, y eso rompería la instalación
  de un servidor Linux. El precio es la velocidad: en el PC de desarrollo
  (i5-11320H) una ventana de 384 tokens tarda unos 300 ms, frente a unos
  65 ms con el nativo.

## Lo que no hace

- **No encuentra todos los nombres.** Según su ficha, en datos sintéticos
  encontró cerca de la mitad de los nombres completos (49,6 %) y de las
  direcciones (48,2 %) cuando eran el único dato, y no marca nombres de pila
  ni apellidos sueltos. Reduce el riesgo; no lo elimina.
- **Marca cosas que no son nombres:** palabras con mayúscula al empezar frase
  junto a un nombre («Mañana viene Rosalía»), saludos («Hola Jaime»). Quien
  lo usa debe filtrar (umbral de confianza, palabras protegidas).
- **No está calibrado:** `score` sirve para ordenar y filtrar, no es una
  probabilidad fiable.

## Tests

```
npx vitest run packages/name-detector
```

Cargan el modelo de verdad (un segundo, más o menos) y comprueban el
tokenizador contra los ids del tokenizador oficial, un nombre y una dirección
ficticios, textos más largos que una ventana, llamadas simultáneas y el fallo
sin modelo.

## Avisos de terceros

Parte del código está adaptado de `reforma-digital` (MIT) y el modelo es
CC0. Detalles en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
