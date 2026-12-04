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
yarn install
yarn start
yarn lint
```

## Pull requests

- One topic per pull request, with a short "what and why".
- `yarn lint` clean; screenshots for UI changes.
- Update `CHANGELOG.md` for user-visible changes.
- Commit messages in English, imperative mood.
