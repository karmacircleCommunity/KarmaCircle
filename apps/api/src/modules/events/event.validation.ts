import { z } from "zod";
import { env } from "../../config/env";
import { paginationQuerySchema } from "../../utils/pagination";
import {
  aborting,
  arraysOnly,
  atLeast,
  atMost,
  wholeNumber,
} from "../../utils/validation";
import {
  COVER_IMAGE_URL_MAX_LENGTH,
  EVENT_ACCESS_LEVELS,
  EVENT_ADDRESS_MAX_LENGTH,
  EVENT_ABOUT_MAX_PARAGRAPHS,
  EVENT_ABOUT_PARAGRAPH_MAX_LENGTH,
  EVENT_AGENDA_DETAIL_MAX_LENGTH,
  EVENT_AGENDA_MAX_ITEMS,
  EVENT_AGENDA_TIME_MAX_LENGTH,
  EVENT_AGENDA_TITLE_MAX_LENGTH,
  EVENT_BRING_ALONG_ITEM_MAX_LENGTH,
  EVENT_BRING_ALONG_MAX_ITEMS,
  EVENT_CAPACITY_MAX,
  EVENT_CITY_MAX_LENGTH,
  EVENT_CONTACT_EMAIL_MAX_LENGTH,
  EVENT_COST_MAX_AMOUNT,
  EVENT_COST_NOTE_MAX_LENGTH,
  EVENT_GETTING_THERE_MAX_LENGTH,
  EVENT_INVITES_PER_REQUEST_MAX,
  EVENT_JOIN_NOTE_MAX_LENGTH,
  EVENT_LANGUAGE_MAX_LENGTH,
  EVENT_LANGUAGES_MAX_ITEMS,
  EVENT_MINIMUM_AGE_MAX,
  EVENT_COUNTRY_MAX_LENGTH,
  EVENT_DESCRIPTION_MAX_LENGTH,
  EVENT_DESCRIPTION_MIN_LENGTH,
  EVENT_NAME_MAX_LENGTH,
  EVENT_NAME_MIN_LENGTH,
  EVENT_PLATFORM_LINK_MAX_LENGTH,
  EVENT_PLATFORM_MAX_LENGTH,
  EVENT_SEARCH_MAX_LENGTH,
  EVENT_TAG_MAX_LENGTH,
  EVENT_TIMEZONE_MAX_LENGTH,
  EVENT_TAGS_MAX_ITEMS,
  EVENT_TYPES,
  EVENT_STATE_MAX_LENGTH,
  REGISTRATION_NOTE_MAX_LENGTH,
  RESERVED_EVENT_UIDS,
} from "./event.constants";

const OFFLINE_REQUIRED_FIELDS = [
  "city",
  "state",
  "country",
  "address",
] as const;
const ONLINE_REQUIRED_FIELDS = ["platform", "platformLink"] as const;

/**
 * Whether `value` names a real IANA timezone in its full `Area/Location` form
 * (or `UTC`), by asking the runtime's own database (the same one that formats
 * the dates), so the list is never out of date and a made-up zone can never be
 * stored. The runtime also accepts legacy short aliases such as `IST` and `EST`;
 * those are refused because an abbreviation can mean more than one place.
 */
export const isValidTimeZone = (value: string) => {
  if (value !== "UTC" && !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+$/.test(value)) {
    return false;
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const isHttpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const isHttpsUrl = (value: string) => {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
};

/**
 * Outside production, an image uploaded to this API's own disk (the `direct`
 * upload driver) is served over plain http from `/uploads/files/`, since local
 * development has no TLS. Accepted only there, and only for that path.
 */
const isLocalUploadUrl = (value: string) => {
  if (env.NODE_ENV === "production") return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "http:" &&
      url.pathname.startsWith("/uploads/files/event-covers/")
    );
  } catch {
    return false;
  }
};

/**
 * A cover image is an https link: to an image uploaded through
 * `POST /uploads/event-covers` (the form's own path), or to one hosted
 * elsewhere. A base64 data URL is refused: that is what used to put every
 * image inside the event document and every image inside every event list
 * (DB-1). Events saved that way before still read fine; `scripts/migrate-event-covers.ts`
 * moves them to storage.
 */
const coverImageSchema = z
  .string()
  .trim()
  .superRefine((value, ctx) => {
    // Blank means "no cover". Whether one is required is a publishing rule.
    if (!value) return;

    if (value.startsWith("data:")) {
      ctx.addIssue({
        code: "custom",
        message:
          "Upload the cover image and send its https link, not the image data",
        continue: false,
      });
      return;
    }

    if (
      value.length > COVER_IMAGE_URL_MAX_LENGTH ||
      !(isHttpsUrl(value) || isLocalUploadUrl(value))
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Cover image must be an https link to an uploaded image",
        continue: false,
      });
    }
  });

/**
 * A text an organizer may leave out while the event is a draft. Blank and `null`
 * both mean "no value" (on edit they clear the field); anything else must pass
 * `schema`. Whether the value must be there is a publishing rule, checked by
 * `addEventRuleIssues`, never here.
 */
const clearable = (schema: z.ZodType<string, string>) =>
  schema
    .nullable()
    .transform((value) => value || undefined)
    .optional();

/** A trimmed, clearable text with a maximum length. */
const clearableText = (label: string, maxLength: number) =>
  clearable(
    z
      .string()
      .trim()
      .refine(
        ...aborting(
          atMost(
            maxLength,
            `Keep the ${label} to ${maxLength} characters or fewer`,
          ),
        ),
      ),
  );

const NAME_LENGTH_MESSAGE = `Name should be between ${EVENT_NAME_MIN_LENGTH} and ${EVENT_NAME_MAX_LENGTH} characters`;
const DESCRIPTION_LENGTH_MESSAGE = `Description should be between ${EVENT_DESCRIPTION_MIN_LENGTH} and ${EVENT_DESCRIPTION_MAX_LENGTH} characters`;

/**
 * A list of short texts with each item trimmed and non-empty. On edit, `[]`
 * clears the field.
 */
const textList = (maxItems: number, maxLength: number) =>
  z
    .array(
      z
        .string()
        .trim()
        .refine(...atLeast(1))
        .refine(...atMost(maxLength)),
    )
    .max(maxItems, arraysOnly);

/**
 * The optional detail-page fields (PG-7). Every one is optional, and `null`
 * means "remove it" when editing (and is ignored on create). `isGovernmentSponsored`
 * and `fundraiser` are deliberately not here: the first is a server-only trust
 * badge, the second waits on the money decision (PG-26).
 */
const detailShape = {
  /** Long-form paragraphs for "About this event". */
  about: textList(
    EVENT_ABOUT_MAX_PARAGRAPHS,
    EVENT_ABOUT_PARAGRAPH_MAX_LENGTH,
  ).optional(),
  /** Shown on the join panel. */
  contactEmail: z
    .string()
    .trim()
    .refine(...atMost(EVENT_CONTACT_EMAIL_MAX_LENGTH))
    .email("Enter a valid contact email")
    .nullable()
    .optional(),
  /** Absent means free. A price is the exception, so zero is rejected. */
  cost: z
    .object({
      amount: z
        .number()
        .positive(
          "A fee must be more than zero. Leave the cost out for a free event",
        )
        .max(EVENT_COST_MAX_AMOUNT),
      currency: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter code such as INR"),
      note: z
        .string()
        .trim()
        .refine(...atMost(EVENT_COST_NOTE_MAX_LENGTH))
        .optional(),
    })
    .strict()
    .nullable()
    .optional(),
  bringAlong: textList(
    EVENT_BRING_ALONG_MAX_ITEMS,
    EVENT_BRING_ALONG_ITEM_MAX_LENGTH,
  ).optional(),
  languages: textList(
    EVENT_LANGUAGES_MAX_ITEMS,
    EVENT_LANGUAGE_MAX_LENGTH,
  ).optional(),
  minimumAge: z
    .number()
    .refine(...wholeNumber("Minimum age must be a whole number"))
    .min(1)
    .max(EVENT_MINIMUM_AGE_MAX)
    .nullable()
    .optional(),
  agenda: z
    .array(
      z
        .object({
          time: z
            .string()
            .trim()
            .refine(...atLeast(1))
            .refine(...atMost(EVENT_AGENDA_TIME_MAX_LENGTH)),
          title: z
            .string()
            .trim()
            .refine(...atLeast(1))
            .refine(...atMost(EVENT_AGENDA_TITLE_MAX_LENGTH)),
          detail: z
            .string()
            .trim()
            .refine(...atMost(EVENT_AGENDA_DETAIL_MAX_LENGTH))
            .optional(),
        })
        .strict(),
    )
    .max(EVENT_AGENDA_MAX_ITEMS, arraysOnly)
    .optional(),
  /** Offline events: directions, alongside the address. */
  gettingThere: z
    .string()
    .trim()
    .refine(...atMost(EVENT_GETTING_THERE_MAX_LENGTH))
    .nullable()
    .optional(),
  /** Online events: how and when the join link reaches an attendee. */
  linkDelivery: z
    .string()
    .trim()
    .refine(...atMost(EVENT_JOIN_NOTE_MAX_LENGTH))
    .nullable()
    .optional(),
  /** Online events: anything to have ready before joining. */
  joinRequirements: z
    .string()
    .trim()
    .refine(...atMost(EVENT_JOIN_NOTE_MAX_LENGTH))
    .nullable()
    .optional(),
};

/**
 * The fields an organizer can set on an event, shared by create and edit. The
 * page address (`uid`) is deliberately not here: it is chosen once at creation
 * and never changes, because registrations point at it (see DB-5).
 */
const editableEventShape = {
  name: z
    .string({
      error: (issue) => (issue.input === undefined ? "Add a name" : undefined),
    })
    .trim()
    .refine(...atLeast(EVENT_NAME_MIN_LENGTH, NAME_LENGTH_MESSAGE))
    .refine(...atMost(EVENT_NAME_MAX_LENGTH, NAME_LENGTH_MESSAGE)),
  /** The minimum length applies only once the event is published. */
  description: clearable(
    z
      .string()
      .trim()
      .refine(
        ...aborting(
          atMost(EVENT_DESCRIPTION_MAX_LENGTH, DESCRIPTION_LENGTH_MESSAGE),
        ),
      ),
  ),
  coverImage: clearable(coverImageSchema),
  mode: z.enum(["Online", "Offline", "Hybrid"], {
    error: (issue) =>
      issue.input === undefined ? "Choose where the event happens" : undefined,
  }),
  startTime: z.coerce.date(),
  endTime: z.coerce.date(),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  city: clearableText("city", EVENT_CITY_MAX_LENGTH),
  state: clearableText("state", EVENT_STATE_MAX_LENGTH),
  country: clearableText("country", EVENT_COUNTRY_MAX_LENGTH),
  address: clearableText("address", EVENT_ADDRESS_MAX_LENGTH),
  mapIframe: z.string().optional(),
  platform: clearableText("platform", EVENT_PLATFORM_MAX_LENGTH),
  platformLink: clearableText("meeting link", EVENT_PLATFORM_LINK_MAX_LENGTH),
  ...detailShape,
  /**
   * The IANA timezone the event is held in (PG-11), for example `Asia/Kolkata`.
   * Optional for compatibility; the web form always sends one. It does not move
   * `startTime` or `endTime` (those are exact instants); it records which clock
   * the organizer was reading.
   */
  timezone: z
    .string()
    .trim()
    .refine(...atLeast(1))
    .refine(...atMost(EVENT_TIMEZONE_MAX_LENGTH))
    .refine(isValidTimeZone, { message: "Choose a valid timezone" })
    .optional(),
  /** What kind of event this is (PG-9). Optional for compatibility; the web form requires it. */
  eventType: z.enum(EVENT_TYPES).optional(),
  /** Free-text tags, lower-cased and de-duplicated; `[]` clears them on edit. */
  tags: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .refine(...aborting(atLeast(1)))
        .refine(...aborting(atMost(EVENT_TAG_MAX_LENGTH))),
    )
    .max(EVENT_TAGS_MAX_ITEMS, arraysOnly)
    .transform((tags) => [...new Set(tags)])
    .optional(),
  /**
   * Most people who can join (PG-5). Leave it out for no limit. `null` is only
   * meaningful when editing, where it removes an existing limit.
   */
  capacity: z
    .number()
    .refine(...wholeNumber("Capacity must be a whole number"))
    .min(1, "Capacity must be at least 1")
    .max(EVENT_CAPACITY_MAX, `Capacity can be at most ${EVENT_CAPACITY_MAX}`)
    .nullable()
    .optional(),
  /**
   * Who can join (PG-4): `open` (the default), `approval` (the organizer
   * approves each person) or `invite` (only invited emails). Organizer-settable,
   * unlike `isGovernmentSponsored` (server/seed-only, see event.model.ts): it is
   * a statement about their own event, not a claim about a third party.
   */
  access: z.enum(EVENT_ACCESS_LEVELS).optional(),
  /** Whether a full event takes a waitlist (PG-14). On by default. */
  waitlistEnabled: z.boolean().optional(),
};

type EventRuleFields = {
  mode: "Online" | "Offline" | "Hybrid";
  startTime: Date;
  endTime: Date;
  description?: string;
  coverImage?: string;
  city?: string;
  state?: string;
  country?: string;
  address?: string;
  platform?: string;
  platformLink?: string;
};

/**
 * Which fields must be filled in. A `draft` needs none beyond what the schema
 * itself demands (name, address, mode and times). `publish` (creating a
 * published event, or publishing a draft) needs the whole listing. A
 * `published-edit` keeps the mode's fields complete and judges the description
 * and cover only when the edit sends them, so an older event saved without one
 * can still have a typo fixed, while neither can be cleared or shortened.
 */
type EventRuleOptions = { requireFutureStart: boolean } & (
  | { stage: "draft" | "publish" }
  | { stage: "published-edit"; edited: ReadonlySet<string> }
);

/** How each field a published event needs is named in an error message. */
const REQUIRED_FIELD_NAMES = {
  description: "a description",
  coverImage: "a cover image",
  city: "a city",
  state: "a state",
  country: "a country",
  address: "an address",
  platform: "a platform",
  platformLink: "a meeting link",
} as const;

/**
 * The cross-field rules a saved event must satisfy: the end follows the start,
 * the start is not in the past (only checked when `requireFutureStart` is set,
 * so an edit that leaves a running event's start alone still passes), a meeting
 * link is an http(s) address, and, unless it is a draft, the listing is
 * complete (see `EventRuleOptions`). Issues are added in the order the event
 * form shows the fields, since a client may show only the first.
 */
const addEventRuleIssues = (
  data: EventRuleFields,
  ctx: z.RefinementCtx,
  options: EventRuleOptions,
) => {
  const addIssue = (path: keyof EventRuleFields, message: string) =>
    ctx.addIssue({ code: "custom", path: [path], message });
  const addMissing = (field: keyof typeof REQUIRED_FIELD_NAMES) =>
    addIssue(
      field,
      options.stage === "publish"
        ? `Add ${REQUIRED_FIELD_NAMES[field]} before publishing`
        : `A published event needs ${REQUIRED_FIELD_NAMES[field]}`,
    );
  const judged = (field: "description" | "coverImage") =>
    options.stage === "publish" ||
    (options.stage === "published-edit" && options.edited.has(field));

  if (judged("description")) {
    if (!data.description) addMissing("description");
    else if (data.description.length < EVENT_DESCRIPTION_MIN_LENGTH) {
      addIssue("description", DESCRIPTION_LENGTH_MESSAGE);
    }
  }
  if (judged("coverImage") && !data.coverImage) addMissing("coverImage");

  if (data.endTime.getTime() <= data.startTime.getTime()) {
    addIssue("endTime", "End time must be after the start time");
  }

  if (options.requireFutureStart && data.startTime.getTime() < Date.now()) {
    addIssue("startTime", "Start time must be in the future");
  }

  if (options.stage !== "draft") {
    // Hybrid needs both a venue and a way to join online.
    const requiredFields =
      data.mode === "Offline"
        ? OFFLINE_REQUIRED_FIELDS
        : data.mode === "Online"
          ? ONLINE_REQUIRED_FIELDS
          : [...OFFLINE_REQUIRED_FIELDS, ...ONLINE_REQUIRED_FIELDS];

    for (const field of requiredFields) {
      if (!data[field]) addMissing(field);
    }
  }

  if (
    data.mode !== "Offline" &&
    data.platformLink &&
    !isHttpUrl(data.platformLink)
  ) {
    addIssue(
      "platformLink",
      "Meeting link must start with http:// or https://",
    );
  }
};

export const createEventSchema = z
  .object({
    uid: z
      .string()
      .regex(
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
        "Use lowercase letters, numbers, and single hyphens in the event page address",
      )
      .refine((uid) => !RESERVED_EVENT_UIDS.includes(uid), {
        message: "That event page address is reserved. Choose another one",
      }),
    ...editableEventShape,
    /**
     * `draft` saves the event hidden from everyone but its organization (PG-15);
     * `published` (the default) makes it public. Only create sets this: after
     * that the publish, unpublish and cancel routes move it.
     */
    status: z.enum(["draft", "published"]).optional(),
  })
  .superRefine((data, ctx) =>
    addEventRuleIssues(data, ctx, {
      requireFutureStart: true,
      stage: data.status === "draft" ? "draft" : "publish",
    }),
  );

/**
 * Edit body: any subset of the editable fields (never `uid`, which is
 * rejected as an unknown key). The cross-field and completeness rules run in the
 * service on the stored event merged with this body, because a lone `endTime`
 * or `mode` can only be judged against the rest of the event, and only the
 * stored event says whether it is a draft.
 */
export const updateEventSchema = z
  .object(editableEventShape)
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Send at least one field to change",
  });

/**
 * Re-checks the cross-field rules on a stored or merged event (service-side, for
 * edit and publish). Throws a `ZodError`, which the global error handler returns
 * as a `400`.
 */
export function assertEventRules(
  fields: EventRuleFields,
  options: EventRuleOptions,
) {
  z.custom<EventRuleFields>()
    .superRefine((data, ctx) => addEventRuleIssues(data, ctx, options))
    .parse(fields);
}

export const listEventsQuerySchema = z
  .object({
    uid: z.string().optional(),
    slug: z.string().optional(),
    /**
     * Filters to one host's own events — matched against either the real
     * `organizerHandle` link or the legacy free-text `hostUsername` (see
     * event.service.ts#findAll). This is what backs the organization's
     * "Your events" page and its public profile's "Events hosted" section
     * — the alternative, fetching every event and filtering in the
     * browser, silently hides matches on page two.
     */
    host: z
      .string()
      .trim()
      .refine(...atLeast(1))
      .optional(),
    /**
     * Case-insensitive text match on the event's name, city and host name
     * (event.service.ts#findAll). Capped so a pasted wall of text cannot
     * become an expensive pattern; a blank value is treated as no search.
     */
    search: z
      .string()
      .trim()
      .refine(...atMost(EVENT_SEARCH_MAX_LENGTH))
      .transform((value) => value || undefined)
      .optional(),
    /**
     * Splits the list on `startTime` against the server's clock. Left out,
     * every event is returned (the pre-pagination behavior other callers
     * rely on). `upcoming` sorts soonest first, `past` most recent first.
     */
    period: z.enum(["upcoming", "past"]).optional(),
    /** Narrow by where the event happens. */
    mode: z.enum(["Online", "Offline", "Hybrid"]).optional(),
    /** Narrow by what kind of event it is (PG-9). */
    type: z.enum(EVENT_TYPES).optional(),
    /** Narrow by who can join (PG-4). */
    access: z.enum(EVENT_ACCESS_LEVELS).optional(),
  })
  .merge(paginationQuerySchema);

export const eventUidParamsSchema = z.object({
  uid: z
    .string()
    .trim()
    .refine(...atLeast(1)),
});

/** `:registrationId` is checked here, before it reaches a query. */
export const attendeeParamsSchema = eventUidParamsSchema.extend({
  registrationId: z.string().guid("Invalid registration id"),
});

export const attendeesQuerySchema = paginationQuerySchema.extend({
  /** Literal, case-insensitive match on the attendee's name or email. */
  search: z
    .string()
    .trim()
    .refine(...atMost(EVENT_SEARCH_MAX_LENGTH))
    .transform((value) => value || undefined)
    .optional(),
  /** Which registrations to list (PG-14). Left out, only people going. */
  status: z
    .enum(["going", "pending", "waitlisted", "declined", "all"])
    .default("going"),
});

export const checkInBodySchema = z.object({ checkedIn: z.boolean() }).strict();

/**
 * Optional body of a join (PG-4): the note a person can leave when asking to
 * join an approval event. Ignored for the other access levels.
 */
export const joinBodySchema = z
  .object({
    note: z
      .string()
      .trim()
      .refine(
        ...atMost(
          REGISTRATION_NOTE_MAX_LENGTH,
          `Keep the note to ${REGISTRATION_NOTE_MAX_LENGTH} characters or fewer`,
        ),
      )
      .transform((value) => value || undefined)
      .optional(),
  })
  .strict()
  .default({});

/** The people the organizer invites by email (PG-4). */
export const inviteBodySchema = z
  .object({
    emails: z
      .array(
        z
          .string()
          .trim()
          .toLowerCase()
          .email("Enter a valid email")
          .refine(...atMost(254)),
      )
      .min(1, { ...arraysOnly, message: "Add at least one email" })
      .max(EVENT_INVITES_PER_REQUEST_MAX, {
        ...arraysOnly,
        message: `Invite at most ${EVENT_INVITES_PER_REQUEST_MAX} people at a time`,
      })
      .transform((emails) => [...new Set(emails)]),
  })
  .strict();

export const inviteParamsSchema = eventUidParamsSchema.extend({
  inviteId: z.string().guid("Invalid invite id"),
});

export const myEventsQuerySchema = paginationQuerySchema.extend({
  period: z.enum(["upcoming", "past"]).default("upcoming"),
});

export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type ListEventsQuery = z.infer<typeof listEventsQuerySchema>;
export type MyEventsQuery = z.infer<typeof myEventsQuerySchema>;
export type AttendeesQuery = z.infer<typeof attendeesQuerySchema>;
export type CheckInBody = z.infer<typeof checkInBodySchema>;
export type JoinBody = z.infer<typeof joinBodySchema>;
export type InviteBody = z.infer<typeof inviteBodySchema>;
