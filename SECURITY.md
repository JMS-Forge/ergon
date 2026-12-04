# Security

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private vulnerability reporting
(**Security → Report a vulnerability** on the repository page). Include the version, the steps to
reproduce and the impact. You should get an answer within 7 days.

Only the latest release receives security fixes while the project is in 0.x.

## Current model (0.1)

Ergon loads the Microsoft To Do web app (`to-do.live.com`) in an Electron window. Your Microsoft
sign-in happens on Microsoft's own pages and the session is kept by Electron in your user profile.
Ergon itself stores only its settings (`~/.ergon.json`). There is no telemetry.

## Planned (native client)

- OAuth 2.0 authorization code with PKCE as a public client; no client secret in the app.
- Refresh tokens in the OS keychain, never in plain files or logs.
- Least-privilege Graph scopes (`Tasks.ReadWrite`, `offline_access`, `User.Read`).
- AI features off by default; each cloud provider asks for consent; what will be sent is visible
  before it is sent; changes proposed by a model are applied only after you confirm them.
