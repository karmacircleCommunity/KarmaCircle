import request from "supertest";
import { buildTestApp } from "../helpers/test-app";
import { PASSWORD, signUp } from "./helpers";

const app = buildTestApp();

describe("accounts and organizations", () => {
  it("signs up, signs in, reads and updates the profile", async () => {
    const agent = await signUp(app, "asha@example.com");

    await request(app)
      .post("/auth/signup")
      .send({ email: "asha@example.com", password: PASSWORD })
      .expect(409);
    await request(app)
      .post("/auth/signin")
      .send({ email: "asha@example.com", password: "wrong" })
      .expect(401);
    await request(app)
      .post("/auth/signin")
      .send({ email: "asha@example.com", password: PASSWORD })
      .expect(200);

    await agent
      .patch("/user/complete")
      .send({ description: "Volunteer", address: { city: "Pune" } })
      .expect(200);
    const { body } = await agent.get("/user/profile").expect(200);

    expect(body.user).toMatchObject({
      email: "asha@example.com",
      userName: "asha",
      userType: "individual",
      description: "Volunteer",
      address: { city: "Pune" },
      config: { hasCompletedProfile: true },
    });
    expect(body.user).not.toHaveProperty("password");
    expect(body.user).not.toHaveProperty("_id");
  });

  it("ends every session on sign-out", async () => {
    const agent = await signUp(app, "ravi@example.com");
    const signedIn = await request(app)
      .post("/auth/signin")
      .send({ email: "ravi@example.com", password: PASSWORD });

    await agent.get("/auth/logout").expect(200);

    await request(app)
      .get("/user/profile")
      .set("Cookie", signedIn.headers["set-cookie"])
      .expect(401);
  });

  it("publishes an organization once its details are complete", async () => {
    const owner = await signUp(app, "ngo@example.com", "organization");
    await request(app).get("/organizations/ngo").expect(404);

    const saved = await owner
      .patch("/organizations/me")
      .send({
        description: "We keep the river clean.",
        tag: "NGO",
        domains: ["Environment"],
        teamSize: 4,
        city: "Pune",
      })
      .expect(200);
    expect(saved.body.organization).toMatchObject({
      status: "live",
      missingFields: [],
    });

    const found = await request(app).get("/organizations?search=river");
    expect(found.body.pagination.total).toBe(1);

    const follower = await signUp(app, "fan@example.com");
    await follower.post("/organizations/ngo/follow").expect(200);
    await follower.post("/organizations/ngo/follow").expect(200);
    await request(app)
      .post("/organizations/ngo/analytics/profile-view")
      .expect(204);

    const dashboard = await owner.get("/organizations/dashboard").expect(200);
    expect(dashboard.body.metrics).toMatchObject({
      followers: 1,
      profileViews: { last7Days: 1, last30Days: 1 },
    });
    expect(dashboard.body.viewsByDay).toHaveLength(1);
  });
});
