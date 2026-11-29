import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../config/database";
import { findByEmail } from "../users/user.service";
import { IEvent, eventRegistrations } from "./event.model";
import { findHostHandle } from "./event.service";

/** An event as a client receives it: no meeting link unless added back. */
function toResponse({ id, version, platformLink: _link, ...event }: IEvent) {
  return { _id: id, ...event, __v: version };
}

export type PresentedEvent = ReturnType<typeof toResponse> & {
  platformLink?: string;
};

/**
 * The one way an event becomes a response. It drops the meeting link and puts it
 * back only for the organization that hosts the event and for people whose
 * registration is going. Send every event a client receives through here: an
 * `IEvent` still holds the link.
 *
 * `viewerEmail` is the signed-in caller (from `requireAuth` or `optionalAuth`),
 * absent for a visitor. A whole list costs the same few queries as one event.
 */
export async function presentEvents(
  events: IEvent[],
  viewerEmail?: string,
): Promise<PresentedEvent[]> {
  const linkVisible = await findEventsShowingLink(events, viewerEmail);

  return events.map((event) => ({
    ...toResponse(event),
    ...(linkVisible.has(event.uid) && { platformLink: event.platformLink }),
  }));
}

export async function presentEvent(event: IEvent, viewerEmail?: string) {
  const [presented] = await presentEvents([event], viewerEmail);
  return presented;
}

/** The `uid`s, among `events`, whose meeting link the viewer may read. */
async function findEventsShowingLink(
  events: IEvent[],
  viewerEmail: string | undefined,
): Promise<Set<string>> {
  const withLink = events.filter((event) => event.platformLink);
  if (!viewerEmail || withLink.length === 0) return new Set();

  const viewer = await findByEmail(viewerEmail);
  if (!viewer) return new Set();

  const handle = await findHostHandle(viewer);
  const hosts = (event: IEvent) => event.organizerHandle === handle;
  const visible = new Set(withLink.filter(hosts).map((event) => event.uid));

  const others = withLink.filter((event) => !hosts(event));
  if (others.length > 0) {
    const going = await db
      .select({ uid: eventRegistrations.eventUid })
      .from(eventRegistrations)
      .where(
        and(
          eq(eventRegistrations.userId, viewer.id),
          inArray(
            eventRegistrations.eventUid,
            others.map((event) => event.uid),
          ),
          eq(eventRegistrations.status, "going"),
        ),
      );
    for (const registration of going) visible.add(registration.uid);
  }

  return visible;
}
