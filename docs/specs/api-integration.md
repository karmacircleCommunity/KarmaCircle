# API Integration Layer

All backend calls target one base URL, `import.meta.env.VITE_API_URL`, with no
trailing-slash normalization — endpoint builders assume `VITE_API_URL` has no
trailing slash. There is no backend code in `apps/web`; the backend lives at
[apps/api](../../apps/api) in this same repo, and is the source of truth for
actual request/response payload shapes. Everything below documents how the
_frontend_ calls it, not what the backend guarantees.

## Two parallel call layers

This is the single most important thing to know before adding a new API call:
there are two different, uncoordinated ways calls are made.

### Layer A — `apps/web/src/services/KarmaCircleApi.ts` (the one almost everything uses)

Plain `axios` calls (imported directly as `Axios`, not through `ApiConnector`).
Each function catches errors and returns `error.response` (or `error` itself in
a couple of functions) instead of throwing — callers must check
`response?.status` rather than using `try/catch`. Functions exported:
`LoginUser`, `RegisterUser`, `CheckEmailExists`, `ForgotPassword`,
`ResetPassword`, `GetAllOrganizations`, `UpdateMyOrganization`,
`CreateSponsorshipOrder`, `VerifySponsorshipPayment`, `ReportProblem`,
`completeProfileApiCall`, `updateUserProfile`, `GoogleAuth`, `successCallback`,
`Logout`, `CreateEvent`, `UpdateEvent`, `PublishEvent`, `UnpublishEvent`,
`DeleteDraft`, `CancelEvent`, `LeaveEvent`, `SetAttendeeCheckIn`,
`RequestCoverUpload`, `ApproveAttendee`, `DeclineAttendee`, `InviteToEvent`,
`RevokeInvite`, `FetchAttendeesCsv`, `JoinEvent`, and `fetchDashboard`.
The later event calls return an `{ ok, ... }` result instead of the raw
response (see below), and `ReportProblem` returns a boolean or `"tryagain"`.
Authenticated writes pass `{ withCredentials: true }` so the backend's session/auth
cookie is sent. Public reads and flows such as email availability, password
reset, organization directory, and sponsorship calls do not require that cookie.

### Layer B — feature-level `services/` fetchers (legacy read-only organization/event helpers)

Goes through [ApiConnector.ts](../../apps/web/src/services/ApiConnector.ts), a
thin wrapper around a separate `axios.create({})` instance (`axiosInstance`),
exposing `apiConnector(method, url, bodyData, headers, params)`. Its one helper
function is `getOrganizations()` in
[Organizations.ts](../../apps/web/src/features/organizations/services/Organizations.ts),
which no page calls today. (`getEvents()` and `features/events/services/` were
deleted in November 2026; the events feature has no `services/` folder, and all
event writes live in `KarmaCircleApi.ts`.) The routed organization and event
directories use SWR with `Fetcher.ts` and the live API instead of hardcoded demo
arrays. See
[known-issues.md](./known-issues.md) for other integration gaps.
`ApiConnector`'s dead status-600 check
(`if (response.status === 400) console.error("Logout triggered due to status 600 response")`)
is unreachable — `response.status === 400` never equals `600`, and axios throws
(doesn't return) on 4xx/5xx by default anyway, so this branch is unreachable
through the normal success path.

**When adding a new call, follow Layer A's pattern** (`KarmaCircleApi.ts` +
direct `axios`) unless you're specifically building on top of the existing
`getOrganizations` read helper.

## Endpoint registry — `apps/web/src/services/ApiEndpoints.ts`

All endpoint URL strings/builders live here, grouped by domain, and are imported
by both layers above.

```js
userEndpoints:  details(userName), profile, update, report, completeProfile, updateProfile
organizationEndpoints:  all, details(userName), createEvent, dashboard, mine, taxonomy, follow(handle), profileView(handle), byHandle(handle), directory({...})
eventEndpoints: create, mine(), invitations(), byHost(handle), byUid(uid), update(uid), publish(uid), unpublish(uid), cancel(uid), coverUpload,
                join(uid), registration(uid), leave(uid), attendees(uid, params), attendee(uid, id), approveAttendee(uid, id),
                declineAttendee(uid, id), invites(uid), invite(uid, inviteId), attendeesExport(uid),
                directory({ period, search, mode, type, access, page, limit })
```

The attendee and invitation endpoints added in November 2026: `attendees(uid, { page, limit, search, status })`, `attendee(uid, id)`, `approveAttendee(uid, id)`, `declineAttendee(uid, id)`, `invites(uid)`, `invite(uid, inviteId)` and `attendeesExport(uid)`, and `coverUpload` (November 2026, `POST /uploads/event-covers`, used by `RequestCoverUpload`). The matching calls in `KarmaCircleApi.ts` are `ApproveAttendee`, `DeclineAttendee`, `InviteToEvent` and `RevokeInvite`.

```js
paymentEndpoints: razorpay, sponsorshipOrder(handle), sponsorshipVerify(handle)
authEndpoints:  signin, signup, checkEmail, forgotPassword, resetPassword, googleLogin, googleLoginSuccess, logout
```

`eventEndpoints.all` was removed in November 2026 (only the deleted
`getEvents()` used it). `eventEndpoints.directory(params)` takes an object with a
required `period` (`upcoming` or `past`) and optional `search`, `mode`,
`type` (the kind of event), `access` (`open`, `approval` or `invite`), `page` (default 1) and `limit` (default 12), and builds the
`GET /events?...` URL; it no longer returns a fixed URL. `eventEndpoints.byHost(handle)`
is `/events?host=<handle>&limit=100`. There is no `isDirectoryKey` helper: SWR's
global `mutate` skips `useSWRInfinite` keys, so the directory refreshes itself.

This list was itself out of date before the September 2026 pass that added
`paymentEndpoints` —
`organizationEndpoints.mine`/`taxonomy`/`byHandle`/`directory` and
`eventEndpoints.byHost` had already shipped (August 2026, organizations.md)
without this file being updated alongside them. Corrected here rather than left
compounding; the SWR call-site table below is narrower on purpose (see its own
intro) and wasn't re-audited beyond adding the one new sponsorship-flow entry.

`organizationEndpoints.createEvent` points at `/organization/createevent`, which the API does not serve, and nothing calls it.

`userEndpoints.update` and `userEndpoints.updateProfile` both exist and point to
different URLs (`/user/update/profile` vs `/user/update`); check the current
call sites before choosing one. The old `Profile.tsx` page was deleted, and
`UserProfile.tsx` is not registered in `routesConfig.tsx`; do not infer a live
profile route from legacy endpoint builders.

## SWR usage (data fetching in components)

`useSWR(key, fetcher, options)` is the dominant pattern for GET requests inside
components. Two fetcher functions exist:

- [apps/web/src/utils/Fetcher.ts](../../apps/web/src/utils/Fetcher.ts) —
  `axios.get(url, { withCredentials: true }).then(res => res.data)`. Used almost
  everywhere.
- [apps/web/src/utils/fetchers/PatchFetcher.ts](../../apps/web/src/utils/fetchers/PatchFetcher.ts)
  — same shape but issues a PATCH. Not currently imported by any component (dead
  file) — SWR mutations in this app instead call the relevant
  `KarmaCircleApi.ts` function directly and then call `mutate()`.

Current routed SWR call sites.
The lists the API pages go through the shared `hooks/usePagedList.ts`, which wraps `useSWRInfinite`.

| Component                                          | Key                                                                                                                                                                                            | Purpose                                                                                                                     |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `Organizations.tsx`                                | `organizationEndpoints.directory()` via `usePagedList`, and the taxonomy endpoint                                                                                                              | Loads the public organization directory a page at a time, and the filter taxonomy                                           |
| `OrganizationProfile.tsx`                          | `organizationEndpoints.byHandle()`, `organizationEndpoints.follow()`, and `eventEndpoints.byHost()`                                                                                            | Loads a public organization profile, authenticated follow state, and hosted events                                          |
| `OrganizationSetup.tsx` and `useMyOrganization.ts` | `organizationEndpoints.mine` and taxonomy endpoint                                                                                                                                             | Loads the signed-in organization's editable record and setup taxonomy                                                       |
| `Dashboard.tsx`                                    | `organizationEndpoints.dashboard`                                                                                                                                                              | Loads the owner-only organization workspace and its dashboard data                                                          |
| `Events.tsx`                                       | `eventEndpoints.directory()` via `usePagedList`                                                                                                                                                | Loads the public event directory a page at a time; search and filters are applied by the API, not in the browser            |
| `DetailedEvent.tsx`                                | `eventEndpoints.byUid()` and `eventEndpoints.registration()`; `eventEndpoints.join()` through `JoinEvent(uid, note?)`; `eventEndpoints.leave()` through `LeaveEvent()`                         | Loads public event details and, for a signed-in visitor, saved registration state; joins (with an optional note) and leaves |
| `HostedEvents.tsx`                                 | `eventEndpoints.byHost()`; `CancelEvent()`, `PublishEvent()`, `UnpublishEvent()`, `DeleteDraft()`                                                                                              | Loads the signed-in organization's hosted events and manages them on My events' Hosting view                                |
| `EventAttendees.tsx`                               | `eventEndpoints.attendees()` via `usePagedList`; `eventEndpoints.attendee()` through `SetAttendeeCheckIn()`; `eventEndpoints.attendeesExport()` through `FetchAttendeesCsv()`                  | Loads the host's attendee list a page at a time, checks people in, downloads CSV                                            |
| `EditEvent.tsx`                                    | `eventEndpoints.byUid()` through `useEventSnapshot` (one fetch per visit, not `useSWR`); `eventEndpoints.update()` through `UpdateEvent()` (via `useEvent.ts`, which returns the stored event) | Loads one hosted event into the shared form and saves only the changed fields                                               |
| `AttendingEvents.tsx`                              | `eventEndpoints.mine()` or `eventEndpoints.invitations()` via `usePagedList`                                                                                                                   | Loads the signed-in account's registrations (Upcoming, Past) or invitations                                                 |
| `EventInvitePanel.tsx`                             | `eventEndpoints.invites()` and `eventEndpoints.byUid()`; `InviteToEvent()`, `RevokeInvite()`                                                                                                   | Lists, sends and takes back an event's invitations                                                                          |
| `ProfileSetup.tsx`                                 | `userEndpoints.profile`                                                                                                                                                                        | Loads the signed-in individual's saved profile answers                                                                      |

`CreateEvents.tsx` is routed as a full page at `/organization/events/new` for
signed-in organization accounts, with or without a live profile. The public directory and
hosted-events workspace both link to that route. After `POST /events/create`
succeeds, `useEvent.ts` revalidates the current organization's hosted-events key
and the page opens the new event detail; the public directory refetches the
pages it kept when `/events` is reopened. `POST /events/create`
can now return `400` for the create rules (name and description length, end after
start, start in the future, cover image type and size, reserved page address,
maximum field lengths, and for publishing, the required fields) and `409` for a taken page address, including when two
requests race for it. The
event `uid` is the URL-safe ending of that KarmaCircle event page, not an
external website URL. For online events, the API requires the meeting URL to use
HTTP or HTTPS.

**Drafts, meeting link and joining (2026-11-26).**
`buildCreatePayload` leaves empty fields out of the create body, because an empty string is not "no value" to the API; an edit sends `null` to clear a draft's description or location field.
`ApiEvent.description` is optional.
On a refused create, edit or publish, `useEvent.ts` marks the form fields named in `errors: [{ path, message }]`, and `HostedEvents.tsx` shows the first publish error on the draft's row.
`platformLink` is present only for the hosting organization and a signed-in person who is going, so event reads must send the cookie (the shared `fetcher` does) and must treat a missing link as normal.
The join response's `emailFailed` is true only when a confirmation email was tried and did not go out; the event page warns on that alone (`utils/joinedMessage.ts`).
`JoinEvent(uid, note?)` sends `{ note }` only when there is one, and returns `{ ok: false, status, message }` on failure; the event page treats `401` as signed out.
`period=upcoming` and `past` are split by the API on the end time.
The emails after a cancel, edit, decline or request are sent by the API and need no web call.
An edit, publish, unpublish, cancel or draft delete that races another change answers `409 "This event just changed. Reload and try again."`, which the web shows like any other API message.
`InviteToEvent` also gets `409 "This event has already started, so you can no longer invite people."` once the event has started, shown in a toast by `EventInvitePanel.tsx`.

**Edit and cancel (November 2026).** `UpdateEvent(uid, changes)` (`PATCH
/events/:uid`) and `CancelEvent(uid)` (`POST /events/:uid/cancel`) in
`KarmaCircleApi.ts` do not throw: they return `{ ok, status, message, errors }`,
where `errors` is the API's field list from a `400`. `UpdateEvent` is only called
from `useEvent.ts` in edit mode, with the body from `buildEventChanges`. The edit
body never contains `uid` (the API rejects it), and the page revalidates
`eventEndpoints.byUid(uid)` and the host list after a save. Both calls return
`403` for an event that is not the signed-in organization's and `409` for an event
that is cancelled or has ended; the UI shows the API's message. `LeaveEvent(uid)`
(`DELETE /events/:uid/registration`), `SetAttendeeCheckIn(uid, id, checkedIn)` and
`FetchAttendeesCsv(uid)` follow the same non-throwing pattern (the CSV call returns
`{ ok: true, csv }` or `{ ok: false, message }`). The attendee list is read with
`useSWRInfinite` and the shared `fetcher`. Since November 2026 the event calls also carry: `timezone` (an IANA name, PG-11; the
create and edit bodies send it with the start and end as exact instants built in
that zone, and an edit sends it when it changed or is being pinned onto an older
event); the write-up (`about`) may be up to 4000 characters a paragraph (PG-12); `mode` may be `Hybrid`
(PG-10); `eventType` (one of seven slugs) and `tags` (PG-9; `directory({ type })`
filters by kind and the API's search matches tags); and `status` may be `draft`
(PG-15), with `PublishEvent(uid)` (`POST /events/:uid/publish`),
`UnpublishEvent(uid)` (`POST /events/:uid/unpublish`) and `DeleteDraft(uid)`
(`DELETE /events/:uid`, the same URL as `UpdateEvent`) following the same
non-throwing `{ ok, status, message, errors }` pattern. The create call sends
`status: "draft"` for Save as draft. `GET /events` reads the cookie
(`optionalAuth`), so `HostedEvents.tsx`'s `byHost` call returns the host's own drafts
while the same URL returns none to anyone else
(the public profile uses it too, so the owner sees their drafts there, in a labelled Drafts group). `ApiEvent` also carries `capacity` and
`registrationCount` (only meaningful with a capacity) and the optional detail fields
(`about`, `contactEmail`, `cost`, `bringAlong`, `languages`, `minimumAge`, `agenda`,
`gettingThere`, `linkDelivery`, `joinRequirements`) that the create and edit calls
now send; an edit sends `null` or `[]` to clear one. Every `ApiEvent`
now carries `status` (`published` or `cancelled`; absent on events saved before
the field existed, which reads as published).

The organization dashboard includes sample markers for local demo records.
Sample contribution amounts are displayed separately and never included in
verified raised totals.

## Status codes and messages

[apps/web/src/statics/Constants.ts](../../apps/web/src/statics/Constants.ts)
exports `STATUSCODE` (a full HTTP status-code map) and `STATUSMESSAGE` (a set of
canned backend message strings). Several call sites compare against
`STATUSCODE`, while others (such as `useAuth.ts`) still compare raw numbers
(`response?.status === 201 || response?.status === 200`) inline — prefer
`STATUSCODE` in new code for consistency. Toasts display whatever message string
the backend response includes (`response?.data?.message`); `useAuth.ts` is the
reader of `STATUSMESSAGE`, to recognise `USER_ALREADY_EXISTS`.

## Toast conventions

All user-facing success/error feedback for API calls goes through
[showSuccessToast / showErrorToast](../../apps/web/src/utils/Toasts.ts)
(react-toastify), which both no-op (return early) if `checkInternetConnection()`
reports the browser is offline. Follow this pattern for any new API-triggered
feedback rather than calling `toast.success`/`toast.error` directly.
`showWarningToast`/`showInfoToast` exist alongside them for a
needs-attention-but-not-failed case; `DetailedEvent.tsx` uses the warning one
after a join, and nothing calls `showInfoToast`.
All four are visually themed through `styles/index.css`'s `--toastify-*`
overrides, not per-call styling - see [ui-kit.md](./ui-kit.md#toast) and the
live samples at [brand.karmacircle.org](https://brand.karmacircle.org).

## Session rejection handling

`Fetcher.ts` and `updateUserProfile()` call `clearRejectedSession()` on failure.
Only a 401 for the current Redux user snapshot resets the session; other
failures still reach the caller. `restoreSession()` uses the existing
`GET /user/profile` contract to validate persisted login before app startup. No
backend route or payload changed.
