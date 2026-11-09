import type { IdentifierKind } from "./rules.js";

export type KnownEntityKind = "organization" | "person" | "tax_id" | "email" | "phone" | "address" | "other";

/** Lo que la última pasada puede encontrar: un identificador por regla o un valor conocido. */
export type FindingKind = IdentifierKind | KnownEntityKind;

export type PseudonymizationErrorCode =
  | "identifiers_remaining"
  | "placeholder_collision"
  | "unsupported_value"
  | "invalid_options"
  | "internal_error";

/**
 * El único error que sale del paquete. Quien llama bloquea la petición al
 * recibirlo. El mensaje nunca lleva los valores encontrados: acaba en los
 * registros, y un registro con el DNI dentro es justo la fuga que se evita.
 */
export class PseudonymizationError extends Error {
  readonly code: PseudonymizationErrorCode;
  readonly kinds: readonly FindingKind[];
  readonly count: number;

  constructor(
    code: PseudonymizationErrorCode,
    message: string,
    details: { kinds?: readonly FindingKind[]; count?: number } = {},
  ) {
    super(message);
    this.name = "PseudonymizationError";
    this.code = code;
    this.kinds = details.kinds ?? [];
    this.count = details.count ?? 0;
  }
}

/**
 * Fallo cerrado: cualquier excepción inesperada sale como
 * PseudonymizationError para que quien llama pueda bloquear la petición. No se
 * conserva el error original como causa porque su mensaje podría llevar el
 * texto que se estaba procesando.
 */
export function failClosed<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof PseudonymizationError) throw e;
    throw new PseudonymizationError(
      "internal_error",
      "Pseudonymization failed unexpectedly; the request must not be sent.",
    );
  }
}
