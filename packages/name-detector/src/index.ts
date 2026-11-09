export { NameDetectorError } from "./detector.js";
export type { DetectedKind, DetectedSpan, NameDetector, NameDetectorErrorCode } from "./detector.js";
export { createRampartEdgeDetector, DEFAULT_MODEL_DIR, readVocabulary, refineSpans, tokenize } from "./rampart-edge.js";
export type { Piece, RampartEdgeOptions, RawSpan } from "./rampart-edge.js";
