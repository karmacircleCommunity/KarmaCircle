# KarmaCircle API

The REST API for KarmaCircle, published as the `karmacircle-api` workspace package.
It uses Express, TypeScript, Drizzle ORM and PostgreSQL, validates requests with Zod and keeps sessions in an `httpOnly` cookie.

## Run it

Follow the [local development guide](../../docs/LocalDevSetup.md), then start the API from the repository root:

```bash
pnpm --filter karmacircle-api dev
```

It runs at `http://localhost:5050`, with interactive documentation at `/docs`.
More commands are in the [backend setup guide](./docs/BackendSetup.md).

## Layout

| Folder | Holds |
| --- | --- |
| `src/modules` | One folder per domain: routes, controller, service, validation and tables |
| `src/config`, `src/middleware` | Shared configuration, auth, errors and rate limits |
| `migrations` | SQL migrations generated from the Drizzle schema |
| `scripts` | Demo data and performance scripts |
| `tests` | Jest and Supertest suites, plus the server used by browser tests |
| `api` | The Vercel serverless entry point |

## Read next

- [Module spec map](./docs/specs/README.md)
- [Architecture](./docs/specs/architecture.md)
- [API contract](./docs/specs/api-contract.md)
- [Testing](./docs/specs/testing.md)
- [Known issues](./docs/specs/known-issues.md)
