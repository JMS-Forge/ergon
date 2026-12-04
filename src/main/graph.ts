// Thin Microsoft Graph client: bearer token, local time zone, retries on throttling and transient
// errors, and a guard so paging links can never send the token to another host.

export class GraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

/** The request never reached Graph (no network, DNS, TLS, timeout). */
export class OfflineError extends Error {}

export interface GraphDeps {
  base: string;
  token: (forceRefresh?: boolean) => Promise<string>;
  timeZone: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const MAX_RETRIES = 4;
const TIMEOUT_MS = 30_000;

export class Graph {
  private readonly fetchFn: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly deps: GraphDeps) {
    this.fetchFn = deps.fetch ?? fetch;
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Resolves a path or an absolute link returned by Graph, refusing anything outside the Graph base. */
  url(pathOrLink: string): string {
    if (/^https?:\/\//i.test(pathOrLink)) {
      const base = new URL(this.deps.base);
      const link = new URL(pathOrLink);
      if (link.origin !== base.origin || !`${link.pathname}/`.startsWith(`${base.pathname.replace(/\/$/, "")}/`)) {
        throw new GraphError(`Refusing link outside Graph: ${link.origin}`, 0, "bad_link");
      }
      return link.toString();
    }
    return `${this.deps.base}${pathOrLink.startsWith("/") ? "" : "/"}${pathOrLink}`;
  }

  get<T>(path: string): Promise<T> {
    return this.request<T>("GET", path);
  }
  post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>("POST", path, body);
  }
  patch<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>("PATCH", path, body);
  }
  delete(path: string): Promise<void> {
    return this.request<void>("DELETE", path);
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const url = this.url(path);
    let refreshed = false;
    for (let attempt = 0; ; attempt++) {
      const token = await this.deps.token(refreshed);
      let res: Response;
      try {
        res = await this.fetchFn(url, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            Prefer: `outlook.timezone="${this.deps.timeZone}"`,
            ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          redirect: "error",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (err) {
        throw new OfflineError((err as Error).message);
      }

      if (res.status === 401 && !refreshed) {
        refreshed = true;
        continue;
      }
      if ((res.status === 429 || res.status === 503 || res.status === 504) && attempt < MAX_RETRIES) {
        await this.sleep(retryDelay(res.headers.get("Retry-After"), attempt));
        continue;
      }
      if (res.status === 204) return undefined as T;
      const text = await res.text();
      const json = text ? safeJson(text) : undefined;
      if (!res.ok) {
        const e = (json as { error?: { code?: string; message?: string } } | undefined)?.error;
        throw new GraphError(e?.message ?? `Graph ${method} failed (${res.status})`, res.status, e?.code ?? String(res.status));
      }
      return json as T;
    }
  }
}

export function retryDelay(retryAfter: string | null, attempt: number): number {
  const secs = retryAfter ? Number(retryAfter) : NaN;
  if (Number.isFinite(secs) && secs >= 0) return Math.min(secs, 120) * 1000;
  return Math.min(2 ** attempt * 1000, 30_000);
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
