# Security

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private vulnerability reporting
(**Security → Report a vulnerability** on the repository page). Include the version, the steps to
reproduce and the impact. You should get an answer within 7 days.

Only the latest release receives security fixes while the project is in 0.x.

## Threat model

Ergon runs on your computer with access to your Microsoft To Do account. It protects against:

- **Token leakage** to logs, files in clear text, the user interface, or hosts other than Microsoft.
- **Other local processes and web pages** abusing the sign-in redirect or the app's internals.
- **Hostile task content** (titles, notes written by other apps or shared lists) being run as code or markup.

It does not protect against an attacker who already controls your user account or your machine.

## Sign-in and tokens

- OAuth 2.0 authorization code with **PKCE (S256)** as a public client: there is no client secret.
  Sign-in happens in your system browser, on Microsoft's pages; Ergon never sees your password.
- The answer comes back to a one-shot HTTP server on loopback (`127.0.0.1` and `::1`, random port).
  It accepts only `GET /` with the exact `state` Ergon generated, ignores anything else, and closes
  after the first valid answer or after 5 minutes.
- Scopes: `Tasks.ReadWrite`, `User.Read`, `offline_access`, `openid`, `profile`. Nothing else.
- The **refresh token** is encrypted with the OS keychain through Electron `safeStorage` (DPAPI on
  Windows; libsecret or KWallet on Linux) in `auth.bin` (0600). When Linux has no keychain
  (`basic_text` backend) it is kept **in memory only** and you sign in again at the next start;
  Ergon never writes it in clear text. The access token lives only in memory.
- Tokens stay in the main process. The interface (renderer) never receives them.
- The token is sent only to the Graph base URL: paging and delta links returned by the API are
  refused if they point anywhere else.
- Test endpoints (`ERGON_AUTH_BASE`, `ERGON_GRAPH_BASE`) are honored only for `127.0.0.1` and
  `localhost`.
- Signing out deletes the saved token and the local cache of that account.

## The app

- The interface runs **sandboxed**, with context isolation, no Node integration and a strict
  Content-Security-Policy (`default-src 'none'`, scripts only from the app, `connect-src 'none'`):
  it cannot reach the network at all; every request goes through the main process.
- Navigation away from the app is blocked; links open in your browser, and only `https` links.
- IPC calls are accepted only from the app's own pages and their arguments are type-checked.
- Task text is rendered as text, never as HTML. Notes that Outlook stored as HTML are converted
  to plain text before they are shown.
- Local files (`settings.json`, the cache `accounts/<id>/store.json`) are written with mode 0600 in
  your user data folder. No telemetry, no crash reporting.

## Planned (Copilot, MCP)

- AI features off by default; each cloud provider asks for consent; what will be sent is visible
  before it is sent; changes proposed by a model are applied only after you confirm them.
- MCP writes disabled until you enable them per list in the app.
