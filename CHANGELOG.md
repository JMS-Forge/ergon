# Changelog

All notable changes to Ergon. Versions follow [semver](https://semver.org); while in 0.x, minor
versions may change behavior.

## [Unreleased]

## [0.2.0] - 2026-12-04

Ergon becomes a native Microsoft To Do client.

- Sign in with your Microsoft account in the system browser (OAuth with PKCE); the refresh token is
  kept by the OS keychain.
- Sync with Microsoft Graph delta queries; a local cache opens instantly and works offline, with an
  outbox that sends changes made offline when the network returns.
- New interface: My Day, Important, Planned, All, lists, steps, due dates, reminders, repeat, notes,
  move between lists, search, keyboard shortcuts, light and dark themes, Portuguese and English.
- Quick capture with a global shortcut and natural-language dates ("amanhã 9h", "tomorrow 9am",
  "sexta", "15/12", `!` for important, `#list`).
- Native reminder notifications while Ergon runs, tray icon, start at login.
- Tests: unit tests for the sync engine and the parser, end-to-end tests that drive the real app
  against a fake Microsoft Graph. No real account is used in CI.
- The Microsoft client ID can be typed on the sign-in screen or in Settings (saved only on this
  computer), for people who use their own app registration.
- Removed the to-do.live.com wrapper and its themes.

## [0.1.0] - 2026-12-04

First version as Ergon, forked from Kuro 9.1.3 (history kept).

- New name, icon, app ID (`io.github.jms_forge.ergon`) and settings file (`~/.ergon.json`).
- Update check and help links point to `JMS-Forge/ergon`.
- Packages: Linux AppImage and `.deb` (also as a signed APT repository), Windows installer. Snap, Flatpak, pacman, rpm and Nix
  packaging from Kuro were dropped for now.
- Fixed "Invert New Task Position" in the View menu, which referenced an undefined variable.
- Lint (xo, stylelint) passes again.
