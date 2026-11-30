# Users Module

[src/modules/users/](../../src/modules/users/) - look up a user by username (or list all individuals), and let the authenticated user update their own profile. Owns the `users` table, which is also the backing store for `organizations`, `directory`, `auth`, `events` (host lookup), and `products` (cart writes).

## The `users` table is shared across modules

[user.model.ts](../../src/modules/users/user.model.ts) holds **both individuals and organizations** in one table, told apart by `user_type` (`"individual"` or `"organization"`, enforced by a check constraint).
`toUserType(value)` turns whatever a client sent into one of the two: anything but exactly `"organization"` is an individual.

Services pass a user around as `IUser`, in which an unfilled field is absent rather than `null`.

| `IUser` field | Column | Notes |
|---|---|---|
| `id` | `id` uuid, primary key | Returned to clients only as `_id` on the lookup and list routes |
| `userType` | `user_type`, indexed with `created_at` | Defaults to `individual` |
| `userName` | `user_name`, **unique** | A lost signup race is a `409` |
| `name`, `phone`, `description` | text | Optional |
| `email` | `email`, **unique** | The identity field the JWT carries, see [auth.md](./auth.md); compared exactly, case included |
| `profilePicture` / `bannerPicture` | text | URLs |
| `password` | text | bcrypt hash; **never** in a response |
| `address` | `address` jsonb | `{ line1?, line2?, city?, state?, country?, pincode? }`, replaced as a whole by an update |
| `config.hasCompletedProfile` | `has_completed_profile` | Set `true` only by `PATCH /user/complete` |
| `cart` | `cart` jsonb | `{ _id, id }[]`; `id` names the product. Appended to by [products.md](./products.md), never removed from |
| `tokenVersion` | `token_version` | Session revocation counter, see [auth.md](./auth.md#signtoken-and-session-revocation). Never in a response |
| `resetPasswordToken` / `resetPasswordExpires` | text, indexed / timestamptz | SHA-256 of the emailed single-use token and its 1 hour expiry; cleared by any password change. Never in a response |
| (none) | `created_at` | Gives the list routes a stable, oldest first order. Never in a response |

Modules reading or writing accounts do it through `user.service.ts`: `users` (this file), `auth`, `organizations`, `directory`, `events`, `uploads` and `products`.
The one exception is the owner dashboard's follower list and the seed scripts, which join or write the table directly.

## `user.service.ts`

- **`generateUniqueUsername(email)`** starts from the local part of the email and, while that name is taken, appends a random 0-9999 suffix and retries.
- **`findByEmail`** returns the whole `IUser`, password hash included, for the API's own use.
- **`findByUsername` / `findIndividuals` / `findAll` / `findByType`** return `toPublicUser(user)`.
- **`sanitize(user)`** drops `id`, `password`, `tokenVersion`, `resetPasswordToken` and `resetPasswordExpires`.
  It is what signup, signin, the profile and the dashboard return, so those responses carry no id at all.
- **`toPublicUser(user)`** is `sanitize` plus `_id`, the shape of the lookup and list routes.
- **`updateProfile` / `completeProfile`** write only the fields sent; an empty body writes nothing.
- **`findTokenVersion`, `bumpTokenVersion`, `setPassword`, `setResetToken`, `findByResetToken`, `consumeResetToken`** serve `auth` and `requireAuth`.
- **`addCartItem`** appends one cart entry.

## `GET /user`

No auth. `validate(listUsersQuerySchema, "query")` - `{ userName?: string, page?: number, limit?: number }` (`page`/`limit` merged in from the shared `paginationQuerySchema`, [src/utils/pagination.ts](../../src/utils/pagination.ts) - default `page=1`, `limit=20`, `limit` capped at 100). If `userName` is present: `findByUsername` → `404 NOT_FOUND` if none, else the single user object (in the `toPublicUser` shape, so `_id` **is** present here, unlike the `sanitize()`-shaped responses elsewhere - a real shape difference between "look someone up" and "signup/signin/dashboard" responses); `page`/`limit` are accepted but ignored on this branch. If `userName` is absent: returns every `userType: "individual"` user as `{ data, pagination: { page, limit, total, totalPages } }` - `userService.findIndividuals({ skip, limit })` runs the page query and a count in parallel via `Promise.all`.

## `GET /user/profile` — the authenticated user's own profile record

`requireAuth` → `userController.profile`. Looks the caller up by `req.auth.email` (`userService.findByEmail`) → `404 PROFILE_FETCH_FAILED` if it doesn't resolve (shouldn't normally happen, same reasoning as `GET /organizations/dashboard`'s equivalent check - see [organizations.md](./organizations.md#owner-dashboard-metrics)) → `200` with `{ user: userService.sanitize(user) }`. The `{ user }` wrapper (rather than returning the sanitized object bare, like `GET /organizations/dashboard` does) is what the frontend reads: `restoreSession.ts` and the profile editor's `useProfileSetup.ts` call it (`Dashboard.tsx` did too, before it moved to the organization dashboard route). **This route didn't exist until this was fixed** - see the "resolved" note in [known-issues.md](./known-issues.md#cross-repo-contract-breaks).

## `PATCH /user/update` — the authenticated user's own profile update

`requireAuth` → `validate(updateProfileSchema)` → `userController.updateProfile`. **Method fixed to `PATCH`** (was `POST`, which the frontend's `updateUserProfile()` never actually called - it always sent `PATCH`). Body (`updateProfileSchema`, all optional): `{ name?, description?, coverImage?, address?: { line1?, line2?, city?, state?, country?, pincode? } }` - the nested shape the frontend's profile forms send (the live caller is `useProfileSetup.ts`), instead of the old flat-string shape that didn't line up with the nested `address` object at all. `coverImage` maps onto `bannerPicture` (`user.service.ts`'s `toUserUpdate`) - accounts have no `coverImage` field, `bannerPicture` is the one it describes. Response unchanged: `200 { message: PROFILE_UPDATE_SUCCESS }`.

## `PATCH /user/complete` — mark the authenticated user's profile complete

`requireAuth` → `validate(completeProfileSchema)` → `userController.completeProfile`. Same body shape as `PATCH /user/update` (`userService.completeProfile` reuses the same `toUserUpdate` field mapping), but **always** sets `config.hasCompletedProfile: true` server-side — the client's body is not trusted to assert this itself, even though the frontend's `completeProfileApiCall()` does send `config: { hasCompletedProfile: true }` in its payload (that field is simply ignored; the server always sets it true on this route regardless). `404 USER_NOT_FOUND` if the caller's account doesn't resolve; `200 { message: PROFILE_COMPLETE_SUCCESS }` on success. **This route didn't exist until this was fixed** — previously `config.hasCompletedProfile` could never become `true` through any code path in this API. See [known-issues.md](./known-issues.md#cross-repo-contract-breaks).

## What's known-broken here

The list and lookup routes are public and return email addresses ([known-issues.md](./known-issues.md#users)).
Nothing else is left open in this module from the original spec pass - see the "resolved" note in [known-issues.md](./known-issues.md#cross-repo-contract-breaks) for what was fixed and how it was verified (`tests/users.test.ts`).
