/* Lo que el área de trabajo calcula para enseñar: contadores, pasos y leyenda. */

export interface Kpis {
  detected: number | null;
  masked: number | null;
  clients: number | null;
  sentToday: number | null;
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export const workspaceKpis = (input: {
  counts: Readonly<Record<string, number>> | null;
  ignoredCount: number;
  clientsCount: number | null;
  log: readonly { status: string; at: string }[] | null;
  now: Date;
}): Kpis => {
  const masked = input.counts === null ? null : Object.values(input.counts).reduce((n, c) => n + c, 0);
  return {
    masked,
    detected: masked === null ? null : masked + input.ignoredCount,
    clients: input.clientsCount,
    // Lo que salió hoy: enviado, con error de la IA o sin resultado apuntado. Lo bloqueado no salió.
    sentToday:
      input.log === null ? null : input.log.filter((e) => e.status !== "blocked" && sameDay(new Date(e.at), input.now)).length,
  };
};

export type StepState = "done" | "current" | "upcoming";

export const steps = (input: { reviewing: boolean; hasResult: boolean }): { label: string; state: StepState }[] => {
  const current = input.hasResult ? 3 : input.reviewing ? 1 : 0;
  return ["Original", "Lo que sale a la IA", "Respuesta"].map((label, i) => ({
    label,
    state: i < current ? "done" : i === current ? "current" : "upcoming",
  }));
};

/** Lo que falta para poder enviar, en el orden en que se hace en la parte 1. */
export const sendHint = (input: { instruction: string; reviewing: boolean; ready: boolean }): string =>
  input.instruction.trim() === ""
    ? "Escribe arriba, en la parte 1, qué quieres que haga la IA."
    : !input.reviewing
      ? "Primero, «Ver lo que sale»."
      : !input.ready
        ? "Actualizando lo que sale…"
        : "Sale exactamente el texto de la parte 2.";

export const legendItems = (): { category: string; label: string }[] => [
  { category: "PERSON", label: "Persona" },
  { category: "ORG", label: "Empresa" },
  { category: "TAX_ID", label: "DNI, NIE, NIF o CIF" },
  { category: "SOCIAL_SECURITY", label: "N.º de la Seguridad Social" },
  { category: "IBAN", label: "IBAN y cuenta bancaria" },
  { category: "EMAIL", label: "Correo" },
  { category: "PHONE", label: "Teléfono" },
  { category: "ADDRESS", label: "Dirección" },
  { category: "OTHER", label: "Otro dato" },
];

/**
 * Las marcas a mano y lo que se dejó a la vista valen para un texto concreto:
 * con otro documento o con el texto editado, empiezan de cero. Si el texto no
 * cambia, se quedan como estaban.
 */
export const marksForText = <M>(
  previous: string,
  next: string,
  marks: { manual: M[]; ignored: string[] },
): { manual: M[]; ignored: string[] } => (previous === next ? marks : { manual: [], ignored: [] });
