// Microsoft sign-in: OAuth 2.0 authorization code with PKCE, as a public client, in the system
// browser. The redirect lands on a one-shot HTTP server on loopback (Microsoft ignores the port of
// http://localhost redirects). Tokens never reach the renderer; the refresh token is kept only
// encrypted by the OS keychain (Electron safeStorage), or in memory when no keychain exists.
import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Account } from "../shared/types";
import { SCOPES, type RuntimeConfig } from "../shared/config";

export interface SecretStore {
  /** True when secrets are protected by the OS keychain. */
  readonly protected: boolean;
  load(): Promise<string | null>;
  save(value: string): Promise<void>;
  clear(): Promise<void>;
}

interface Tokens {
  accessToken: string;
  expiresAt: number;
  refreshToken: string;
}

export class AuthError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

const LOGIN_TIMEOUT_MS = 5 * 60_000;

export function base64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = base64url(randomBytes(32));
  const challenge = base64url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

/** Reads display claims from an ID token. Not a trust decision: the token came straight from the token endpoint over TLS. */
export function accountFromIdToken(idToken: string): Account {
  const part = idToken.split(".")[1];
  if (!part) throw new AuthError("Malformed ID token", "bad_id_token");
  const claims = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
  const str = (k: string) => (typeof claims[k] === "string" ? (claims[k] as string) : "");
  return {
    id: str("oid") || str("sub"),
    name: str("name") || str("preferred_username"),
    username: str("preferred_username") || str("email"),
  };
}

export class Auth {
  private tokens: Tokens | null = null;
  private account: Account | null = null;
  private refreshing: Promise<string> | null = null;
  private pendingLogin: { server: Server[]; cancel: () => void } | null = null;

  constructor(
    private readonly cfg: RuntimeConfig,
    private readonly store: SecretStore,
    private readonly openBrowser: (url: string) => Promise<void>,
    private readonly onChange: () => void,
  ) {}

  get configured(): boolean {
    return this.cfg.clientId.length > 0;
  }

  get currentAccount(): Account | null {
    return this.account;
  }

  get keychain(): boolean {
    return this.store.protected;
  }

  /** Restores the session saved by a previous run, if any. */
  async restore(): Promise<Account | null> {
    const raw = await this.store.load().catch(() => null);
    if (!raw) return null;
    try {
      const saved = JSON.parse(raw) as { refreshToken: string; account: Account };
      this.tokens = { accessToken: "", expiresAt: 0, refreshToken: saved.refreshToken };
      this.account = saved.account;
      return this.account;
    } catch {
      await this.store.clear();
      return null;
    }
  }

  async signIn(): Promise<Account> {
    if (!this.configured) throw new AuthError("Ergon has no Microsoft client ID configured", "not_configured");
    this.pendingLogin?.cancel();
    const { verifier, challenge } = pkcePair();
    const state = base64url(randomBytes(16));
    const { code, redirectUri } = await this.waitForCode(state, challenge);
    const body = new URLSearchParams({
      client_id: this.cfg.clientId,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
      scope: SCOPES.join(" "),
    });
    const res = await this.tokenRequest(body);
    if (!res.id_token || !res.refresh_token) throw new AuthError("Incomplete token response", "bad_response");
    const account = accountFromIdToken(res.id_token);
    if (!account.id) throw new AuthError("No account id in the ID token", "bad_id_token");
    // A new sign-in never reuses the previous account's refresh token.
    this.tokens = null;
    this.account = account;
    await this.keep(res);
    this.onChange();
    return account;
  }

  async signOut(): Promise<void> {
    this.pendingLogin?.cancel();
    this.tokens = null;
    this.account = null;
    await this.store.clear();
    this.onChange();
  }

  /** A valid access token, refreshing it when it is about to expire. */
  async accessToken(forceRefresh = false): Promise<string> {
    if (!this.tokens) throw new AuthError("Not signed in", "signed_out");
    if (!forceRefresh && this.tokens.accessToken && Date.now() < this.tokens.expiresAt - 60_000) {
      return this.tokens.accessToken;
    }
    this.refreshing ??= this.refresh().finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  private async refresh(): Promise<string> {
    const refreshToken = this.tokens?.refreshToken;
    if (!refreshToken) throw new AuthError("Not signed in", "signed_out");
    const body = new URLSearchParams({
      client_id: this.cfg.clientId,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      scope: SCOPES.join(" "),
    });
    try {
      const res = await this.tokenRequest(body);
      await this.keep(res);
      return this.tokens!.accessToken;
    } catch (err) {
      // An expired or revoked grant ends the session; network errors keep it for a later retry.
      if (err instanceof AuthError && (err.code === "invalid_grant" || err.code === "interaction_required")) {
        await this.signOut();
      }
      throw err;
    }
  }

  private async keep(res: TokenResponse): Promise<void> {
    const refreshToken = res.refresh_token ?? this.tokens?.refreshToken;
    if (!refreshToken) throw new AuthError("No refresh token in the response", "bad_response");
    this.tokens = {
      accessToken: res.access_token,
      expiresAt: Date.now() + (res.expires_in ?? 3600) * 1000,
      refreshToken,
    };
    if (this.account) await this.store.save(JSON.stringify({ refreshToken, account: this.account }));
  }

  private async tokenRequest(body: URLSearchParams): Promise<TokenResponse> {
    const res = await fetch(`${this.cfg.authBase}/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    const json = (await res.json().catch(() => ({}))) as TokenResponse & { error?: string; error_description?: string };
    if (!res.ok || json.error || typeof json.access_token !== "string") {
      throw new AuthError(cleanDescription(json.error_description) || `Token request failed (${res.status})`, json.error ?? "token_error");
    }
    return json;
  }

  /** Opens the browser and waits for the redirect on loopback. */
  private waitForCode(state: string, challenge: string): Promise<{ code: string; redirectUri: string }> {
    return new Promise((resolve, reject) => {
      const servers: Server[] = [];
      let settled = false;
      const finish = (err: Error | null, code?: string, redirectUri?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        for (const s of servers) s.close();
        this.pendingLogin = null;
        if (err) reject(err);
        else resolve({ code: code!, redirectUri: redirectUri! });
      };
      const timer = setTimeout(() => finish(new AuthError("Sign-in timed out", "timeout")), LOGIN_TIMEOUT_MS);
      this.pendingLogin = { server: servers, cancel: () => finish(new AuthError("Sign-in cancelled", "cancelled")) };

      let redirectUri = "";
      const handler: Parameters<typeof createServer>[1] = (req, res) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        if (req.method !== "GET" || url.pathname !== "/") {
          res.writeHead(404).end();
          return;
        }
        const ok = url.searchParams.get("state") === state;
        const code = url.searchParams.get("code");
        const error = url.searchParams.get("error");
        res.writeHead(ok ? 200 : 400, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
        });
        res.end(callbackPage(ok && !!code));
        if (!ok) return; // a stray request without our state must not end the login
        if (code) finish(null, code, redirectUri);
        else finish(new AuthError(cleanDescription(url.searchParams.get("error_description")) || error || "Sign-in failed", error ?? "login_failed"));
      };

      // "localhost" may resolve to IPv4 or IPv6 in the browser: listen on both with the same port.
      const v4 = createServer(handler);
      servers.push(v4);
      v4.on("error", (e) => finish(e));
      v4.listen(0, "127.0.0.1", () => {
        const port = (v4.address() as AddressInfo).port;
        redirectUri = `http://localhost:${port}/`;
        const v6 = createServer(handler);
        v6.on("error", () => v6.close()); // no IPv6 loopback: fine
        v6.listen(port, "::1");
        servers.push(v6);
        const params = new URLSearchParams({
          client_id: this.cfg.clientId,
          response_type: "code",
          redirect_uri: redirectUri,
          response_mode: "query",
          scope: SCOPES.join(" "),
          state,
          code_challenge: challenge,
          code_challenge_method: "S256",
          prompt: "select_account",
        });
        this.openBrowser(`${this.cfg.authBase}/authorize?${params}`).catch((e: Error) => finish(e));
      });
    });
  }
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
}

/** Entra error descriptions carry trace and correlation IDs after the first line. */
function cleanDescription(text: string | null | undefined): string {
  return (text ?? "").split(/\r?\n/)[0]?.trim() ?? "";
}

function callbackPage(ok: boolean): string {
  const msg = ok
    ? "Pronto. Pode fechar esta aba e voltar ao Ergon. / Done. You can close this tab and return to Ergon."
    : "Não foi possível concluir o login. Volte ao Ergon e tente de novo. / Sign-in failed. Return to Ergon and try again.";
  return `<!doctype html><meta charset="utf-8"><title>Ergon</title><body style="font:16px system-ui;margin:4rem auto;max-width:36rem;color:#1f2a4d"><h1>Ergon</h1><p>${msg}</p></body>`;
}
