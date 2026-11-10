/*
 * Validación en línea de Ajustes: las mismas reglas que aplica el servidor,
 * dichas antes de guardar. El servidor sigue siendo quien decide.
 */

const PRINTABLE = /^[\x21-\x7e]+$/;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,99}$/;
export const MIN_ACCESS_CODE = 10;

export const validateApiKey = (value: string): string | null => {
  const v = value.trim();
  if (v === "") return null;
  if (v.length > 300) return "La clave es demasiado larga.";
  if (!PRINTABLE.test(v)) return "La clave no puede llevar espacios ni caracteres especiales.";
  return null;
};

export const validateModel = (value: string): string | null => {
  const v = value.trim();
  if (v === "") return "Escribe el identificador del modelo.";
  if (/\s/.test(v)) return "El identificador del modelo no lleva espacios.";
  if (!MODEL_ID.test(v)) return "Solo letras, cifras, puntos y guiones.";
  return null;
};

/** Los modelos que ofrece el desplegable de Ajustes. El primero es el recomendado y el de por defecto del servidor. */
export const MODEL_OPTIONS: readonly { id: string; label: string }[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 (recomendado)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (más rápido y barato)" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (el más barato)" },
];

/** Las opciones del desplegable. Si el modelo guardado no está en la lista, se añade al final para no perderlo. */
export const modelOptions = (current: string): { id: string; label: string }[] =>
  current === "" || MODEL_OPTIONS.some((m) => m.id === current)
    ? [...MODEL_OPTIONS]
    : [...MODEL_OPTIONS, { id: current, label: `${current} (el guardado)` }];

export const validateAccessCode =(value: string, ctx: { lan: boolean; hasExisting: boolean }): string | null => {
  if (value === "") return ctx.lan && !ctx.hasExisting ? "Para abrir a la red de la oficina hace falta un código de acceso." : null;
  if (value.length < MIN_ACCESS_CODE) return `Al menos ${MIN_ACCESS_CODE} caracteres.`;
  if (value.length > 200) return "Como mucho 200 caracteres.";
  return null;
};
