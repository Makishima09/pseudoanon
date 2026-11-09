# Avisos de terceros

## reforma-digital (MIT)

Parte del código de este paquete está adaptado de `reforma-digital`
(https://github.com/samuelcorsan/reforma-digital, commit
`51eb85cdcac9d0cd13be698cfe4de3959138a7d4`), distribuido con licencia MIT. Los
archivos afectados lo indican en su cabecera:

- `src/rampart-edge.ts`: el tokenizador WordPiece con posiciones, la carga del
  modelo, las ventanas con solape, la unión de etiquetas en tramos
  (`packages/agent/src/rampart-edge.ts`) y los filtros de tramos
  (`enMayuscula` y `fiable` de `packages/agent/src/detector.ts`).
- `src/tokenizer.fixture.json`: los casos de prueba del tokenizador, con los
  ids del tokenizador oficial (`packages/agent/src/tokenizador.fixture.json`).

Texto de la licencia original:

```
MIT License

Copyright (c) 2026 Reforma Digital contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Rampart Edge (CC0 1.0)

`models/rampart-edge/` es el modelo Rampart Edge de National Design Studio,
copiado sin cambios de https://huggingface.co/nationaldesignstudio/rampart-edge
(revisión `69a99a3f0d3cbdb8db11f2ac97899f654be109bf`). Se publica con licencia
CC0 1.0 (dominio público, sin atribución obligatoria); el texto está en
`models/rampart-edge/LICENSE` y la ficha del modelo en
`models/rampart-edge/README.md`.
