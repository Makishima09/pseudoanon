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

export const validateAccessCode = (value: string, ctx: { lan: boolean; hasExisting: boolean }): string | null => {
  if (value === "") return ctx.lan && !ctx.hasExisting ? "Para abrir a la red de la oficina hace falta un código de acceso." : null;
  if (value.length < MIN_ACCESS_CODE) return `Al menos ${MIN_ACCESS_CODE} caracteres.`;
  if (value.length > 200) return "Como mucho 200 caracteres.";
  return null;
};
