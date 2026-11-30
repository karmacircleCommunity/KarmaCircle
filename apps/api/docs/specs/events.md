# Events Module

[src/modules/events/](../../src/modules/events/) - list events (all, or one by `uid`), create an event as the authenticated host, edit it and cancel it, let an attendee join and leave (with an optional capacity), and give the host an attendee list with check-in.
Owns the `events`, `event_registrations` and `event_invites` tables (PostgreSQL since 2026-11-29).

Besides the routes, controller, service, validation and model files, the module has `event.presenter.ts` (the one way an event becomes a response, see "Meeting link privacy") and `event.notifications.ts` (the emails that follow a change, see "Emails").

## `event.model.ts`

`events` has a `uuid` primary key, a unique `uid`, check constraints on `mode`, `status`, `access`, `capacity` and `registration_count`, and a check that only a draft may lack a `description`.
Unset optional columns are left out of responses; `about`, `tags`, `bringAlong` and `languages` are `text[]` and default to `[]`; `agenda`, `cost` and `fundraiser` are `jsonb`.
Responses keep the earlier shape: the id is `_id`, and `__v` is the `version` column.
`createdAt` and `updatedAt` are set automatically.

`event_registrations` is unique on `(event_uid, user_id)` and `event_invites` on `(event_uid, email)`.
Both point at `events.uid`, and registrations at `users.id`, with cascading foreign keys, so deleting a draft also removes its invitations.

| Field                                              | Type                                                               | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`, `description` | `string` (trimmed; `name` required, `description` required unless `status` is `draft`) | See "Drafts and publishing rules" |
| `uid`                                              | `string` (required, unique URL-safe slug)                          | The final path segment for the event's KarmaCircle page at `/events/:uid`; it is not an external website URL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `hostUsername`, `hostName`                         | `string` (required)                                                | **Set by the server** from the authenticated caller's own account - never accepted from the request body (see below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `organizerHandle` | `string` (required), foreign key to `organizations.handle`, indexed | The organization that owns the event, set by the server from the host's own record (never from the request body). `createEvent()` rejects a non-organization host (`403 NOT_AN_ORGANIZATION`). It is the one ownership rule, and what an organization's public profile queries by |
| `coverImage` | `string?` (trimmed) | Required to publish, see "Drafts and publishing rules" |
| `mode`                                             | `"Online" \| "Offline" \| "Hybrid"` (required, `enum`) | Where it happens. **`Hybrid` (November 2026, PG-10)** has a venue and a live stream, so it needs the in-person fields and the online ones and keeps both sets of notes. A check constraint limits the column to these values |
| `address`, `city`, `state`, `country`, `mapIframe` | `string?` (trimmed)                                                | Offline events require address, city, state, and country; the legacy `mapIframe` field remains optional and is not rendered by event detail                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `platform`, `platformLink` | `string?` (trimmed) | A published Online or Hybrid event requires a platform and an absolute HTTP or HTTPS meeting URL; drafts and Offline events do not. `platformLink` is private, see "Meeting link privacy" |
| `startTime`, `endTime`, `startDate`, `endDate`     | `Date` (all required)                                              | Four separate date/time fields rather than two combined datetimes — see the frontend's own event-creation spec for how its date/time pickers populate these                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `isGovernmentSponsored`                            | `boolean`, default `false`                                         | **September 2026.** A trust badge, not a real government API integration — mirrors `Organization.verified` exactly: server/seed-set only, absent from `createEventSchema` entirely, so a client-supplied value is silently stripped by Zod before it ever reaches `event.service.ts` (see `tests/events.test.ts`). Letting an event's own creator self-declare government backing would be trivially fake-able, which is the whole reason `Organization.verified` isn't client-writable either                                                                                                                                                        |
| `access` | `open` \| `approval` \| `invite`, default `open` | **November 2026 (PG-4).** Who can join. Organizer-settable on create and edit |
| `waitlistEnabled`                                  | `boolean`, default `true`                                          | **November 2026 (PG-14).** Whether a full event takes a waitlist. Organizer-settable on create and edit |
| `capacity`                                         | `number?` (integer, 1 to 100000)                                   | **November 2026 (PG-5).** Most people who can join; absent means no limit. Settable on create and edit (`null` removes it on edit)                                                                                                                                                                                                              |
| `registrationCount` | `number`, default `0` | **November 2026 (PG-5).** How many registrations are `going`. Changed only in a transaction that holds the event's row lock, so it cannot drift or let the last spot go twice. Setting a capacity recounts it; the web shows going and spots left only when a capacity exists |
| `status`                                           | `"draft" \| "published" \| "cancelled"`, default `"published"`   | **November 2026 (PG-2, PG-15).** Where the event is in its life. A **draft** is saved but visible only to its own organization; **published** is public; **cancelled** stays public with a badge. Postponed is still to do. Create may send `draft` or `published`; after that only the publish, unpublish and cancel routes change it (an edit body with `status` is a `400`) |
| `cancelledAt`                                      | `Date?`                                                            | Set when `status` becomes `cancelled`, never cleared (there is no reinstate)                                                                                                                                                                                                                                                                  |
| `timezone`                                         | `string?` (an IANA name such as `Asia/Kolkata`, or `UTC`)           | **November 2026 (PG-11).** Which clock the organizer meant. `startTime` and `endTime` are exact instants either way; this does not move them. Validated against the runtime's own timezone database (`isValidTimeZone`) and only the full `Area/Location` form is accepted (legacy abbreviations such as `IST` are refused because they are ambiguous). Optional, so older events and clients keep working; the web form always sends one. Editable, never removable (`null` is a `400`) |
| `eventType`                                        | `"volunteering" \| "fundraiser" \| "workshop" \| "awareness" \| "meetup" \| "cultural" \| "other"`? | **November 2026 (PG-9).** What kind of event it is. Optional in the API for compatibility with older events and clients; the web form requires it. No `hackathon` value: whether hackathons are an event type is still decided in PG-27 |
| `tags`                                             | `string[]` (lower-case, trimmed, de-duplicated, at most 8, each at most 30 characters) | **November 2026 (PG-9).** Free-text tags. The directory search matches them; `[]` clears them on edit. Counting is on what was submitted, so a ninth tag is refused even if it repeats an earlier one |
| `about`                                            | `string[]?`                                                        | Long-form paragraphs for the detail page's "About this event" section                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `agenda`                                           | `{ time, title, detail? }[]?`, `jsonb`                      | The timeline/run-sheet. `time` is a pre-formatted wall-clock label ("9:00 am"), not a `Date` - a schedule is written in the event's own timezone, and converting it to a reader's own would be actively wrong for anyone reading from elsewhere                                                                                                                                                                                                                                                                                                                                                                                                       |
| `bringAlong`                                       | `string[]?`                                                        | What an attendee should turn up with, or be ready for                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `gettingThere`                                     | `string?`                                                          | Offline and Hybrid events - directions, alongside `address`/`city`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `linkDelivery`, `joinRequirements`                 | `string?`                                                          | Online and Hybrid events - how/when the join link reaches an attendee, and anything they need ready before joining                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `cost`                                             | `{ amount, currency, note? }?`, `jsonb`                     | Absent means free, which is nearly every event on the circle - never set `amount: 0` for a free event; omit the field entirely instead                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `fundraiser`                                       | `{ purpose, goal, raised, currency, supporters }?`, `jsonb` | The money an event is raising alongside the volunteering, if any - same vocabulary as `Organization.fundsRaised`/`fundsGoal`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `languages`                                        | `string[]?`                                                        | Languages the session is actually run in                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `minimumAge`                                       | `number?`                                                          | Set only where there's a real restriction                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `contactEmail`                                     | `string?`                                                          | Shown on the detail page's join panel                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

**Capacity (November 2026, PG-5).** An event can carry a `capacity`.
Join, leave, approve, decline, check-in and invite each run in one transaction that first locks the event row (`select ... for update`), so those changes to one event happen one at a time.
The event cannot be filled, cancelled or taken offline halfway through any of them.
A full event answers `409 "This event is full."` or waitlists the person.
An attendee who is already registered still gets `200 alreadyJoined` from a full event.
Leaving gives a spot back (never below zero).
`GET /events` returns `capacity` and `registrationCount` with every event; the count is an aggregate, never identities.

**Public reads remain unauthenticated, while joining requires `requireAuth`.**
`POST /events/:uid/join` stores one registration per event and authenticated user and, depending on the event's access level, makes the person going, pending or waitlisted (see "Access levels, requests, the waitlist and invitations" below); it blocks past events, and sends a confirmation email to the account email only to a person who is going, and only in production.
In development and test, delivery is suppressed: `emailSent` is `false` and so is `emailFailed`.
In production `emailSent: true` means the confirmation was queued with the registration; the worker sends and retries it, so `emailFailed` is always `false`.
Edits, cancellations, declines and new requests also send email (see "Emails").
A new registration of a person who is going emails the organization owner (see `POST /events/:uid/join`).
The separate organization dashboard aggregates registration counts but does not return attendee identities.
The full-page frontend form at `/organization/events/new` calls this `POST /events/create`; the API independently enforces organization account access.
See the frontend's [event lifecycle reference](../../../../docs/specs/events.md#event-lifecycle-agent-reference) and [API contract map](./api-contract.md).

## Meeting link privacy

`platformLink` is returned only when the caller is the organization that hosts the event, or holds a registration for it with status `going`.
Everyone else gets the event without the field: signed-out visitors, signed-in people who have not joined, `pending`, `waitlisted` and `declined` people, invited people who have not joined, and other organizations.
`platform`, `linkDelivery` and `joinRequirements` stay public.

One door keeps this true: `presentEvents` and `presentEvent` in `event.presenter.ts` drop the link from every event and put it back only for the callers above.
Every response that carries an event goes through them: `GET /events` (single by `uid` or `slug`, and every list including `?host=`), `GET /events/mine`, `GET /events/invitations`, and the create, edit, publish, unpublish and cancel responses.
An `IEvent` still holds the link, so a new route that returns events must use them too.
A list costs the same number of queries as one event (the viewer, their organization, and one registration query).
The organization dashboard builds its event rows field by field and leaves the link out.
The confirmation, invitation and update emails do not contain the link either.
`tests/events-link-privacy.test.ts` covers each viewer on each read.

## Upcoming and past

An event is **upcoming until it ends**: `period=upcoming` is `endTime >= now`, so an event that is running now is included, and `period=past` is `endTime < now`.
This applies to `GET /events` and `GET /events/mine`.
Order is still by `startTime`.
Joining, leaving and invitations are separate rules and still close when the event **starts** (`startTime`).
`tests/events-ongoing.test.ts` covers both sides.

## Drafts and publishing rules

A **draft** needs only `uid`, `name` (10 to 80 characters, trimmed), `mode`, and `startTime`, `endTime`, `startDate` and `endDate`.
The end must follow the start, and a new start must be in the future, exactly as for a published event.

`description`, `coverImage`, `address`, `city`, `state`, `country`, `platform` and `platformLink` are optional on a draft.
For these eight fields an empty or all-space string, or `null`, means "not provided": create stores nothing, and edit clears the stored value.
A value that **is** provided must still pass its own rules: `description` at most 200 characters (it may be shorter than 20), `coverImage` an https image link, the venue and platform maximum lengths, and a `platformLink` that is http or https when the mode uses it.
Other optional fields keep their own rules, so send them as `null` or leave them out instead of sending an empty string.

**Publishing** also requires:

- a `description` of at least 20 characters;
- a `coverImage`;
- for `Offline`: `city`, `state`, `country` and `address`;
- for `Online`: `platform` and `platformLink`;
- for `Hybrid`: all six.

The publishing rules apply to `POST /events/create` with `status: "published"` or no status, and to `POST /events/:uid/publish`.
`PATCH` of a published event keeps it complete: the mode's fields must be present after the edit, and a `description` or `coverImage` that the edit **sends** must not be blank (and a description must reach 20 characters).
An older published event saved without a cover, or with a short description, can therefore still have other things edited.
`PATCH` of a draft uses the draft rules.

A failure is `400 { message: "Validation failed", errors: [{ path, message }] }`.
Errors are listed in this order: `description`, `coverImage`, `endTime`, `startTime`, `city`, `state`, `country`, `address`, `platform`, `platformLink`.
A field the schema itself rejects (for example a name that is too short, or a value over its maximum length) is listed first, and if a required field is missing altogether, or a value has the wrong type, only the schema's errors are returned.
Messages for a missing field:

| `path` | create or publish | edit of a published event |
| --- | --- | --- |
| `description` | Add a description before publishing | A published event needs a description |
| `coverImage` | Add a cover image before publishing | A published event needs a cover image |
| `city` | Add a city before publishing | A published event needs a city |
| `state` | Add a state before publishing | A published event needs a state |
| `country` | Add a country before publishing | A published event needs a country |
| `address` | Add an address before publishing | A published event needs an address |
| `platform` | Add a platform before publishing | A published event needs a platform |
| `platformLink` | Add a meeting link before publishing | A published event needs a meeting link |

A description under 20 characters reads "Description should be between 20 and 200 characters" in every case.
`tests/events-draft-rules.test.ts` covers these rules.

## Changes at the same time

Every change to an event's status or editable fields moves its `version` on, and `updateEvent`, `publishEvent` and `unpublishEvent` write only if the version is still the one they read (`saveEvent`).
This keeps the rules a change was judged by true when it lands, so a draft cannot be published while another request is emptying it, and an edit or unpublish that read the event before a cancel cannot overwrite the cancellation.
The loser gets `409 "This event just changed. Reload and try again."` and queues no email.

- `cancelEvent` is one conditional update; losing it is the same `409`.
- `deleteDraft` deletes only while the event is still a draft, and answers the same `409` otherwise.
- `scripts/migrate-event-covers.ts` moves the version on when it replaces a cover.
  Any new direct update of the status or an editable field must do the same.
- Join, leave, approve and decline deliberately leave the version alone, so people joining never make an organizer's save fail.
  They are serialised by the event's row lock instead (see Capacity above), which an organizer's save also takes.

`tests/events-concurrency.test.ts` forces each interleaving.

## Emails

All event email is written in `src/config/mailer.ts`, escapes every value a person typed, and is sent by the worker, not by the request (see [jobs.md](./jobs.md)).
`event.notifications.ts` is the one door: a service makes its change inside `transactionWithEmails`, and each email it queues there is saved with the change or not at all.
The worker is woken after the commit.
Emails are queued in every environment; the worker sends them only in production.
Daily caps can drop a message before it is queued ([limits](./architecture.md#limits-against-abuse)); `emailSent` on a join does not reflect that.

| When | Who | Renderer |
| --- | --- | --- |
| A person goes straight in, or is approved | that person | `renderEventJoinConfirmation` |
| A person goes straight in | the organizer | `renderEventJoinOrganizerNotice` |
| A new `pending` or `waitlisted` registration | the organizer, linking to the attendee page, with the person's name and never their email | `renderEventRequestOrganizerNotice` |
| A person is invited | the invited address | `renderEventInvitation` |
| A published event is cancelled | everyone `going`, `pending` or `waitlisted` | `renderEventCancellations` |
| A published event's time, mode, venue or meeting link changes | everyone `going` | `renderEventUpdates` |
| A person is declined or removed | that person, only when the decline changed something | `renderEventDecline` |

An edit counts as a change only when what an attendee plans around is different: `startTime` or `endTime` (compared to the minute), `mode`, the venue (`address`, `city`, `state`, `country`) of an event that has one, or the meeting link of an event that has one.
Resending the same values, editing anything else, editing a draft, and clearing a leftover field the mode ignores queue nothing.
The update email says what changed (new times, new format, new venue, or that there is a new meeting link) and links to the event page.
One message per recipient, never a shared `to` list; a long list is split into jobs of up to 100 messages.

## `event.service.ts`

- **`findByUid(uid)`** / **`findAll(filters, pagination)`** - privacy is applied when the result is presented (see "Meeting link privacy").
  `findAll` combines the optional filters (`host`, `search`, `period`, `mode`, `type`, `access`; see `GET /events`), sorts by `startTime`, then creation time, then `id`, and counts with the same filter.
- **`createEvent(email, data)`** - `409 EVENT_UID_ALREADY_EXISTS` (`'Please choose another unique event uid !'`) if `data.uid` is taken.
  A pre-check answers the common case; the insert's `on conflict (uid) do nothing` is the real guard against two organizers submitting the same address at once.
  Looks up the caller by `req.auth.email` (`401 UNAUTHORIZED` if the account is gone), answers `403 NOT_AN_ORGANIZATION` for a personal account and `400` for an account with no name, then uses `findOrCreateForOwner` so an organization account without a record gets one.
  `hostName`, `hostUsername` and `organizerHandle` come from the server; the same keys in the request body are ignored.
- **`joinEvent`**, **`leaveEvent`**, **`approveRegistration`**, **`declineRegistration`**, **`setCheckIn`**, **`inviteByEmail`** - each runs in one transaction holding the event's row lock.
- **`listAttendees`**, **`exportAttendeesCsv`**, **`listInvites`**, **`revokeInvite`**, **`getRegistrationStatus`** - host or caller scoped reads and the invite removal.
  `updateEvent` applies `capacity` while holding the lock: a number recounts the people going and refuses a lower limit.
- **`findHostedSummary(handle, listSize)`** - the events half of the organization dashboard.
- **`updateEvent(email, uid, data)`** / **`cancelEvent(email, uid)`** (November 2026, PG-1 and PG-2) - both start with `findManagedEvent` (event exists, caller is an organization, caller hosts it by `organizerHandle`) and `assertEventStillOpen` (`409` for a cancelled or ended event).
  `updateEvent` merges the body onto the stored event, re-checks the rules for its status with `assertEventRules` (a future start is required only if `startTime` changed), clears the other mode's fields, saves, queues the update email when something the people going plan around moved on a published event, and returns the saved event.
  `cancelEvent` flips `status` and sets `cancelledAt` in one conditional update, so two simultaneous cancels cannot both succeed and email everyone twice (see "Changes at the same time").
  `joinEvent` refuses a cancelled event.

## `PATCH /events/:uid` (edit)

**November 2026 (PG-1).** `requireAuth` → `validate(eventUidParamsSchema,
"params")` → `validate(updateEventSchema)` → `eventController.updateEvent`.
Only the organization that hosts the event can call it.

- **Body:** any non-empty subset of the create fields except `uid` and `status`: `name`, `description`, `coverImage`, `mode`,
  `startTime`, `endTime`, `startDate`, `endDate`, `city`, `state`, `country`, `address`, `mapIframe`, `platform`,
  `platformLink`, `timezone`, `eventType`, `tags`, `capacity`, `access`, `waitlistEnabled` and the optional detail
  fields listed under `POST /events/create`. Each present field follows the same rule as create.
  The schema is `.strict()`: an unknown key is a `400`, so a client can never
  slip in `isGovernmentSponsored`, `status`, or `hostUsername`, and sending
  **`uid` is a `400`** because the page address never changes (registrations
  point at it, see DB-5 in the events to-do list). An empty body is a `400`.
- **Cover image:** omit it to keep the current one. The web edit form only sends
  it when a new image was chosen. A new cover is an https link to an uploaded
  image (see "Cover images" below).
- **Cross-field rules** run in the service on the stored event merged with the body (`assertEventRules`, shared with create through `addEventRuleIssues` in `event.validation.ts`): the end must follow the start, an http(s) meeting link where the mode uses one, and the completeness rules for the event's status (see "Drafts and publishing rules").
  A **start time that is left alone may already be in the past** (an event in progress can still fix a typo), but a **new start time must be in the future** (`requireFutureStart` is only set when the body's `startTime` differs from the stored one).
  A failure is the usual `400 { message: "Validation failed", errors: [{ path, message }] }`.
- **Switching mode** drops the other mode's fields from the event: switching to
  Online clears `address`, `city`, `state`, `country`, `mapIframe` and
  `gettingThere`; switching to Offline clears `platform`, `platformLink`,
  `linkDelivery` and `joinRequirements`; Hybrid keeps both sets. A stale address
  is never stored but hidden.
- **Ownership** (`findManagedEvent`, shared with cancel): `404` for an unknown
  event, `401` if the token's account is gone, `403 NOT_AN_ORGANIZATION` for a
  personal account, `403 FORBIDDEN` for another organization's event. An event
  matches its host by `organizerHandle`.
- **Locked events:** `409 "A cancelled event cannot be edited."` and `409 "An
  event that has already ended cannot be edited."` (an event is editable until
  its `endTime`).
- **Success:** `200 { message: "Event Updated", event }` with the saved event.
  Existing registrations are untouched.
  The people going are emailed when the time, mode, venue or meeting link changed (see "Emails").

## `POST /events/:uid/cancel`

**November 2026 (PG-2).** `requireAuth` → `validate(eventUidParamsSchema,
"params")` → `eventController.cancelEvent`. Same ownership checks as edit.
Decided while Tamal was away, to be confirmed: a cancelled event **stays public
with a badge** instead of being removed, and there is **no delete route and no
reinstate** (drafts, added later, are the one thing that can be deleted).

- Sets `status: "cancelled"` and `cancelledAt: now`; `200 { message: "Event
  Cancelled", event }`.
- `409 "This event is already cancelled."` for a second cancel, and `409 "An
  event that has already ended cannot be cancelled."` once `endTime` has passed.
- **Effects elsewhere:** `GET /events` and `GET /events/mine` keep returning the event with `status: "cancelled"`; `POST /events/:uid/join` refuses it with `409 "This event was cancelled."` (checked before the access level); existing registrations are kept, so the event stays in each attendee's My Events.
  Everyone going, pending or waitlisted is emailed (see "Emails").

## `GET /events`

No auth. `validate(listEventsQuerySchema, "query")` —
`{ uid?, slug?, host?, search?, period?, mode?, type?, access?, page?, limit? }`
(pagination merged in from
[src/utils/pagination.ts](../../src/utils/pagination.ts), default
`page=1`/`limit=20`, capped at 100), and the controller reads **either**
`uid`/`slug` (`const eventUid = uid ?? slug`, `uid` wins if both are present).
If either is set: `findViewableByUid` → `404 NOT_FOUND` if none (or a draft the caller does not host), single event object
(`page`/`limit` accepted but ignored on this branch). Otherwise: the events as
`{ data, pagination }` - `eventService.findAll({ host, search, period, mode,
type, access }, { skip, limit })` runs the page query and a count in
parallel over the same filter, so `pagination.total` counts every matching event,
not the page size. The response shape is unchanged. **`host`**
(August 2026, matching widened September 2026) narrows that list to one host's
own events, matching `organizerHandle` or `hostUsername` (the same value for every event created here).
It backs the
frontend's Hosting view of My events and, new in September 2026, an
organization's public profile ("Events hosted"); the filter is server-side
precisely so a host with more events than one page still sees all of them (see
the frontend's [events.md](../../../../docs/specs/events.md)). The `slug` alias
exists because the frontend's `eventEndpoints`/route naming uses "slug" in some
places and "uid" in others for what is the same field on this side — see
[api-contract.md](./api-contract.md#event-responses) before assuming which query
param name a given frontend call site actually sends.

**Directory filters (November 2026).** All optional, all combinable with `host`
and with each other:

- **`search`** - trimmed, at most 100 characters; a blank value is ignored. A
  case-insensitive literal match (`ILIKE`, with `%` and `_` taken literally) on `name`,
  `city`, `hostName` or a tag. It is an unindexed scan.
- **Indexes (was DB-3):** `(start_time, created_at, id)` serves ordering for queries that include drafts or join from registrations.
  Public lists use a copy that also holds `end_time` and leaves drafts out, and count their totals from the partial `(end_time)` index.
  `(host_username, start_time, created_at, id)` and `(organizer_handle, start_time, created_at, id)` serve a host's list; `uid` is unique.
  Measurements and the reason there are two sort indexes: [db-performance.md](../../../../docs/db-performance.md).
  Pagination stays page and limit based, so lists use offset, not keyset, pagination.
- **`period`** - `upcoming` (`endTime >= now`, server clock, so a running event is included) or `past` (`endTime < now`).
  Left out, every event is returned.
- **`mode`** - `Online`, `Offline` or `Hybrid`.
- **`type`** (November 2026, PG-9) - one of the seven event kinds above; an event
  with no kind never matches it. The kind filter combines with every other filter.
- **`search`** also matches an event's **tags** (since PG-9).
- **Drafts** (November 2026, PG-15) are never in a list unless the signed-in
  caller is the organization named by `host`: `optionalAuth` (it never rejects)
  reads the `Token` cookie, and only then does that host's own list include its
  drafts. `GET /events?uid=` returns a draft only to its own organization and `404`
  to everyone else, including another organization.
- **`access`** - `open`, `approval` or `invite`, matched against the stored column,
  which is never empty (default `open`). Superseded, 2026-11-29: `open` and
  `approval` also matched older records with no `access` or with the retired
  `inviteOnly` flag; the PostgreSQL schema holds no such records.
- **`requestCount`** - on the host's own list only (the caller owns the `host`
  handle), each event also carries how many people are pending or waitlisted, from
  one grouped query for the page.
- **Order** - `startTime`, then creation time, then `id` (the tiebreaker, so a page boundary never
  repeats or skips an event), soonest first, except `period=past` (most recent
  first). A host-filtered list with no `period` is newest first, so a host with
  more events than one page keeps its newest and upcoming ones and loses its
  oldest; the web `byHost` call asks for `limit=100`. Any other list with no
  `period` is soonest first.
- **Paging** - `page` and `limit` as before: default `limit` 20, hard maximum
  100. The web directory asks for 12 per page.

The `uid`/`slug` single-event branch ignores all of these. Tests:
`tests/events-directory.test.ts` (period split and order, search by name, city
and host, literal handling of regex characters, blank search, filter
combinations, mode and access filters, `400`
for bad input, tied start times, totals, a page past the end, the 100 maximum,
the host filter, and a host with 21 events).

Every event the API returns carries `status` (`draft`, `published` or `cancelled`).
The list filters do not hide cancelled events: the directory and the host list show
them with a badge.

## `POST /events/create`

`requireAuth` → `validate(createEventSchema)` → `eventController.createEvent`.
`createEventSchema` is `uid` plus `editableEventShape`, the field set it shares with the edit schema (see `PATCH /events/:uid` above), then the shared cross-field rules with a required future start.
**`403 NOT_AN_ORGANIZATION` if the authenticated account isn't an organization** (see `event.service.ts` above) - every event needs a real organization behind it. Only the taken-`uid` pre-check runs before it.
The route allows 20 creates a day per account.
Required always: `uid`, `name`, `mode`, `startTime`, `endTime`, `startDate`, `endDate` (the four dates go through `z.coerce.date()`, so ISO strings or anything `Date`-constructible are accepted, not just already-`Date` values).
`description`, `coverImage` and the mode's fields are required to publish (see "Drafts and publishing rules").

**Validation rules (November 2026)**, mirroring the browser form
(`useEvent.ts`). A failure returns `400 { message: "Validation failed", errors:
[{ path, message }] }`, one entry per broken rule:

- `uid` - lowercase letters, numbers and single hyphens, and not a reserved
  word: `mine`, `new`, `create`, `edit`, `admin`, `api`
  (`RESERVED_EVENT_UIDS` in `event.constants.ts`; the browser keeps its own copy).
- `name` 10 to 80 characters; `description` at most 200, and at least 20 to publish.
  Both are trimmed before they are measured.
- `endTime` must be strictly after `startTime` (error path `endTime`).
- `startTime` must not be in the past (error path `startTime`). Owner decision:
  past events cannot be created. A test that needs a past or already-started
  event therefore writes it straight to the tables (`tests/helpers/records.ts`),
  and the seed scripts write to the tables too.
- `coverImage` - an https URL, at most 2048 characters: the link of an image
  uploaded through `POST /uploads/event-covers`, or one hosted elsewhere. A base64
  data URL is refused with "Upload the cover image and send its https link" (it is
  what used to put every image inside every event record, DB-1), and so are
  `http`, `javascript:` and `file:` links. In development and test only, an
  `http` link to this API's own `/uploads/files/event-covers/` is accepted too,
  because the local upload driver has no TLS. Events saved with a data URL before
  still read fine until `scripts/migrate-event-covers.ts` moves them.
- Maximum lengths: `city`, `state`, `country` 100; `address` 200; `platform` 60; `platformLink` 2048.
  `mapIframe` is still unbounded.
  Required to publish **only if `mode` is `Offline` or `Hybrid`** (`createEventSchema`'s `superRefine`): `city`, `state`, `country`, and `address` - each missing one adds its own Zod issue at that field's path, so a partially-filled offline event gets one `400` response listing every missing field at once, not just the first.
  The old `mapIframe` field remains optional for legacy records and is not part of the create form; event detail builds a map search link from the address.
  Online and Hybrid events require `platform` and `platformLink` to publish, so a **Hybrid** event needs all six fields and a `400` lists every missing one at once; the link must be http or https for both.
  `eventType` and `tags` are optional (see the model table).
  `access` is optional and defaults to `open`; `waitlistEnabled` is optional and defaults to `true`.
  `capacity` is optional (an integer from 1 to 100000; `null` is ignored on create).

**Optional detail fields (November 2026, PG-7).** The detail-page fields are now
accepted by create and edit through one shared shape (`detailShape` in
`event.validation.ts`). All are optional, and on edit `null` removes a scalar or
object field and `[]` clears a list:

| Field | Rule |
| --- | --- |
| `about` | up to 20 paragraphs, each trimmed, non-empty, at most **4000** characters (raised from 2000 in November 2026, PG-12). The text is stored exactly as typed; the web renders a small formatting set from it (bold, italic, http(s) links, lists) as React elements, never HTML, so the API does not sanitize and has no markup to strip |
| `contactEmail` | a valid email, at most 254 characters |
| `cost` | `{ amount, currency, note? }`: `amount` above zero and at most 10,000,000 (**zero is rejected**: absent means free), `currency` a 3-letter code (upper-cased), `note` at most 200; unknown keys rejected |
| `bringAlong` | up to 20 items, each at most 100 characters |
| `languages` | up to 10 items, each at most 40 characters |
| `minimumAge` | an integer from 1 to 120 |
| `agenda` | up to 30 rows of `{ time (1 to 30), title (1 to 100), detail? (at most 200) }`; unknown keys rejected |
| `gettingThere` | at most 500 characters, **Offline and Hybrid events** |
| `linkDelivery`, `joinRequirements` | at most 300 characters each, **Online and Hybrid events** |

Only the chosen mode's notes are kept: `createEvent` and `updateEvent` drop
`gettingThere` from an Online event and `linkDelivery` and `joinRequirements`
from an Offline one. **Still not accepted:** `isGovernmentSponsored` (a
server-only trust badge, silently stripped on create and a `400` on edit) and
`fundraiser` (waiting on the money decision, PG-26); both are written by the seed
script directly. A duplicate `uid` is
`409` (see `createEvent` above), including the race where two requests pass the
pre-check together. On success:
`201 { message: "Event Created", savedEvent }` — note this response's top-level
shape (`message` + `savedEvent`, not `message` + `user`/`event`) is unique to
this route; every other module's create/success response in this API uses a
different key name for the payload (compare `users`' `user`, `products`' bare
object).

## `POST /events/:uid/join`

Requires `requireAuth`; registration identity and confirmation destination come from the authenticated account, never the request body.
Returns `404` for an unknown event or a draft, `409` for a cancelled event, and `409` once `startTime` has passed.
The organization that hosts the event gets `409 "You are hosting this event."`; other organizations may join.
An attendee who is already registered then gets `200 alreadyJoined` with the standing they hold, or `403` if the organizer declined them (an invitation settles a request that is not yet `going`, see below).
Otherwise an invite-only event without an invitation is `403`, and a full event without a waitlist is `409 "This event is full."` (see Capacity above).
The row lock and the unique `(event_uid, user_id)` constraint make the write idempotent across retries and concurrent clicks.
**A new registration of a person who is going also emails the organization owner** (`renderEventJoinOrganizerNotice`: the attendee's name and the running total, never their email; a new request or waitlist spot queues `renderEventRequestOrganizerNotice` instead), and the owner is found from `organizerHandle`.
There is no opt-out or digest yet, so a very popular event sends one email per registration.
A new registration returns `201`, with `joined: true` only when the person is `going`; an existing one returns `200` with `alreadyJoined: true` and both email flags `false`.
`emailFailed` is kept for clients and is always `false` now that the worker sends (see [jobs.md](./jobs.md)).
Superseded: a confirmation that fails to send no longer concerns this request; the worker retries it.

## `DELETE /events/:uid/registration` (leave)

**November 2026 (PG-3).** `requireAuth` → `eventController.leaveEvent`. Removes
the caller's own registration and gives the spot back (`releaseSpot`, which never
takes `registrationCount` below zero). `200 { message: "You left this event.",
joined: false }`. `404` for an unknown event, `404 "You are not registered for
this event."` if they were not registered, `409` for a person the organizer declined, `401` without sign-in, and `409`
once the event has started (a registration from then on is a record of who was
there). A **cancelled** event can still be left, so an attendee can clear it from
My Events. The same person can join again afterwards if there is room.

## `GET /events/:uid/attendees`, check-in and CSV export

**November 2026 (PG-6).** All three are host only (same ownership checks as edit:
`401`, `403 NOT_AN_ORGANIZATION` for a personal account, `403 FORBIDDEN` for
another organization, `404` unknown event). The public never sees attendee
identities.

- **`GET /events/:uid/attendees`** - `?page=&limit=` (default 20, maximum 100) and
  an optional `search` (at most 100 characters, a literal case-insensitive match
  on name or email, `%` and `_` taken literally). `status` is `going` (default), `pending`, `waitlisted`,
  `declined` or `all`. Registrations oldest first. Returns
  `{ event: { uid, name, status, capacity, access, waitlistEnabled }, data: [{ id, name, email, joinedAt,
  status, note, decidedAt, checkedIn, checkedInAt }], pagination, summary: { registered, checkedIn,
  pending, waitlisted, declined } }`; `pagination.total` counts the matches and `summary` counts the whole
  event (`registered` is the people going).
- **`PATCH /events/:uid/attendees/:registrationId`** - body `{ checkedIn: boolean }`
  (strict). `registrationId` must be a UUID (`400` otherwise),
  and must belong to this event (`404` if not). Checking in someone already
  checked in keeps the original `checkedInAt`; `checkedIn: false` unsets it. A
  **cancelled** event answers `409 "A cancelled event has no check-in."`, and a person who is not going
  `409 "Only people who are going can be checked in."`.
  Returns `{ attendee }`.
- **`GET /events/:uid/attendees/export`** - every registration as
  `text/csv; charset=utf-8` with `Content-Disposition: attachment;
  filename="<uid>-attendees.csv"`, columns Name, Email, Registered at (ISO),
  Checked in, Checked in at, Status, Note. Every cell is quoted, and a cell that starts with
  `=`, `+`, `-`, `@`, a tab or a carriage return is prefixed with `'` so a
  spreadsheet cannot run attendee-controlled text as a formula.

A registration's `checked_in_at` is empty until the person is checked in.

## Timezone (November 2026, PG-11)

`timezone` is optional on create and edit (`z.string().trim()`, at most 64 characters,
refined by `isValidTimeZone`: `UTC` or an `Area/Location` name that
`Intl.DateTimeFormat` accepts). A bad name is a `400` on path `timezone`. It never
changes `startTime` or `endTime`; the web form reads its date and time pickers in the
chosen zone and sends the resulting instants. `GET /events` returns it with every
event that has one. The join confirmation email (`renderEventJoinConfirmation`) writes
the start in the event's own zone with the zone named ("10:00 AM GMT+5:30") when
there is one, and in UTC with the old " UTC" suffix when there is not or the stored
value is unusable. `tests/events-timezone.test.ts` covers the validator,
saving, the instants staying exactly as sent, optional, invalid values, trimming,
editing, an older event gaining a zone, an untouched zone, and `null` refused;
`tests/mailer.test.ts` covers the email.

## `POST /events/:uid/publish`, `POST /events/:uid/unpublish`, `DELETE /events/:uid` (drafts)

**November 2026 (PG-15).** All three are host only (same checks as edit). The model
is: a draft is a saved event only its organization can see; publishing it makes it
public; a published event can go back to a draft while nobody has registered; a
draft can be deleted. A published event is never deleted, only cancelled.

- **`POST /events/:uid/publish`** - draft to published.
  The event must pass the publishing rules (`assertEventRules` with `stage: "publish"` and a required future start; see "Drafts and publishing rules"), so a bare draft gets a `400` listing everything it still needs, and a draft whose start has since passed is a `400` on `startTime`.
  `409` if it is already published or cancelled.
  `200 { message: "Event Published", event }`.
- **`POST /events/:uid/unpublish`** - published to draft. `409` if it is already a
  draft, cancelled (`"This event is already cancelled."`) or ended (`"An event that has already ended cannot go back to a draft."`), and **`409 "N people have already registered, so this
  event cannot go back to a draft. Cancel it instead."`** once anyone has
  registered. `200 { message: "Event Unpublished", event }`.
- **`DELETE /events/:uid`** - deletes a **draft** for good (`200 { message: "Draft
  Deleted" }`); a published or cancelled event is `409 "Only a draft can be
  deleted. Cancel a published event instead."`. The page address is free again.
- **Cancelling a draft** is `409` (there is nothing public to cancel; delete it).
- **A draft cannot be joined, left or checked** by anyone: the join, leave and
  registration-check routes answer `404` for it (`findPublicByUid`), as if it did
  not exist. It is not counted or listed on the organization dashboard.
- **Creating** takes an optional `status` of `draft` or `published` (default published); a draft needs far less (see "Drafts and publishing rules").

## `GET /events/:uid/registration`

Requires `requireAuth`; looks up only the caller's standing and returns
`{ joined, status, invited }` (see "Access levels" below). Event detail calls this
after loading when Redux reports an authenticated session, so returning attendees
see the registered state without exposing attendee data publicly. An unknown event
or a draft returns `404`.
Superseded: the response was once only `{ joined }`.

## `GET /events/mine`

Requires `requireAuth`; resolves the caller from the auth cookie and returns only events linked to that user's saved registrations as `{ data, pagination }`.
Accepts shared `page`/`limit` parameters (default page 1, limit 20, max 100) and `period=upcoming|past` (default `upcoming`).
Upcoming events have `endTime >= now` (including one running now) and sort by `startTime` ascending; past events have `endTime < now` and sort by `startTime` descending.
The endpoint does not accept a user identifier and never returns registration attendee details.
`userId` is `users.id`. An index on `user_id` serves this attendee lookup, alongside the unique `(event_uid, user_id)` constraint and the `(event_uid, status, created_at, id)` index for the attendee list.

## Access levels, requests, the waitlist and invitations (November 2026, PG-4 and PG-14)

This replaces the old `inviteOnly` flag, which was only a label that made every
join answer `403`. An event has an **access level** (`access`) and a registration
has a **status**.

- **Access levels.** `open`: anyone signed in joins. `approval`: anyone can ask
  and the organizer approves or declines each person. `invite`: only emails the
  organizer invited can join (still listed in the directory). A person who is
  invited joins straight in on any level.
- **Registration status** (`event_registrations.status`, never empty, default `going`).
  `going` holds a spot and counts in `registrationCount`.
  `pending` (asked to join an approval event), `waitlisted` (the event was full) and `declined` hold no spot.
  A declined person cannot ask again; only the organizer can approve them later.
  `note` (up to 300 characters after trimming, `joinBodySchema`) is stored when a new request or waitlist spot is created, and shown on the attendee list.
  A blank note is not stored, and asking again does not change an earlier note.
- **`POST /events/:uid/join`** (optional body `{ note? }`, ignored when the person goes straight in): an invited email becomes `going`, on any level, even when full and past the capacity, and marks the invitation used; an `invite` event without an invitation is `403`; an `open` event takes a spot, or waitlists the person when full and `waitlistEnabled`, or answers `409 "This event is full."` when the waitlist is off; an `approval` event makes the person `pending`, or `waitlisted` when it is already full and the waitlist is on.
  Response: `{ message, joined, status, alreadyJoined, emailSent, emailFailed }` (`201`, or `200` for a repeat).
  Only a person who is going gets the confirmation and the organizer's joined notice; a new request or waitlist spot emails the organizer a request notice.
- **Waitlist.** Promotion is manual: nobody moves up when a spot opens or the
  capacity is raised. Approving or moving someone up on a full event is allowed and
  goes past the capacity (Full is a soft limit, and the page shows no spots left,
  never a count past the cap).
- **`POST /events/:uid/attendees/:registrationId/approve`** and **`/decline`** (host only, `requireAuth`): approve moves a pending, waitlisted or declined person to `going` and takes a spot (idempotent for someone already going), and queues them the join confirmation; decline sets `declined`, releases the spot if they were going and clears their check-in.
  The declined person is emailed, unless they were already declined.
  `409` for a cancelled event (`"This event was cancelled."`) and for either action after the event ended (`"This event has already ended, so who is going can no longer change."`), `404` for an unknown registration, `403` for anyone but the host.
  Response `{ attendee }`.
- **`GET /events/:uid/attendees?status=`** (`going` by default, or `pending`,
  `waitlisted`, `declined`, `all`) lists that status; `event` now carries `access`
  and `waitlistEnabled`, each attendee carries `status` and `note`, and `summary`
  adds `pending`, `waitlisted` and `declined` next to `registered` and `checkedIn`.
  The CSV export and check-in apply to people who are going.
- **Invitations.** `POST /events/:uid/invites` `{ emails: string[] }` (1 to 50, at
  most 200 per event; lower-cased, de-duplicated) saves an `event_invites` row per new
  email and emails each one (`renderEventInvitation`, queued).
  Emails already invited, or already holding a registration for the event, are
  skipped and reported: `{ invited, skipped: [{ email, reason }] }` with
  `already-invited` or `already-registered` (to settle someone who already asked,
  the organizer approves them instead).
  One account may send 50 invitations a day and all accounts together 60; past that the request is `429` and saves nothing.
  `409` for a draft ("Publish the event before inviting people."), a cancelled event ("This event was cancelled."), and once `startTime` has passed ("This event has already started, so you can no longer invite people."), because joining closes then. `GET /events/:uid/invites` lists them (`{ id, email, invitedAt, joined }`)
  and `DELETE /events/:uid/invites/:inviteId` takes back an unused one (`409` once
  the person joined through it). All host only. The invited person must sign in
  with that exact email.
- **`GET /events/invitations`** (signed in; `{ data, pagination }`) lists the published events that have not started that the caller is invited to and holds no registration for: what the "Invited" tab of My Events shows.
  Soonest first, `?page=&limit=` (default 20, maximum 100).
  `platformLink` is not included (unless the caller's organization hosts the event).
- **`GET /events/:uid/registration`** now returns `{ joined, status, invited }`:
  `status` is `going`, `pending`, `waitlisted`, `declined` or `none`, `invited`
  says an unused invitation exists, and `joined` is true only for `going`.
- **`GET /events/mine`** lists an event for a person who holds any registration
  and adds `registrationStatus` to each row.
- **Leaving.** `DELETE /events/:uid/registration` works for going, pending and
  waitlisted people (a spot is released only when they were going); a declined
  person gets `409`.
- **Tests:** `tests/events-access.test.ts` (the levels, requests, notes,
  approve and decline, the waitlist, invitations, host-only and cancelled rules).

## Cover images (November 2026, DB-1)

A cover used to be saved as a base64 string inside the event document, so the
directory list sent every image of every event. Now the image lives in object
storage and the event keeps only its https link. The upload endpoints are in the
`uploads` module (`src/modules/uploads/`), documented in
[api-contract.md](./api-contract.md).

- **Flow:** the organizer's browser calls `POST /uploads/event-covers` with the
  file's type and size, gets an upload ticket, sends the bytes straight to storage
  (never through this API: a serverless function cannot take a body that large),
  and puts the resulting link in `coverImage` when it creates or edits the event.
- **Production** uses Vercel Blob. The ticket is a short-lived client token that
  allows one pathname (`event-covers/<uuid>.<ext>`), one content type and 5 MiB.
  It needs `BLOB_READ_WRITE_TOKEN` (a public Blob store) in the API's environment.
  Without it a production API answers `503` to a ticket request.
- **Development and test** use the local disk when there is no token: the ticket
  is a signed URL on this API, the bytes go to `UPLOADS_DIR` (default `.uploads`,
  ignored by git) and are served from `/uploads/files`. The signed ticket fixes the
  file name and image type, and the real bytes must match that type (checked by
  their first bytes), so nothing but one of the four image types can be written.
- **Moving old covers:** `scripts/migrate-event-covers.ts --dry-run` lists events
  whose cover is still a data URL, and `--confirm` uploads each to Blob and
  replaces it with the link. It is safe to run twice and never overwrites a cover
  that changed while it ran. It needs `DATABASE_URL` and `BLOB_READ_WRITE_TOKEN`.
- **Tests:** `tests/uploads.test.ts` (tickets for both drivers, the local upload
  and its checks, serving, an event keeping the link) and
  `tests/cover-migration.test.ts` covered the move script against MongoDB and is excluded since the port.

## Tests

These suites were moved to PostgreSQL on 2026-11-29, and the Jest suite passed in CI that day; see [testing.md](./testing.md).
`tests/event-indexes.test.ts` and `tests/cover-migration.test.ts` are excluded.

`tests/events.test.ts` covers create, list, host filter, the create-validation rules above (valid and invalid values, boundaries, and two creates racing for one address), join, the registration check, and `/events/mine`.
Its "join rules and My Events" block covers: joining an invite-only event without an invitation (`403`), an already-started event (`409`), an unknown event (`404`); the registration check for an unknown event (`404`), for a known event not joined (`{ joined: false }`) and without sign-in (`401`); and `/events/mine` defaulting to upcoming, `period=past` order, paging for both periods, a page past the end, `limit=101` and an unknown `period` returning `400`, and one attendee's registrations never showing for another.
Order of checks in `joinEvent`: event not found (`404`), attendee not found (`401`), cancelled (`409`), already started (`409`), already registered (`200`, or `403` if the organizer declined them; an invitation turns a request that is not `going` into `going`), invite-only without an invitation (`403`), then the capacity, so a cancelled event always answers `409 "This event was cancelled."`, an invite-only event that has also started answers `409`, and a full event still reports "already joined" to its own attendees.
`tests/events-directory.test.ts` covers the list filters (see `GET /events`).
`tests/events-link-privacy.test.ts`, `tests/events-ongoing.test.ts`, `tests/events-draft-rules.test.ts` and `tests/events-emails.test.ts` cover the sections of the same names above.
`tests/events-hybrid.test.ts` (PG-10) covers a Hybrid event needing both field sets (each missing field named), the link rule, both sets of notes kept, editing Online or Offline into Hybrid (and the missing fields it asks for), Hybrid into Online or Offline dropping the other side, an untouched Hybrid edit, the three-way mode filter and an unknown mode.
`tests/events-types.test.ts` (PG-9) covers saving a kind and tags (lower-cased, trimmed, de-duplicated), every invalid kind and tag, all seven kinds, the eight-tag limit, editing and clearing, the kind filter (alone, with the mode, leaving untyped events out, unknown kind) and the tag search.
`tests/events-drafts.test.ts` (PG-15) covers saving a draft and the status values refused, who can see one (visitor, another organization, the owner, the host list, an invalid cookie), drafts being unjoinable, off the dashboard and editable, publish (including a stale start and the `409`s), unpublish (including the registration rule) and deleting a draft.
`tests/events-capacity.test.ts` covers leaving (removes the registration and My Events entry, can rejoin, only the caller's own, `404` twice, `401`, `409` after the start, still allowed on a cancelled event) and capacity (optional, validation, counting, refusing when full, a repeat join not counted twice, a freed spot reused, the counter never below zero, returned publicly, and edit: set and recount, below the registered, equal, removal with `null`, invalid, untouched).
`tests/events-attendees.test.ts` covers the attendee list (order, totals, paging, search, `401`, `404`, `403` for a personal account and another organization, never on public routes), check-in (idempotent, undo, bad id and body, another event's registration, cancelled, guards), the CSV (content, formula neutralizing, host only) and the organizer notice (sent per new registration, not for a repeat or refused join).
`tests/events-details.test.ts` covers the optional details: create, null ignored on create, mode-specific fields, the server-only badge and fundraiser, every validation rule, trimming, and edit (add, clear with `null` and `[]`, untouched, validation, mode switch).
`tests/events-manage.test.ts` (November 2026) covers edit and cancel: a new event is `published`; edit changes only the sent fields, keeps or replaces the cover, rejects a bad cover, `uid`, an unknown key such as `isGovernmentSponsored`, an empty body, bad lengths, an end not after the start, a new start in the past and a mode change missing its fields; a running event can fix a typo, mode switches drop the old fields both ways, a non-http link is rejected, registrations survive an edit, `401`, `404`, `403` (personal account, another organization) and `409` (cancelled, ended) are checked.
Cancel marks the event and keeps it public and in My Events, blocks new joins with `409`, answers `409` to a second cancel or an ended event, checks `401`, `404` and `403`.
See [testing.md](./testing.md) for counts.

## What's known-broken here

See [known-issues.md](./known-issues.md#events). The frontend's broken
profile-editor copy remains retired; both live creation entry points use the
full-page form and this route.

## Refreshing local demo events

Demo event dates are relative to when the seed script runs, so an old seed can
leave the default Upcoming view empty even while the API returns events. From
`apps/api`, run `pnpm exec tsx scripts/seed-demo-data.ts --events-only` to
refresh only the known demo event records in the configured database. This
upserts the demo events with fresh relative dates, including future and past
examples, without changing users, organizations, products, reports, or non-demo
events. The directory keeps its normal date filters; past records belong under
Past.
