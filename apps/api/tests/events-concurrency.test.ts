import * as organizationService from "../src/modules/organizations/organization.service";
import { buildTestApp } from "./helpers/test-app";
import { eventApi, eventTimes, DAY_MS } from "./helpers/events";
import { addressesOf, countEvents, emailsOf } from "./helpers/records";

const app = buildTestApp();
const api = eventApi(app);

const CHANGED = "This event just changed. Reload and try again.";

/**
 * Lets another request run in full after the next one has read the event and
 * before it writes: the interleaving two taps can produce, made to happen every
 * time. Every organizer action looks up the caller's organization between the
 * two, so that is where the other request is slipped in.
 */
function beforeNextWrite(meanwhile: () => PromiseLike<unknown>) {
  const original = organizationService.findByOwnerEmail;
  jest
    .spyOn(organizationService, "findByOwnerEmail")
    .mockImplementationOnce(async (email) => {
      const organization = await original(email);
      await meanwhile();
      return organization;
    });
}

afterEach(() => jest.restoreAllMocks());

async function setUp(uid: string, overrides: Record<string, unknown> = {}) {
  const host = await api.signupHost();
  await api.create(host, uid, overrides).expect(201);
  return {
    host,
    publish: () => api.as(host, "post", `/events/${uid}/publish`),
    unpublish: () => api.as(host, "post", `/events/${uid}/unpublish`),
    cancel: () => api.as(host, "post", `/events/${uid}/cancel`),
    remove: () => api.as(host, "delete", `/events/${uid}`),
    edit: (body: Record<string, unknown>) => api.patch(host, uid, body),
    stored: () => api.stored(uid),
  };
}

describe("Two changes to one event at once", () => {
  it("does not publish a draft whose description is being cleared", async () => {
    const event = await setUp("race", { status: "draft" });
    beforeNextWrite(() => event.edit({ description: "" }).expect(200));

    const published = await event.publish();

    expect(published.status).toBe(409);
    expect(published.body.message).toBe(CHANGED);
    const saved = await event.stored();
    expect(saved.status).toBe("draft");
    expect(saved).not.toHaveProperty("description");
  });

  it("does not clear the description of a draft that was just published", async () => {
    const event = await setUp("race", { status: "draft" });
    beforeNextWrite(() => event.publish().expect(200));

    const edited = await event.edit({ description: "" });

    expect(edited.status).toBe(409);
    expect(edited.body.message).toBe(CHANGED);
    const saved = await event.stored();
    expect(saved.status).toBe("published");
    expect(saved.description).toBeTruthy();
  });

  it("never ends up published and incomplete when both are fired together", async () => {
    const host = await api.signupHost();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const uid = `together-${attempt}`;
      await api.create(host, uid, { status: "draft" }).expect(201);

      const results = await Promise.all([
        api.patch(host, uid, { description: "" }),
        api.as(host, "post", `/events/${uid}/publish`),
      ]);

      for (const res of results) expect([200, 400, 409]).toContain(res.status);
      const saved = await api.stored(uid);
      if (saved.status === "published") expect(saved.description).toBeTruthy();
    }
  });

  it("refuses an edit that read the event before it was cancelled, and emails no update", async () => {
    const event = await setUp("race");
    const person = await api.signup("person@example.com", "Person");
    await api.join(person, "race").expect(201);
    beforeNextWrite(() => event.cancel().expect(200));

    const edited = await event.edit(eventTimes(3 * DAY_MS));

    expect(edited.status).toBe(409);
    expect(edited.body.message).toBe(CHANGED);
    expect((await event.stored()).status).toBe("cancelled");
    expect(await addressesOf("cancellation")).toEqual(["person@example.com"]);
    expect(await emailsOf("update")).toEqual([]);
  });

  it("emails an update once when the same edit arrives twice", async () => {
    const event = await setUp("race");
    const person = await api.signup("person@example.com", "Person");
    await api.join(person, "race").expect(201);
    const move = eventTimes(3 * DAY_MS);
    beforeNextWrite(() => event.edit(move).expect(200));

    const second = await event.edit(move);

    expect(second.status).toBe(409);
    expect(await emailsOf("update")).toHaveLength(1);
  });

  it("does not bring a cancelled event back as a draft", async () => {
    const event = await setUp("race");
    beforeNextWrite(() => event.cancel().expect(200));

    const unpublished = await event.unpublish();

    expect(unpublished.status).toBe(409);
    expect(unpublished.body.message).toBe(CHANGED);
    expect((await event.stored()).status).toBe("cancelled");
  });

  it("does not cancel, or email about, an event that was just unpublished", async () => {
    const event = await setUp("race");
    beforeNextWrite(() => event.unpublish().expect(200));

    const cancelled = await event.cancel();

    expect(cancelled.status).toBe(409);
    expect(cancelled.body.message).toBe(CHANGED);
    expect((await event.stored()).status).toBe("draft");
    expect(await emailsOf("cancellation")).toEqual([]);
  });

  it("answers 409 when the draft being published has just been deleted", async () => {
    const event = await setUp("race", { status: "draft" });
    beforeNextWrite(() => event.remove().expect(200));

    const published = await event.publish();

    expect(published.status).toBe(409);
    expect(published.body.message).toBe(CHANGED);
    expect(await countEvents()).toBe(0);
  });

  it("does not delete a draft that was just published", async () => {
    const event = await setUp("race", { status: "draft" });
    beforeNextWrite(() => event.publish().expect(200));

    const removed = await event.remove();

    expect(removed.status).toBe(409);
    expect(removed.body.message).toBe(CHANGED);
    expect((await event.stored()).status).toBe("published");
  });

  it("never makes an organizer's save fail because people are joining", async () => {
    const event = await setUp("busy", { capacity: 10 });
    const first = await api.signup("first@example.com", "First");
    const second = await api.signup("second@example.com", "Second");
    await api.join(first, "busy").expect(201);
    beforeNextWrite(async () => {
      await api.join(second, "busy").expect(201);
      await api.as(first, "delete", "/events/busy/registration").expect(200);
      await api.join(first, "busy").expect(201);
    });

    await event.edit({ name: "Edited while people joined" }).expect(200);

    const saved = await event.stored();
    expect(saved.registrationCount).toBe(2);
    expect(saved.name).toBe("Edited while people joined");
  });

  it("keeps accepting changes one after another", async () => {
    const event = await setUp("plain");
    await event.edit({ name: "The first of two edits" }).expect(200);
    await event.edit({ name: "The second of two edits" }).expect(200);

    await event.edit({ name: "A third edit of the event" }).expect(200);
    await event.edit({ name: "And one more after that" }).expect(200);
    await event.edit({ name: "And one more after that" }).expect(200);
    await event.unpublish().expect(200);
    await event.publish().expect(200);
    await event.cancel().expect(200);
  });
});
