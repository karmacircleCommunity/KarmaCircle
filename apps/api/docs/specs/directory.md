# Directory Module

[src/modules/directory/](../../src/modules/directory/) - the smallest module in the codebase: two unauthenticated, unfiltered "list everything" endpoints. Owns no model; both routes delegate straight to `users.service` (see [users.md](./users.md#the-users-table-is-shared-across-modules)).

## `GET /display/users`

No auth. `validate(listDirectoryQuerySchema, "query")` - just `{ page?: number, limit?: number }` (the shared `paginationQuerySchema`, [src/utils/pagination.ts](../../src/utils/pagination.ts); default `page=1`/`limit=20`, capped at 100 - this route didn't have any validation middleware before pagination was added). `userService.findAll({ skip, limit })` - **every** account regardless of `userType` (individuals and organizations both), returned as `{ data, pagination }` in the `toPublicUser` shape ([users.md](./users.md)), oldest first.

## `GET /display/organizations`

Same validation/response shape, but `userService.findByType("organization", { skip, limit })` - every organization-type account only.
It reads `users`, while [organizations.md](./organizations.md)'s `GET /organizations` reads live organization records, so the two can differ.

## Relationship to `GET /organizations` and `GET /user`

These routes overlap the unfiltered branches of [users.md](./users.md)'s `GET /user` (no `userName` gives all individual accounts) and [organizations.md](./organizations.md)'s `GET /organizations` (no `userName` gives live organization records).
Only `GET /display/users` returns accounts of both types.
If you're asked to add filtering or sorting to "list all users/organizations," check which of these the request means.
Superseded: this section said the unfiltered `GET /organizations` listed all organization accounts.

## What's known-broken here

Both routes are public and return each account in the `toPublicUser` shape, email address included, along with any phone, address and cart ([known-issues.md](./known-issues.md#users)).
Both are paginated (see above).
