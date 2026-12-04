# Registering Ergon with Microsoft

Ergon signs in as a **public client** (a desktop app with no secret) using the OAuth 2.0
authorization code flow with PKCE, in your system browser. Microsoft needs to know the app: that is
the **Application (client) ID**. It is not a secret and ships inside every copy of Ergon.

Official builds use the ID in [`src/shared/config.ts`](../src/shared/config.ts). Forks and
developers can register their own and run with `ERGON_CLIENT_ID=<id>`.

## Steps (about 5 minutes)

You need a Microsoft Entra tenant. A personal Microsoft account cannot own app registrations on its
own; any Azure account or Microsoft 365 tenant works, and the free tier is enough.

1. Open the [Microsoft Entra admin center](https://entra.microsoft.com) → **Applications** →
   **App registrations** → **New registration**.
2. **Name:** `Ergon` (or your fork's name).
3. **Supported account types:** *Accounts in any organizational directory and personal Microsoft
   accounts* (multitenant + personal). This is what lets anyone with a To Do account sign in.
4. **Redirect URI:** platform **Public client/native (mobile & desktop)**, value `http://localhost`.
   Microsoft ignores the port for loopback redirects, which is how Ergon receives the answer on a
   random local port.
5. **Register**, then copy the **Application (client) ID** from the overview page.
6. **API permissions** → *Add a permission* → *Microsoft Graph* → *Delegated*: `Tasks.ReadWrite`,
   `User.Read`, `offline_access`, `openid`, `profile`. Do **not** grant admin consent for other
   tenants; each user consents to their own account the first time.
7. Leave **Allow public client flows** off: it is only for device code and password flows, which
   Ergon does not use. Do not create a client secret.

Then paste it in Ergon: the sign-in screen asks for it when the build has none, and
**Settings → Microsoft client ID** changes it later (it is saved only on your computer). For a
build of your own, set it in `src/shared/config.ts` (`DEFAULT_CLIENT_ID`), or while developing run:

```bash
ERGON_CLIENT_ID=<your-client-id> npm start
```

## Work and school accounts

Some organizations block users from consenting to apps from unverified publishers. People there see
"Need admin approval": an administrator has to approve Ergon for the tenant, or the publisher has to
complete [publisher verification](https://learn.microsoft.com/entra/identity-platform/publisher-verification-overview).
Personal accounts (outlook.com, hotmail.com, live.com) are not affected.

## Without an account: the fake Graph

To try or develop the interface with no Microsoft account at all:

```bash
npm run build
node e2e/serve-fake-graph.mts 8787 &
ERGON_CLIENT_ID=dev ERGON_AUTH_BASE=http://127.0.0.1:8787/oauth2/v2.0 \
  ERGON_GRAPH_BASE=http://127.0.0.1:8787/v1.0 ERGON_USER_DATA=/tmp/ergon-dev npx electron .
```

The endpoint overrides are accepted only for `127.0.0.1`/`localhost`, so they can never send a
token to another host.
