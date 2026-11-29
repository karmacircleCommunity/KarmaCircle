import request from "supertest";
import { buildTestApp } from "../helpers/test-app";
import { eventBody, signUp } from "./helpers";

const app = buildTestApp();

describe("events", () => {
  it("creates and lists an event, keeping the meeting link private", async () => {
    const host = await signUp(app, "host@example.com", "organization");
    const person = await signUp(app, "person@example.com");
    const online = eventBody("online-meetup", {
      mode: "Online",
      platform: "Zoom",
      platformLink: "https://example.com/join",
      tags: ["River"],
    });

    await person.post("/events/create").send(online).expect(403);
    const created = await host.post("/events/create").send(online).expect(201);
    await host.post("/events/create").send(online).expect(409);

    expect(created.body.savedEvent).toMatchObject({
      uid: "online-meetup",
      organizerHandle: "host",
      status: "published",
      access: "open",
      platformLink: "https://example.com/join",
    });
    expect(created.body.savedEvent).not.toHaveProperty("address");

    const list = await request(app).get("/events?search=river").expect(200);
    expect(list.body.pagination.total).toBe(1);
    expect(list.body.data[0]).not.toHaveProperty("platformLink");
  });

  it("hides a draft until it is published, then edits and cancels it", async () => {
    const host = await signUp(app, "host@example.com", "organization");
    await host
      .post("/events/create")
      .send(eventBody("river-draft", { status: "draft" }))
      .expect(201);

    await request(app).get("/events?uid=river-draft").expect(404);
    await host.get("/events?uid=river-draft").expect(200);
    await host.post("/events/river-draft/publish").expect(200);
    await request(app).get("/events?uid=river-draft").expect(200);

    const edited = await host
      .patch("/events/river-draft")
      .send({ name: "Riverside cleanup morning", capacity: 10 })
      .expect(200);
    expect(edited.body.event).toMatchObject({ capacity: 10 });

    await host.post("/events/river-draft/cancel").expect(200);
    await host.post("/events/river-draft/cancel").expect(409);
    await host.delete("/events/river-draft").expect(409);
  });
});
