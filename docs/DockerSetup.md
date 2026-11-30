# Docker setup

Docker is optional.
Everything can run directly on your computer, as described in the [local development guide](./LocalDevSetup.md).
Any Docker Compose compatible runtime works, for example [OrbStack](https://orbstack.dev) or [Docker Desktop](https://docs.docker.com/get-docker/).

## PostgreSQL in a container

The root [`docker-compose.local.yml`](../docker-compose.local.yml) starts `postgres:17` for local development.
It starts only the database.
Stop a locally installed PostgreSQL first, because both use port `5432`.

From the repository root:

```bash
docker compose -f docker-compose.local.yml up -d
```

The database is reachable from your computer only, with these local credentials:

| Setting | Value |
| --- | --- |
| Address | `localhost:5432` |
| User and password | `karmacircle` |
| Database | `karmacircle_dev` |

Set this in `apps/api/.env`, and use the same value when you start the worker:

```text
DATABASE_URL="postgresql://karmacircle:karmacircle@localhost:5432/karmacircle_dev"
```

Then continue with [creating the tables](./LocalDevSetup.md#4-create-the-tables-and-load-demo-data).

Stop the container and keep the data:

```bash
docker compose -f docker-compose.local.yml stop
```

Remove the container and erase the data:

```bash
docker compose -f docker-compose.local.yml down -v
```

## Web app in a container

[`apps/web/docker-compose.dev.yaml`](../apps/web/docker-compose.dev.yaml) runs the web development server in a container.
It does not start the API, the database or the worker.

This path is separate from the main setup.
The image installs from the pnpm workspace lockfile, so it is built from the repository root; the Compose file already sets that.
The root [`.dockerignore`](../.dockerignore) lists what the build may read, which keeps `.env` files and `node_modules` out of the image.
CI does not build this image.

1. Copy `apps/web/.env.example` to `apps/web/.env`.
2. Set `VITE_API_URL` to an API address your browser can reach, such as `http://localhost:5050`.
3. Start the container from `apps/web`:

```bash
docker compose -f docker-compose.dev.yaml up --build
```

Open `http://localhost:3000`.
Changes under `apps/web/src` appear in the running container.

Stop it from `apps/web`:

```bash
docker compose -f docker-compose.dev.yaml down
```
