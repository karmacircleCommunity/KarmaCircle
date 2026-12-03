# Organizations

The organizations directory (`/organizations`), the public organization profile it links to (`/organization/:userName`), and the owner-only setup page that decides whether either shows anything (`/organization/setup`).

**All three are live** as of the organization model landing (August 2026).
The backend keeps organizations in their own PostgreSQL table with a draft/live status, and serves only complete profiles publicly — see [apps/api/docs/specs/organizations.md](../../apps/api/docs/specs/organizations.md), which is the source of truth for the shapes below.

## The flow this feature implements

1. Someone signs up with account type "Organization" (`Auth.tsx`). The backend creates the login **and** a draft organization record owned by it.
2. `useAuth` sends a new organization to `/organization/setup` rather than the home page — a draft has nothing to see anywhere else.
3. That page **opens on an intro**, rather than on the form. The intro's job is to get setup started now — the primary button does that, and the copy is about what a published profile does (turning up in the directory and in searches). Setup is not technically mandatory, so a de-emphasised "Maybe later" text link still leaves for the home page with nothing half-filled, and the account can come back at any time (the dashboard carries a reminder while the organization is still in draft) — but the screen no longer frames leaving as an equal option.
4. Saying yes starts a seven-question flow: organization name, description, organization type, causes, team size, location, and whether to accept direct support through KarmaCircle.
Signup pre-fills the name, so setup starts at question 2 and asks only six more answers.
Each step saves on its own, so stopping halfway keeps whatever was answered.
5. Until the required fields are filled, the organization is absent from `/organizations` and its own public profile 404s.
6. The save that completes the required list publishes it. The directory and the profile light up in the same moment, and `/organization/setup` switches to the live-profile editor, which links to the public profile. That save also ends the question flow: no step move follows it, because a move delayed by the exit animation used to pull an owner who had already opened their public profile back to `?step=presence` (fixed 2026-12-04).
   Superseded: this step said the owner was handed straight to the public profile.

**The direct-support question is not reached in the normal flow (found 2026-11-30, from the code).**
Saving the "reach" step completes the required list, so `OrganizationSetup.tsx` renders `OrganizationProfileEditor` before the support question can appear, and that editor has no support control.
See [known-issues.md](./known-issues.md#organization-support-cannot-be-switched-on-in-the-web-app).

The required list lives on the backend (`REQUIRED_FIELDS`) and reaches the page as `missingFields`, so the checklist can never disagree with the rule that actually gates publication.

The setup flow no longer asks for optional funding figures, contact links, profile images, social links, street address/map, or leadership details.
Those fields remain supported by the organization record and API, but are outside this onboarding flow.
The direct-support choice remains because it enables the profile's real KarmaCircle support button.

**Owner editing (27 October 2026):** an owner sees an **Edit organization** link on their public profile and dashboard.
Both open `/organization/setup`; the route checks the authenticated owner's organization record and shows the sectioned editor only for a live organization.
The public profile link appears only when the handle from `GET /organizations/me` matches the public profile handle.
Visitors, signed-out users, and owners of another organization do not see the link.

The live editor covers core profile details, public contact/location, website, and Instagram, Facebook, X, LinkedIn, and YouTube links.
Blank optional fields clear their saved values; required publication fields remain required and changes save through the existing owner-only `PATCH /organizations/me` route.
The page groups related fields, provides section navigation and a live preview, and adapts the section links and preview for narrow screens.
Logo and cover file uploads remain unavailable; current API image fields are URL strings and this UI does not claim to upload them.
See the [organization editing implementation plan](./organization-editing-plan.md) for remaining work and storage decisions.

**Dashboard and community (31 October 2026):** `/dashboard` now reads owner-only organization, event registration, paid support, and follow data from `GET /organizations/dashboard`.
The public profile Follow control creates/removes an authenticated relationship, and the owner dashboard shows follower/following counts and recent followers.
Public profile loads now record raw profile views, shown in the dashboard's 7/30/90 day chart.
This is not unique reach or click analytics; those remain future tracking work.

## The setup flow — `/organization/setup`

See the detailed [organization setup and editing flowchart](./user-flows.md#organization-profile-setup-and-editing), checked against source on 27 October 2026.
It distinguishes required-question validation, per-step persistence, Close, and publication on the save that satisfies the required list.
The legacy `ProfileUpdate` modal updates the User account through `/user/update`; this wizard updates the separate public Organization record through `/organizations/me`.
Draft organizations see the optional setup intro and short publish wizard.
Live organizations see the sectioned profile editor, with a link back to the public profile.

Routed at `/organization/setup` (declared above `/organization/:userName`, though React Router already ranks a static segment above a dynamic one).
Draft setup remains a focused split-shell flow without the main navbar/footer.
Live editing uses the standard app navbar and footer, grouped into Basics, Contact and website, and Social profiles.

This feature's own files, each with one job:

| File | Job |
|---|---|
| `pages/OrganizationSetup.tsx` | Which screen to render, and what each button does |
| `components/OrganizationProfileEditor.tsx` | Live-organization sections, field validation, explicit blank-field clearing, and save feedback |
| `hooks/useOrganizationSetup.ts` | The record, the taxonomy, the form state, the position in the flow, the transitions, and the per-step save |
| `constants/organizationSetup.ts` | The steps **and their questions, as data**, plus `FIELD_SPECS`, `REQUIRED_LABELS` and the domain cap |
| `utils/organizationSetupForm.ts` | Pure form helpers — seeding, per-step payloads, dirty checks, outstanding counts, the resume path |
| `components/setup/SetupQuestion.tsx`, `SetupIntro.tsx`, `SetupLocationFields.tsx`, `SetupLeadershipEditor.tsx` | One question rendered by kind (organization-shaped: `choice`/`chips`/`list`/`toggle` included), and the intro's right-hand panel (welcome + step preview + CTA) |

**October 2026:** the generic parts of the shell — `SetupLayout.tsx`, `SetupAside.tsx` (+ its `setupAsideQuotes.ts`), `SetupFieldLabel.tsx`, `SetupLocateButton.tsx`, and the `useLocateCity` hook — moved out of this feature into shared locations (`apps/web/src/components/setup/`, `apps/web/src/hooks/`), because `features/onboarding-profile`'s own setup flow (`/user/setup`, see [onboarding-profile.md](./onboarding-profile.md#individual-profile-setup-usersetup)) now renders from the same components rather than a second copy. Nothing about their behavior changed, only where they live — every import in this feature was updated to the new paths. `SetupQuestion.tsx`/`SetupIntro.tsx`/`SetupLocationFields.tsx` stayed here and were **not** generalized: they're typed against `OrganizationSetupForm` and hardcode organization-only question kinds the profile flow has no use for, so profile setup forked its own small equivalents instead of this feature growing a parameterization it didn't need.

**Adding a question is an entry in `SETUP_STEPS`** (plus, at most, a `FIELD_SPECS` row for a grouped field). The progress bar's denominator, the URL, the save boundary and the intro's step preview all read that list; none of them hardcode a step or question count.

### It leads with setup, and it is still escapable

The previous version of this page dropped a brand-new organization into a long required form with no way out but the browser's back button.
The correction to that was once "make leaving as easy as staying"; the intro over-rotated on it, mirroring the step list and the save/leave reassurance on both panels so the loudest thing on the screen was permission to leave.
The pass after that over-corrected the other way — the left panel became a second information column (headline, paragraph, three-item checklist, footnote) that mirrored the right in density.
It then went too sparse — a two-line statement alone read as unfinished, and the intro and the question screens had two different left panels, which made the flow feel like two designs.
Now:

- **The intro leads with the payoff, not the exit.** `SetupIntro.tsx` (the right panel) is the whole task: the steps that are coming, the timing line, and the primary "Set up my profile" button. The "Draft — not visible yet" badge above it carries the consequence. It is vertically centred (`align="center"`) in a `max-w-md` column, so the panel reads as considered rather than crammed at the top.
- **The left panel is the same on every screen of the flow** — intro and all seven questions — so the two stages read as one. `SetupAside.tsx` (shared, `@components/setup/`) renders one real, publicly-attributed quote on giving or collective action (`setupAsideQuotes.ts`, same folder): an oversized brand quotation mark set behind the line as a watermark, the line itself (`leading-relaxed`), then a monogram + name + role, generously spaced. A fresh quote is picked on every page load and held in state so it doesn't reshuffle mid-flow. Behind it, wired as `SplitPanelLayout`'s `asideDecor`, a slow brand aura and an orbit motif (a brand dot circling a faint ring) anchored off the panel's bottom-left corner, clear of the copy — both `motion-safe:` decorative loops (see [ui-kit.md](./ui-kit.md#motion)). These are **not testimonials**: no portrait (a monogram stands in), and the framing is "a thought to sit with", because this codebase does not manufacture social proof it doesn't have (see [authentication.md](./authentication.md)).
- **Wayfinding moved to the right, and there is only one of it.** The old left-hand step rail is gone. The right panel's progress bar is the whole story: the step title on the left, "N of 7" on the right. `SetupAside` carries no counter at all — an earlier pass gave it a "Step 1 of 2 · 6 details left" line that sat next to the right panel's "2 of 8" and just made the two disagree (two scales, two phrasings, for one position in one flow).
- **The left panel does not move between screens.** It is always vertically centred (`SplitPanelLayout` centres the aside regardless of `align`), so the quote sits in the same place on the intro and on every question. `align` still switches the *right* panel between `center` (intro, a short centred card) and `start` (questions, a top-aligned form that scrolls) — but that no longer drags the aside up and down with it, which is what made the intro→step-1 hand-off read as the page coming apart.
- **"Maybe later" still exists, quietly.** Setup is not technically mandatory and the flow resumes from the navbar, so the link stays (`data-cy="setup-later"`) — but as a small, centred `text-caption` text link under the CTA, not a second button beside it. The "leaving now is fine, here's how to get back" paragraph is gone. The de-emphasis has a floor, though: `text-ink/65` is the minimum opacity at this 10px `text-caption` size (this is normal-size text for WCAG's 4.5:1 contrast rule, not "large text"'s 3:1 — a lighter `/40`, tried first, measured 2.36:1 against the cream background and failed AA). The button also carries padding offset by an equal negative margin, so its hit area clears the 24×24 AA touch-target minimum without visually taking up more space than the text itself — this is the second time this exact link has been pushed too far past its own de-emphasis, so don't lighten it further without rechecking contrast.
- **Every step has an exit.** A close (×) in the top-right corner saves the step on screen and then leaves for `/`; "Back" walks back through the steps to the intro. This is the genuine mid-flow safety valve; it was never the thing that was over-emphasised. It was a full "Save and finish later" in the same visual weight as the flow's own actions, which put the way *out* at the volume of the way forward - the behaviour is unchanged (it still saves, and still says so in a toast), but the control now only has to mean "leave", and its `title`/`aria-label` still read "Save and finish later" for anyone who hovers or is on a screen reader.
- **There are two ways back in, always visible.** The navbar's account dropdown grows a **"Finish setting up"** entry while the organization is a draft ([layout-navigation.md](./layout-navigation.md)), and `components/OrganizationSetupGate.tsx` stands in front of the page that only means something once the profile is live — `/dashboard`. Instead of a dashboard of empty placeholders, a draft account gets told which step it stopped on and handed a link that resumes there. The event create and attendee pages use the same gate with `requireLive={false}`, which checks only the account type; `/organization/events` now redirects to My Events.
- **"Resume" means resume.** `resumeSetupPath(missingFields)` returns the first question whose required answer is missing, including its question index, so both entry points skip completed questions.
- **Both read the record through one hook.** `hooks/useMyOrganization.ts` fetches `GET /organizations/me` only for a signed-in organization (it is a 403 for anyone else) and SWR dedupes the key, so the navbar and the gate on the same page share one request.

The gate replaced a modal. `onboarding-profile/components/ProfileCompletion.tsx` — the old "We're almost done" org-completion form — was mounted over the dashboard whenever `config.hasCompletedProfile === false`, duplicated this flow against a different endpoint, and had its close handler wired to a prop the dashboard never passed, so it could not be dismissed. `Dashboard.tsx` no longer mounts it; see [known-issues.md](./known-issues.md).

### One question at a time, saved once per step

The flow asks seven questions, one per screen, grouped into three parts. Signup pre-fills the organization name, so setup starts at question 2 of 7 and asks only the six remaining answers.

The About questions save together, then the two Reach questions save together. The direct-support choice saves in the final step.

- **Step one, "about"** — organization name (pre-filled from signup), what you do, kind of organization, and causes. Required: `description`, `tag`, `domains`.
- **Step two, "reach"** — team size and city/state. Required: `teamSize`, `city`.
- **Step three, "support"** (step id `presence`) — whether to accept direct support through KarmaCircle. Optional; the profile can go live with support turned off, and in the normal flow it goes live before this question appears (see above).

Some screens ask for more than one field, and that is deliberate: city/state is one thought, and two consecutive screens for it reads as an interrogation. A question declares its own `fields`, so grouping is a data decision, not a component one.

#### "Where are you based?" suggests, and can answer itself

The one grouped question whose answers come from a known set.
Both fields are still plain text and anything typed is accepted, but the city field offers matches as you type, and picking one fills the state too - the state is a fact about the city, not a second question.
Typing a state first only reorders the city matches, which is how "Rajpur" resolves to the right one of the six places called that.
Beside the headline - in the right half of that row, which was otherwise empty - sits a single "Use my location", which asks the browser for a fix and turns it into the same two values.
It is an outline pill borrowing the shape the flow already uses for its tag and cause options, so it reads as a control rather than as leftover text, and stays outline-only so it never competes with Continue.
It has moved twice. The first version was a bare label with a hairline icon floating in the empty space under the City field, which looked like a rendering accident; the second was this pill, still stacked under the two fields, which put an optional aid *below* the answer it helps with and directly in the path between the fields and Continue.
Above the fields it is offered before the typing starts rather than after it.

**The shortcut disappears once there is a city.** It is answering a question nobody is asking any more, and leaving it there is what made the screen feel stacked. It comes back if the field is emptied, and it stays through a press that is still running or that just failed - the two moments where the next thing wanted is this button again.
What the press has to say still lands under the fields, in caption grey: a full sentence needs room the headline row doesn't have, and the note is about the two values that just changed.
[`useLocateCity`](../../apps/web/src/hooks/useLocateCity.ts) is what lets those two halves sit on opposite sides of the fields - the page owns the state, [`SetupLocateButton`](../../apps/web/src/components/setup/SetupLocateButton.tsx) renders the trigger in the headline row and [`SetupLocationFields`](../../apps/web/src/features/organizations/components/setup/SetupLocationFields.tsx) renders the result. Both the hook and the button are shared with `features/onboarding-profile`'s own location question, as of October 2026 — see above.
The label dropped "current" along the way: sharing a row with a 32px headline makes every word cost a wrap, and there was no other location on offer.

**Locating is tried three times, in two different ways, and every way it can fail says something different.**
A desktop browser freshly granted permission often answers the first cheap request with "position unavailable" while its provider is still cold and succeeds on a second, more patient one, so a failure that is not a permission refusal is retried once with `enableHighAccuracy` and a longer timeout.
A refusal is never retried - asking again for what was just declined is how a site gets its prompts blocked outright.

**When the device still won't answer, the connection is asked instead.**
`unavailable` is not always a state the user can get out of.
Some browsers hold a granted permission and return "position unavailable" indefinitely - the operating system's Location Services are off for that browser, or the browser ships without the network-location backend Chrome has - and no amount of pressing Allow or walking the System Settings path changes it.
That was the state this shipped in on Brave for macOS with Location Services already switched on for it, and it made the button a permanent dead end for anyone whose browser is in it.
So `unsupported`, `insecure`, `unavailable` and `timeout` now fall back to a keyless IP lookup (`ipwho.is`, then `get.geojs.io` if the first is rate-limited or down), whose coordinates go through the same local nearest-city match.
Typically about 150ms, and the result is labelled as what it is - *"Your device wouldn't say, so this is from your connection: Kolkata, West Bengal. Change it if that's not right."* - because an IP guess is the right town on a home line and the wrong country behind a VPN, and it should be offered as a guess so it gets corrected.
`LocateSource` (`"device"` / `"network"`) is what carries that distinction up to the screen.
`denied` deliberately does **not** fall back: answering an explicit refusal by finding another way is worse than failing.
Neither does `no-match` - a device fix is authoritative about being nowhere near anything listed.
If both providers fail too, the device's own failure is what gets reported, since it is the more actionable of the two.

The six outcomes (`LocateFailure`) exist because the remedies are in six different places, and the important pair is `denied` versus `unavailable`: they feel identical from the outside and are fixed in two different settings screens.
`denied` is this site's browser permission; `unavailable` is now the much narrower case of the browser being allowed to ask, coming back empty, *and* the connection not being placeable either.
The copy for that case names the actual path through System Settings, because someone who has just pressed Allow and been told "couldn't work out where you are" will otherwise press Allow again - which is exactly what happened the first time this shipped.
The raw `GeolocationPositionError` code and message go to `console.warn`, since that is the only way a bug report can say which of the two it was.

It runs entirely off a list that ships with the app - [`@statics/IndiaCities`](../../apps/web/src/statics/IndiaCities.ts) and [`@statics/IndiaStates`](../../apps/web/src/statics/IndiaStates.ts), 4,198 towns and all 36 states and union territories, searched by [`@utils/locationSuggest`](../../apps/web/src/utils/locationSuggest.ts) and rendered by the shared [`Combobox`](./ui-kit.md#combobox).
That was chosen over a geocoding API deliberately.
There is no key to rotate, no per-keystroke quota, nothing to be slow or down, suggestions work offline, and the coordinates behind "use my current location" are matched against the bundled list in the browser rather than posted to somebody else's server - a location shared to fill in a form field should not also become a request to a third party.
The one request that ever leaves is the IP fallback above, and it is the inverse of that: it carries no body and no identifier and asks where the connection is, rather than telling anyone where the user is.
The cost is one 47KB (gzipped) chunk, dynamically imported when [`SetupLocationFields`](../../apps/web/src/features/organizations/components/setup/SetupLocationFields.tsx) mounts, so it is never in the initial bundle and is already loaded by the first keystroke.

Two ranking details are load-bearing, and both exist because the obvious version was wrong on the obvious input:

- **Matches are ordered by population inside each match tier.** Ranked by name length instead, "kol" answers Kolar, Kollam and Kolaras before Kolkata - every one a real place, none of them what almost anybody typing those three letters means. Population is a tie-break *within* a tier and never across one, so a village is still found as soon as enough of its name is typed to out-tier the city. It is used for ordering only and never displayed.
- **"Use my location" offsets distance by a reach that grows with population.** Every city in the list is a single coordinate, which is a fiction for anywhere large: strict nearest-point wins answer "Dam Dam" to someone standing in Salt Lake and "Andheri" to someone in Mumbai. The reach is about 2km for a place too small to measure and caps at 30km for a metro, so a named suburb still wins when the fix is genuinely in it. A coordinate more than 150km from anything listed is refused outright rather than dressed up as a confident answer, which is also what happens to anyone outside India.

The list is **generated, not hand-maintained** - city, state and coordinates from the open countries-states-cities database, population joined on from GeoNames' `cities5000`.
Refresh it by re-running that join; a row patched by hand is one the next regeneration silently drops.
It is India-only because the product is, and the shape (a state list plus rows pointing into it) takes a second country without changing the search code.


`SETUP_STEPS[].requiredFields` across the required setup questions must stay equal to the backend's `REQUIRED_FIELDS`; that list is what actually publishes the organization, this one only decides where each item is asked for. `SETUP_REQUIRED_FIELDS` is the flattened version, so a mismatch is visible in one place. `name` is collected during signup and is not a setup question. The support choice contributes nothing to either required list; an organization can publish with it off.

**The motion is the point, and it is directional.** Moving forward, the answered question leaves upward and the next arrives from below; going back, both reverse — a single pair of animations would make "Back" look like another step forward. Four tokens (`--animate-question-in`/`-out`/`-in-back`/`-out-back`, [ui-kit.md](./ui-kit.md#motion)) carry it, applied through `motion-safe:`, and the hook skips its exit delay entirely under `prefers-reduced-motion` rather than animating a shorter version of the same thing. `EXIT_MS` in the hook must stay in step with the CSS duration: shorter and the exit is cut off, longer and the flow sits on an empty screen. `busy` drops any advance requested mid-transition, so a double-press can't skip a question.

**The paragraph answer is the one field that is a box, not an underline.** An underline only works when the text sits on it; a textarea aligns its text to the top, so a tall one draws its rule an inch below the words and they read as floating. It grows with what is typed between a floor and a ceiling (`AREA_MIN_PX`/`AREA_MAX_PX` in `SetupQuestion.tsx`) with `resize-none` — the first version was `resize-y` with no ceiling, so it could be dragged to any height at all and started mostly empty regardless of the answer. The box is also where a writing extension (Grammarly and friends) expects to put its own button: in the corner of a bordered field rather than loose over a gap. Nothing disables those extensions — this is the one field on which someone might genuinely want one.

**Three things the keyboard does**, because a one-question screen leaves it idle otherwise: Enter continues (the screen is a `<form>`, so this is native, and a textarea keeps Enter for newlines); letter keys pick options on choice screens, which is why every option carries an A/B/C badge; and the first input of each question is focused on arrival — except on touch, where it would throw the keyboard up over the question being asked.

Behaviours worth keeping if this is rewritten again:

- **A save sends only its own step's fields** (`toStepPayload`). Step two's blank inputs can't wipe step one's answers, and a validation failure in a field the user hasn't reached yet can't block the step they're on.
- **A partial save is allowed.** Only fields with content are sent, so an optional field left blank is "untouched", not "cleared" — sending `website: ""` to a URL-validated field is the difference between a save and a 400. `domains`, `leadership` and `sponsorshipEnabled` are exceptions to that rule, each for its own reason: `domains`/`leadership` are always sent whole because deselecting every chip or removing the last person is a real edit an empty-means-untouched rule would drop; `sponsorshipEnabled` is always sent because a toggle has no "untouched" reading at all — it's always either on or off. `socialLinks` is a related but different case: the five flat form fields (`socialInstagram`, …) always reassemble into **one whole object** on save, because the backend replaces that whole object at once rather than merging it key-by-key — sending just the changed platform would silently wipe every other one the organization had already filled in. `toStepPayload` handles all four specially; see its own comments.
- **A required question cannot be walked past, but the flow can be left at any time.** These are not the same freedom, and the distinction is the whole design: "Save and finish later" (and "Maybe later" on the intro) writes whatever is filled in and goes, while Continue refuses to move off a required question that is blank. An answer skipped mid-flow is one nobody would ever be prompted for again — the organization would sit in draft with no idea which screen it was on.
  Continue reports itself as unavailable (`aria-disabled`, whenever `saving || !canContinue`) rather than carrying a native `disabled` attribute for the `!canContinue` case — `disabled` would take it out of the tab order and make it un-clickable, which is exactly what would make the refusal (`setBlockedOn`, focusing the offending field, the red `setup-required-note`) unreachable and leave only a native `title` tooltip nothing announces to a screen reader. `aria-disabled` alone still reads as "disabled" to `toBeDisabled`/`toBeEnabled` (Playwright's own `getAriaDisabled` treats the two the same) and to assistive tech browsing the page, while leaving the element genuinely operable, so a press still reaches `onSubmit`'s guard and gets an answer. The real, network-in-flight case (`saving`) still uses the native attribute — there is nothing to explain about a save that is simply running.
- **Required fields carry a red asterisk.** On a single-field question the headline *is* the label, so the marker goes on the headline; grouped questions carry one per field. Same marker as the auth flow's `RequiredMark`.
- **A website typed without a scheme is normalized** to `https://…` rather than being rejected by the backend's `.url()`.
- **The three contact answers are checked for shape before a step saves** (`validateSetupField` / `invalidFields` in `utils/organizationSetupForm.ts`), and Continue refuses on a malformed one exactly as it does on a blank required one.
  This is a different objection from "you left something out": all three fields are optional, so blank is fine and wrong is not, and the message sits under the offending field rather than in the one shared note.
  Website wants a host with a dot and a real TLD - which also catches what `normalizeWebsite` would otherwise turn into `https://karmacircle`, a string the backend's `.url()` accepts; email wants the typo-level check (`@`, a dot, no spaces, 254 chars), not RFC 5322; phone wants 7-15 digits, E.164's own range.
  The alternative is a 400 that arrives after the save, on a screen that has already scrolled away, saying "Invalid url" without saying which field it means.
- **The phone field is sanitised as it is typed** (`sanitizeSetupValue`), keeping digits, separators and a single leading `+`.
  It used to take `8245034+======` happily and only object at save time; a character that can never be part of the answer is better dropped at the keystroke than explained afterwards.
  The same 7-15 digit rule is enforced server-side too (`CONTACT_PHONE` in the API's `organization.validation.ts`) - the client's check is for the message, not for the guarantee.
- **A format error waits for the blur**, or for a refused Continue (`showErrors`), because every email address is invalid until the moment it isn't and complaining mid-word is noise.
  Leaving the flow is subject to the same check, since the exit saves: a malformed answer has to be fixed or cleared first, rather than being dropped silently or ending in a 400 nobody is on screen to read.
- **A suggestion list never steals the Enter key.** The city and state fields sit inside the `<form>` whose Enter submits and advances the flow, so `Combobox` calls `preventDefault()` on Enter while its list is open - one press choosing a city and also skipping to the next question is one press doing two things, only one of which was asked for.
- **The choices stop at five** on the causes question, which is the backend's cap on `domains` — a sixth option that looks selectable and then 400s is worse than one that can't be pressed.
- **The form seeds from the record once, keyed on `handle`**, not on the whole object, so a background SWR revalidation cannot overwrite what the user is mid-way through typing. The response to each save is written into the SWR cache with `revalidate: false` for the same reason.
- **An untouched step doesn't hit the network.** `saved` (a ref of what the server last acknowledged) is what the boundary compares against.
- **Position lives in the URL** (`?step=about&q=2`), so browser Back works and a refresh doesn't restart the flow. A live organization returning to edit gets the profile editor instead of the wizard. `q` is 1-based because it is human-facing, and clamped rather than trusted — a hand-typed `?q=99` lands on the last question, not a blank screen.
- **The answer field is focused as each question arrives** (`SetupQuestion`'s mount effect, keyed on `question.id`) — one thing on screen, nothing to do but answer it, so a click into the field would be a step with no meaning. Skipped when `(pointer: coarse)` matches, where it would raise the keyboard over the question. The `focus()` is `preventScroll` inside a `requestAnimationFrame` so it doesn't fight the `question-in` slide. Choice/chips screens have no text field and focus nothing (letter keys A/B/C… act instead).

The tag select and the cause chips are populated from `GET /organizations/taxonomy`, never from a hardcoded list — a chip the API would reject is a chip that looks broken.
The progress bar ticks as the user types (read off the form), while the draft/live badge and the "still needed before you can go live" notice come from the server's own `missingFields`; the two reconcile on every save, and the server stays the only thing that decides publication.

Everything a visitor sees is here except the things nobody in the organization may set: the verified badge and the counted stats. `fundsRaised` is typed in, and is labelled "stated" wherever it renders, on this page and on the profile.

The whole journey is covered end to end by [`e2e/organizations/organization-setup.spec.ts`](../../apps/web/e2e/organizations/organization-setup.spec.ts) (Playwright, replacing the Cypress spec of the same purpose) — sign up, skip, come back, save each step, go live. See [testing.md](./testing.md) for how it runs. The `cypress/walkthrough/organizationJourney.spec.js` demo-recording spec that used to accompany it was retired with the Cypress→Playwright migration rather than ported — Playwright's own trace viewer and `--headed`/video output (`CAPTURE_TOUR=1 pnpm test`, see `e2e/organizations/organization-setup.spec.ts`'s `tour()` helper) cover the same "watch it happen" need without a second, redundant spec file.

## Sample data: retired, September 2026

Both directory pages used to render `constants/organizationDirectory.ts` — twelve hardcoded `DirectoryOrganization` records — before the organization model landed. That fixture, its `CAUSES`/`findOrganization()` exports, and its twelve placeholder cover photos are now **deleted outright**, not kept as an unread reference shape the way an earlier version of this doc described (superseded here — nothing had read the fixture's records since both pages went live, so there was nothing left for keeping the file around to protect).

`ORGANIZATION_ACCENTS` and `formatCount()`, the fixture's only two exports anything still actually imports, moved to the smaller `constants/organizationDisplay.ts` — display-only helpers (a decorative gradient palette, a compact-number formatter), not business data. Six real call sites use them: this feature's own card/profile/mapper, plus `events/utils/toDisplayEvent.ts`/`toDisplayEventDetail.ts`/`EventCard.tsx`/`EventHero.tsx`, for a live event's no-cover-photo fallback.

**All real demo data now lives in `apps/api/scripts/seed-demo-data.ts`**, going through the real API models rather than a frontend constant: five varied demo organizations (real logos/covers/leadership/social links, a couple with sponsorship on) and, as of the same pass, a growing set of demo events (eighteen as of September 2026, including three already-completed ones - see [events.md](./events.md) - count them in the script rather than trusting this number, since it's grown since this line was first written) — both directories and both detail pages read this the same way a real signup's data would flow. A companion `apps/api/scripts/clean-e2e-orgs.ts` removes the unrelated problem of Playwright's `organization-setup.spec.ts` leaving `"Riverbank Relief <SUFFIX>"` test organizations in a local dev database when that spec runs against it directly rather than the isolated e2e server.

The real data-fetching function, `getOrganizations()` in [apps/web/src/features/organizations/services/Organizations.ts](../../apps/web/src/features/organizations/services/Organizations.ts) (`GET /organizations` via `organizationEndpoints.all`), still exists and is still never called — `Organizations.tsx` fetches through `usePagedList` + `organizationEndpoints.directory()` instead, per this repo's read convention (see [api-integration.md](./api-integration.md)).

The record shape is deliberately the shape a real organization record would have: `tagLine`, `cause`, `city`, `founded`, `verified`, `followers`/`drives`/`volunteers`, `focusAreas`, `about` (paragraphs), `stats`, `activeDrives`, `milestones`, `website`, `contactEmail`, `address`.

## `Organizations.tsx` — the directory

[apps/web/src/features/organizations/pages/Organizations.tsx](../../apps/web/src/features/organizations/pages/Organizations.tsx).
Renders `<ComponentHelmet type="Organizations" />` (SEO title/meta — see [layout-navigation.md](./layout-navigation.md)), `<Navbar />`, a page heading, the search + filter row, the results grid, and `<Footer />`.

**Both the search term and the cause filter are sent to the backend** (`organizationEndpoints.directory({ search, domain, page, limit })`), not applied to an already-fetched page — the directory is paginated, so filtering in the browser would silently hide matches on page two. `keepPreviousData` is what stops the grid flashing empty on every keystroke.

Cards load a page of 12 at a time through `usePagedList`, and `InfiniteScroll` fetches the next page as the reader nears the end, with a retry when a page fails.
A first load that fails shows "Could not load organizations" with a retry.

The `FilterDropdown`'s options are the backend's domain taxonomy. The empty state now distinguishes "nothing matches that filter" from "no organization has finished setting up yet".

**Search and filters actually work now.**
The previous version had an input with no `onChange` and a "Filters" button with no `onClick`.
Today:
- a search field filtering on name, tagline, cause and city, so "kolkata" or "water" both find something;
- a cause filter generated from the live `GET /organizations/taxonomy` response's `domains` (plus an `"All"` pseudo-option) — not the retired `CAUSES` constant, which this section used to (inaccurately, even before that file's September 2026 deletion) describe as the source. Originally a row of chips, horizontally scrollable at every breakpoint once there were ten of them; replaced September 2026 (fifth pass) by [`FilterDropdown`](./design-system/08-components-shared.md#filterdropdown), a single dropdown trigger, after Mobbin research into how other directories handle a single-facet filter — see that component's doc for the comparison;
- an `aria-live` result count, and a "nothing matches / reset filters" empty state — reachable now that the filters are real, unlike the old `Loading` fallback, which could never trigger.

That chrome is no longer written here: the field, the filter dropdown, the count and the slot for the page's one primary button all live in the shared [`DirectoryToolbar`](../../apps/web/src/components/DirectoryToolbar.tsx), rendered by both this page and `/events` (see [ui-kit.md](./ui-kit.md#directorytoolbar)).
The filtering state and the `useMemo` over the directory array stay in the page.

**`DirectoryToolbar`'s search field.** Not `type="search"` — the field renders its own icon and clear button, but `type="search"` still layers browser-native chrome on top of that (Chrome/Safari's own decorations, and specifically a native clear "×" in Firefox that `::-webkit-search-cancel-button` never reaches). The clear button is always mounted (opacity/`pointer-events`/`aria-hidden` toggle it), so it fades rather than pops into existence. See [design-system/08-components-shared.md](./design-system/08-components-shared.md#directorytoolbar) for the exact classes.

### `DirectoryToolbar`'s search suggestions (September 2026)

Direct feedback on the pill-toolbar redesign above included "the search bar... has no autofill or something." `Organizations.tsx` now passes `DirectoryToolbar` a `suggestions` prop — `/events` still doesn't, and its field is byte-identical to before this existed (a plain `role="searchbox"` `<input>`; `suggestions` is opt-in).

When present, the field renders through the shared [`Combobox`](./design-system/08-components-shared.md#combobox) instead of the raw `<input>` — `role="combobox"`, its own open state/keyboard/ARIA, all reused unmodified. The `options` fed to it are `results.slice(0, 6)` mapped to `ComboboxOption`s (`value`/`label`: the organization's name; `hint`: its city) — **the same, already server-filtered array the grid below is already rendering**, not a second request. Picking a suggestion calls `navigate(`/organization/${organization.userName}`)` — a suggestion is a shortcut straight to the record, not just a way to fill the field, which is the actual point of it over the grid sitting right below.

`Combobox` has no `aria-label` prop (it expects a sibling `<label htmlFor>`, per its own doc comment), so `DirectoryToolbar` renders an `sr-only` label in that branch to keep the field's accessible name equivalent to what the old `aria-label` gave it.

**Two real bugs found from a live screenshot right after this shipped, not reported as taste (September 2026, third pass).** The pill field's own padding left less room for the placeholder than the old borderless field had, so `"Search by name, cause or city"` hard-clipped mid-word on a real phone with no ellipsis — fixed with `truncate` on the field. The chip row's scroll edge was a hard, unsignalled cut sitting almost flush against the result count — fixed with a trailing-edge fade (`bg-gradient-to-l from-surface to-transparent`) that required moving the mobile bleed onto the row's wrapper so the fade positions against the box the bleed actually extends. (Both the chip row and its fade were removed outright in the fifth pass below — nothing left to scroll or fade once the taxonomy moved into `FilterDropdown`'s own panel.) Full geometry: [design-system/08-components-shared.md#directorytoolbar](./design-system/08-components-shared.md#directorytoolbar).

**The featured strip (September 2026, heading removed later the same month).** On the unfiltered default view only (`query === "" && domain === "All"`), up to two organizations with `sponsorship.enabled` — never just "whichever came first" — render as a larger row above the regular grid, using the same `OrganizationCard` with its `featured` prop (a small "Featured" pill on the card itself). It originally also carried a `"Featured organizations"` section heading above the row; removed on direct feedback that the heading and the pill were saying the same thing twice — the pill alone is the label now. The backend already sorts sponsorship-enabled organizations first (`organization.service.ts#findLive`), so this is a filter over an existing order, not a second query; the regular grid below excludes whichever organizations the strip already showed, so nothing repeats. A search or domain filter suppresses the strip entirely — it would read as the page ignoring the visitor's actual question otherwise.

**The "Your dashboard" button is magnetic (September 2026)**, via `useMagnetic()` — the same hook `OpenSource.tsx`'s primary CTA uses, leaning the button toward the cursor while hovered. It still navigates to `/dashboard`. Because the hook owns the element's `transform`, the button carries no `hover:-translate-*`/`active:scale-*` of its own; its hover/press feedback is a deeper `box-shadow` and the darker `bg-brand-hover`, plus the trailing arrow icon translating on `group-hover` — direct feedback was that this control, like the cards below it, "did nothing" on hover before.

The grid is `1 / 2 / 3` columns (`sm` / `xl`) inside a `max-w-6xl` centered container with `px-9` mobile padding.
It is scoped by `useSectionReveal` (`@hooks`) with `[results.length, domain]` as dependencies, so cards revealed by a filter change animate in rather than staying at the hook's starting opacity.

**Width fixed from `max-w-7xl` (September 2026).** [CLAUDE.md](../../CLAUDE.md) only asks for *some* centered `max-w-*` container on wide screens, not a specific value — the `max-w-7xl` this line used to name was never actually "the app's responsive standard," despite that phrasing; it was simply wider than `Navbar`, `Footer`, and every other page's own container (all `max-w-6xl`), which made the nav row visibly narrower than the heading/grid below it on a wide viewport. `/events` had the identical drift; both pages, plus `Navbar` itself, are covered in [layout-navigation.md](./layout-navigation.md#navbar).

**Loading, two distinct states (September 2026).** The true first load (`isLoading && loadedPages === 0`) renders six `OrganizationCardSkeleton`s, box-matched to `OrganizationCard` and built from the shared skeleton components ([08-components-shared.md](./design-system/08-components-shared.md#skeletons)) — this also fixed a real bug, where that condition was previously unguarded and the empty state ("No organizations here yet") could flash for a frame first, since `results.length === 0` is equally true while nothing has loaded. A subsequent filter/search change, with `keepPreviousData` keeping the old page on screen while it revalidates, instead dims that old grid to `opacity-50`/`pointer-events-none` (a 300ms transition) while `usePagedList`'s `isLoading` is true — a soft crossfade rather than the instant pop direct feedback called out. See [design-system/12-feedback.md](./design-system/12-feedback.md#loading).

## `OrganizationCard`

[apps/web/src/features/organizations/components/OrganizationCard.tsx](../../apps/web/src/features/organizations/components/OrganizationCard.tsx).
Renders entirely from its `organization` prop — nothing on it is hardcoded any more.

- **The same card as the landing page's drives rail** (see [landing-home.md](./landing-home.md#drivesrailtsx)): a 16:9 cover photo with the cause as a small uppercase label over a bottom scrim, then a one-line name (`truncate`), a two-line tagline (`line-clamp-2` on a `min-h-11` box), the meta line and the stat rule. Both surfaces show the same kind of record, so they are deliberately not two card designs.
- **An organization that has uploaded a cover gets it; one that hasn't gets an accent band with its monogram**, tinted by an accent derived from its handle (`utils/toDisplayOrganization.ts`) so the same record is the same colour on the card and on its profile, on every machine. There is no upload endpoint yet, so today that fallback is what a real record actually renders. The old per-record photos have been deleted. This replaced a per-organization gradient band plus a monogram badge, which existed only because the app used to ship a single shared banner (`organizationbanner.jpg`) that the pre-August-2026 card put on all twenty records. The rule that produced that workaround still stands: whatever replaces the fixture must give each organization its own image rather than reusing one banner. `ORGANIZATION_ACCENTS` survives, but now only tints the monogram on the profile header.
- **No monogram on the card.** Over a photo it read as clutter, and overlapping it across the cover/body seam clipped the initials. It stays on the profile header, where a profile picture belongs.
- **`featured` adds a small "Featured" badge**, top-right on the cover — purely presentational, set by `Organizations.tsx`'s featured strip and never rendered otherwise.
- **A richer hover than the app's standard card recipe (September 2026).** Direct feedback that hovering a card "didn't do too much": a slightly taller lift, a bigger shadow bloom, the name shifting to `text-brand`, and the arrow gaining a filled circle behind it. `EventCard` still uses the plain, standardized recipe - a deliberate, tracked divergence, not an oversight; see [design-system/14-drift-register.md#d15](./design-system/14-drift-register.md#d15).
- **`OrganizationCardSkeleton`**, new (September 2026) — box-matched loading placeholder, not this card in a different state; see "Loading" above.
- **No logo badge on the card, on purpose.** A first pass (September 2026) put a small circular `logo` badge on the cover's top-left corner, mirroring the profile header; direct feedback called it out as clutter at card size — a plain lettermark circle riding on a photo the visitor is already scanning for the cause label and the "Featured" pill added nothing worth the noise. Removed from the card; `logo` still renders large in the profile header, where the "No monogram on the card" reasoning just above already put a profile picture's rightful home.
- **The whole card is one `<Link>`** to `/organization/{userName}` — a card-sized target instead of the old 32px arrow button, and no nested interactive elements. The corner arrow is `aria-hidden` decoration that animates on `group-hover`.
- The three-up stat row (`Followers` / `Drives` / `Volunteers`) is pushed to the card's bottom edge with `mt-auto`, so the rules line up across a row of cards even before the tagline's fixed two-line box is accounted for. Both the stat cells and the meta row's city/date separator (a drawn dot, not a `•` character — see below) were tightened in the same September 2026 pass for consistent single-line alignment at close zoom.
- **The meta row's separator is a small drawn circle, not a `•` glyph.** A text bullet's vertical position varies by font/renderer and reads noticeably high against the pin icon and the digits either side of it on close inspection; a fixed `size-1 rounded-full` dot centers identically everywhere.
- Carries `data-reveal` (see the grid above) and the standardised card hover — lift + brand-token glow. See [ui-kit.md](./ui-kit.md#card-components).

Not exported from the shared barrel (`apps/web/src/components/index.ts`) — only imported by `Organizations.tsx`.

## `OrganizationProfile.tsx` — the public profile

[apps/web/src/features/organizations/pages/OrganizationProfile.tsx](../../apps/web/src/features/organizations/pages/OrganizationProfile.tsx), routed at `/organization/:userName` (August 2026).

It fetches `GET /organizations/{handle}` and maps the response through `utils/toDisplayOrganization.ts`. **Sections with nothing behind them do not render**: a newly published organization has no drives and no milestones, and inventing placeholders for them would be the same lie the fixture used to tell. The "About us" heading becomes "What we work on" when the description is a single paragraph, because that paragraph is already the header tagline and printing it twice on one screen read as a bug.

**This route used to render `Profile.tsx`** — the account page shared with `/user/:userName`, which for a visitor who isn't the organization rendered a stock external logo and two dead buttons on an otherwise empty screen.
The sparse `Profile.tsx` screen and `/user/:userName` route were deleted in October 2026; individual editing opens `/user/setup` directly.
Public organization profiles and the organization dashboard remain separate existing screens.

Structure:
- **Header card** — the same cover photo as the card the visitor clicked (so arriving reads as the card opening), under a bottom scrim that keeps the corner calm enough for the white-bordered badge that overlaps it, an overlapping logo image (falling back to the monogram, tinted by `accent`, when there is no `logo`), name + verified badge, tagline, a **social links row** (September 2026 — Instagram/Facebook/X/LinkedIn/YouTube, only the ones actually set, `react-icons/fa6`), a location/founded/volunteers meta row, a Follow toggle and a website link, and a four-up stat strip.
  - **The header badge is a real `<img>` when `organization.logo` is set**, the same rounded-3xl white-bordered slot the monogram used to own alone — this is the "no demo logo" gap's fix: `logo` has existed on the API shape since the organization model landed, but `toDisplayOrganization.ts` never read it and no UI slot rendered it until now.
  - **The monogram's row is `relative`, and that is load-bearing.** The cover above it is a positioned element, so a statically-positioned monogram (or logo) paints *underneath* the photo it is meant to overlap no matter how large its negative margin — which is exactly what happened when the cover became a real `<img>` (direct feedback: "the text has gone under the cover picture").
  - **Verified is the badge alone** (`MdVerified`, brand ink, sized to the name), the convention every social profile uses, not the uppercase "VERIFIED" pill it replaced. `OrganizationCard` uses the same icon so the two surfaces agree.
  - **There is no "Preview profile" chip.** It read as "you are previewing your own profile" on a page that is always someone else's (direct feedback). Its actual job — disclosing that the record is a fixture — is now unstated on screen; see [known-issues.md](./known-issues.md).
- **Main column** - "About us" paragraphs + focus-area chips (with a "Most recently: {event}" link to the organization's latest hosted event, when it has one - September 2026); "Drives running now" (each with a progress bar, raised-of-goal, supporters and days left, the same vocabulary as `DrivesRail`'s cards); **"Our team"** (September 2026 - a card grid from `leadership`: photo or monogram, name, title, bio); **"Events hosted"** (September 2026 - `OrganizationEventsList`, grouped by `groupHostedEvents` into "Drafts" (owner only, labelled, no time state), "Upcoming" and "Past events" (by whether the event has ended), with "Happening now" on a running one and "Cancelled" on a cancelled one, and a "Most recently" link that skips drafts, fetched via `eventEndpoints.byHost(handle)`, the same real `?host=` filter My Events' Hosting view (`HostedEvents.tsx`) uses); "Track record", a milestone timeline using the same rail-and-bead treatment as `HowItWorks`' playbook. `hasMainColumnSections` (the two-vs-one-column layout switch) now also checks `leadership.length`/hosted-events count, not just drives/milestones.
- **Sidebar** — a dark `bg-surface-dark` "Back <org>" card (the app's one dark-surface treatment, matching `OpenSource`/`Footer`), and a contact card (address, map embed, email, community counts). `lg:sticky` from `lg` up only.
  - **The dark card's CTA is a real "Support {name}" payment button when `sponsorship.enabled`** (September 2026) — `activeDrives` has always been empty for every live record (no drives endpoint exists yet), so the "Sponsor a drive" scroll button this replaces used to render for nobody. Opens `SponsorOrganizationModal.tsx`: amount presets + a custom amount + an optional name, `POST /payment/organizations/:handle/order`, Razorpay Checkout via `useRazorpayCheckout.ts` (a module-level cached script-load promise — the fixed version of the same idea `Donate.tsx`'s broken `useEffect` has, see [known-issues.md](./known-issues.md)), then `POST /payment/organizations/:handle/verify` in the Checkout `handler`. A successful payment `mutate()`s the profile's own SWR key so the stat strip's "Raised via KarmaCircle" figure updates without a manual refresh. Falls back to the old scroll-to-drives button when sponsorship isn't on and there are drives; renders nothing when neither applies.
  - **The contact card grows a map embed** (an `<iframe>`, `location.mapIframe`) under the existing address/email/followers rows, only when the organization has pasted one.
- **Not-found state** — an unknown `:userName` renders a dedicated panel with a link back to the directory instead of a blank page.

The Follow control persists through `GET`/`POST`/`DELETE /organizations/{handle}/follow` and requires a signed-in account.
It is hidden on an organization's own profile.
It is a plain `<button>` rather than the shared `Button` because it has two visually distinct states, and a `variant` class plus a state-dependent `className` would be two equal-specificity utilities fighting over the same properties with no reliable winner.
The page is scoped by `useSectionReveal(pageRef, [organization.userName, events.length])`. It used to be called with no dependency array at all, which left every `data-reveal` element (name, tagline, meta row, stats, both sidebar cards) stuck at its pre-animation opacity indefinitely — reproduced on both a client-side redirect straight from "Save and publish" and a hard reload, so it wasn't a first-paint-vs-navigation timing fluke. `events.length` joined the dependency array in September 2026 for the same underlying reason: "Events hosted"'s own `data-reveal` elements arrive from a *second*, later-resolving fetch (`eventEndpoints.byHost`), so without it in the array those elements could get stuck invisible exactly the way the original bug worked. This page's content arrives from the `GET /organizations/{handle}` fetch above, the same "async-loaded content needs a dependency array" case `Organizations.tsx`/`Events.tsx` already guard against — see [ui-kit.md](./ui-kit.md#motion). A user landing here right after finishing setup — the best moment for a first impression — was seeing a near-blank page.

The funds stat strip can now show **two** figures side by side rather than one: "Funds raised (stated)" (the organization's own `fundsRaised` claim, unchanged) and, once it's non-zero, "Raised via KarmaCircle" (`raisedViaPlatform`, counted from verified payment orders — see [apps/api/docs/specs/payments.md](../../apps/api/docs/specs/payments.md)). The two are deliberately never merged into one number; see that field's own doc comment on the `Organization` model for why.

## Types

Every file in this feature is TypeScript.
`types/` is split by declaration kind per [CLAUDE.md](../../CLAUDE.md): `interfaces.ts` and `types.ts` (`Cause` — kept only for `events/types/interfaces.ts`'s `EventCardEvent.cause`, an event field a live record never actually populates; `CauseFilter` was already dead and is gone), re-exported from `index.ts`.

The interface that matters now is **`DisplayOrganization`** — everything the card and the profile actually render, mapped from a live API record by `utils/toDisplayOrganization.ts`. `ApiOrganization`/`ApiOrganizationList`/`MyOrganization`/`OrganizationTaxonomy` mirror the backend's `toPublic()`/`toPrivate()` and taxonomy responses and must be changed together with them. `DirectoryOrganization` (the old fixture's own shape) is gone, retired alongside `constants/organizationDirectory.ts` itself — see above.
`UserType` is shared with `authentication` — see [organizations/SPEC.md](../../apps/web/src/features/organizations/SPEC.md#types).

**September 2026 additions**: `LeadershipMember` (`{ name, title, photo?, bio? }`) and `SocialLinks` (`{ instagram?, facebook?, twitter?, linkedin?, youtube? }`) are new named interfaces. `DisplayOrganization` gained `logo?`, `mapIframe?`, `socialLinks?`, `leadership?`, `sponsorship?`, `raisedViaPlatform?` — all optional on the *type*, even though `toDisplayOrganization.ts` always fills them in from a live record, since a freshly-drafted organization may genuinely have none of them yet. `OrganizationCardProps` gained `featured?: boolean`. `OrganizationSetupForm` gained the presence step's fields — flattened, not nested, even for the ones that reassemble into a nested object on save: `address`, `mapIframe`, `logo`, `cover`, `socialInstagram`/`socialFacebook`/`socialTwitter`/`socialLinkedin`/`socialYoutube` (five flat strings that become one `socialLinks` object in `toStepPayload`), `sponsorshipEnabled` (boolean), `leadership` (`LeadershipMember[]`). `OrganizationSetupQuestionKind` gained `"list"` and `"toggle"`.
