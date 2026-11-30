# Frontend setup

The web app lives in `apps/web` and uses React, TypeScript, Vite and Tailwind CSS.
Install and environment steps are in the [local development guide](./LocalDevSetup.md), which is the one place they are kept.

## Set up

1. [Check the prerequisites and install dependencies](./LocalDevSetup.md#0-prerequisites).
2. [Create `apps/web/.env`](./LocalDevSetup.md#web-app-appswebenv).
3. For anything beyond static pages, run the local API as well, which needs [PostgreSQL](./LocalDevSetup.md#2-start-postgresql) and the [demo data](./LocalDevSetup.md#4-create-the-tables-and-load-demo-data).

## Commands

Run these from the repository root.

Start the development server at `http://localhost:3000`:

```bash
pnpm --filter karmacircle-frontend dev
```

```bash
pnpm --filter karmacircle-frontend lint
```

```bash
pnpm --filter karmacircle-frontend type-check
```

```bash
pnpm --filter karmacircle-frontend build
```

Serve the production build locally:

```bash
pnpm --filter karmacircle-frontend preview
```

The preview server uses its own port, which the API does not allow by default.
Add the printed address to `CORS_ORIGINS` in `apps/api/.env` if the preview needs the local API.

## Tests

Run the unit tests for pure helpers:

```bash
pnpm --filter karmacircle-frontend test:unit
```

Run the unit tests and then the browser tests:

```bash
pnpm --filter karmacircle-frontend test
```

The browser tests start their own web and API servers and need PostgreSQL running.
Install the browsers first, as described in [Running tests](./LocalDevSetup.md#running-tests).

## Where to read next

- [Frontend spec map](./specs/README.md) for features, routes and folder layout.
- [Design system](./specs/design-system/README.md) before changing any UI.
- [Known issues](./specs/known-issues.md) before touching related code.

Follow the existing feature-first structure, keep types accurate and run the checks before opening a pull request.
`pnpm install` sets up Git hooks that lint and format staged files and check the commit message.
