import type { ReactNode } from "react";

type Tone = "info" | "success" | "warning" | "error";

/** Un aviso. Los errores se anuncian al momento a los lectores de pantalla. */
export const Notice = ({ tone, title, children }: { tone: Tone; title?: string; children?: ReactNode }) => (
  <div className={`notice notice--${tone}`} role={tone === "error" ? "alert" : "status"}>
    {title !== undefined && <p className="notice__title">{title}</p>}
    {children !== undefined && <div className="notice__body">{children}</div>}
  </div>
);
