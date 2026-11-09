export { createPseudonymizer } from "./pseudonymizer.js";
export type {
  Pseudonymizer,
  PseudonymizerOptions,
  PseudonymizationSession,
  SessionOptions,
  UnmaskResult,
} from "./pseudonymizer.js";
export type { KnownEntity } from "./known-values.js";
export { PseudonymizationError } from "./errors.js";
export type { FindingKind, KnownEntityKind, PseudonymizationErrorCode } from "./errors.js";
export { findIdentifiers } from "./rules.js";
// Para que una comprobación aparte (la de lo detectado) no cuente lo que hay dentro de un marcador.
export { blankPlaceholders, findPlaceholders } from "./placeholders.js";
export type { Detection, IdentifierKind } from "./rules.js";
