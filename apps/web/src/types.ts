/* Lo que devuelve la API local (ver `packages/guard` y `apps/server`). */

export type MarkSource = "rule" | "registry" | "detected" | "manual";

export type MarkMethod = "rule" | "registry" | "label" | "detector" | "manual";

export interface Mark {
  start: number;
  end: number;
  value: string;
  category: string;
  placeholder: string;
  source: MarkSource;
  removable: boolean;
  /** Cómo se encontró: solo se enseña aquí, nunca sale hacia la IA. */
  method: MarkMethod;
  reason: string;
  label?: string;
  confidence?: number;
}

export interface Preview {
  /** El texto ya normalizado por el servidor: al que se refieren las marcas. */
  text: string;
  masked: string;
  maskedInstruction: string;
  prompt: string;
  marks: Mark[];
  counts: Record<string, number>;
}

export interface RestoredMark {
  start: number;
  end: number;
  value: string;
  category: string;
}

export interface SendResult {
  model: string;
  prompt: string;
  answer: string;
  restoredMarks: RestoredMark[];
  unresolved: string[];
  stopReason: string | null;
}

export type ManualKind = "person" | "organization" | "address" | "other";

export interface ManualMark {
  value: string;
  kind: ManualKind;
}

export interface Status {
  mode: "local" | "lan";
  needsCode: boolean;
}

export interface PublicSettings {
  model: string;
  networkMode: "local" | "lan";
  hasApiKey: boolean;
  apiKeyHint: string | null;
  /** Si la clave se guarda cifrada con la protección de Windows (aplicación de escritorio). */
  apiKeyProtected?: boolean;
  /** Si hay una clave guardada que no se puede leer en este equipo (datos copiados de otro). */
  apiKeyUnreadable?: boolean;
  hasAccessCode: boolean;
  restartRequired?: boolean;
  /** Huella SHA-256 del certificado, si se sirve por HTTPS (modo red). */
  tlsFingerprint?: string | null;
}

export interface Client {
  id: string;
  name: string;
  taxId: string;
  email: string;
  phone: string;
  aliases: string[];
  kind?: "person" | "organization";
}

export interface LogEntry {
  id: string;
  at: string;
  status: "pending" | "sent" | "error" | "blocked";
  model?: string;
  prompt?: string;
  counts?: Record<string, number>;
  reason?: string;
  httpStatus?: number;
}
