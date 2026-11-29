import {
  FiCalendar,
  FiClock,
  FiImage,
  FiMapPin,
  FiVideo,
} from "react-icons/fi";
import { accessLabel } from "@features/events/constants/eventAccess";
import {
  combineInZone,
  zoneAbbreviation,
} from "@features/events/utils/eventTimezone";
import type { EventFormState } from "@features/events/types";

interface EventPreviewProps {
  event: EventFormState;
  organizationName?: string;
  /** A closing line about who sees the event and when changes show. */
  note?: string;
}

/** The event form's live preview of how the event reads to attendees. */
const EventPreview = ({ event, organizationName, note }: EventPreviewProps) => {
  // The moment the start means, to name its zone (daylight time and all).
  const startInstant =
    event.startDate && event.startTime
      ? combineInZone(event.startDate, event.startTime, event.timezone)
      : new Date();

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 font-outfit text-xs font-semibold tracking-[0.14em] text-brand uppercase">
          Live preview
        </p>
        <span
          className={`shrink-0 rounded-full px-3 py-1 font-outfit text-xs font-medium ${event.access !== "open" ? "bg-brand-secondary/8 text-brand-secondary" : "bg-success/10 text-success"}`}
        >
          {accessLabel(event.access)}
        </span>
      </div>
      <article className="mt-3 overflow-hidden rounded-2xl border border-brand-secondary/10 bg-white">
        <div className="aspect-[2/1] overflow-hidden bg-surface-warm">
          {event.coverImage ? (
            <img
              src={event.coverImage}
              alt=""
              className="size-full object-cover"
            />
          ) : (
            <div className="flex size-full items-center justify-center bg-[radial-gradient(ellipse_at_70%_20%,color-mix(in_srgb,var(--color-brand)_30%,transparent),transparent_48%),linear-gradient(135deg,var(--color-brand-secondary),color-mix(in_srgb,var(--color-brand-secondary)_72%,var(--color-brand)))]">
              <FiImage aria-hidden="true" className="size-8 text-white/75" />
            </div>
          )}
        </div>
        <div className="p-4">
          <p className="m-0 line-clamp-2 font-outfit text-xl font-semibold break-words text-brand-secondary">
            {event.name || "Your event name"}
          </p>
          <p className="mt-2 mb-0 line-clamp-3 font-poppins text-sm leading-6 break-words text-ink/70">
            {event.description ||
              "A short introduction helps people decide whether this event is for them."}
          </p>
          <div className="mt-3 flex flex-col gap-2 border-t border-brand-secondary/8 pt-3 font-poppins text-sm text-ink/70">
            <span className="flex items-center gap-2.5">
              <FiCalendar aria-hidden="true" className="shrink-0 text-brand" />
              {event.startDate?.format("ddd, D MMM YYYY") || "Choose a date"}
            </span>
            <span className="flex items-center gap-2.5">
              <FiClock aria-hidden="true" className="shrink-0 text-brand" />
              {event.startTime
                ? `${event.startTime.format("h:mm A")} ${zoneAbbreviation(startInstant, event.timezone)}`.trim()
                : "Choose a time"}
            </span>
            <span className="flex min-w-0 items-center gap-2.5">
              {event.mode === "Online" ? (
                <FiVideo aria-hidden="true" className="shrink-0 text-brand" />
              ) : (
                <FiMapPin aria-hidden="true" className="shrink-0 text-brand" />
              )}
              <span className="min-w-0 break-words">
                {event.mode === "Online"
                  ? event.platform || "Online"
                  : `${event.mode === "Hybrid" ? "Hybrid · " : ""}${
                      [event.city, event.country].filter(Boolean).join(", ") ||
                      "Add a location"
                    }`}
              </span>
            </span>
          </div>
          <div className="mt-3 flex items-center gap-2.5 border-t border-brand-secondary/8 pt-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand/10 font-outfit text-sm font-semibold text-brand">
              {organizationName?.slice(0, 1) || "O"}
            </span>
            <span className="min-w-0 font-poppins text-sm break-words text-ink/70">
              Hosted by{" "}
              <span className="font-medium text-brand-secondary">
                {organizationName || "Your organization"}
              </span>
            </span>
          </div>
        </div>
      </article>
      {note && (
        <p className="mt-3 mb-0 font-poppins text-sm leading-5 text-ink/65">
          {note}
        </p>
      )}
    </div>
  );
};

export default EventPreview;
