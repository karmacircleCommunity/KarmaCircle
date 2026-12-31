# Footer

`footer-policies.spec.ts` checks that the home page footer hides the Policies heading when no policy links are available.
For each displayed policy link, it opens the destination and checks that the page does not render the 404 message.

The test uses the home page and needs no additional seed data or account.
It does not verify policy wording or require policy pages to exist.
When policy pages are published, add checks for their expected headings and content.
