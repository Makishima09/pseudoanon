export { composePrompt, countPlaceholders, createGuard, DEFAULT_MAX_TOKENS, GuardError, MAX_INSTRUCTION_CHARS, MAX_TEXT_CHARS } from "./guard.js";
export type {
  Guard,
  GuardErrorCode,
  GuardOptions,
  ManualKind,
  ManualMark,
  Mark,
  MarkSource,
  MessageParams,
  MessagesClient,
  Outgoing,
  Preview,
  PreviewInput,
  RequestOptions,
  RestoredMark,
  SendInput,
  SendOptions,
  SendResult,
} from "./guard.js";
export { entitiesFromDetections, MIN_DETECTION_SCORE, MIN_SINGLE_WORD_SCORE, protectedWords } from "./detected-names.js";
export { entitiesFromClients } from "./known-entities.js";
export type { ClientRecord } from "./known-entities.js";
export { PLACEHOLDER_INSTRUCTION, SYSTEM_PROMPT } from "./notices.js";
// El detector que usa el servidor; el contrato, para poder cambiarlo.
export { createRampartEdgeDetector } from "@pseudoanon/name-detector";
export type { DetectedSpan, NameDetector } from "@pseudoanon/name-detector";
export type { MarkMethod } from "./provenance.js";
