/*
 * Iconos de trazo, dibujados aquí (sin librerías ni nada de fuera): 20×20,
 * trazo de 1,6 y color heredado. Siempre decorativos; el texto va al lado.
 */

const PATHS = {
  shield: "M10 2.2 3.8 4.6v4.8c0 4 2.6 7 6.2 8.4 3.6-1.4 6.2-4.4 6.2-8.4V4.6L10 2.2Z M7.3 9.8l1.9 1.9 3.6-3.8",
  workspace: "M3 4.5h14v11H3z M3 8h14 M8 8v7.5",
  users: "M7.5 9.2a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4Z M2.8 16.2c.5-2.7 2.4-4.2 4.7-4.2s4.2 1.5 4.7 4.2 M13 4.1a2.6 2.6 0 0 1 0 5 M14.6 11.9c1.5.5 2.4 1.9 2.7 4.3",
  history: "M10 17a7 7 0 1 0-6.6-9.3 M3 4v3.8h3.8 M10 6.5V10l2.4 1.6",
  settings: "M4 6h7 M15 6h1 M4 14h1 M9 14h7 M13 4.2v3.6 M7 12.2v3.6",
  search: "M8.8 15a6.2 6.2 0 1 0 0-12.4 6.2 6.2 0 0 0 0 12.4Z M13.2 13.2 17 17",
  close: "M5 5l10 10 M15 5 5 15",
  menu: "M3.5 5.5h13 M3.5 10h13 M3.5 14.5h13",
  check: "M4.5 10.5 8 14l7.5-8",
  alert: "M10 3 2.5 16.5h15L10 3Z M10 8.2v3.6 M10 14.2v.1",
  info: "M10 17.2a7.2 7.2 0 1 0 0-14.4 7.2 7.2 0 0 0 0 14.4Z M10 9v4.6 M10 6.4v.1",
  lock: "M5 9h10v8H5z M7 9V6.5a3 3 0 0 1 6 0V9",
  upload: "M10 13V3.5 M6.2 7.2 10 3.5l3.8 3.7 M3.5 13.5v3h13v-3",
  file: "M5 2.8h6.5L15 6.3v10.9H5z M11.3 2.8v3.7H15",
  inbox: "M3 11.5 5.2 4h9.6l2.2 7.5v4.5H3z M3 11.5h4.2l1 2h3.6l1-2H17",
  trash: "M4 5.5h12 M8 5.5V3.8h4v1.7 M5.5 5.5l.8 11h7.4l.8-11",
  copy: "M7 7h9.5v9.5H7z M13 7V3.5H3.5V13H7",
  eye: "M1.8 10S4.8 4.5 10 4.5 18.2 10 18.2 10 15.2 15.5 10 15.5 1.8 10 1.8 10Z M10 12.4a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8Z",
  arrowRight: "M4 10h12 M11.5 5.5 16 10l-4.5 4.5",
  chevronLeft: "M12.5 4.5 7 10l5.5 5.5",
  chevronRight: "M7.5 4.5 13 10l-5.5 5.5",
  plus: "M10 4v12 M4 10h12",
  server: "M3.5 4h13v5h-13z M3.5 11h13v5h-13z M6 6.5h.1 M6 13.5h.1",
  key: "M7.2 12.8a3.6 3.6 0 1 1 2.6-6.1 M9.8 6.7l6.7 6.7-1.8 1.8-1.5-1.5-1.3 1.3-1.5-1.5",
  network: "M10 3v4 M4.5 13.5V11h11v2.5 M10 7v4 M2.5 13.5h4v3.5h-4z M8 13.5h4v3.5H8z M13.5 13.5h4v3.5h-4z",
} as const;

export type IconName = keyof typeof PATHS;

export const Icon = ({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) => (
  <svg
    className={className === undefined ? "icon" : `icon ${className}`}
    width={size}
    height={size}
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.6}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d={PATHS[name]} />
  </svg>
);

/** La marca: un escudo con un candado, en el color de acento. */
export const BrandMark = ({ size = 32 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" className="brand-mark">
    <path d="M16 2.5 4.5 7v8.4c0 6.9 4.6 12.1 11.5 14.6 6.9-2.5 11.5-7.7 11.5-14.6V7L16 2.5Z" fill="var(--accent)" />
    <path d="M11.2 14.2h9.6v7.6h-9.6z" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" />
    <path d="M13 14.2v-2.4a3 3 0 0 1 6 0v2.4" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);
