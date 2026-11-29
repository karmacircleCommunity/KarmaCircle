import type { Server } from "node:http";
import request from "supertest";

export type Agent = ReturnType<typeof request.agent>;

export const PASSWORD = "Smoke-test-1";

/** A signed-in browser: a new account whose session cookie the agent keeps. */
export async function signUp(
  app: Server,
  email: string,
  userType: "individual" | "organization" = "individual",
): Promise<Agent> {
  const agent = request.agent(app);
  await agent
    .post("/auth/signup")
    .send({ email, password: PASSWORD, userType, name: email.split("@")[0] })
    .expect(201);
  return agent;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** A complete in-person event a week from now. */
export function eventBody(uid: string, changes: Record<string, unknown> = {}) {
  const startTime = new Date(Date.now() + 7 * DAY_MS);
  const endTime = new Date(startTime.getTime() + 2 * 60 * 60 * 1000);
  return {
    uid,
    name: "Community cleanup morning",
    description: "A morning of cleaning up the riverside together.",
    coverImage: "https://example.com/cover.jpg",
    mode: "Offline",
    address: "1 River Road",
    city: "Pune",
    state: "Maharashtra",
    country: "India",
    startTime,
    endTime,
    startDate: startTime,
    endDate: endTime,
    ...changes,
  };
}
