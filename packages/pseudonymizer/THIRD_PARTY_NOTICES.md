# Avisos de terceros

Parte del código de este paquete está adaptado de `reforma-digital`
(https://github.com/samuelcorsan/reforma-digital), distribuido con licencia
MIT. Los archivos afectados lo indican en su cabecera:

- `src/validators.ts`: algoritmos de control de DNI, NIE, NIF, CIF, NUSS, CCC
  e IBAN (`packages/agent/src/profile.ts`).
- `src/rules.ts`: ideas de los patrones de correo deletreado, del plan de
  numeración telefónica, de la exclusión de importes y de los límites entre
  cifras (`packages/agent/src/profile.ts`).
- `src/test-generators.ts`: generadores de identificadores ficticios válidos e
  inválidos para los tests (`packages/agent/src/agent.test.ts`).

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
