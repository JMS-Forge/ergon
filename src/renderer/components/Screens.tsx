import { LogOut, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import icon from "../../../static/Icon.png";
import { parseTask } from "../../shared/nlparse";
import type { Settings } from "../../shared/types";
import { quickAdd } from "../actions";
import { useUi } from "../state";

export function Login() {
  const { auth, t } = useUi();
  const busy = auth?.status === "signingIn";
  const notConfigured = auth?.status === "signedOut" && !auth.configured;
  return (
    <main className="login">
      <img src={icon} alt="" width={96} height={96} />
      <h1>Ergon</h1>
      <p className="lead">{t.signInTitle}</p>
      <p>{t.signInBody}</p>
      {notConfigured ? (
        <p className="warn" data-testid="not-configured">{t.notConfigured}</p>
      ) : (
        <button className="primary" disabled={busy} onClick={() => void window.ergon.auth.signIn()} data-testid="sign-in">
          {busy ? t.signingIn : t.signIn}
        </button>
      )}
      {auth?.status === "error" && <p className="warn" data-testid="auth-error">{auth.message}</p>}
    </main>
  );
}

export function SettingsDialog() {
  const { settings, t, auth, set } = useUi();
  const [version, setVersion] = useState("");
  useEffect(() => void window.ergon.app.version().then(setVersion), []);
  const change = (patch: Partial<Settings>) => void window.ergon.settings.set(patch);
  return (
    <div className="modal-backdrop" onClick={() => set({ settingsOpen: false })}>
      <div className="modal" role="dialog" aria-label={t.settings} onClick={(e) => e.stopPropagation()} data-testid="settings">
        <header>
          <h2>{t.settings}</h2>
          <button className="icon-btn" onClick={() => set({ settingsOpen: false })} aria-label={t.close}>
            <X size={18} />
          </button>
        </header>
        <label className="field">
          <span>{t.theme}</span>
          <select value={settings.theme} onChange={(e) => change({ theme: e.target.value as Settings["theme"] })} data-testid="theme">
            <option value="system">{t.themeSystem}</option>
            <option value="light">{t.themeLight}</option>
            <option value="dark">{t.themeDark}</option>
          </select>
        </label>
        <label className="field">
          <span>{t.language}</span>
          <select value={settings.lang} onChange={(e) => change({ lang: e.target.value as Settings["lang"] })} data-testid="lang">
            <option value="pt-BR">Português (Brasil)</option>
            <option value="en">English</option>
          </select>
        </label>
        <label className="field">
          <span>{t.quickShortcut}</span>
          <input defaultValue={settings.quickCaptureShortcut} onBlur={(e) => change({ quickCaptureShortcut: e.target.value.trim() })} />
        </label>
        <label className="field">
          <span>{t.windowShortcut}</span>
          <input defaultValue={settings.showWindowShortcut} onBlur={(e) => change({ showWindowShortcut: e.target.value.trim() })} />
        </label>
        <label className="field check-field">
          <input type="checkbox" checked={settings.launchAtLogin} onChange={(e) => change({ launchAtLogin: e.target.checked })} />
          <span>{t.launchAtLogin}</span>
        </label>
        <label className="field check-field">
          <input type="checkbox" checked={settings.closeToTray} onChange={(e) => change({ closeToTray: e.target.checked })} />
          <span>{t.closeToTray}</span>
        </label>
        {auth?.status === "signedIn" && (
          <div className="account">
            <div>
              <strong>{auth.account.name}</strong>
              <span>{auth.account.username}</span>
              {!auth.keychain && <span className="warn">{t.noKeychain}</span>}
            </div>
            <button
              className="secondary"
              data-testid="sign-out"
              onClick={() => {
                set({ settingsOpen: false, selectedTaskId: null });
                void window.ergon.auth.signOut();
              }}
            >
              <LogOut size={16} /> {t.signOut}
            </button>
          </div>
        )}
        <footer className="about">
          Ergon {version} · MIT ·{" "}
          <a href="#" onClick={(e) => (e.preventDefault(), void window.ergon.app.openExternal("https://github.com/JMS-Forge/ergon"))}>
            github.com/JMS-Forge/ergon
          </a>
        </footer>
      </div>
    </div>
  );
}

/** The small always-on-top window opened by the global shortcut. */
export function QuickCapture() {
  const { t, auth } = useUi();
  const [text, setText] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => window.ergon.on("focus-new-task", () => ref.current?.focus()), []);
  const preview = text.trim() ? parseTask(text, new Date()) : null;

  const submit = async () => {
    const value = text.trim();
    if (!value) return;
    const res = await quickAdd(value, null);
    setText("");
    if (res) {
      setSaved(`${t.savedTo} ${res.list?.displayName ?? ""}`);
      setTimeout(() => {
        setSaved(null);
        void window.ergon.app.hideQuickCapture();
      }, 700);
    }
  };

  if (auth?.status !== "signedIn") return <div className="quick"><p>{t.signIn}</p></div>;
  return (
    <div className="quick">
      <input
        ref={ref}
        autoFocus
        value={text}
        placeholder={t.quickPlaceholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void submit();
          if (e.key === "Escape") void window.ergon.app.hideQuickCapture();
        }}
      />
      <div className="quick-foot">
        {saved ??
          (preview
            ? [preview.title, preview.due, preview.reminder?.slice(11, 16), preview.important ? "★" : "", preview.list ? `#${preview.list}` : ""].filter(Boolean).join(" · ")
            : t.addTaskHint)}
      </div>
    </div>
  );
}
