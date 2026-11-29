import * as database from "../src/config/database";
import request from "supertest";
import { buildTestApp } from "./helpers/test-app";

const app = buildTestApp();

describe("GET /health (O-5)", () => {
  it("answers 200 while the database is connected", async () => {
    const res = await request(app).get("/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", postgres: "connected" });
  });

  it("answers 503 when the database is not connected", async () => {
    const state = jest
      .spyOn(database, "isDatabaseConnected")
      .mockResolvedValue(false);

    const res = await request(app).get("/health");
    state.mockRestore();

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: "unavailable",
      postgres: "disconnected",
    });
  });

  it("answers the liveness check without asking the database", async () => {
    const state = jest.spyOn(database, "isDatabaseConnected");

    const res = await request(app).get("/health/live");

    expect(res.body).toEqual({ status: "ok" });
    expect(state).not.toHaveBeenCalled();
    state.mockRestore();
  });
});
