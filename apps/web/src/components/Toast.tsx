import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon.js";

/*
 * Avisos flotantes: confirman lo hecho («Ajustes guardados») sin mover la
 * página. Se anuncian a los lectores de pantalla y se van solos; los errores
 * se quedan hasta que se cierran.
 */

export type ToastTone = "success" | "error" | "info";
type Toast = { id: number; tone: ToastTone; text: string };

const ToastContext = createContext<(tone: ToastTone, text: string) => void>(() => undefined);

export const useToast = () => useContext(ToastContext);

export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);
  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const show = useCallback(
    (tone: ToastTone, text: string) => {
      const id = ++next.current;
      setToasts((list) => [...list.slice(-2), { id, tone, text }]);
      if (tone !== "error") window.setTimeout(() => dismiss(id), 4000);
    },
    [dismiss],
  );
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts" role="region" aria-label="Avisos" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast--${t.tone}`} role={t.tone === "error" ? "alert" : "status"}>
            <Icon name={t.tone === "error" ? "alert" : t.tone === "success" ? "check" : "info"} size={18} />
            <p>{t.text}</p>
            <button type="button" className="icon-button icon-button--small" onClick={() => dismiss(t.id)} aria-label="Cerrar el aviso">
              <Icon name="close" size={16} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};
