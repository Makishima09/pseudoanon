import type { Detection } from "@pseudoanon/pseudonymizer";
import { normaliseText } from "./detected-names.js";

/*
 * Cómo se encontró cada dato tapado, para enseñarlo en la interfaz. Se queda
 * en este equipo: lo que sale hacia la IA es solo el texto tapado.
 *
 * Orden: primero las reglas con dígito de control y el registro (código),
 * después las etiquetas del documento, las otras reglas (empresa con forma
 * jurídica, código postal) y, al final, la IA local. Si varias cosas
 * encontraron el mismo dato, se dice la más segura.
 */

export type MarkMethod = "rule" | "registry" | "label" | "detector" | "manual";

export interface Origin {
  method: MarkMethod;
  reason: string;
  /** La etiqueta del documento, si fue por etiqueta («Trabajador:»). */
  label?: string;
  /** La confianza del detector (0 a 1), si fue la IA local. */
  confidence?: number;
  /** Si se puede dejar a la vista. Lo que tiene control válido o está en el registro, no. */
  removable: boolean;
}

const IDENTIFIER_REASONS: Readonly<Record<Detection["kind"], string>> = {
  dni: "DNI con letra de control válida",
  nie: "NIE con letra de control válida",
  nif: "NIF con letra de control válida",
  cif: "CIF con control válido",
  nuss: "N.º de la Seguridad Social con control válido",
  iban: "IBAN válido",
  ccc: "Cuenta bancaria (CCC) válida",
  email: "Correo",
  phone: "Teléfono",
};

export const identifierOrigin = (kind: Detection["kind"]): Origin => ({ method: "rule", reason: IDENTIFIER_REASONS[kind], removable: false });

export const REGISTRY_ORIGIN: Origin = { method: "registry", reason: "Está en el registro de clientes", removable: false };

/** Cuanto más arriba, más se fía uno: es lo que se enseña si varios lo encontraron. */
const PRIORITY: Readonly<Record<MarkMethod, number>> = { rule: 5, registry: 4, manual: 3, label: 2, detector: 1 };

/** Los orígenes de los valores de una petición, por su forma normalizada (sin mayúsculas, tildes ni signos). */
export class Origins {
  private readonly byKey = new Map<string, Origin>();

  add(values: readonly string[], origin: Origin): void {
    for (const value of values) {
      const key = normaliseText(value);
      if (key === "") continue;
      const current = this.byKey.get(key);
      if (current === undefined || PRIORITY[origin.method] > PRIORITY[current.method]) this.byKey.set(key, origin);
    }
  }

  /**
   * El origen de un tramo tapado. Si el tramo junta varios valores (se pisaban
   * y van en un solo marcador), el más seguro de los que contiene.
   */
  of(value: string): Origin | undefined {
    const key = normaliseText(value);
    const exact = this.byKey.get(key);
    if (exact !== undefined) return exact;
    let best: Origin | undefined;
    for (const [k, origin] of this.byKey) {
      if (!` ${key} `.includes(` ${k} `)) continue;
      if (best === undefined || PRIORITY[origin.method] > PRIORITY[best.method]) best = origin;
    }
    return best;
  }
}
