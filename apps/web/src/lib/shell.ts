/* El marco de la aplicación: las pantallas y el bloque de entorno de la barra lateral. */

export type ScreenId = "workspace" | "clients" | "log" | "settings";

export interface ScreenInfo {
  id: ScreenId;
  label: string;
  icon: "workspace" | "users" | "history" | "settings";
  breadcrumb: string[];
  description: string;
}

export const SCREENS: readonly ScreenInfo[] = [
  {
    id: "workspace",
    label: "Área de trabajo",
    icon: "workspace",
    breadcrumb: ["pseudoanon", "Área de trabajo"],
    description: "Revisa qué datos se tapan antes de enviar un documento a la IA.",
  },
  {
    id: "clients",
    label: "Clientes",
    icon: "users",
    breadcrumb: ["pseudoanon", "Clientes"],
    description: "Lo que está en el registro se tapa siempre.",
  },
  {
    id: "log",
    label: "Historial de envíos",
    icon: "history",
    breadcrumb: ["pseudoanon", "Historial de envíos"],
    description: "Qué salió hacia la IA, cuándo y con qué modelo. Solo el texto tapado.",
  },
  {
    id: "settings",
    label: "Ajustes",
    icon: "settings",
    breadcrumb: ["pseudoanon", "Ajustes"],
    description: "Conexión con la IA, red de la oficina y seguridad.",
  },
];

export const screenById = (id: ScreenId): ScreenInfo => SCREENS.find((s) => s.id === id) ?? (SCREENS[0] as ScreenInfo);

export type EnvState = "ok" | "info" | "warn" | "neutral";

export interface EnvItem {
  label: string;
  value: string;
  state: EnvState;
}

/** El bloque de entorno: dónde se procesa, la red, el modelo y si hay clave. */
export const environmentItems = (env: { mode: "local" | "lan"; model: string | null; hasApiKey: boolean | null }): EnvItem[] => [
  { label: "Procesado en este equipo", value: "Activo", state: "ok" },
  env.mode === "lan"
    ? { label: "Red", value: "Red de la oficina (cifrada)", state: "info" }
    : { label: "Red", value: "Solo este equipo", state: "ok" },
  { label: "Modelo", value: env.model ?? "—", state: "neutral" },
  env.hasApiKey === null
    ? { label: "Clave de Anthropic", value: "Comprobando…", state: "neutral" }
    : env.hasApiKey
      ? { label: "Clave de Anthropic", value: "Configurada", state: "ok" }
      : { label: "Clave de Anthropic", value: "Sin configurar", state: "warn" },
];
