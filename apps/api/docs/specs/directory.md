# Directory Module (removed)

Superseded 2026-11-30: the `directory` module (`src/modules/directory/`) and its routes, `GET /display/users` and `GET /display/organizations`, were removed.
An account is now returned only to its owner, and no routed web page called these routes.
`GET /user` (list and `?userName=` lookup) and the `?userName=` branch of `GET /organizations` were removed with them.

What replaces them:

- The public organization directory is `GET /organizations` and one profile is `GET /organizations/{handle}` ([organizations.md](./organizations.md)).
  Both read organization records, including the contact details an organization chose to publish.
- An account reads itself with `GET /user/profile` ([users.md](./users.md)).

Do not add a public route that returns account rows.
A future public user profile needs its own presenter that lists the public fields one by one.
