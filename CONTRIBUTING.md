# Contributing to KarmaCircle

Thanks for helping improve KarmaCircle.
This repository contains three independently deployed parts: `apps/web` (React and Vite), `apps/api` (Express, TypeScript, and PostgreSQL), and `apps/worker` (Go).
These contribution guidelines apply to all of them.
They describe the workflow for community contributors.
Tamal, the project owner, works directly on `main` and does not need a pull request for his own changes.
All other contributors must submit a pull request to `main` and pass its required review and CI checks.

## Find and claim an issue

1. Browse [open issues](https://github.com/karmacircleCommunity/KarmaCircle/issues?q=is%3Aissue+is%3Aopen) and check for an existing issue before opening another.
2. Choose one issue at a time and read its discussion, expected outcome, relevant project area, and labels.
3. Comment that you would like to work on it, or use the issue form's willingness checkbox.
4. Wait for a maintainer to confirm assignment before starting work or opening a pull request.
5. If the issue is unclear or has no expected outcome, ask for clarification in the issue before coding.

For Winter of Code Social (WOCS), contributors should say they are participating when claiming an issue.
Maintainers assign a difficulty level and keep issue status current.
Please do not open duplicate issues or pull requests made only to collect points.

## Set up the project

Follow the [local development guide](./docs/LocalDevSetup.md).
It is the one place setup steps are kept, and it covers the database, the environment files, demo data and the worker.

In short, you need:

- Node.js 22.22.1 or newer; CI uses Node.js 22.
- pnpm 11.22.0, as declared by the root `package.json`.
- PostgreSQL 17, installed locally or [run in a container](./docs/DockerSetup.md).
- Go 1.26, only if you work on the worker.

Install the workspace dependencies from the repository root:

```bash
npm install --global pnpm@11.22.0
```

```bash
pnpm install --frozen-lockfile
```

The workspace explicitly allows install scripts for `esbuild`, which the build needs.
It blocks the optional `@scarf/scarf` install script.

The [frontend](./docs/FrontendSetup.md) and [backend](./apps/api/docs/BackendSetup.md) guides list the commands for each app.
Never commit `.env` files, credentials, or other secrets.

## Project conventions

- Keep changes focused on the assigned issue and explain user-visible behavior in the pull request.
- Follow the existing code patterns and formatting in the app you change.
- Backend changes use TypeScript, ESLint, and Prettier.
- Frontend changes use the existing React and Vite patterns and TypeScript checks where applicable.
- Worker changes are formatted with `gofmt`.
- Use conventional commit and pull request titles in lowercase, formatted as `type(scope): subject`.
- Supported types are `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, and `revert`.
- `pnpm install` sets up Git hooks: before a commit they lint and format the staged web and API code, and they check the commit message.

## AI-assisted contributions

AI tools are allowed.
If you use AI assistance, disclose it in the pull request description and say which parts it helped with.
Review and understand all submitted changes, and remain responsible for their correctness, tests, security, and license compatibility.
Do not provide AI tools with credentials, private user data, or other confidential project information.
See the [AI-assisted development guide](./docs/AI-assisted-development.md) for KarmaCircle-specific workflow and context.

## Checks

Run checks that cover the app you changed before opening a pull request.

```bash
pnpm lint
```

```bash
pnpm type-check
```

```bash
pnpm build
```

```bash
pnpm test
```

`pnpm lint` runs ESLint and `pnpm type-check` checks TypeScript in the web app and the API.
`pnpm test` runs the API Jest suite, the web unit tests and the Playwright browser tests.
It needs a local PostgreSQL server and the Playwright browsers; see [Running tests](./docs/LocalDevSetup.md#running-tests).
The browser tests start their own isolated services.

These commands do not cover the worker.
For worker changes, run these from `apps/worker`:

```bash
go vet ./...
```

```bash
go build ./...
```

The pull request CI workflow runs lint, type checks, app builds, the API tests and the web unit tests.
It currently skips the browser tests because of a condition bug in the workflow, so run them yourself for changes to user-facing behavior.
CI does not build or check the worker.
See the [testing guide](./docs/specs/testing.md) for coverage details.
Do not point tests at your local development database or send real email.
If a check fails, include the failure and reason in your pull request instead of claiming it passed.

## Pull requests

- Open a pull request only after a maintainer has assigned you the issue.
- Link the issue with `Closes #123` when the pull request resolves it.
- Describe what changed, why it changed, and how you checked it.
- Disclose any AI assistance in the pull request description and identify the parts it helped with.
- Include screenshots for visual changes when useful.
- Keep the pull request focused and respond to review comments respectfully.
- Use a lowercase conventional title such as `feat(events): add event filtering`.
- Confirm required checks pass before asking for review.

### WOCS labels

For every WOCS-eligible pull request, maintainers must apply the exact `wocs` label and exactly one difficulty label: `level 1`, `level 2`, or `level 3`.
Apply the labels before merging, since the WOCS tracker uses them for points.
Use the same difficulty level on the issue so contributors can see the scope before claiming it.
The difficulty level is assigned by a project admin or mentor.

## Issues

Issue templates help collect the details maintainers need to plan work.
Each contribution issue should have a descriptive title, a focused task, acceptance criteria, an expected outcome, the relevant app or files when known, and a maintainer-assigned difficulty level.
For larger or user-facing work, include affected user types, supported platforms, constraints, non-goals, and the important UI states.
Split work that cannot be reviewed as one focused change into linked issues before assigning it.
Maintainers should update, reassign, or close issues when availability or scope changes.

## License

By contributing, you agree that your contributions are provided under the repository's [MIT License](./LICENSE).
