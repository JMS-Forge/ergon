# Contributing

Thanks for helping. Bug reports, ideas and pull requests are welcome. Everyone taking part follows
the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ground rules

1. **Never commit tokens, account data or screenshots with real tasks.** Use a test account.
2. **No telemetry** and no runtime calls to services other than Microsoft and the AI provider the
   user turned on.
3. **Write it yourself.** Do not copy code, icons or text from proprietary apps (including
   Microsoft's). Open source code is fine when its license is compatible with MIT; keep its header.
4. **AI never writes on its own.** Anything a model proposes is shown and confirmed before it is saved.

## Setup

```bash
npm ci
npm run typecheck && npm test
npm run build && npx playwright test   # e2e against the fake Graph
```

Running against a real account needs a client ID: see [docs/register-app.md](docs/register-app.md).
Tests never use a real account: they run against `e2e/fake-graph.ts`.

## Pull requests

- One topic per pull request, with a short "what and why".
- `npm run typecheck`, `npm test` and the e2e clean; screenshots for UI changes, with a test account.
- Update `CHANGELOG.md` for user-visible changes.
- Commit messages in English, imperative mood.
