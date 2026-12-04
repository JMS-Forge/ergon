# Changelog

All notable changes to Ergon. Versions follow [semver](https://semver.org); while in 0.x, minor
versions may change behavior.

## [Unreleased]

## [0.1.0] - 2026-12-04

First version as Ergon, forked from Kuro 9.1.3 (history kept).

- New name, icon, app ID (`io.github.jms_forge.ergon`) and settings file (`~/.ergon.json`).
- Update check and help links point to `JMS-Forge/ergon`.
- Packages: Linux AppImage and `.deb` (also as a signed APT repository), Windows installer. Snap, Flatpak, pacman, rpm and Nix
  packaging from Kuro were dropped for now.
- Fixed "Invert New Task Position" in the View menu, which referenced an undefined variable.
- Lint (xo, stylelint) passes again.
