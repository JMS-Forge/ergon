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

/** Test endpoints are honored only for loopback hosts, and the shell passes them only in unpackaged runs. */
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
  // Both test endpoints or none: a mix would send Microsoft tokens to a local listener or vice versa.
  const auth = loopback(env.ERGON_AUTH_BASE);
  const graph = loopback(env.ERGON_GRAPH_BASE);
  return {
    clientId: (env.ERGON_CLIENT_ID ?? DEFAULT_CLIENT_ID).trim(),
    authBase: auth && graph ? auth : AUTH_BASE,
    graphBase: auth && graph ? graph : GRAPH_BASE,
  };
}

/** Entra application IDs are GUIDs. */
export const isClientId = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim());
