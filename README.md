[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT) [![GitHub release (latest by date)](https://img.shields.io/github/v/release/karmacircleCommunity/KarmaCircle)](https://github.com/karmacircleCommunity/KarmaCircle/releases) ![GitHub repo size](https://img.shields.io/github/repo-size/karmacircleCommunity/KarmaCircle)

# What is KarmaCircle ?

KarmaCircle is a hub to **connect** NGOs, Charities, and the world to **collaborate** and **build** a better tomorrow. Sign up as an organization/user and be a cause for change. Don't forget to drop a star ⭐.

<br/>

<div align="center">

<div align="center">
<a href="https://www.karmacircle.org/"><img alt="Frontend" src="https://img.shields.io/badge/Frontend-07C160?style=for-the-badge&logo=vercel&logoColor=white"></a>
<a href="https://api.karmacircle.org/"><img alt="Backend" src="https://img.shields.io/badge/Backend-07C160?style=for-the-badge&logo=vercel&logoColor=white"></a>
<a href="https://github.com/sponsors/tamalCodes"><img alt="Sponsor Tamal" src="https://img.shields.io/badge/sponsor-30363D?style=for-the-badge&logo=GitHub-Sponsors&logoColor=#white"></a>

</div>

<img alt="KarmaCircle Readme Banner" src="./apps/web/src/assets/pictures/readme/KarmaCircleBanner.png" width="700px"/>

</div>

<br>

## This is a monorepo

This repo holds both apps that make up KarmaCircle:

| App | Path | What it is |
|---|---|---|
| Frontend | [`apps/web`](./apps/web) | `karmacircle-frontend` - React 19 + Vite SPA |
| Worker | [`apps/worker`](./apps/worker) | Go service that sends queued email and rolls up profile views |
| Backend | [`apps/api`](./apps/api) | `karmacircle-api` - Express + TypeScript API on PostgreSQL |

The web app and the API deploy to Vercel and the worker to Render; all three share this repo, CI, and contribution workflow.
Each app's `docs/specs/README.md` maps its features and modules, and [AGENTS.md](./AGENTS.md) holds the agentic-workflow notes.

## How it works

```mermaid
flowchart LR
    web["React web app"] --> api["Express API"]
    api --> db[("PostgreSQL")]
    api -.->|wake| worker["Go worker"]
    worker --> db
    worker --> email["Email"]
```

- **No overbooking:** joining locks the event row, so two people cannot take the last place.
- **No lost email:** the email job is saved in the same transaction as the change it reports.
- **A queue without a broker:** the worker claims jobs with `FOR UPDATE SKIP LOCKED` and retries with backoff.
- **Measured indexes:** the upcoming events query went from about 19 ms to under 1 ms on 100,000 events ([numbers](./docs/db-performance.md)).

The decisions and their trade-offs are in [How KarmaCircle works](./docs/Architecture.md).

# Tech Stack 💻

<p>
    <a href="https://react.dev/"><img alt="React" src="https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB"></a>
    <a href="https://vitejs.dev/"><img alt="Vite" src="https://img.shields.io/badge/vite-%23646CFF.svg?style=for-the-badge&logo=vite&logoColor=white"></a>
    <a href="https://nodejs.org/it/docs"><img alt="Node.js" src="https://img.shields.io/badge/node.js-%2343853D.svg?style=for-the-badge&logo=node.js&logoColor=white"></a>
    <a href="https://expressjs.com/"><img alt="Express" src="https://img.shields.io/badge/express.js-%23404d59.svg?style=for-the-badge"></a>
    <a href="https://www.postgresql.org/docs/"><img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-%234169E1.svg?style=for-the-badge&logo=postgresql&logoColor=white"></a>
    <a href="https://www.typescriptlang.org/"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white"></a>
    <a href="https://tailwindcss.com/"><img alt="Tailwind" src="https://img.shields.io/badge/Tailwind-%2338B2AC.svg?style=for-the-badge&logo=tailwind-css&logoColor=white"></a>
    <a href="https://turborepo.com/"><img alt="Turborepo" src="https://img.shields.io/badge/Turborepo-%23EF4444.svg?style=for-the-badge&logo=turborepo&logoColor=white"></a>
    <a href="https://docs.github.com/en/actions"><img alt="GitHub Actions" src="https://img.shields.io/badge/GitHub%20Actions-%232671E5.svg?style=for-the-badge&logo=github-actions&logoColor=white"></a>
</p>

# Contributing to KarmaCircle 🔐

New contributors can start by browsing [open issues](https://github.com/karmacircleCommunity/KarmaCircle/issues?q=is%3Aissue+is%3Aopen), then read [CONTRIBUTING.md](./CONTRIBUTING.md) before taking on work.

KarmaCircle uses conventional commit messages and pull request titles.
The contribution guide explains how to claim issues, set up the project, run checks, and prepare a pull request.

## Web performance

Lighthouse 12.8.2, median of three runs against a local production build with a local API and demo data (2026-11-29).
A deployed site will measure differently.

| Page | Performance (mobile / desktop) | Accessibility | Best practices | SEO | LCP (mobile / desktop) |
| --- | --- | --- | --- | --- | --- |
| Home | 87 / 99 | 100 | 96 | 100 | 3.5 s / 0.9 s |
| Events | 77 / 94 | 100 | 96 | 100 | 5.1 s / 1.6 s |
| Event page | 73 / 92 | 100 | 96 | 100 | 6.1 s / 1.8 s |

Best practices loses points locally because the Vercel analytics scripts answer 404 outside Vercel.

## Using AI on this project

AI coding tools can help explain the codebase, plan changes, write code and documentation, and identify gaps.
Contributors remain responsible for understanding and checking every change.
Read the [AI-assisted development guide](./docs/AI-assisted-development.md) for a project-specific workflow, which guides to read, safety rules, and useful ways to ask for help.

## 1. Setting up the project locally

- [Full local dev setup (frontend, backend, and database)](./docs/LocalDevSetup.md)
- [Database hosting, migrations and backups](./docs/DatabaseHosting.md)
- [Forking + Cloning Guide](./docs/CloneSetup.md)
- [Setting up the Frontend](./docs/FrontendSetup.md)
- [Setting up the Backend](./apps/api/docs/BackendSetup.md)
- [Setting up with docker](./docs/DockerSetup.md)

## 2. Contributing guidelines & more

- [Contributing Guidelines](./CONTRIBUTING.md) to be followed.
- [Proper API documentation](https://api.karmacircle.org/docs) for developers.

# License 👮

KarmaCircle is Licensed under the <a href="./LICENSE">MIT License</a>. Please go through the License at least once before contributing.

# Support 🙏

**Don't forget to drop a star ⭐.** A heartfelt thank you to those who have contributed to this project. We are really grateful for your contribution. You all are amazing. Opensource for the win 🚀
