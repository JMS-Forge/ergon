import { Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { CopilotAction, CopilotPreview, CopilotStatus, Proposal, ProposedChange } from "../../shared/copilot";
import { useUi } from "../state";

const providerName = (p: string) => ({ anthropic: "Claude", openai: "OpenAI", ollama: "Ollama" })[p] ?? p;

/** Buttons that start a Copilot action. Hidden while the Copilot is off. */
export function CopilotButton({ action, label, testId }: { action: CopilotAction | { kind: "extract"; listId: string }; label: string; testId: string }) {
  const { settings, set } = useUi();
  if (settings.copilotProvider === "off") return null;
  return (
    <button className="copilot-btn" onClick={() => set({ copilot: action })} data-testid={testId}>
      <Sparkles size={14} /> {label}
    </button>
  );
}

export function CopilotDialog() {
  const { copilot, snapshot, settings, t, set } = useUi();
  const [text, setText] = useState("");
  const [action, setAction] = useState<CopilotAction | null>(copilot && !(copilot.kind === "extract" && !("text" in copilot)) ? (copilot as CopilotAction) : null);
  const [preview, setPreview] = useState<CopilotPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [kept, setKept] = useState<boolean[]>([]);
  if (!copilot) return null;
  const close = () => set({ copilot: null });
  const taskTitle = (id: string) => snapshot.tasks.find((x) => x.id === id)?.title ?? id;

  const run = async () => {
    if (!action) return;
    setBusy(true);
    setError("");
    try {
      const p = await window.ergon.copilot.run(action);
      setProposal(p);
      setKept(p.changes.map(() => true));
    } catch (e) {
      setError(cleanError(e));
    } finally {
      setBusy(false);
    }
  };
  const showPreview = async () => {
    if (preview) return setPreview(null);
    if (!action) return;
    try {
      setPreview(await window.ergon.copilot.preview(action));
    } catch (e) {
      setError(cleanError(e));
    }
  };
  const apply = async () => {
    if (!proposal) return;
    const chosen = proposal.changes.filter((_, i) => kept[i]);
    setBusy(true);
    try {
      await window.ergon.copilot.apply(chosen);
      close();
    } catch (e) {
      setError(cleanError(e));
      setBusy(false);
    }
  };

  const titles: Record<CopilotAction["kind"], string> = {
    breakdown: t.cpBreakdown,
    triage: t.cpTriage,
    planDay: t.cpPlanDay,
    extract: t.cpExtract,
    summarize: t.cpSummarize,
  };
  const describe = (c: ProposedChange): string => {
    switch (c.type) {
      case "createTask":
        return [c.title, c.due ? `· ${t.dueDate} ${c.due}` : "", c.important ? "· ★" : "", c.note ? `\n${c.note.length > 300 ? `${c.note.slice(0, 300)}…` : c.note}` : ""]
          .filter(Boolean)
          .join(" ");
      case "addStep":
        return `${t.cpStep}: ${c.text}`;
      case "myDay":
        return `${taskTitle(c.taskId)} — ${c.reason}`;
      case "setDue":
        return `${taskTitle(c.taskId)} · ${t.dueDate}: ${c.due ?? t.cpNone}`;
      case "setImportant":
        return `${taskTitle(c.taskId)} · ${c.important ? t.cpMarkImportant : t.cpUnmarkImportant}`;
    }
  };

  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal copilot" role="dialog" aria-label={titles[copilot.kind]} onClick={(e) => e.stopPropagation()} data-testid="copilot">
        <header>
          <h2>
            <Sparkles size={18} /> {titles[copilot.kind]}
          </h2>
          <button className="icon-btn" onClick={close} aria-label={t.close}>
            <X size={18} />
          </button>
        </header>

        {!action && copilot.kind === "extract" && (
          <>
            <p className="hint">{t.cpExtractHint}</p>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} maxLength={20000} data-testid="copilot-text" autoFocus />
            <div className="copilot-actions">
              <button disabled={!text.trim()} onClick={() => setAction({ kind: "extract", listId: copilot.listId, text: text.trim() })} className="cta" data-testid="copilot-next">
                {t.cpContinue}
              </button>
            </div>
          </>
        )}

        {action && !proposal && (
          <>
            <p className="hint">
              {t.cpWillSend} {providerName(settings.copilotProvider)}. {t.cpNothingSaved}
            </p>
            <button className="link-btn" onClick={() => void showPreview()} data-testid="copilot-preview">
              {preview ? t.cpHidePreview : t.cpShowPreview}
            </button>
            {preview && (
              <pre className="copilot-preview" data-testid="copilot-preview-text">
                {`${preview.endpoint} · ${preview.model}\n\n[system]\n${preview.system}\n\n[user]\n${preview.user}`}
              </pre>
            )}
            <div className="copilot-actions">
              <button onClick={() => void run()} disabled={busy} className="cta" data-testid="copilot-run">
                {busy ? t.cpThinking : `${t.cpSend} ${providerName(settings.copilotProvider)}`}
              </button>
            </div>
          </>
        )}

        {proposal && (
          <>
            {proposal.text && <p className="copilot-text" data-testid="copilot-answer">{proposal.text}</p>}
            {proposal.changes.length > 0 ? (
              <>
                <p className="hint">{t.cpReview}</p>
                <ul className="copilot-changes">
                  {proposal.changes.map((c, i) => (
                    <li key={i}>
                      <label className="check-field">
                        <input type="checkbox" checked={kept[i] ?? false} onChange={(e) => setKept(kept.map((k, j) => (j === i ? e.target.checked : k)))} />
                        <span>{describe(c)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="copilot-actions">
                  <button className="secondary" onClick={close}>
                    {t.cpDiscard}
                  </button>
                  <button onClick={() => void apply()} disabled={busy || !kept.some(Boolean)} className="cta" data-testid="copilot-apply">
                    {t.cpApply} ({kept.filter(Boolean).length})
                  </button>
                </div>
              </>
            ) : (
              <div className="copilot-actions">
                <button className="cta" onClick={close}>{t.close}</button>
              </div>
            )}
            <p className="hint small">
              {providerName(proposal.provider)} · {proposal.model}
            </p>
          </>
        )}
        {error && (
          <p className="warn" data-testid="copilot-error">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

function cleanError(e: unknown): string {
  return String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

export function CopilotSettings() {
  const { settings, t } = useUi();
  const [status, setStatus] = useState<CopilotStatus | null>(null);
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  useEffect(() => void window.ergon.copilot.status().then(setStatus), [settings.copilotProvider]);
  const change = (patch: Parameters<typeof window.ergon.settings.set>[0]) =>
    window.ergon.settings.set(patch).then(
      () => setError(""),
      (e) => setError(cleanError(e)),
    );
  const provider = settings.copilotProvider;
  return (
    <section className="settings-section" data-testid="copilot-settings">
      <h3>Copilot</h3>
      <p className="hint">{t.cpSettingsHint}</p>
      <label className="field">
        <span>{t.cpProvider}</span>
        <select value={provider} onChange={(e) => void change({ copilotProvider: e.target.value, copilotModel: "", copilotBaseUrl: "" })} data-testid="copilot-provider">
          <option value="off">{t.cpOff}</option>
          <option value="anthropic">Claude (Anthropic)</option>
          <option value="openai">{t.cpOpenAi}</option>
          <option value="ollama">Ollama ({t.cpLocal})</option>
        </select>
      </label>
      {provider !== "off" && (
        <>
          <label className="field">
            <span>{t.cpModel}</span>
            <input
              key={`m-${provider}`}
              defaultValue={settings.copilotModel}
              placeholder={{ anthropic: "claude-opus-5-5", openai: "gpt-5", ollama: "llama3.1" }[provider]}
              onBlur={(e) => void change({ copilotModel: e.target.value.trim() })}
              data-testid="copilot-model"
            />
          </label>
          <label className="field">
            <span>{t.cpEndpoint}</span>
            <input
              key={`u-${provider}`}
              defaultValue={settings.copilotBaseUrl}
              placeholder={{ anthropic: "https://api.anthropic.com", openai: "https://api.openai.com/v1", ollama: "http://localhost:11434/v1" }[provider]}
              onBlur={(e) => void change({ copilotBaseUrl: e.target.value.trim() })}
              data-testid="copilot-url"
            />
          </label>
          {provider !== "ollama" && (
            <div className="field client-id-field">
              <span>
                {t.cpKey}
                <small>{status?.hasKey ? (status.keychain ? t.cpKeySaved : t.cpKeyMemory) : t.cpKeyMissing}</small>
              </span>
              <div className="client-id">
                <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={status?.hasKey ? "••••••••" : "sk-…"} autoComplete="off" data-testid="copilot-key" />
                <button
                  className="secondary"
                  disabled={!key.trim()}
                  onClick={() =>
                    void window.ergon.copilot.setKey(key).then((s) => {
                      setStatus(s);
                      setKey("");
                    })
                  }
                  data-testid="copilot-save-key"
                >
                  {t.save}
                </button>
                {status?.hasKey && (
                  <button className="secondary" onClick={() => void window.ergon.copilot.setKey("").then(setStatus)}>
                    {t.cpRemoveKey}
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      )}
      {error && <p className="warn">{error}</p>}
    </section>
  );
}
