import {
  FiArrowRight,
  FiArrowUpRight,
  FiCheck,
  FiMail,
  FiUserPlus,
} from "react-icons/fi";
import { Link } from "react-router-dom";
import { hasOnlineAccess } from "@features/events/utils/eventMode";
import {
  eventPhase,
  formatSpotsLeft,
} from "@features/events/utils/formatEventFacts";
import { formatMoney } from "@utils/formatMoney";
import type { EventJoinPanelProps } from "@features/events/types";

/**
 * The persistent join CTA below `lg`, fixed to the bottom of the viewport
 * for as long as `EventJoinPanel` itself is scrolled out of view.
 *
 * `EventJoinPanel` renders first on a phone (see the `order-1` comment in
 * `DetailedEvent.tsx`), but "first" still scrolls away the moment someone
 * reads "About this event" or further - on a long event page that's most of
 * the scroll. Mobile ticketing/registration surfaces (Meetup, Finimize,
 * Shopee - see the reference screens pulled via the mobbin MCP for this
 * change) all solve this the same way: a slim bar pinned to the bottom of
 * the screen with the price and the one primary action, independent of
 * scroll position. This is that bar for the equivalent KarmaCircle surface -
 * it duplicates only the primary action, not the whole panel (going/spots,
 * Share, Ask, "Starts …" stay in `EventJoinPanel`; a second Share/Ask pair
 * down here would just be visual noise).
 *
 * `hidden` is driven by two `IntersectionObserver`s in `DetailedEvent.tsx`:
 * one watching `EventJoinPanel` itself, so this bar only appears once the
 * real Join button has actually scrolled out of view rather than sitting
 * directly underneath it (the first version of this bar showed both at
 * once, right after the hero - an exact duplicate control, not just visual
 * noise); another watching a sentinel just above `<Footer />`, so the bar
 * also steps aside once the footer is reachable rather than sitting on top
 * of its newsletter form and links for the rest of the scroll.
 * `pointer-events-none` while hidden so the bar's buttons can't be
 * tabbed/clicked while it's translated off-screen.
 *
 * **Not `translate-y-full`.** This bar floats with a real `bottom` gap
 * (see below), not flush at `bottom-0` - so translating down by exactly its
 * own height (what `translate-y-full` does) leaves that gap's worth of the
 * bar still inside the viewport. Verified live: at a 16px `bottom` gap, a
 * 16px sliver of the "Join event" button stayed visible over the footer
 * (reported as the glass bar "glitching" when the footer appears - an
 * orange corner poking up over the footer's dark newsletter band). The
 * translate distance has to clear the gap too, so it's the bar's own height
 * plus a flat `4rem` - comfortably past the largest real `bottom` gap this
 * bar ever sits at (`0.75rem` + a notched iPhone's `safe-area-inset-bottom`,
 * ~46px worst case), not tuned to that exact number.
 *
 * **Material.** A floating capsule rather than a bar flush with the screen
 * edges: `inset-x-9` lines its sides up with `EventHero`/`EventJoinPanel`'s own
 * edges above it, it sits a full `rounded-3xl` away from the bottom edge too,
 * matching the hero's corner radius, and a soft warm shadow lifts it. It is
 * **solid white** (November 2026). It was "liquid glass" (a translucent tint
 * with a heavy backdrop blur) until the text scrolling underneath showed
 * through it and competed with its own price and button.
 *
 * **Happening now (`eventPhase`).** Between the start and the end the left side
 * says "Happening now". Someone going gets a "Join online" link when they were
 * sent one (shortened to "Join" on a narrow phone), or a "Going" pill;
 * everyone else gets "Closed", because joining ended at the start. The two
 * lines wrap here instead of truncating, since a 320px phone has no room for
 * them on one.
 *
 * **Completed event (`eventPhase`, judged by the end time).** Cost/spots-left
 * and the Join button stop meaning anything once the event has ended, so both
 * sides of the bar swap: "Completed" plus a pointer to the
 * organizer's page on the left, and a "Visit" link straight to
 * `/organization/:handle` on the right (an "Ended" pill instead, for a
 * pre-existing record with no organizer link at all). This takes priority
 * over the access branches below it - a past invite-only event is still
 * past, not still asking to be invited to.
 *
 * **Cancelled event (PG-2).** Takes priority over everything else, including
 * "Completed": the left side says "Cancelled" and the right side links to the
 * organizer's page (or an "Ended" pill with no organizer link), the same two
 * branches the completed state uses.
 */
const EventMobileActionBar = ({
  event,
  detail,
  join,
  joining,
  checkingRegistration,
  registrationCheckFailed,
  onToggleJoin,
  signInPrompt,
  onSignIn,
  hidden,
}: EventJoinPanelProps & { hidden: boolean }) => {
  // A draft has nothing to join yet; its own panel on the page says so.
  if (event.draft) return null;

  const cancelled = event.cancelled;
  const phase = eventPhase(event.startsAt, event.endsAt);
  const past = !cancelled && phase === "ended";
  const live = !cancelled && phase === "ongoing";
  const over = cancelled || past;
  const hasCapacity =
    event.going !== undefined && event.spotsLeft !== undefined;
  // Counts come from the API and already include this attendee.
  const spotsLeft = hasCapacity ? event.spotsLeft : undefined;
  const kind = join.kind;
  const joinLink =
    kind === "going" && hasOnlineAccess(event.mode)
      ? event.platformLink
      : undefined;
  // The question sits in the left column; the button carries it in its name.
  const signInButton = signInPrompt && (
    <button
      type="button"
      onClick={onSignIn}
      aria-label={`${signInPrompt} Sign in`}
      tabIndex={hidden ? -1 : undefined}
      className="shrink-0 cursor-pointer rounded-full border-none bg-brand px-5 py-2.5 font-poppins text-body font-medium text-white shadow-[0_10px_26px_-14px_var(--color-brand)]"
    >
      Sign in
    </button>
  );

  return (
    <div
      aria-hidden={hidden}
      className={`fixed inset-x-9 z-10 flex items-center justify-between gap-4 rounded-3xl border border-brand-secondary/10 bg-white px-5 py-3.5 shadow-[0_20px_45px_-18px_color-mix(in_srgb,var(--color-brand-secondary)_50%,transparent)] transition-transform duration-300 ease-out lg:hidden ${
        hidden
          ? "pointer-events-none translate-y-[calc(100%+4rem)]"
          : "translate-y-0"
      }`}
      style={{
        bottom: "max(1rem, calc(0.75rem + env(safe-area-inset-bottom, 0px)))",
      }}
    >
      <div className="min-w-0">
        <p
          className={`m-0 font-outfit font-semibold text-brand-secondary ${live ? "text-body leading-tight" : "truncate text-body-lg"}`}
        >
          {cancelled
            ? "Cancelled"
            : past
              ? "Completed"
              : live
                ? "Happening now"
                : detail.cost
                  ? formatMoney(detail.cost.amount, detail.cost.currency)
                  : "Free"}
        </p>
        {/* Zero spots is said once, by the button below ("Full") - not
            repeated here as "0 spots left", which the rest of this feature
            (EventCard, EventFacts) treats as a data-bug-looking string to
            avoid. */}
        {over ? (
          <p className="m-0 truncate font-poppins text-caption text-ink/65">
            Updates on the organizer&apos;s page
          </p>
        ) : live ? (
          <p className="m-0 mt-0.5 font-poppins text-caption leading-4 text-ink/65">
            {signInPrompt ??
              (kind === "host"
                ? "You are hosting"
                : kind === "going"
                  ? "You are going"
                  : checkingRegistration || registrationCheckFailed
                    ? "Registration unknown"
                    : "Joining has closed")}
          </p>
        ) : signInPrompt ? (
          <p className="m-0 truncate font-poppins text-caption text-ink/65">
            {kind === "full" ? `Full · ${signInPrompt}` : signInPrompt}
          </p>
        ) : (
          hasCapacity &&
          spotsLeft! > 0 && (
            <p className="m-0 truncate font-poppins text-caption text-ink/65">
              {formatSpotsLeft(spotsLeft!)}
            </p>
          )
        )}
      </div>

      {over ? (
        event.organizerUserName ? (
          <Link
            to={`/organization/${event.organizerUserName}`}
            tabIndex={hidden ? -1 : undefined}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full border-none bg-brand px-5 py-2.5 font-poppins text-body font-medium text-white no-underline shadow-[0_10px_26px_-14px_var(--color-brand)]"
          >
            Visit <FiArrowRight aria-hidden="true" className="size-4" />
          </Link>
        ) : (
          <span className="shrink-0 rounded-full bg-surface-warm px-4 py-2.5 font-poppins text-body font-medium text-ink/65">
            {cancelled ? "Closed" : "Ended"}
          </span>
        )
      ) : signInButton ? (
        signInButton
      ) : kind === "host" ? (
        <Link
          to={`/organization/events/${event.id}/attendees`}
          tabIndex={hidden ? -1 : undefined}
          className="inline-flex shrink-0 items-center justify-center rounded-full border-none bg-brand px-5 py-2.5 font-poppins text-body font-medium text-white no-underline shadow-[0_10px_26px_-14px_var(--color-brand)]"
        >
          Attendees
        </Link>
      ) : live ? (
        joinLink ? (
          <a
            href={joinLink}
            target="_blank"
            rel="noopener noreferrer"
            tabIndex={hidden ? -1 : undefined}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border-none bg-brand px-4 py-2.5 font-poppins text-body font-medium text-white no-underline shadow-[0_10px_26px_-14px_var(--color-brand)]"
          >
            <span>
              Join<span className="max-430px:sr-only"> online</span>
            </span>
            <FiArrowUpRight aria-hidden="true" className="size-4" />
          </a>
        ) : registrationCheckFailed && kind !== "going" ? (
          <button
            type="button"
            onClick={onToggleJoin}
            tabIndex={hidden ? -1 : undefined}
            className="shrink-0 cursor-pointer rounded-full border border-brand/35 bg-transparent px-4 py-2.5 font-poppins text-body font-medium text-brand-hover"
          >
            Retry<span className="max-430px:sr-only"> check</span>
          </button>
        ) : (
          <span className="shrink-0 rounded-full bg-surface-warm px-4 py-2.5 font-poppins text-body font-medium text-ink/70">
            {kind === "going"
              ? "Going"
              : checkingRegistration
                ? "Checking…"
                : "Closed"}
          </span>
        )
      ) : kind === "invite-only" && !checkingRegistration ? (
        detail.contactEmail ? (
          <a
            href={`mailto:${detail.contactEmail}?subject=${encodeURIComponent(event.title)}`}
            tabIndex={hidden ? -1 : undefined}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full border-none bg-brand px-5 py-2.5 font-poppins text-body font-medium text-white no-underline shadow-[0_10px_26px_-14px_var(--color-brand)]"
          >
            <FiMail aria-hidden="true" className="size-4" /> Ask
          </a>
        ) : (
          <span className="shrink-0 rounded-full bg-surface-warm px-4 py-2.5 font-poppins text-body font-medium text-ink/65">
            Invite only
          </span>
        )
      ) : kind === "pending" || kind === "waitlisted" || kind === "declined" ? (
        <span className="shrink-0 rounded-full bg-surface-warm px-4 py-2.5 font-poppins text-body font-medium text-ink/65">
          {kind === "pending"
            ? "Requested"
            : kind === "waitlisted"
              ? "Waitlisted"
              : "Not approved"}
        </span>
      ) : (
        <button
          type="button"
          onClick={onToggleJoin}
          disabled={
            kind === "full" ||
            kind === "invite-only" ||
            joining ||
            checkingRegistration
          }
          aria-pressed={kind === "going"}
          aria-haspopup={
            join.kind === "join" && join.asks ? "dialog" : undefined
          }
          tabIndex={hidden ? -1 : undefined}
          className={`inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full px-5 py-2.5 font-poppins text-body font-medium transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-55 motion-safe:active:scale-97 ${
            kind === "going"
              ? "border border-brand/35 bg-brand/8 text-brand-hover"
              : "border-none bg-brand text-white shadow-[0_10px_26px_-14px_var(--color-brand)]"
          }`}
        >
          {kind === "going" ? (
            <>
              <FiCheck aria-hidden="true" /> Going
            </>
          ) : (
            <>
              <FiUserPlus aria-hidden="true" />{" "}
              {registrationCheckFailed
                ? "Retry check"
                : checkingRegistration
                  ? "Checking…"
                  : joining
                    ? "Sending…"
                    : kind === "full"
                      ? "Full"
                      : kind === "join"
                        ? join.shortLabel
                        : "Join event"}
            </>
          )}
        </button>
      )}
    </div>
  );
};

export default EventMobileActionBar;
