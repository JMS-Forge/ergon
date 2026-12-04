# Ergon

[![CI](https://github.com/JMS-Forge/ergon/actions/workflows/ci.yml/badge.svg)](https://github.com/JMS-Forge/ergon/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/JMS-Forge/ergon?sort=semver)](https://github.com/JMS-Forge/ergon/releases/latest)
[![License](https://img.shields.io/github/license/JMS-Forge/ergon)](license.md)
![Platform](https://img.shields.io/badge/platform-linux%20%7C%20windows-informational)

*Your tasks, done.*

**Ergon** (Greek *ἔργον*: work, deed, the task proper to something) is an open source desktop client
for **Microsoft To Do** on Linux and Windows. [Leia em português](README.pt-BR.md).

> **Status:** early (v0.x, see the [changelog](CHANGELOG.md)). Ergon starts as a fork of
> [Kuro](https://github.com/davidsmorais/kuro), which itself forked [Ao](https://github.com/klaussinani/ao):
> today it wraps the To Do web app in a desktop window with themes, tray and global shortcuts.
> It is being rebuilt as a native client on the Microsoft Graph API (see the roadmap).

## Features today

- Microsoft To Do in its own window, with tray icon and launch at login
- Themes: light, dark, black, sepia, Dracula and auto night mode
- Global shortcuts to show the window, search and create a task
- Linux (`.deb`, AppImage) and Windows (installer)

## Roadmap

| Phase | What |
|---|---|
| 1. Native client | Own interface on the Microsoft Graph To Do API: lists, tasks, steps, due dates, reminders, recurrence, My Day. Sign-in with OAuth (PKCE), tokens in the OS keychain. Offline cache and sync |
| 2. Copilot (opt-in) | Claude, any OpenAI-compatible API or local Ollama: break a task into steps, plan the day, turn notes or e-mails into tasks. Every change is shown before it is saved |
| 3. MCP server | `ergon mcp` lets agents such as Claude Code read and create tasks through Ergon, with writes only where you allow them |
| 4. Integrations | Calendar, GitHub/Azure DevOps issues, quick capture from anywhere |

Principles: nothing is sent to an AI provider unless you turn it on; no telemetry; your data goes
only to Microsoft (your To Do account) and to the providers you choose.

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

## Development

```bash
yarn install
yarn start        # run the app
yarn lint         # xo + stylelint
yarn icons        # build/icons from static/Icon.png
yarn dist         # Linux AppImage + deb in dist/
```

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits

Ergon stands on the work of **Klaus Sinani** ([Ao](https://github.com/klaussinani/ao)) and
**David Morais** ([Kuro](https://github.com/davidsmorais/kuro)). Their history is kept in this
repository and their copyright in [license.md](license.md).

## License

[MIT](license.md).

Microsoft To Do is a trademark of Microsoft Corporation. Ergon is an independent project, not
affiliated with or endorsed by Microsoft.
