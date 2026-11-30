# User Flows

This file is the visual complement to the feature specs, not a replacement for them.
The matching Miro flows live on [Claude Dashboard](https://miro.com/app/board/uXjVHHhntxM=/); keep both representations updated when changing these flows.
It shows how a visitor actually moves between pages and states: what each page branches on, what a button does, and where a known bug breaks the flow.
For the business logic behind any node here, follow the link in its label to the owning spec - [authentication.md](./authentication.md), [organizations.md](./organizations.md), [events.md](./events.md), [landing-home.md](./landing-home.md), [onboarding-profile.md](./onboarding-profile.md), [dashboard.md](./dashboard.md).
These diagrams describe the code as it exists today, rough edges included, the same as every other file in this directory - see [known-issues.md](./known-issues.md) for the write-ups behind the broken-looking nodes below.
Update the relevant diagram in the same change whenever a route, redirect, or gated page changes - see the root [CLAUDE.md](../../CLAUDE.md) "Docs and memory move with the code" rule.

Every diagram uses the same three node colors:

- **Yellow** - a page, section, or action.
- **Blue** - a decision point (the branch condition is on the arrows out of it).
- **Green** - a true start/end point, a redirect target, or a documented known issue.
- **Dashed arrows** mark a hypothetical or not-currently-reachable path, called out explicitly in the node text.

## Site map

The top-level view: every route, the main redirects, and which pages gate on account type or organization status.
Start here before opening one of the detailed diagrams below.

```mermaid
flowchart TD
    classDef general fill:#FFE86D,stroke:#A28E26,color:#574900
    classDef decision fill:#9CE6FF,stroke:#2C97BB,color:#1C4657
    classDef terminator fill:#B3E65F,stroke:#6E9A24,color:#2F440B

    start(["Visitor arrives"]):::terminator
    home["Home - /"]:::general
    cta{{"Signed in already?"}}:::decision
    cta_signup["CTA: Sign up Today!"]:::general
    cta_explore["CTA: Explore our organizations"]:::general
    auth["Authentication - /auth/signin, /auth/signup, /auth/forgot-password, /auth/reset-password/:token"]:::general
    brand_redirect["Brand guide redirect - /brand"]:::general
    acct_type{{"New account type?"}}:::decision
    org_setup["Organization Setup wizard - /organization/setup"]:::general
    org_live{{"Required fields complete?"}}:::decision
    org_draft["Draft organization - hidden from directory"]:::general
    orgs_dir["Organizations Directory - /organizations"]:::general
    org_profile["Organization Profile - /organization/:userName (organization handle)"]:::general
    org_dashboard["Dashboard - /dashboard"]:::general
    org_events_admin["My Events, Hosting - /events/mine?tab=hosting"]:::general
    my_events["My Events, Attending - /events/mine, any signed-in account"]:::general
    org_gate{{"Live organization account?"}}:::decision
    gate_refuse["Gate refusal: browse organizations instead"]:::general
    gate_pass["Dashboard content"]:::general
    events_dir["Events Directory - /events"]:::general
    event_detail["Event Detail - /events/:eventId"]:::general
    create_access{{"Redux says signed in, organization account?"}}:::decision
    create_hidden["Browse events - no creation link"]:::general
    create_event["Create event from directory or hosted-events workspace"]:::general
    create_form["Full-page CreateEvents route - /organization/events/new"]:::general
    create_saved["POST /events/create saves event"]:::terminator
    personal_setup["Individual profile setup - /user/setup"]:::general
    not_found["404 - unmatched route"]:::terminator

    start --> home
    start --> brand_redirect
    home --> cta
    cta -->|"No"| cta_signup
    cta -->|"Yes"| cta_explore
    cta_signup --> auth
    cta_explore --> orgs_dir
    home -->|"Navbar"| orgs_dir
    home -->|"Navbar"| events_dir
    home -->|"Navbar, organization"| org_dashboard
    home -->|"Navbar, organization"| org_events_admin
    home -->|"Navbar Edit profile, individual"| personal_setup
    home -->|"Navbar Profile menu, individual"| my_events
    auth --> acct_type
    acct_type -->|"Individual"| home
    acct_type -->|"Organization"| org_setup
    org_setup --> org_live
    org_live -->|"No"| org_draft
    org_live -->|"Yes: live editor, which links to"| org_profile
    org_draft -.->|"resume later"| org_setup
    orgs_dir --> org_profile
    org_profile --> event_detail
    org_dashboard --> org_gate
    org_events_admin --> event_detail
    org_events_admin --> create_access
    org_gate -->|"No, or logged out"| gate_refuse
    gate_refuse --> orgs_dir
    org_gate -->|"Yes"| gate_pass
    gate_pass --> event_detail
    events_dir --> event_detail
    events_dir --> create_access
    gate_pass --> create_access
    create_access -->|"Yes"| create_event
    create_access -->|"No"| create_hidden
    create_event --> create_form
    create_form --> create_saved
    event_detail -->|"Hosted by card"| org_profile
    personal_setup -->|"Save, Close, or Maybe later"| home
    home -.->|"unmatched path"| not_found
```

## Home and your profile

See [landing-home.md](./landing-home.md) and [onboarding-profile.md](./onboarding-profile.md).

```mermaid
flowchart TD
    classDef general fill:#FFE86D,stroke:#A28E26,color:#574900
    classDef decision fill:#9CE6FF,stroke:#2C97BB,color:#1C4657
    classDef terminator fill:#B3E65F,stroke:#6E9A24,color:#2F440B

    h_start(["Visitor lands on Home - /"]):::terminator
    h_hero["Hero - tagline and big CTA"]:::general
    h_cta{{"Signed in already?"}}:::decision
    h_cta_signup["CTA: Sign up Today!"]:::general
    h_cta_explore["CTA: Explore our organizations"]:::general
    h_how["How It Works section"]:::general
    h_drives["Drives Rail - sample causes"]:::general
    h_oss["Open Source section"]:::general
    h_footer["Footer"]:::general
    h_navbar["Navbar - always visible"]:::general
    h_nav_orgs["Link: Organizations"]:::general
    h_nav_events["Link: Events"]:::general
    h_nav_signup["Link: Sign Up, shown when logged out"]:::general
    h_nav_dash["Link: Dashboard, organization accounts"]:::general
    h_nav_myevents["Link: My Events, any signed-in account - Profile menu"]:::general
    h_nav_finish["Link: Finish setting up, draft organizations"]:::general
    h_oauth["Google OAuth landing pad on mount"]:::general
    u_personal["Individual: navbar Edit profile - /user/setup"]:::general
    u_org_record["Organization setup editor: /organization/setup"]:::general

    h_start --> h_hero
    h_hero --> h_cta
    h_cta -->|"No"| h_cta_signup
    h_cta -->|"Yes"| h_cta_explore
    h_hero --> h_how
    h_how --> h_drives
    h_drives --> h_oss
    h_oss --> h_footer
    h_start --> h_navbar
    h_navbar --> h_nav_orgs
    h_navbar --> h_nav_events
    h_navbar --> h_nav_signup
    h_navbar --> h_nav_dash
    h_navbar --> h_nav_myevents
    h_navbar --> h_nav_finish
    h_start --> h_oauth
    h_navbar --> u_personal
    h_nav_finish --> u_org_record
```

## Individual profile setup and editing

Checked against `ProfileSetup.tsx`, `useProfileSetup.ts`, `profileSetup.ts`, `profileSetupForm.ts`, and the users API on 26 October 2026.
This describes current code, including the failure paths; it is not a claim that the app was run during this documentation update.
See [onboarding-profile.md](./onboarding-profile.md) and [known-issues.md](./known-issues.md#individual-profile-setup---flow-audit-26-october-2026).
New individual signup still goes to Home; setup starts from desktop/mobile Edit profile or a direct `/user/setup` link.
Signed-out direct visits redirect to `/auth/signin`; remembered login is verified before app startup.
All three questions are optional, and the URL records the question position, not unsaved answers.
Only the final Save changes sends the complete form; moving between questions does not save.
Close and Maybe later discard unsaved changes and return Home.
Successful save returns Home; no completion bypass is needed after removing the sparse profile page.

```mermaid
flowchart TD
    classDef general fill:#FFE86D,stroke:#A28E26,color:#574900
    classDef decision fill:#9CE6FF,stroke:#2C97BB,color:#1C4657
    classDef terminator fill:#B3E65F,stroke:#6E9A24,color:#2F440B

    p_start(["Individual: navbar Edit profile"]):::terminator
    p_load["/user/setup - GET /user/profile; seed saved answers"]:::general
    p_loaded{{"Profile loaded?"}}:::decision
    p_auth["401: clear login and redirect to sign-in; other load errors: Try again"]:::general
    p_intro["Intro: start or continue editing"]:::general
    p_bio["1. Bio - optional"]:::general
    p_city["2. City and state - optional; city suggestions / use my location"]:::general
    p_address["3. Address - optional; line1, line2, country, pincode"]:::general
    p_places["Geoapify key set: address suggestions fill line1, city, state, country, and postcode; otherwise plain text"]:::general
    p_google_gap(["Live Geoapify key behavior remains unverified"]):::terminator
    p_save["Save changes: PATCH /user/update; full bio and all six address fields"]:::general
    p_ok{{"Save succeeded?"}}:::decision
    p_refresh["Revalidate own-profile cache; success toast"]:::general
    p_profile(["Navigate Home - /"]):::terminator
    p_retry["Error toast; keep answers and stay on final question"]:::general
    p_close["Close or Maybe later: discard unsaved changes; no API save or toast"]:::general
    p_return(["Replace setup with Home - /"]):::terminator

    p_start --> p_load --> p_loaded
    p_loaded -->|"No"| p_auth
    p_loaded -->|"Yes"| p_intro
    p_intro -->|"Start / continue"| p_bio
    p_intro -->|"Maybe later or Close"| p_close
    p_bio -->|"Continue - no save"| p_city
    p_city -->|"Continue - no save"| p_address
    p_address -->|"Save changes"| p_save --> p_ok
    p_city -->|"Back"| p_bio
    p_address -->|"Back"| p_city
    p_bio -->|"Back"| p_intro
    p_address --- p_places --- p_google_gap
    p_ok -->|"Yes"| p_refresh --> p_profile
    p_ok -->|"No"| p_retry -->|"Retry"| p_save
    p_bio -->|"Close from any screen"| p_close
    p_close --> p_return
```

## Organization profile setup and editing

Checked against `OrganizationSetup.tsx`, `useOrganizationSetup.ts`, `organizationSetup.ts`, `organizationSetupForm.ts`, and `organization.service.ts` on 27 October 2026.
See [organizations.md](./organizations.md#the-setup-flow--organizationsetup) and [the backend organization spec](../../apps/api/docs/specs/organizations.md).
This wizard updates the separate Organization record; the legacy organization-account `ProfileUpdate` modal (not mounted anywhere) would update the User record instead.
The wizard has seven questions across About (4), Reach (2), and Support (1).
Signup pre-fills the organization name, so setup starts at question 2 of 7 and asks only six more answers.
Required answers block Continue, but Close can save an incomplete step and leave.
Every changed step saves only its own fields; an unchanged step skips the request.
Publication happens on whichever save first satisfies the backend's five required fields, normally the Reach save.
As soon as the record is live the page renders the profile editor, so the Support question is not shown in the normal flow and the editor has no support control ([known-issues.md](./known-issues.md#organization-support-cannot-be-switched-on-in-the-web-app)).
A live organization stays live when subsequently edited.

```mermaid
flowchart TD
    classDef general fill:#FFE86D,stroke:#A28E26,color:#574900
    classDef decision fill:#9CE6FF,stroke:#2C97BB,color:#1C4657
    classDef terminator fill:#B3E65F,stroke:#6E9A24,color:#2F440B

    os_start(["Organization signup, draft resume, direct link, or owner chooses Edit organization"]):::terminator
    os_load["/organization/setup - GET /organizations/me and taxonomy; seed saved answers"]:::general
    os_access{{"Signed-in organization record loaded?"}}:::decision
    os_refuse["Failure: organization sign-in message"]:::general
    os_stage{{"Draft setup or live organization?"}}:::decision
    os_draft_entry{{"New draft intro or resumed step URL?"}}:::decision
    os_edit["Live owner editor: Basics, Contact and website, Social profiles"]:::general
    os_edit_save["Validate and save fields via PATCH /organizations/me; blank optional fields clear"]:::general
    os_edit_ok{{"Save succeeded?"}}:::decision
    os_edit_retry["Error message; keep edits for retry"]:::general
    os_view(["Success toast; editor links to the public profile - /organization/:userName (organization handle)"]):::terminator
    os_intro["Draft intro: start / continue or Maybe later"]:::general
    os_home(["Home - /"]):::terminator
    os_about["About: prefilled name, description, organization type, 1-5 causes"]:::general
    os_reach["Reach: team size and city/state"]:::general
    os_support["Support: accept direct support through KarmaCircle?"]:::general
    os_validate{{"Required answers present and current question format valid?"}}:::decision
    os_fix["Refuse Continue; show field error and focus answer"]:::general
    os_boundary{{"Last question of this step?"}}:::decision
    os_next["Next question - no save"]:::general
    os_save["Save changed step: PATCH /organizations/me; untouched step skips request"]:::general
    os_ok{{"Save succeeded?"}}:::decision
    os_retry["Error toast; stay and preserve answers for retry"]:::general
    os_publish["Server checks description, type, causes, team size and city on every save; publish draft when complete"]:::general
    os_live{{"Record live after this save?"}}:::decision
    os_more{{"More steps?"}}:::decision
    os_draft["Still draft: show missing details and stay; hidden publicly"]:::general
    os_exit["Close: validate current formats, save current step; stay on failure"]:::general

    os_start --> os_load --> os_access
    os_access -->|"No"| os_refuse
    os_access -->|"Yes"| os_stage
    os_stage -->|"Live"| os_edit
    os_edit --> os_edit_save --> os_edit_ok
    os_edit_ok -->|"No"| os_edit_retry -->|"Retry"| os_edit_save
    os_edit_ok -->|"Yes"| os_view
    os_stage -->|"Draft"| os_draft_entry
    os_draft_entry -->|"New setup"| os_intro
    os_draft_entry -->|"Resume saved step"| os_validate
    os_intro -->|"Start / continue"| os_about
    os_intro -->|"Maybe later - no save"| os_home
    os_about --> os_validate
    os_reach --> os_validate
    os_support --> os_validate
    os_validate -->|"No"| os_fix -->|"Correct answer"| os_validate
    os_validate -->|"Yes"| os_boundary
    os_boundary -->|"No"| os_next --> os_validate
    os_boundary -->|"Yes"| os_save --> os_ok
    os_ok -->|"No"| os_retry -->|"Retry"| os_save
    os_ok -->|"Yes"| os_publish --> os_live
    os_live -->|"Yes: usually after Reach"| os_edit
    os_live -->|"No"| os_more
    os_more -->|"After About"| os_reach
    os_more -.->|"After Reach, only if still draft"| os_support
    os_more -->|"No"| os_draft
    os_validate -->|"Close from any question"| os_exit
    os_exit -->|"Successful save - same publication rule"| os_home
```

Back moves to the previous question, or the preceding step's last question, without saving.
Back from the first question reaches the intro; a live organization never sees the questions.
Superseded, 2026-11-30: this noted a first-question Back gap for live organizations.
The setup gate resumes at the first question with a missing required answer, not necessarily the last question visited.
Refresh keeps URL position and server-saved answers; it loses edits made since the last step save.

## Sign in and sign up

See [authentication.md](./authentication.md).
One component, `Auth.tsx`, renders both `/auth/signin` and `/auth/signup`; the URL does not decide which form shows, the email-lookup result does.

```mermaid
flowchart TD
    classDef general fill:#FFE86D,stroke:#A28E26,color:#574900
    classDef decision fill:#9CE6FF,stroke:#2C97BB,color:#1C4657
    classDef terminator fill:#B3E65F,stroke:#6E9A24,color:#2F440B

    a_start(["Visitor clicks Sign Up or Sign In"]):::terminator
    a_email["Email step: choose Individual or Organization, enter email"]:::general
    a_google["Continue with Google button"]:::general
    a_check{{"Does this email already exist?"}}:::decision
    a_error["Error toast - stays on email step"]:::general
    a_signin["Sign In: password field + Forgot password link"]:::general
    a_signup["Sign Up: name field + password + strength meter"]:::general
    a_forgot["Forgot Password - /auth/forgot-password"]:::general
    a_reset["Reset Password - /auth/reset-password/:token"]:::general
    a_newtype{{"New account type?"}}:::decision
    a_individual_ok["Redirect to Home - /"]:::terminator
    a_org_setup["Redirect to Organization Setup - /organization/setup"]:::terminator
    a_signin_ok["Redirect to Home - /"]:::terminator
    a_return["With a returnTo: back to that page instead"]:::terminator

    a_start --> a_email
    a_email --> a_google
    a_email --> a_check
    a_check -->|"Yes"| a_signin
    a_check -->|"No"| a_signup
    a_check -->|"Malformed response"| a_error
    a_error -.-> a_email
    a_signin --> a_forgot
    a_forgot --> a_reset
    a_signin --> a_signin_ok
    a_signin -.->|"sent here by a page"| a_return
    a_signup -.->|"sent here by a page"| a_return
    a_signup --> a_newtype
    a_newtype -->|"Individual"| a_individual_ok
    a_newtype -->|"Organization"| a_org_setup
```

## Organizations - directory, profile, and admin surfaces

See [organizations.md](./organizations.md) and [dashboard.md](./dashboard.md).
`OrganizationSetupGate` wraps page content (it is not a route guard). `/dashboard` uses it to require a finished profile; the create and attendee pages (`/organization/events/new` and the attendee page) pass `requireLive={false}`, so any organization account can use them, even with a draft profile; the edit page does not use the gate and checks in the page that the signed-in organization hosts the event.

```mermaid
flowchart TD
    classDef general fill:#FFE86D,stroke:#A28E26,color:#574900
    classDef decision fill:#9CE6FF,stroke:#2C97BB,color:#1C4657
    classDef terminator fill:#B3E65F,stroke:#6E9A24,color:#2F440B

    o_start(["Visitor opens Organizations"]):::terminator
    o_taxonomy["Cause filter dropdown - GET /organizations/taxonomy"]:::general
    o_search["Search and domain filter - server-side"]:::general
    o_featured["Featured strip - sponsored orgs, shown only when unfiltered"]:::general
    o_grid["Grid of Organization Cards"]:::general
    o_dashlink["Toolbar: Your dashboard button"]:::general
    o_profile_fetch{{"Organization found and live?"}}:::decision
    o_404["404 - same for draft org or unknown handle"]:::terminator
    o_header["Cover, logo, verified badge, tagline, meta chips"]:::general
    o_social["Social links"]:::general
    o_stats["Stat strip"]:::general
    o_about["About us / What we work on"]:::general
    o_drives["Drives running now"]:::general
    o_track["Track record - milestones timeline"]:::general
    o_team["Our team - leadership"]:::general
    o_events["Events hosted - GET /events?host=handle"]:::general
    o_sponsor{{"Sponsorship enabled?"}}:::decision
    o_sponsor_modal["Sponsor Organization modal"]:::general
    o_scroll["Scroll-to-Drives button"]:::general
    o_follow["Follow button - authenticated follow/unfollow API"]:::general
    o_contact["Get in touch card - address, email, followers, map"]:::general
    o_gate{{"Viewer is a live organization account?"}}:::decision
    o_refuse["Gate refusal: this page is for organizations"]:::general
    o_checklist["Draft org: setup checklist + Finish setup link"]:::general
    o_dashboard_content["Dashboard: organization profile, followers/following, hosted events, registrations, paid support, profile views"]:::general
    o_yourevents_content["My Events, Hosting: this organization's events, drafts included; not gated"]:::general

    o_start --> o_taxonomy
    o_taxonomy --> o_search
    o_search --> o_featured
    o_featured --> o_grid
    o_grid --> o_profile_fetch
    o_dashlink --> o_gate
    o_profile_fetch -->|"No"| o_404
    o_profile_fetch -->|"Yes"| o_header
    o_header --> o_social
    o_social --> o_stats
    o_stats --> o_about
    o_about --> o_drives
    o_drives --> o_track
    o_track --> o_team
    o_team --> o_events
    o_header --> o_sponsor
    o_sponsor -->|"Yes"| o_sponsor_modal
    o_sponsor -->|"No"| o_scroll
    o_header --> o_follow
    o_header --> o_contact
    o_gate -->|"No, or logged out"| o_refuse
    o_refuse --> o_grid
    o_gate -->|"Draft"| o_checklist
    o_gate -->|"Live"| o_dashboard_content
    o_dashboard_content -->|"View hosted events"| o_yourevents_content
```

## Events - directory, detail, and creating one

See [events.md](./events.md) and [known-issues.md](./known-issues.md).
The map below covers the current attendee and organizer paths, including event creation from both organization entry points (as a draft or published, in person, online or hybrid), editing, publishing, unpublishing or cancelling a hosted event, leaving an event, and the organizer's attendee list (November 2026).
The organizer attendee list is built (`/organization/events/:eventId/attendees`).
The API splits Upcoming from Past by each event's end time, so Upcoming includes running events (2026-11-26).
My Events is one signed-in page.
Its Attending view has Upcoming, Past and Invited lists, backed by the caller-scoped registration and invitation lookups.
Organization accounts also get a Hosting view with Upcoming, Past and Drafts lists, backed by `GET /events?host`.

```mermaid
flowchart TD
    classDef general fill:#FFE86D,stroke:#A28E26,color:#574900
    classDef decision fill:#9CE6FF,stroke:#2C97BB,color:#1C4657
    classDef terminator fill:#B3E65F,stroke:#6E9A24,color:#2F440B

    e_start(["Visitor opens Events"]):::terminator
    e_fetch["GET /events, 12 per page, next page loads on scroll"]:::general
    e_search["Search - API param"]:::general
    e_time["Upcoming / Past filter by end time - API param"]:::general
    e_type["Filters dialog: format or access (open, approval required, invite only, online, offline, hybrid) and kind - API params"]:::general
    e_grid["Grid of Event Cards"]:::general
    e_access{{"Redux says signed in, organization account?"}}:::decision
    e_browse["Personal account or visitor - public browsing only"]:::general
    e_create_btn["Create event - Events directory or hosted workspace"]:::general
    e_form_route["Full-page form - /organization/events/new"]:::general
    e_form["Four steps: basics, who can attend, when and where, review and publish; live preview"]:::general
    e_validate{{"Valid for the pressed button, draft or publish?"}}:::decision
    e_errors["Show field errors and keep form open"]:::general
    e_post_create["POST /events/create"]:::general
    e_backend{{"Backend: is the host an organization account?"}}:::decision
    e_rejected["403 NOT_AN_ORGANIZATION"]:::terminator
    e_saved["Event saved with organizerHandle from host"]:::terminator
    e_detail_fetch{{"Event found?"}}:::decision
    e_404["Not-found state"]:::terminator
    e_hero["Event Hero"]:::general
    e_about["About this event"]:::general
    e_facts["The details - Event Facts"]:::general
    e_agenda["How the day runs - Agenda, if any"]:::general
    e_location["Where it is / How to join"]:::general
    e_bring["What to bring"]:::general
    e_join["Join Panel - cost, spots left for a capped event, and Join action"]:::general
    e_cancelled{{"Event cancelled?"}}:::decision
    e_cancelled_state["Cancelled state shown instead of Join; API join returns 409"]:::general
    e_timing{{"Event timing?"}}:::decision
    e_live["Happening now - joining closed; a going person gets Join online when a link was sent"]:::general
    e_completed["Completed wrap-up shown instead of Join"]:::general
    e_manage["Attendees, and Edit, Publish or Delete draft, Unpublish or Cancel on each hosted event"]:::general
    e_draft["Save as draft - hidden from everyone but the organization"]:::general
    e_publish["POST /events/:uid/publish - draft becomes public"]:::general
    e_unpublish["POST /events/:uid/unpublish - only while nobody has registered"]:::general
    e_attendees["Attendee page - /organization/events/:uid/attendees: totals, search, check-in, CSV, Requests / Waitlist / Declined tabs, invitations"]:::general
    e_full{{"Capacity set and full?"}}:::decision
    e_full_state["Event is full - Join the waitlist with an optional note, or Event is full when the waitlist is off (409)"]:::general
    e_leave["Leave event link and confirmation, until the event starts"]:::general
    e_leave_req["DELETE /events/:uid/registration - spot given back"]:::general
    e_edit_page["Edit form - /organization/events/:uid/edit, page address locked"]:::general
    e_patch["PATCH /events/:uid - only changed fields, host only"]:::general
    e_cancel_dialog["Confirm dialog - stays public, cannot be undone"]:::general
    e_cancel_post["POST /events/:uid/cancel - host only"]:::general
    e_invite{{"Invite only, and not invited?"}}:::decision
    e_nojoin["Invite-only message, no button; only invited emails can join"]:::general
    e_auth{{"Signed in?"}}:::decision
    e_signin["Press the button - sign in or sign up with returnTo, then return to event"]:::general
    e_note["Optional note dialog before a request or waitlist spot"]:::general
    e_mail_change["Emails: cancel, material edit, decline, new request"]:::general
    e_status["GET /events/:uid/registration"]:::general
    e_already{{"Already registered?"}}:::decision
    e_going["You're going - Join action hidden"]:::terminator
    e_request["Approval event: Request to join, then Request sent until the organizer approves or declines (declined: cannot ask again)"]:::general
    e_joinactive["Join this event"]:::general
    e_post["POST /events/:uid/join - save one registration per account"]:::general
    e_email{{"Confirmation email queued for sending?"}}:::decision
    e_email_sent["Worker sends the confirmation with View Event Details link, in production mode only"]:::general
    e_email_failed["Registration remains saved; success toast without an email note"]:::general
    e_my_events["My Events - /events/mine"]:::general
    e_period{{"Which tab?"}}:::decision
    e_upcoming["GET /events/mine?period=upcoming"]:::general
    e_past["GET /events/mine?period=past"]:::general
    e_invited["GET /events/invitations"]:::general
    e_return["Open event details from email or My Events"]:::general
    e_hosted["My Events, Hosting - /events/mine?tab=hosting; GET /events?host"]:::general
    e_lists_refresh["Open event detail and refresh public and hosted event lists"]:::terminator
    e_organizer["Organizer Panel - Hosted by, links to organization profile"]:::general
    e_fundraiser["Fundraiser Panel - shown only if the event has one"]:::general
    e_mobilebar["Mobile Action Bar - fixed bottom, hides near Join Panel or footer"]:::general

    e_start --> e_fetch
    e_fetch --> e_search
    e_search --> e_time
    e_time --> e_type
    e_type --> e_grid
    e_start --> e_access
    e_access -->|"Yes"| e_create_btn
    e_access -->|"No"| e_browse
    e_hosted --> e_create_btn
    e_create_btn --> e_form_route
    e_form_route --> e_form
    e_form --> e_validate
    e_validate -->|"No"| e_errors
    e_validate -->|"Yes"| e_post_create
    e_post_create --> e_backend
    e_backend -->|"No"| e_rejected
    e_backend -->|"Yes"| e_saved
    e_saved --> e_lists_refresh
    e_lists_refresh --> e_detail_fetch
    e_lists_refresh --> e_fetch
    e_lists_refresh --> e_hosted
    e_grid --> e_detail_fetch
    e_detail_fetch -->|"No"| e_404
    e_detail_fetch -->|"Yes"| e_hero
    e_hero --> e_about
    e_about --> e_facts
    e_facts --> e_agenda
    e_agenda --> e_location
    e_location --> e_bring
    e_hero --> e_join
    e_join --> e_cancelled
    e_cancelled -->|"Yes"| e_cancelled_state
    e_cancelled -->|"No"| e_timing
    e_hosted --> e_manage
    e_validate -->|"Yes, Save as draft"| e_draft
    e_draft --> e_manage
    e_manage -->|"Publish"| e_publish
    e_manage -->|"Unpublish"| e_unpublish
    e_manage -->|"Attendees"| e_attendees
    e_joinactive --> e_full
    e_full -->|"Yes"| e_full_state
    e_going --> e_leave
    e_leave --> e_leave_req
    e_manage -->|"Edit"| e_edit_page
    e_edit_page --> e_patch
    e_patch --> e_lists_refresh
    e_manage -->|"Cancel"| e_cancel_dialog
    e_cancel_dialog --> e_cancel_post
    e_cancel_post --> e_hosted
    e_cancel_post --> e_cancelled_state
    e_timing -->|"Ended"| e_completed
    e_timing -->|"Running"| e_live
    e_timing -->|"Upcoming"| e_invite
    e_invite -->|"Yes"| e_nojoin
    e_invite -->|"No"| e_auth
    e_auth -->|"No"| e_signin
    e_signin --> e_detail_fetch
    e_auth -->|"Yes"| e_status
    e_status --> e_already
    e_already -->|"Yes"| e_going
    e_already -->|"No"| e_joinactive
    e_joinactive --> e_post
    e_joinactive -.->|"approval event"| e_note
    e_note -.-> e_request
    e_request -.-> e_mail_change
    e_cancel_post --> e_mail_change
    e_patch -.->|"material change"| e_mail_change
    e_attendees -.->|"decline"| e_mail_change
    e_post --> e_email
    e_email -->|"Yes"| e_email_sent
    e_email -->|"No"| e_email_failed
    e_email_sent --> e_return
    e_email_failed --> e_return
    e_return --> e_detail_fetch
    e_going --> e_my_events
    e_email_sent --> e_my_events
    e_email_failed --> e_my_events
    e_my_events --> e_period
    e_period -->|"Upcoming"| e_upcoming
    e_period -->|"Past"| e_past
    e_period -->|"Invited"| e_invited
    e_join --> e_organizer
    e_join --> e_fundraiser
    e_hero --> e_mobilebar
```
