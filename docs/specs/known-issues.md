# Known Issues & Inconsistencies

A single catalog of the cross-cutting bugs, dead code, and unresolved duplication discovered while writing these specs (August 2026), gathered from static reading of the code — none of this has been verified by running the app.
Each item also appears inline in its relevant feature spec; this file exists so an agent can get the full picture in one read before making changes near any of these areas.
Treat entries here as **things to be aware of**, not necessarily things to fix unless you were asked to — several are large enough in scope that they deserve their own ticket/PR.

## Performance and SEO audit (October 2026)

[performance-seo-audit.md](./performance-seo-audit.md) tracks the full RCA, measurements, source evidence, and acceptance checks.
This audit used the supplied dev-server screenshot, static source inspection, and a successful production build; browser/Lighthouse and deployed-site verification remain pending.
Findings are open unless marked otherwise.

- **PERF-01:** large development icon-family modules. PERF-02, eager non-home routes, was addressed on 2026-11-29 (see [performance-seo-audit.md](./performance-seo-audit.md) for dated measurements).
- **PERF-03/04:** global font stylesheet requests (partly addressed 2026-11-29), plus public rendering gated by session verification for persisted logged-in users.
- **PERF-05/06:** profile hero animation/runtime work and responsive raster delivery before assigning measured user impact.
- **SEO-01/02:** directory and event pages declare no canonical (the wrong homepage one was removed 2026-11-29); both sitemaps list obsolete routes and disagree.
- **SEO-03/04/05:** catch-all status-200 configuration risks soft 404s, public details lack distinct metadata, and utility/token routes lack an explicit noindex policy.

## Design system drift

Every UI-level deviation - a raw hex where a token exists, a raw `text-red-600` where `text-error` exists, a stale pre-rebrand color, a dead Tailwind class, a broken icon reference - is catalogued separately in [design-system/14-drift-register.md](./design-system/14-drift-register.md), with file, line and the exact fix.
That register is the one place those live; do not duplicate them here.
Read it before touching any component, and delete an entry there in the same commit that fixes it.

## Build / config

- **Superseded, 2026-11-02: root task orchestration had not been smoke-tested from a clean checkout.** Root scripts now map to both workspace apps and were exercised from a clean archive checkout using the pinned pnpm and a supported Node version. Build, lint, type-check, and test passed; root `dev` started both apps on isolated ports with a separate local database (MongoDB at the time). The standard frontend port was already occupied by the user's running app during that check, so no default-port startup claim is made from the isolated run. `.claude/launch.json`'s `karmacircle-dev` config intentionally starts only the frontend.
- ~~`QueryClientProvider` wraps the whole app but nothing uses it.~~ Removed 2026-11-29. The `@tanstack/react-query`, `@mui/x-date-pickers` and `dayjs` adapter packages are no longer imported by `App.tsx`; `@tanstack/react-query` and `@mui/x-date-pickers` are still listed in `package.json`.

## Local dev database can accumulate test-generated organizations

`apps/web/e2e/organizations/organization-setup.spec.ts` creates a fresh
`"Riverbank Relief <SUFFIX>"` organization every run (`<SUFFIX>` is that
run's `Date.now()` timestamp, digit-mapped through `"ABCDEFGHIJ"`). This is
meant to run against the isolated e2e server and its own database, but if it's ever run
against a real local dev database instead (`E2E_API_URL` pointed at `apps/api`
directly), those organizations land in the real `organizations` table
and show up in `/organizations` looking like garbled test data. `apps/api/scripts/clean-e2e-orgs.ts`
(September 2026) finds and, with `--force`, removes them by that exact name
pattern — dry-run by default. Not a code bug, but worth knowing about if a
local directory ever looks unexpectedly full of near-identical
"Riverbank Relief" cards.

## Real file upload still doesn't exist

`Organization.logo`/`cover`/`gallery` and each `leadership[].photo` (see
[organizations.md](../../apps/api/docs/specs/organizations.md#leadership-social-links-sponsorship-and-events-september-2026))
are all plain pasted URLs, matching the pattern `website` already used —
this was an explicit, deliberate choice (not an oversight) when the
leadership/social/sponsorship fields were added in September 2026, made
because building a real upload endpoint needs a storage decision (disk vs.
database storage vs. a cloud bucket) that pass didn't make. Event covers have
used Vercel Blob since November 2026; these organization images have not. It's on the backlog
as a real follow-up, not quietly dropped.

## Routing

- **`/donate` has no route**, even though `apps/web/src/features/donate-shop-trending/pages/Donate.tsx` exists (and that file is separately broken — see below).
- **`apps/web/src/features/onboarding-profile/pages/UserProfile.tsx` has no route** despite being a fairly complete page — see [onboarding-profile.md](./onboarding-profile.md).
- **Footer links to `/terms`, `/privacy`, `/cookies`** — none of these routes exist; clicking them hits the 404 page (which, since the August 2026 rebuild, at least looks like the rest of the app - see [error-handling.md](./error-handling.md)).
- **`Button` renders with no padding or radius if a call site forgets `className`.** The shared component carries only colour; shape lives at every call site, and the `btn` class it emits matches no CSS rule anywhere. This silently produced two broken-looking buttons (the old `Error404.tsx`, and the deleted `ComingSoon.tsx`) before it was noticed. Not fixed centrally - moving a default shape into the component would change every existing call site - so treat it as a trap to check for, per [ui-kit.md](./ui-kit.md#button).

## Broken imports / files that would fail to build if touched

- **`apps/web/src/features/donate-shop-trending/pages/Donate.tsx`** imports `../../components/Cards/SingleOrganizationEvent/SingleOrganizationEvent` and `../../components/Loading`, neither of which exists anymore. Since the page also has no route, this currently doesn't break the app (Vite doesn't bundle unreachable-but-still-source-present files until something imports the chain at build time — verify this is actually true for your Vite/Rollup config before relying on it; if the file is ever wired into a route or otherwise imported, the build will fail immediately).

## Duplicated / conflicting implementations

- **Two profile-edit modals** (`ProfileCompletion.tsx`, `ProfileUpdate.tsx`) remain in the tree with overlapping JSX/logic. Neither is mounted now: `ProfileCompletion` was retired when the organization setup wizard took over profile completion, and the organization dashboard now links to the separate `/organization/setup` editor. Individual accounts open `/user/setup` (`ProfileSetup.tsx`) from the navbar — see "Individual profile setup flow" below and [onboarding-profile.md](./onboarding-profile.md).
- **Two auth submit-button implementations** — `AuthButton.tsx` (unused) vs. inline markup in `Auth.tsx` (live). See [authentication.md](./authentication.md).
- **Two validation systems for signup** — the lightweight two-field check inside `useAuth.ts` (live) vs. the much more complete `useValidation.ts` + `useFormLogic.ts` pair (unused by any page). See [authentication.md](./authentication.md).
- **Login state is read in more than one way** (`selectIsLoggedIn`, `state.user.isLoggedIn`, `selectUser(...).isLoggedIn`) and there are **two logout cleanup sequences**, none centralized. See [state-management.md](./state-management.md).
- **`userEndpoints.update` vs `userEndpoints.updateProfile`** — two endpoint constants pointing at different URLs; only `updateProfile` is actually used. See [api-integration.md](./api-integration.md).

## Hardcoded/placeholder data standing in for real API data

The landing page's `DrivesRail.tsx` has the same shape of problem (its drive cards are sample records from `constants/landingContent.ts`), though there it's stated on the page rather than passed off as live.
**Organizations: fixed (August 2026), and demo data now flows through the real models (September 2026).** `/organizations` and `/organization/:handle` fetch live records, and only organizations whose profile is complete are published — see [organizations.md](./organizations.md). What was still hardcoded/placeholder as of August — leadership, social links, sponsorship, an actual logo image, a real events-hosted list — is now real backend data as of September 2026 (same doc, "Leadership, social links, sponsorship and events" section); a rewritten `apps/api/scripts/seed-demo-data.ts` populates the real `organizations` collection (its previous version only ever wrote the `users` login half, so `/organizations` never showed seed data before now).
**Events: fixed (September 2026), directory and detail page both.** `Events.tsx` fetches `GET /events` via `useSWRInfinite` (`eventEndpoints.directory({...})`, 12 per page, with search, the Upcoming/Past split and the type filter applied by the API since November 2026) and maps through `utils/toDisplayEvent.ts`. A real event had no cause taxonomy and no capacity/attendee tracking at the time (`event.model.ts`; capacity is real since PG-5, see below), so those were not invented: the cause filter chips became an Upcoming/Past split (a real, date-based distinction) plus a second `access`/`mode` filter (`TypeFilter`, September 2026; `inviteOnly` became `access` in November 2026), the card drops its "N going / spots left" row entirely rather than fabricate one, and results render as one flat grid (also September 2026 - briefly grouped into same-day sections, removed once the seed data's date spread showed that added structure without adding information). `DetailedEvent.tsx` (`/events/:eventId`) fetches `GET /events?uid={id}` (`eventEndpoints.byUid()`) and maps through `utils/toDisplayEventDetail.ts` - the twelve-event fixture (`constants/eventDirectory.ts`/`eventDetails.ts`) and its cover-photo assets are deleted, not just unused. `event.model.ts` grew the fields the detail page needs (`about`, `agenda`, `bringAlong`, `gettingThere`/`linkDelivery`/`joinRequirements`, `cost`, `fundraiser`, `languages`, `minimumAge`, `contactEmail`) plus two flags, `isGovernmentSponsored` (server/seed-only, mirrors `Organization.verified`) and `inviteOnly` (organizer-settable) - see [events.md](./events.md).
`features/organizations/constants/organizationDirectory.ts` (the twelve-organization sample fixture, `CAUSES`, `findOrganization()`) and its placeholder cover photos are **deleted, September 2026** — nothing had rendered its records since both organization pages went live, so keeping the file around as an unread "reference shape" (an earlier version of this entry, and of `organizations.md`, described it that way) no longer bought anything. Its two genuinely-live exports, `ORGANIZATION_ACCENTS` (also read by `events/utils/toDisplayEvent.ts`/`toDisplayEventDetail.ts`, for a live event's no-cover fallback) and `formatCount()`, moved to the smaller `constants/organizationDisplay.ts`. Until organizations are seeded (`apps/api/scripts/seed-demo-data.ts`), an empty local database means an empty directory — there is no frontend fallback content any more, by design. The profile Follow control now persists authenticated follows.

The organization dashboard now reads live profile, event-registration, payment, follow, and profile-view data from `GET /organizations/dashboard`.
`OrganizationCard` now renders entirely from its `organization` prop (this used to be the entry: one shared banner image and hardcoded follower/event counts on every card).
Superseded 2026-12-02: `Landing.tsx`'s static "Trusted by 300+ users" avatars were removed.
Dashboard analytics currently count raw public profile loads; event impressions, unique reach, and click-through attribution remain untracked.
See the relevant feature specs ([organizations.md](./organizations.md), [events.md](./events.md), [dashboard.md](./dashboard.md), [landing-home.md](./landing-home.md)) for current behavior and gaps.

## Organization support cannot be switched on in the web app

Found 2026-11-30 by reading the code; not reproduced in a browser.
The only control for `sponsorship.enabled` is the setup wizard's last question (step `presence`).
Saving the step before it completes the required fields, so the organization goes live and `OrganizationSetup.tsx` renders `OrganizationProfileEditor` instead, and that editor has no support control.
In the normal flow an organization therefore cannot turn on its "Support" button from the web app, although the API accepts the field on `PATCH /organizations/me`.

## Dashboard registration totals include every status

Found 2026-11-30 by reading the code.
`findHostedSummary` (API) counts every `event_registrations` row, so the dashboard's "Registrations" figure and per-event counts include pending, waitlisted and declined people.

## Personal contact details in unused donation code

`features/donate-shop-trending/services/PaymentGateway.ts` hardcodes a real person's name, email and phone number in its Razorpay `prefill` block.
The file is not imported, but it is in a public repository.

## Events — attendee capacity (built November 2026, PG-5)

Capacity is now optional and real: an organizer sets a maximum when publishing or editing, the API reserves a spot atomically on join (`409 "This event is full."`), and the UI shows going and spots-left **only for an event with a capacity** (`capacityCounts` in `toDisplayEvent.ts`, then the existing `hasCapacity` checks). An event with no capacity says "No limit" and shows no numbers, because `registrationCount` is only trustworthy for a capped event (it is recounted when a capacity is set). Leaving (PG-3), the host attendee list with check-in and CSV (PG-6) and the organizer's join notice exist. Superseded 2026-11-26: this entry listed invitations and approval (PG-4), a waitlist (PG-14) and emails about changes (PG-18) as missing; all three are built. Do not display a headcount for an event with no capacity.

Also built in November 2026: an event has a **timezone** (PG-11): the form reads its date and time pickers in it, and the pages show the event's own clock with the viewer's beside it. Known limits: a timezone is chosen from a long list of every zone the browser knows (superseded: it is now the searchable shared `Dropdown`), the viewer note is shown only on the hero and the join panel (cards and lists show the event's clock alone), registration and check-in times are the viewer's clock, and older events have no timezone, so they still read in each viewer's own zone. The write-up supports a small safe format (PG-12) and Contribute opens the organization's Support dialog (PG-8); an event's own `raised` figure still cannot be set or paid into (PG-26). Also built in November 2026: an event has a **format** of In person, Online or **Hybrid** (PG-10), an optional **kind** and up to eight **tags** (PG-9), and can be a **draft** (PG-15) with publish, unpublish and delete-draft actions. Known limits: (superseded 2026-11-28: the three directory dropdowns became one `FilterMenu` button) the event kind is optional in the API but required by the form to publish, so a published legacy event with no kind must be given one before the edit form will save it. Superseded 2026-11-26: drafts are no longer held to the full create rules (see [events.md](./events.md#draft-rules-and-publishing-rules-2026-11-26)).

## Events - open issues (November 2026)

- **An event hosted by an organization with a draft profile links to a page that says "Not found".** Since November 2026 a draft organization can publish events, but its public page (`/organization/:handle`) is only served once the profile is live, so the organizer panel's link on the event page leads to a 404 until the organizer finishes setup. The product call is that this is the organizer's choice; a one-off email queued at organization sign-up nudges them to finish their details (`renderOrganizationSetupReminder`, sent by the worker in production mode only; no repeat reminders).
- **`formatEventDate`'s JSDoc example does not match its output.** It says "Sat 12 Sep · 9:00 pm", but only the first ", " is replaced, so en-US yields "Sat · Sep 12, 9:00 PM". The format is locale-dependent by design.
- **Events Playwright specs: fixed and run (2026-11-16).** `events-responsive.spec.ts` now creates future events that end after they start and moves the past one with the E2E-only backdate route, and `attendee-journey.spec.ts`, `online-event-publishing.spec.ts` and the new `event-management.spec.ts` (edit and cancel) were run for the first time. All 15 events specs pass on Chromium, Firefox and WebKit (45 of 45). Two specs needed their hosted-list link anchored (`^<name>`) because each row's "Edit <name>" link also contains the event name.
- **Lint warnings (2, 0 errors) as of 2026-11-26:** both in `e2e/organizations/organizations-responsive.spec.ts` (conditional logic in a test).
- **Occasional Playwright failures in full-suite runs (2026-11-26).** Across two full runs, these failed once and passed when repeated on their own: the "You are going" check in `event-access.spec.ts` and `event-attendees.spec.ts` (Firefox), the type-filter test in `events-responsive.spec.ts` (Firefox), and `organization-setup.spec.ts` (WebKit, where `getByText("Guwahati").first()` matched a hidden element). Cause not established.
  On 2026-11-29 the "meeting link appears on joining" check in `event-attendee-states.spec.ts` timed out once on Firefox in a full events run and passed 8 of 8 when repeated.

## Events - open points (2026-11-26)

Found by reading the code; none was reproduced in a browser.

- **The create stepper has no browser history.**
  Browser Back on any step leaves the form (after the unsaved-changes question) instead of returning to the previous step (2026-11-29).
- **Form text uses the 10px `text-caption` token elsewhere in the app.**
  The event form and its preview moved to 12 to 14px on 2026-11-29; other pages were not changed.
- **An organizer cannot set a fundraiser or the government badge.**
  The form has no field and the API accepts neither (`fundraiser`, `isGovernmentSponsored`), so only seed data and test-only routes write them.
  Waiting on a product decision; until then the badge stays server and seed set on purpose.
- ~~Event emails are sent inside the request, with no queue and only a narrow retry.~~ Fixed 2026-11-29: the API queues them in the same transaction as the change and the [worker](./worker.md) sends and retries them.
- **Queued email is not delivered yet (2026-11-30).**
  The deployed worker runs outside production mode, so it marks email jobs done without sending them, and the dev environment has no worker ([worker.md](./worker.md#status)).
  The API limits are detailed in [the API known issues](../../apps/api/docs/specs/known-issues.md#events).
- **One rejected message can lose a whole email batch.**
  Resend refuses a whole batch when it rejects one message in it; the worker then marks the job `dead`, so up to 99 other people miss the notice.
- ~~A join that races a cancel or an unpublish can leave a registration unnotified.~~ Fixed: a join now runs in one transaction that holds the event's row lock.
- **Anyone can claim an invitation by signing up with the invited address.**
  There is no email verification, and an invitation is matched on the lower-cased account email.
  Someone who knows an invited address can sign up with it if it has no account, or with a case variant of it (account emails are unique only case-sensitively), and join as the invited person.
- **A timezone-only edit sends no email.**
  The API compares the start and end instants, the mode, the venue and the meeting link, not `timezone`, although the clock shown on the page changes.
  Choosing a zone with a different offset in the web form also moves the instants, which does send the update email.
- **An event page left open across its start or end does not update by itself.**
  There is no timer: the phase changes on the next re-render, such as the refetch when the window regains focus.
  A join or leave offered in the meantime is refused by the API.
- **Forgot password drops the return-to-event target.**
  The link passes only the email, and neither reset page carries `returnTo`.

## Landing and events visual review - open items (2026-11-26)

Found in a browser review at 320, 375, 768, 1440 and 2560px, signed in as an organization.
Fixed the same day: the tablet toolbar cut-off, the false "not found" on a failed event load, both navbar menus, one-line event titles, faint grey text on the three pages, the phone filter stacking, bare loading and error states, two time styles and the see-through join bar.
Still open:

- **Smaller:** small tap targets (avatar 30px, "All events" 23px, host name on cards 15px, footer links 16px); the event page tab title is generic; the landing open-source card sits closer to the screen edge than other sections at 320px; hero wording differs between phone and desktop.
- **`OrganizationProfile.tsx` shows "not found" for any load failure**, the pattern the event page had (seen in code, not reproduced).
- ~~Other screens still use faint text.~~ Text and placeholders were raised to `text-ink/65` across the app on 2026-11-29 (from the code, not checked in a browser). Icons and disabled controls stay fainter.

## Code splitting and accessibility pass (2026-11-29)

- **Checked in a browser 2026-11-29** at desktop width and the narrowest window (500 px), signed out and as a demo organization. Not checked on a real phone. Lighthouse results are in the README.
- **`text-caption` is 10px** and is still used for real text.
- **Mobile LCP is slow on the events (about 5 s) and event pages (about 6 s)** in local Lighthouse runs; see [performance-seo-audit.md](./performance-seo-audit.md#local-lighthouse-results-2026-11-29).

## Events directory - endless scroll trade-offs (2026-11-27)

- **The footer is only reachable after the last page.** Fine at today's size (two pages); with hundreds of events its links and the newsletter box are effectively out of reach from `/events`.
- **Filters and search reset on return.** Going back from an event restores the loaded cards and the scroll position only for the default filters, because the filters live in component state, not the address.
- ~~Other lists still use a button.~~ My Events' Attending view, the attendee list and `/organizations` now load through `InfiniteScroll` too.

## Validation that doesn't actually block submission

**`ProfileUpdate.validateForm` fixed, October 2026** — it now returns `false` before calling `updateUserProfile` whenever `newErrors` is non-empty, so the length/format checks (description 100–500 chars, numeric pincode) actually block submission, not just the required-field `disabled` gate.
`useProfileCompletion.validateForm` (used by `ProfileCompletion`, which isn't live anywhere — see "Two profile-edit modals" above) still has the original bug: it computes `newErrors`, calls `setErrors(newErrors)`, and then calls `completeProfileApiCall` **unconditionally**, regardless of whether `newErrors` is non-empty.
The `Object.keys(newErrors).length === 0` check there only affects the function's *return value*, not whether the request fires. See [onboarding-profile.md](./onboarding-profile.md).

## Component-scaffolding that was built but never wired up

These exist, work as isolated units, and appear to be intended for future/finished use — prefer extending or wiring these up over writing new ones that duplicate their purpose:
- `ProfileElements.ts` + `getProfileFields.ts` — generic profile-field metadata, unused by the (hardcoded-field) `ProfileCompletion`/`ProfileUpdate` forms.
- `useValidation.ts` + `useFormLogic.ts` — a fuller signup validator/handler pair, unused by the live `Auth` page.
- `AuthButton.tsx` — unused by the live auth page.
- `Modal.tsx` — a generic modal shell, unused; every modal in the app builds its own overlay markup instead.
- `Header.tsx` + `HeaderData.ts` — has ready-made "organizations"/"events" copy, but `Organizations.tsx`/`Events.tsx` both build their own inline header instead of using it.
- `PatchFetcher.ts` — an SWR-style PATCH fetcher, unused (mutations go through direct `KarmaCircleApi.ts` calls + `mutate()` instead).
- `ClickAwayListener.tsx` — unused generic utility.
- `getOrganizations()` (`apps/web/src/features/organizations/services/Organizations.ts`) — still unused, but now for a different reason: `Organizations.tsx` fetches through `usePagedList` + `organizationEndpoints.directory()`, not through the `ApiConnector` layer this helper wraps.

## Smaller one-off issues

- `ApiConnector.ts` has a dead/unreachable status check (`if (response.status === 400) console.error("... status 600 ...")`) — the comment references 600 but the condition checks 400, and axios throws rather than resolving on 4xx by default, so this branch doesn't currently fire in practice.
- `Footer.tsx`'s newsletter "Subscribe" form (August 2026 redesign) has no backend to send to — no such endpoint exists in `KarmaCircleApi.ts` or `apps/api`. Submitting it just shows an acknowledgment toast and clears the field; no email is stored anywhere. See [layout-navigation.md](./layout-navigation.md#footer).
- The shared `Button` component's prop for setting `data-cy` is still named `cypressfield` (see [design-system/08-components-shared.md](./design-system/08-components-shared.md)), a naming leftover from when Cypress was this repo's E2E tool. Playwright (which replaced it — see [testing.md](./testing.md)) still uses the same `data-cy` attribute convention, so nothing is actually broken, but the prop name no longer matches the tooling it's named after. Cosmetic; rename it (and every call site) if you're touching `Button.tsx` for another reason.
- **Superseded (no longer reachable): a live organization now gets `OrganizationProfileEditor`, not the wizard.** The original finding, from the Playwright E2E suite: `back()` on `OrganizationSetup.tsx`'s first question calls `goToIntro()` (`useOrganizationSetup.ts`), which clears the `step`/`q` URL params so the page falls through to its `stage` default — but that default is `data?.isLive ? SETUP_STEPS[0].id : "intro"`, the exact same live-org check `goToIntro()` was trying to route around. For a live organization this makes Back on the first question a silent no-op: the params clear, then immediately re-resolve back to the first question, and the intro screen (`SetupIntro`, `data-cy="setup-start"`) can never actually be reached this way. Fine for a draft (where the ternary does pick `"intro"`), broken for exactly the case a returning live organization hits. `organization-setup.spec.ts`'s "coming back to edit" step now asserts the editor.

## Individual profile setup - flow audit, 26 October 2026

These findings come from tracing current source while updating the Miro and repository flowcharts.
They were not reproduced in a running app during this pass, and no application code or tests were changed.
See [user-flows.md](./user-flows.md#individual-profile-setup-and-editing) for the actual branches, including failures.

- **Fixed: Close saved the full form and displayed "Saved" even on the untouched intro.** Close and Maybe later cancel without saving and return Home.
  The sparse profile page, automatic nudge, and completion-bypass cookie writes were subsequently removed.
- **Fixed: intro promised per-question autosave.** Copy now explains that Save changes persists the form at the end and closing discards unsaved changes.
  Intermediate Continue and Back still do not save.
- **Regression specs updated after sparse-page removal:** desktop/mobile direct entry, retired handle URLs, successful save/reopen, navbar logout, and cancellation Home.
  These updated browser specs were not run during removal, following the standing instruction against UI testing unless requested.

## Newly identified while writing per-feature `SPEC.md` files (August 2026)

Each feature folder now has a `SPEC.md` colocated inside it (e.g. [`apps/web/src/features/dashboard/SPEC.md`](../../apps/web/src/features/dashboard/SPEC.md)) with full implementation-level detail; this section is a short index of the most significant *new* findings from that pass, for readers who only skim this file. Full explanation of each lives in the linked spec.

- **`useProfileCompletion.validateForm` and `ProfileUpdate.validateForm` both throw an uncaught `TypeError`** (`data.status` on `undefined`) if their API call fails with no HTTP response at all (pure network failure) — on top of the already-documented non-blocking-validation bug. See [onboarding-profile/SPEC.md](../../apps/web/src/features/onboarding-profile/SPEC.md#hooksuseprofilecompletionts).
- **`ProfileCompletion`'s two Save buttons take genuinely different code paths** — only the header button closes the modal and refetches on success; the form's own bottom "Submit" button (via the hook's `validateForm`) leaves the modal open with no refetch. Refines the existing "two Save buttons" entry above. See [onboarding-profile/SPEC.md](../../apps/web/src/features/onboarding-profile/SPEC.md#componentsprofilecompletiontsx).
- **`donate-shop-trending/services/PaymentGateway.ts` reads `data.currency`/`data.id` instead of `data.data.currency`/`data.data.id`** off the Axios response — both would be `undefined`, which would very likely break Razorpay's checkout widget (`order_id` is required) even after `Donate.tsx`'s broken imports and login-gate are fixed. See [donate-shop-trending/SPEC.md](../../apps/web/src/features/donate-shop-trending/SPEC.md#servicespaymentgatewayts--displayrazorpaymoney).
- **`Donate.tsx`'s `loadScript` `useEffect` has no dependency array** — it re-injects the Razorpay checkout `<script>` tag into `document.body` on every render, not just on mount. Its login gate previously redirected to `/user/login`, a route that doesn't exist; that now correctly points at `/auth/signin`, and the gate reads Redux rather than an `isLoggedIn` cookie the API no longer sets. See [donate-shop-trending/SPEC.md](../../apps/web/src/features/donate-shop-trending/SPEC.md#pagesdonatetsx--broken-imports-not-routed-would-fail-to-build-if-reached).
- **`AuthButton.tsx`** (already-unused, see above) **also navigates to `/auth/login`, a route that doesn't exist** (should be `/auth/signin`) — latent since the component isn't rendered anywhere today. See [authentication/SPEC.md](../../apps/web/src/features/authentication/SPEC.md#componentsauthbuttontsx--unused).
- **`onboarding-profile/pages/UserProfile.tsx` (already unrouted, see above) mixes hardcoded placeholder text directly with real fetched data** (Lorem Ipsum and a hardcoded "Kolkata, West Bengal, India" address are concatenated onto, not replaced by, the real `about`/city/state/country fields) and **hardcodes `(He/Him)` as the pronoun line for every profile** - this prototype is not usable as a public profile page; routing it would require a product decision and further work. Its owner check now reads Redux identity; see [onboarding-profile/SPEC.md](../../apps/web/src/features/onboarding-profile/SPEC.md#pagesuserprofiletsx--retained-inactive-prototype-not-routed).
- ~~No app-wide React error boundary.~~ Routes are wrapped in `RouteErrorBoundary` since 2026-11-29; see [error-handling.md](./error-handling.md).
- **Superseded, 2026-11-02: Google Places autocomplete note.** The old note described a Google Places integration and `VITE_GOOGLE_MAPS_API_KEY`; that implementation does not exist.
  Current code uses optional Geoapify autocomplete in `apps/web/src/features/onboarding-profile/utils/geoapify.ts`, enabled by `VITE_GEOAPIFY_API_KEY`.
  Without a key, address input remains plain text.
  Source behavior is verified; live provider-key/browser behavior remains unverified.
- **Superseded, 2026-11-02: Geoapify marked unused.** `VITE_GEOAPIFY_API_KEY` is read by the active `/user/setup` address autocomplete, so the previous dead-key finding was incorrect.

- **New, October 2026: individual profile setup flow, `/user/setup` (`ProfileSetup.tsx`).** The Typeform-style, one-question-at-a-time shell organizations use at `/organization/setup` — `SetupLayout`/`SetupAside`/`SetupFieldLabel`/`SetupLocateButton`/`useLocateCity` moved out of `features/organizations/` into shared locations (`@components/setup/`, `@hooks/useLocateCity`) so both flows render from the same components, not a copy. The question-rendering component (`SetupQuestion.tsx`) and the location-fields component were **forked**, not shared — they're typed against each flow's own form shape and the organization version hardcodes organization-only concepts (taxonomy choices/chips, a leadership list editor, a sponsorship toggle) a two-field individual flow has no use for. Individual scope is deliberately narrow: the flow edits only `description` (bio) and `address` (line1/line2/city/state/country/pincode), although `PATCH /user/update` also accepts `name` and `coverImage`, and nothing here is required — an individual account has no publish/draft gate on the backend the way an organization does, so Continue is never blocked. See [onboarding-profile/SPEC.md](../../apps/web/src/features/onboarding-profile/SPEC.md).
- **`ProfileUpdate.tsx`'s `handleResetFields` drops the `name` field** — copy-pasted from `useProfileCompletion.ts`'s version, whose credentials shape never had `name` — closing and reopening the modal after a reset shows a blank Organization Name. See [onboarding-profile/SPEC.md](../../apps/web/src/features/onboarding-profile/SPEC.md#types).
- **`UserProfile.tsx`'s Logout button passes a plain `onClick`**, which the shared `Button` component silently discards (it spreads `...props` and then explicitly overwrites `onClick` with its own `onClickfunction`, undefined here) — this button has never worked. Low-impact since this page isn't routed. See [onboarding-profile/SPEC.md](../../apps/web/src/features/onboarding-profile/SPEC.md#types).
- Correction, not a bug: `checkInternetConnection()` **does** show a toast when offline (a raw `toast.error("Please check your internet connection")`, fired from inside `checkInternetConnection()` itself) — the earlier framing in this file and in `error-handling.md` ("the user just sees nothing") undersold this; there's still no persistent offline *banner*, just a one-shot generic toast per failed check. See [error-handling/SPEC.md](../../apps/web/src/features/error-handling/SPEC.md#app-wide-error-conventions-this-feature-sits-next-to-not-owned-by-it-but-relevant-to-anyone-debugging-an-error-report).
- **NgoWorld/Milan → KarmaCircle rebrand (August 2026), now complete for internal identifiers too.** User-facing text/branding was renamed first (page titles, meta tags, footer/navbar copy, README, swagger title, sitemap, manifest, PWA name, Razorpay checkout display name). The remaining internal code identifiers were renamed in a follow-up pass: `MilanApi.ts` → `KarmaCircleApi.ts`, `milan-frontend`/`milan-api` package names → `karmacircle-frontend`/`karmacircle-api`, Docker container/image names, the local dev Mongo database name (`milan` → `karmacircle`, see [docs/LocalDevSetup.md](../../docs/LocalDevSetup.md)), and asset filenames (`MilanSEO.svg` → `KarmaCircleSEO.svg`, `MilanBanner.png` → `KarmaCircleBanner.png`). The dead, unmounted `MilanInfoBanner`/`Milaninfobanner.tsx` component was deleted outright along with its CSS and `MilanBuild.svg`/`MilanCollaborate.svg`/`MilanConnect.svg`/`MilanNavBrand.svg` assets, which nothing else referenced. Still outstanding: (1) the actual logo/wordmark image assets — new ones are meant to be generated via Canva AI from a prompt Tamal still needs; (2) the footer's LinkedIn (`linkedin.com/company/ngoworld`) and X (`x.com/ngoworlddotorg`) links — left pointing at the old handles since the real KarmaCircle social accounts (if any) aren't confirmed yet.

**Also missed by that pass, fixed September 2026:** the rebrand renamed `manifest.json`'s *text* (`name`/`short_name`) but never its colors — `theme_color`/`background_color` were still the placeholder `#000000`/`#ffffff` a scaffold tool generates, and `index.html`'s `theme-color`/`msapplication-*` meta tags were still `#ff5b31`, an even older pre-rebrand orange not in the current palette at all (`docs/specs/design-system/06-radius-elevation.md`'s card-hover shadow entry documents the same orange being replaced elsewhere). Net effect on a phone: the browser/status-bar chrome around the page rendered as an unrelated, jarring color - black on a standalone/home-screen-installed launch (manifest.json's `theme_color` is what that context actually reads) - instead of matching the app. All four now read `#fffcf7` (`--color-surface`, the actual page ground), and `apple-mobile-web-app-status-bar-style` (which only accepts `default`/`black`/`black-translucent` - a hex code was simply invalid and silently ignored) is `default`, the closest of the three to this light-themed page.
