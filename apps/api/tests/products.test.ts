import request from "supertest";
import { findByEmail } from "../src/modules/users/user.service";
import { buildTestApp } from "./helpers/test-app";

const app = buildTestApp();

async function signup(email: string) {
  const res = await request(app)
    .post("/auth/signup")
    .send({ email, password: "hunter2", name: "Test User" });

  const cookie = res.headers["set-cookie"]?.[0];
  if (!cookie) {
    throw new Error("signup did not return a Token cookie");
  }
  return { cookie };
}

describe("Products — cart", () => {
  it("rejects adding to a cart without authentication", async () => {
    const res = await request(app)
      .post("/product/cart/add")
      .send({ productId: "prod-1" });
    expect(res.status).toBe(401);
  });

  it("adds a product to the authenticated caller's own cart", async () => {
    const { cookie } = await signup("cart-owner@example.com");

    const res = await request(app)
      .post("/product/cart/add")
      .set("Cookie", cookie)
      .send({ productId: "prod-1" });

    expect(res.status).toBe(200);

    const profile = await request(app)
      .get("/user/profile")
      .set("Cookie", cookie);
    expect(
      profile.body.user.cart.map((item: { id: string }) => item.id),
    ).toEqual(["prod-1"]);
  });

  it("cannot be used to write into another user's cart — there is no email field to target one", async () => {
    await signup("victim@example.com");
    const { cookie: attackerCookie } = await signup("attacker@example.com");

    // Same request shape a caller would have used pre-fix to target "victim@example.com" —
    // there is no longer a body field that can name a different account at all.
    const res = await request(app)
      .post("/product/cart/add")
      .set("Cookie", attackerCookie)
      .send({ email: "victim@example.com", productId: "prod-1" });

    expect(res.status).toBe(200);

    // The item lands on the authenticated caller's own cart, not the named "victim" account.
    const attacker = await findByEmail("attacker@example.com");
    expect(attacker?.cart.map((item) => item.id)).toEqual(["prod-1"]);

    const victim = await findByEmail("victim@example.com");
    expect(victim?.cart).toEqual([]);
  });
});
