# KarmaCircle web app

The browser app for KarmaCircle, published as the `karmacircle-frontend` workspace package.
It is a single-page app built with React, TypeScript, Vite and Tailwind CSS, and it talks to the [API](../api) over REST with a cookie session.

## Run it

Follow the [local development guide](../../docs/LocalDevSetup.md), then start the dev server from the repository root:

```bash
pnpm --filter karmacircle-frontend dev
```

It runs at `http://localhost:3000`.
More commands are in the [frontend setup guide](../../docs/FrontendSetup.md).

## Layout

| Folder | Holds |
| --- | --- |
| `src/app` | Entry point, routes and stores |
| `src/features` | One folder per feature, each with a `SPEC.md` |
| `src/components`, `src/hooks`, `src/services`, `src/utils` | Code shared by more than one feature |
| `e2e` | Playwright tests, grouped by feature |

## Read next

- [Feature spec map](../../docs/specs/README.md)
- [Design system](../../docs/specs/design-system/README.md)
- [How the app calls the API](../../docs/specs/api-integration.md)
- [Testing](../../docs/specs/testing.md)
- [Known issues](../../docs/specs/known-issues.md)
