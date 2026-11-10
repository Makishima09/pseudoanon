import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiFailure } from "../api.js";
import { marksForText, steps, workspaceKpis } from "../lib/workspace.js";
import type { Client, LogEntry, ManualKind, ManualMark, Mark, Preview, SendResult } from "../types.js";
import { OriginalPanel } from "./OriginalPanel.js";
import { OutgoingPanel } from "./OutgoingPanel.js";
import { ResponsePanel } from "./ResponsePanel.js";
import { DetectionSection, Pipeline } from "./DetectionSection.js";
import { KpiStrip, Legend, Stepper } from "./WorkspaceOverview.js";

/*
 * La pantalla principal, en tres partes: el original con lo detectado y la
 * instrucción, lo que sale a la IA (exactamente) y la respuesta con los datos
 * de vuelta.
 *
 * Lo que se envía es lo que enseña la segunda parte: el envío lleva el texto
 * de la vista previa y el servidor se niega si lo que saldría ya no es eso.
 */

type Props = { hasApiKey: boolean; goToSettings: () => void; onAuthError: (e: unknown) => void };

const messageOf = (e: unknown): string => (e instanceof ApiFailure ? e.message : "Ha fallado algo inesperado. No se ha enviado nada.");

export const Workspace = ({ hasApiKey, goToSettings, onAuthError }: Props) => {
  const [draft, setDraft] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [view, setView] = useState<"edit" | "review">("edit");
  const [manual, setManual] = useState<ManualMark[]>([]);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [instruction, setInstruction] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [morph, setMorph] = useState(0);
  const [result, setResult] = useState<SendResult | null>(null);
  const [sendBusy, setSendBusy] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const latest = useRef(0);
  // Lo que pidió la última vista previa: así los efectos de abajo solo la rehacen si algo cambió.
  const lastMarks = useRef("");
  const lastInstruction = useRef("");

  const input = useMemo(() => ({ text: draft, instruction, manual, ignored }), [draft, instruction, manual, ignored]);
  const inputKey = useMemo(() => JSON.stringify(input), [input]);

  const runPreview = useCallback(
    async (options: { morph?: boolean } = {}) => {
      const id = ++latest.current;
      lastMarks.current = JSON.stringify([input.manual, input.ignored]);
      lastInstruction.current = input.instruction;
      setPreviewBusy(true);
      setPreviewError(null);
      try {
        const next = await api.request<Preview>("POST", "/api/preview", input);
        if (id !== latest.current) return;
        setPreview(next);
        // El servidor cambia los caracteres raros de un PDF (cajas, espacios finos): se enseña su texto, al que se refieren las marcas.
        if (next.text !== input.text) setDraft(next.text);
        setPreviewKey(next.text === input.text ? inputKey : JSON.stringify({ ...input, text: next.text }));
        setView("review");
        if (options.morph === true) setMorph((n) => n + 1);
      } catch (e) {
        if (id !== latest.current) return;
        onAuthError(e);
        setPreview(null);
        setPreviewKey(null);
        setPreviewError(messageOf(e));
      } finally {
        if (id === latest.current) setPreviewBusy(false);
      }
    },
    [input, inputKey, onAuthError],
  );

  // Marcar, desmarcar o cambiar la instrucción rehace la vista previa (la instrucción, con una pausa).
  const marksKey = JSON.stringify([manual, ignored]);
  useEffect(() => {
    if (view !== "review" || marksKey === lastMarks.current) return;
    void runPreview();
  }, [marksKey, view, runPreview]);

  useEffect(() => {
    if (view !== "review" || instruction === lastInstruction.current) return;
    const timer = window.setTimeout(() => void runPreview(), 700);
    return () => window.clearTimeout(timer);
  }, [instruction, view, runPreview]);

  const edit = () => {
    latest.current++;
    setView("edit");
    setPreview(null);
    setPreviewKey(null);
    setPreviewBusy(false);
    setResult(null);
    setSendError(null);
  };

  /** Otro documento o el texto editado: las marcas a mano y lo dejado a la vista empiezan de cero. */
  const changeText = (next: string) => {
    const marks = marksForText(draft, next, { manual, ignored });
    setManual(marks.manual);
    setIgnored(marks.ignored);
    setDraft(next);
  };

  const upload = async (file: File) => {
    setUploadBusy(true);
    setUploadError(null);
    try {
      const { text } = await api.upload<{ kind: string; text: string }>(file);
      edit();
      changeText(text);
      setFileName(file.name);
    } catch (e) {
      onAuthError(e);
      setUploadError(messageOf(e));
    } finally {
      setUploadBusy(false);
    }
  };

  const toggleMark = (mark: Mark) => {
    if (!mark.removable) return;
    if (mark.source === "manual") setManual((list) => list.filter((m) => m.value.toLowerCase() !== mark.value.toLowerCase()));
    else setIgnored((list) => (list.includes(mark.value) ? list : [...list, mark.value]));
  };

  const [registryBusy, setRegistryBusy] = useState(false);
  const [registryMessage, setRegistryMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  /** Lo guarda en el registro de clientes (se tapará siempre) y lo tapa ya en este texto. */
  const saveToRegistry = async (value: string, kind: ManualKind) => {
    setRegistryBusy(true);
    setRegistryMessage(null);
    try {
      const r = await api.request<{ added: number }>("POST", "/api/clients", { name: value, kind: kind === "person" ? "person" : "organization" });
      setRegistryMessage({
        tone: "success",
        text: r.added > 0 ? `«${value}» guardado en el registro: se tapará siempre.` : `«${value}» ya estaba en el registro.`,
      });
      if (manual.some((m) => m.value === value)) void runPreview();
      else addManual(value, kind);
      void refreshCounters();
    } catch (e) {
      onAuthError(e);
      setRegistryMessage({ tone: "error", text: messageOf(e) });
    } finally {
      setRegistryBusy(false);
    }
  };

  const addManual = (value: string, kind: ManualKind) => {
    setIgnored((list) => list.filter((v) => v !== value));
    setManual((list) => (list.some((m) => m.value === value) ? list : [...list, { value, kind }]));
  };

  const fresh = preview !== null && previewKey === inputKey && !previewBusy;

  // Para los contadores: cuántos clientes hay y qué ha salido hoy. Se vuelven a leer tras cada envío o guardado.
  const [clientsCount, setClientsCount] = useState<number | null>(null);
  const [log, setLog] = useState<LogEntry[] | null>(null);
  const refreshCounters = useCallback(async () => {
    try {
      const [clients, history] = await Promise.all([
        api.request<{ clients: Client[] }>("GET", "/api/clients"),
        api.request<{ entries: LogEntry[] }>("GET", "/api/log"),
      ]);
      setClientsCount(clients.clients.length);
      setLog(history.entries);
    } catch (e) {
      onAuthError(e);
    }
  }, [onAuthError]);
  useEffect(() => {
    void refreshCounters();
  }, [refreshCounters]);

  const send = async () => {
    if (preview === null || !fresh) return;
    setSendBusy(true);
    setSendError(null);
    setResult(null);
    try {
      setResult(await api.request<SendResult>("POST", "/api/send", { ...input, expectedPrompt: preview.prompt }));
    } catch (e) {
      onAuthError(e);
      setSendError(messageOf(e));
      // Si lo que saldría ha cambiado, se enseña lo nuevo antes de volver a enviar.
      if (e instanceof ApiFailure && e.code === "preview_mismatch") void runPreview();
    } finally {
      setSendBusy(false);
      void refreshCounters();
    }
  };

  const kpis = workspaceKpis({
    counts: view === "review" && preview !== null ? preview.counts : null,
    ignoredCount: ignored.length,
    clientsCount,
    log,
    now: new Date(),
  });

  return (
    <div className="workspace">
      <KpiStrip kpis={kpis} />
      <div className="workspace__bar">
        <Stepper steps={steps({ reviewing: view === "review", hasResult: result !== null })} />
        <Legend />
        <Pipeline />
      </div>
      <div className="workspace__compare">
        <OriginalPanel
          view={view}
          draft={draft}
          fileName={fileName}
          onDraftChange={(text) => {
            changeText(text);
            setFileName(null);
          }}
          onUpload={(file) => void upload(file)}
          uploadBusy={uploadBusy}
          uploadError={uploadError}
          preview={preview}
          busy={previewBusy}
          error={previewError}
          manual={manual}
          ignored={ignored}
          onSubmit={() => void runPreview({ morph: true })}
          onEdit={edit}
          onToggleMark={toggleMark}
          onAddManual={addManual}
          onSaveToRegistry={(value, kind) => void saveToRegistry(value, kind)}
          registryBusy={registryBusy}
          registryMessage={registryMessage}
          onRemoveManual={(value) => setManual((list) => list.filter((m) => m.value !== value))}
          onRestoreIgnored={(value) => setIgnored((list) => list.filter((v) => v !== value))}
          instruction={instruction}
          onInstructionChange={setInstruction}
        />
        <OutgoingPanel preview={view === "review" ? preview : null} busy={previewBusy} morph={morph} />
      </div>
      {view === "review" && preview !== null && <DetectionSection marks={preview.marks} />}
      <ResponsePanel
        instruction={instruction}
        ready={fresh}
        reviewing={view === "review"}
        hasApiKey={hasApiKey}
        goToSettings={goToSettings}
        busy={sendBusy}
        error={sendError}
        result={result}
        onSend={() => void send()}
      />
    </div>
  );
};
