import request from "supertest";
import { buildTestApp } from "./helpers/test-app";

const app = buildTestApp();

describe("Accounts are never public", () => {
  beforeEach(async () => {
    await request(app)
      .post("/auth/signup")
      .send({ email: "private@example.com", password: "hunter2" });
  });

  it.each([
    "/user",
    "/user?userName=private",
    "/display/users",
    "/display/organizations",
  ])("has no route at GET %s", async (path) => {
    const res = await request(app).get(path);

    expect(res.status).toBe(404);
    expect(res.text).not.toContain("private@example.com");
  });

  it("ignores userName on the organization directory", async () => {
    const res = await request(app).get("/organizations?userName=private");

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.text).not.toContain("private@example.com");
  });
});
