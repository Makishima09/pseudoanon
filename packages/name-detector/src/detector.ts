/*
 * El contrato de un detector de nombres: lo único que conoce quien lo usa.
 * Así se puede cambiar Rampart Edge por otro modelo sin tocar a quien llama.
 */

/** Lo que el detector sabe encontrar: personas y direcciones postales. */
export type DetectedKind = "person" | "address";

/** Un tramo del texto, con posiciones de JavaScript (`text.slice(start, end)`). */
export interface DetectedSpan {
  kind: DetectedKind;
  start: number;
  end: number;
  /** Confianza del modelo entre 0 y 1. Sirve para ordenar y filtrar; no está calibrada. */
  score: number;
}

export interface NameDetector {
  /**
   * Los nombres y direcciones del texto. Si el detector no puede analizarlo
   * (no carga el modelo, falla la inferencia), rechaza con `NameDetectorError`:
   * quien llama debe tratarlo como fallo y no enviar el texto.
   */
  detect(text: string): Promise<DetectedSpan[]>;
}

export type NameDetectorErrorCode = "model_unavailable" | "inference_failed";

/**
 * El único error del paquete. Su mensaje nunca lleva el texto analizado:
 * acaba en los registros, y el texto es justo lo que se protege.
 */
export class NameDetectorError extends Error {
  readonly code: NameDetectorErrorCode;

  constructor(code: NameDetectorErrorCode) {
    super(
      code === "model_unavailable"
        ? "Name detector failed: the model could not be loaded."
        : "Name detector failed: the text could not be analysed.",
    );
    this.name = "NameDetectorError";
    this.code = code;
  }
}
