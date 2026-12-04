// Public configuration. The client ID of a public (desktop) app is not a secret: it identifies the
// app to Microsoft and is shipped in every copy. ERGON_CLIENT_ID overrides it for forks and tests.

/** Application (client) ID registered in Microsoft Entra ID. Empty until the app is registered. */
export const DEFAULT_CLIENT_ID = "";

export const SCOPES = ["Tasks.ReadWrite", "User.Read", "offline_access", "openid", "profile"];

export const AUTH_BASE = "https://login.microsoftonline.com/common/oauth2/v2.0";
export const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

export interface RuntimeConfig {
  clientId: string;
  authBase: string;
  graphBase: string;
}

/** Test endpoints are honored only for loopback hosts, so a stray variable cannot send tokens away. */
export function runtimeConfig(env: Record<string, string | undefined>): RuntimeConfig {
  const loopback = (url: string | undefined) => {
    if (!url) return undefined;
    try {
      const u = new URL(url);
      return u.hostname === "127.0.0.1" || u.hostname === "localhost" ? url.replace(/\/$/, "") : undefined;
    } catch {
      return undefined;
    }
  };
  return {
    clientId: (env.ERGON_CLIENT_ID ?? DEFAULT_CLIENT_ID).trim(),
    authBase: loopback(env.ERGON_AUTH_BASE) ?? AUTH_BASE,
    graphBase: loopback(env.ERGON_GRAPH_BASE) ?? GRAPH_BASE,
  };
}
