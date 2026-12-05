# Ergon

[![CI](https://github.com/JMS-Forge/ergon/actions/workflows/ci.yml/badge.svg)](https://github.com/JMS-Forge/ergon/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/JMS-Forge/ergon?sort=semver)](https://github.com/JMS-Forge/ergon/releases/latest)
[![License](https://img.shields.io/github/license/JMS-Forge/ergon)](license.md)
![Platform](https://img.shields.io/badge/platform-linux%20%7C%20windows-informational)

*Your tasks, done.*

**Ergon** (Greek *ἔργον*: work, deed, the task proper to something) is an open source desktop client
for **Microsoft To Do** on Linux and Windows. [Leia em português](README.pt-BR.md).

> **Status:** early (v0.x, see the [changelog](CHANGELOG.md)). Since 0.2 Ergon is a native client
> on the Microsoft Graph API; 0.1 was a fork of [Kuro](https://github.com/davidsmorais/kuro) (itself a
> fork of [Ao](https://github.com/klaussinani/ao)) that wrapped the To Do web app.

## Features

| Area | What you get |
|---|---|
| Sign-in | Your Microsoft account (personal, work or school) in the system browser, OAuth with PKCE; the refresh token stays in the OS keychain |
| Sync | Microsoft Graph delta queries: changes from your phone or the web show up within seconds while Ergon is open |
| Offline | Everything is cached locally; changes made offline are queued and sent when the network returns |
| Tasks | Lists, steps, importance, due dates, reminders, repeat, notes, move between lists, search |
| Smart lists | My Day, Important, Planned (grouped by overdue, today, tomorrow, this week, later) and All |
| Quick capture | A global shortcut opens a small box anywhere: `pay the bill tomorrow 9am ! #home` sets the date, the reminder, the star and the list. Portuguese and English |
| Desktop | Tray icon, start at login, native reminder notifications, keyboard shortcuts, light and dark themes, Portuguese and English UI |
| Copilot (opt-in) | Claude, any OpenAI-compatible API or local Ollama: break a task into steps, suggest due date and importance, plan the day, create tasks from pasted text, summarize a list. Off by default; you see the exact text before it is sent, and nothing is saved until you confirm |
| Agents (MCP) | `ergon --mcp` lets Claude Code and other agents read, search, create and complete tasks through Ergon. Writes only to lists you allow; every write goes to a local audit log |

"My Day" is kept on your computer: Microsoft Graph does not expose it to other apps.

## Roadmap

| Phase | What |
|---|---|
| Next | Integrations | Calendar, GitHub/Azure DevOps issues, multiple accounts |

Principles: nothing is sent to an AI provider unless you turn it on; no telemetry; your data goes
only to Microsoft (your To Do account) and to the providers you choose.

## Copilot and agents

**Copilot:** Settings › Copilot. Pick a provider and paste its API key (kept in the OS keychain,
one per provider); the buttons then show up in the task details, in My Day and at the top of each
list. With Claude the default model is `claude-opus-5-5`; Ollama needs no key.

**Claude Code (MCP):**

```bash
claude mcp add ergon -- ergon --mcp
```

Ergon must have signed in once; if it is not running, the bridge starts it in the background.
Tools: `list_lists`, `list_tasks`, `search_tasks`, `get_task`, `create_task`, `update_task`,
`complete_task`, `add_step`. To allow writes, tick the list in Settings › Agents; "Open audit log"
shows what each agent did (without task contents).

## Install

### APT (Debian, Ubuntu and derivatives), with automatic updates

```bash
curl -fsSL https://github.com/JMS-Forge/ergon/releases/latest/download/ergon-archive-keyring.gpg -o ergon.gpg
gpg --show-keys --with-colons ergon.gpg | grep -q '^fpr:::::::::0DC1DCC935ABC46471C261F029CBFDA511C2A221:' \
  && sudo install -m 644 ergon.gpg /usr/share/keyrings/ergon-archive-keyring.gpg && rm ergon.gpg
echo "deb [signed-by=/usr/share/keyrings/ergon-archive-keyring.gpg] https://github.com/JMS-Forge/ergon/releases/latest/download/ ./" \
  | sudo tee /etc/apt/sources.list.d/ergon.list
sudo apt update && sudo apt install ergon
```

New versions arrive with `sudo apt upgrade`. The repository is signed with the key
`0DC1 DCC9 35AB C464 71C2  61F0 29CB FDA5 11C2 A221` (also in [`packaging/ergon-archive-keyring.asc`](packaging/ergon-archive-keyring.asc)).

### AppImage and Windows

Download `Ergon-<version>.AppImage` or `Ergon Setup <version>.exe` from the [latest release](https://github.com/JMS-Forge/ergon/releases/latest).

## Shortcuts

| Keys | Action |
|---|---|
| `Ctrl+Alt+Space` (global) | Quick capture |
| `Ctrl+Alt+E` (global) | Show or hide Ergon |
| `Ctrl+N` / `Ctrl+F` | New task / search |
| `Ctrl+D` / `Ctrl+I` / `Ctrl+T` | Complete / important / My Day on the selected task |
| `↑` `↓` / `Esc` | Move the selection / close the details |
| `Ctrl+R` / `Ctrl+,` | Sync now / settings |

## Development

```bash
npm ci
npm start              # build and run (needs a client ID, see docs/register-app.md)
npm run typecheck
npm test               # unit tests (vitest), including the sync engine against a fake Graph
npm run build && npx playwright test   # e2e: the real app against the fake Graph
npm run dist           # Linux AppImage + deb in dist/
```

Layout: `src/main` (Electron main process: sign-in, Graph client, cache, delta sync, offline
outbox), `src/preload` (the IPC bridge), `src/renderer` (React UI), `src/shared` (types, dates,
quick-capture parser), `e2e/fake-graph.ts` (a stand-in for Microsoft Graph used by every test).
See [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits

Ergon stands on the work of **Klaus Sinani** ([Ao](https://github.com/klaussinani/ao)) and
**David Morais** ([Kuro](https://github.com/davidsmorais/kuro)). Their history is kept in this
repository and their copyright in [license.md](license.md).

## License

[MIT](license.md).

Microsoft To Do is a trademark of Microsoft Corporation. Ergon is an independent project, not
affiliated with or endorsed by Microsoft.
