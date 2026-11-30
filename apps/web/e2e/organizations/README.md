# Organizations — E2E coverage

Playwright specs for `apps/web/src/features/organizations/`. See [docs/specs/organizations.md](../../../../docs/specs/organizations.md) — the draft→live setup wizard is the feature's centerpiece.

## Files

| File | Covers |
|---|---|
| [organization-setup.spec.ts](./organization-setup.spec.ts) | The full organization lifecycle: sign up, stay hidden as a draft, resume from the dashboard gate at the first unanswered question, complete required fields, switch to the live-profile editor, save optional contact details, appear in the directory, and reopen edits. Ported from the original Cypress `organizationSetup.spec.js` — see [docs/specs/testing.md](../../../../docs/specs/testing.md) for the migration notes and behavior/doc mismatches this port surfaced |
| [organizations-responsive.spec.ts](./organizations-responsive.spec.ts) | `/organizations` and `/organization/:handle` at desktop and mobile widths: no sideways scroll, the navbar aligned with the page, the logged-out mobile menu by keyboard, and the sponsor dialog on a phone |
| [organizations-scroll.spec.ts](./organizations-scroll.spec.ts) | The directory loads its next page on scroll, offers a retry after a failed page, and reports a failed first load instead of looking empty. Pages are served by `../mock-pages.ts` |

## What's not covered, on purpose

- **Directory filtering and search** — no dedicated spec yet.
- **Editing an already-live organization's profile** beyond the one "coming back to edit" step at the end of the existing spec.
- **The organization dashboard** (`OrganizationSetupGate`, `Dashboard.tsx`'s organization-specific rendering) beyond the one gate-resume interaction the setup spec touches.

## Keeping this honest

If you add a spec file to this folder, add it to the table above.
