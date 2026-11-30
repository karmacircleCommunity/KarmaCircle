# The web development server. Build it from the repository root, which holds the
# pnpm lockfile: see docs/DockerSetup.md.
FROM node:22-alpine

WORKDIR /app

RUN npm install --global pnpm@11.22.0

# Manifests first, so dependencies are reinstalled only when they change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter karmacircle-frontend

COPY apps/web apps/web

EXPOSE 3000

WORKDIR /app/apps/web
CMD ["node_modules/.bin/vite", "--port", "3000"]
