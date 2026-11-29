import { accessLabel } from "@features/events/constants/eventAccess";
import { eventTypeLabel } from "@features/events/constants/eventTypes";
import {
  MODE_LABELS,
  hasOnlineAccess,
  hasVenue,
} from "@features/events/utils/eventMode";
import { zoneOptionLabel } from "@features/events/utils/eventTimezone";
import type { Dayjs } from "dayjs";
import type { EventFormErrors, EventFormState } from "@features/events/types";

interface EventReviewProps {
  event: EventFormState;
  /** Everything publishing would refuse right now. */
  problems: EventFormErrors;
  /** Opens a step by its index. */
  onEdit: (step: number) => void;
}

interface Row {
  label: string;
  value: string;
  fields: (keyof EventFormState)[];
}

const when = (date: Dayjs | null, time: Dayjs | null) =>
  [date?.format("ddd, D MMM YYYY"), time?.format("h:mm A")]
    .filter(Boolean)
    .join(", ");

/** The last step of the create flow: everything entered, and what is missing. */
const EventReview = ({ event, problems, onEdit }: EventReviewProps) => {
  const groups: { title: string; rows: Row[] }[] = [
    {
      title: "The basics",
      rows: [
        { label: "Event name", value: event.name, fields: ["name"] },
        {
          label: "Page address",
          value: event.uid ? `/events/${event.uid}` : "",
          fields: ["uid"],
        },
        {
          label: "Kind of event",
          value: event.eventType ? (eventTypeLabel(event.eventType) ?? "") : "",
          fields: ["eventType"],
        },
        {
          label: "About",
          value: event.description,
          fields: ["description"],
        },
        {
          label: "Tags",
          value: event.tags.trim() || "None",
          fields: ["tags"],
        },
        {
          label: "Cover image",
          value: event.coverImage ? "Added" : "",
          fields: ["coverImage"],
        },
      ],
    },
    {
      title: "Who can attend",
      rows: [
        {
          label: "Who can join",
          value: accessLabel(event.access),
          fields: ["access"],
        },
        {
          label: "Maximum attendees",
          value: event.capacity.trim()
            ? `${event.capacity.trim()}${event.waitlistEnabled ? ", with a waitlist" : ", no waitlist"}`
            : "No limit",
          fields: ["capacity"],
        },
      ],
    },
    {
      title: "When and where",
      rows: [
        { label: "Format", value: MODE_LABELS[event.mode], fields: ["mode"] },
        {
          label: "Starts",
          value: when(event.startDate, event.startTime),
          fields: ["startDate", "startTime"],
        },
        {
          label: "Ends",
          value: when(event.endDate, event.endTime),
          fields: ["endDate", "endTime"],
        },
        {
          label: "Timezone",
          value: zoneOptionLabel(event.timezone),
          fields: ["timezone"],
        },
        ...(hasVenue(event.mode)
          ? ([
              {
                label: "Street address",
                value: event.address,
                fields: ["address"],
              },
              { label: "City", value: event.city, fields: ["city"] },
              {
                label: "State or region",
                value: event.state,
                fields: ["state"],
              },
              { label: "Country", value: event.country, fields: ["country"] },
            ] as Row[])
          : []),
        ...(hasOnlineAccess(event.mode)
          ? ([
              {
                label: "Video platform",
                value: event.platform,
                fields: ["platform"],
              },
              {
                label: "Meeting link",
                value: event.platformLink,
                fields: ["platformLink"],
              },
            ] as Row[])
          : []),
      ],
    },
  ];

  return (
    <div className="divide-y divide-brand-secondary/12">
      {groups.map((group, step) => (
        <div key={group.title} className="py-3 first:pt-0 last:pb-0">
          <div className="flex items-center justify-between gap-3">
            <h3 className="m-0 font-outfit text-body font-semibold text-brand-secondary">
              {group.title}
            </h3>
            <button
              type="button"
              onClick={() => onEdit(step)}
              aria-label={`Edit ${group.title.toLowerCase()}`}
              className="-mr-2 min-h-11 cursor-pointer rounded-lg border-0 bg-transparent px-2 font-outfit text-sm font-semibold text-brand transition-colors hover:text-brand-hover"
            >
              Edit
            </button>
          </div>
          <dl className="m-0">
            {group.rows.map((row) => {
              const problem = row.fields
                .map((field) => problems[field])
                .find(Boolean);
              return (
                <div
                  key={row.label}
                  className="grid gap-x-4 py-1 sm:grid-cols-[10rem_minmax(0,1fr)]"
                >
                  <dt className="font-poppins text-sm text-ink/65">
                    {row.label}
                  </dt>
                  <dd className="m-0 min-w-0 font-outfit text-body break-words text-ink">
                    {row.value}
                    {problem && (
                      <span className="block font-poppins text-sm text-error">
                        {problem}
                      </span>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      ))}
    </div>
  );
};

export default EventReview;
