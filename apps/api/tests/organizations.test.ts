import request from "supertest";
import { buildTestApp } from "./helpers/test-app";
import { db } from "../src/config/database";
import {
  organizationAnalyticsEvents,
  organizations,
} from "../src/modules/organizations/organization.model";
import {
  ORDER_STATUS,
  paymentOrders,
} from "../src/modules/payments/order.model";
import { ensureAccount } from "./helpers/records";

const app = buildTestApp();

const organization = {
  email: "helping-hands@example.com",
  password: "hunter2",
  name: "Helping Hands",
  userType: "organization",
};

// Everything on REQUIRED_FIELDS (organization.service.ts) in one go — the
// setup form can save any subset, but a test that publishes needs all of it.
const completeProfile = {
  description: "We run weekend food drives across the city.",
  tag: "NGO",
  domains: ["Food and hunger"],
  teamSize: 12,
  city: "Kolkata",
};

async function signUpOrganization() {
  const res = await request(app).post("/auth/signup").send(organization);
  expect(res.status).toBe(201);
  return { cookie: res.headers["set-cookie"][0], userName: res.body.user.userName };
}

describe("Organizations", () => {
  describe("GET /organizations/dashboard", () => {
    it("separates sample contribution amounts from verified totals and marks sample views", async () => {
      const { cookie, userName } = await signUpOrganization();
      await request(app).patch("/organizations/me").set("Cookie", cookie).send({
        ...completeProfile,
        sponsorship: { enabled: true },
      });

      await db.insert(paymentOrders).values([
        {
          organizationHandle: userName,
          amountPaise: 2300,
          currency: "INR",
          razorpayOrderId: "dashboard-verified-order",
          status: ORDER_STATUS.Paid,
          supporterName: "Verified Supporter",
        },
        {
          organizationHandle: userName,
          amountPaise: 5000,
          currency: "INR",
          razorpayOrderId: "dashboard-sample-order",
          status: ORDER_STATUS.Paid,
          supporterName: "Sample Supporter",
          isDemo: true,
        },
      ]);
      await db.insert(organizationAnalyticsEvents).values([
        { organizationHandle: userName, eventType: "profile_view", occurredAt: new Date() },
        { organizationHandle: userName, eventType: "profile_view", occurredAt: new Date(), isDemo: true },
      ]);

      const res = await request(app).get("/organizations/dashboard").set("Cookie", cookie);

      expect(res.status).toBe(200);
      expect(res.body.includesDemoData).toBe(true);
      expect(res.body.metrics.supporters).toBe(2);
      expect(res.body.metrics.verifiedSupporters).toBe(1);
      expect(res.body.metrics.raisedViaPlatform).toBe(23);
      expect(res.body.metrics.demoSupporters).toBe(1);
      expect(res.body.metrics.demoRaisedViaPlatform).toBe(50);
      expect(res.body.viewsByDay.reduce((total: number, row: { demoViews: number }) => total + row.demoViews, 0)).toBe(1);
      expect(res.body.supporters.map((supporter: { isDemo: boolean }) => supporter.isDemo).sort()).toEqual([false, true]);
    });

    it("rejects an individual account", async () => {
      const signup = await request(app).post("/auth/signup").send({ email: "dashboard-solo@example.com", password: "hunter2" });

      const res = await request(app).get("/organizations/dashboard").set("Cookie", signup.headers["set-cookie"][0]);

      expect(res.status).toBe(403);
    });
  });

  describe("GET /organizations/me", () => {
    it("returns the draft record created at signup, listing what is still missing", async () => {
      const { cookie } = await signUpOrganization();

      const res = await request(app).get("/organizations/me").set("Cookie", cookie);

      expect(res.status).toBe(200);
      expect(res.body.name).toBe(organization.name);
      expect(res.body.status).toBe("draft");
      expect(res.body.isLive).toBe(false);
      expect(res.body.missingFields).toEqual(
        expect.arrayContaining(["description", "tag", "domains", "teamSize", "city"]),
      );
    });

    it("rejects an anonymous caller with 401", async () => {
      const res = await request(app).get("/organizations/me");
      expect(res.status).toBe(401);
    });

    it("rejects an individual account with 403", async () => {
      const signup = await request(app)
        .post("/auth/signup")
        .send({ email: "solo@example.com", password: "hunter2" });

      const res = await request(app)
        .get("/organizations/me")
        .set("Cookie", signup.headers["set-cookie"][0]);

      expect(res.status).toBe(403);
    });
  });

  describe("staying hidden until the profile is complete", () => {
    it("keeps a draft organization out of the directory and 404s its public profile", async () => {
      const { userName } = await signUpOrganization();

      const list = await request(app).get("/organizations");
      expect(list.body.data).toHaveLength(0);

      const profile = await request(app).get(`/organizations/${userName}`);
      expect(profile.status).toBe(404);
    });

    it("publishes the organization as soon as the last required field lands", async () => {
      const { cookie, userName } = await signUpOrganization();

      // A partial save keeps it in draft — the form is allowed to save
      // progress without going live.
      const partial = await request(app)
        .patch("/organizations/me")
        .set("Cookie", cookie)
        .send({ description: completeProfile.description, city: "Kolkata" });
      expect(partial.status).toBe(200);
      expect(partial.body.organization.status).toBe("draft");
      const stillEmpty = await request(app).get("/organizations");
      expect(stillEmpty.body.data).toHaveLength(0);

      const complete = await request(app)
        .patch("/organizations/me")
        .set("Cookie", cookie)
        .send(completeProfile);
      expect(complete.status).toBe(200);
      expect(complete.body.organization.status).toBe("live");
      expect(complete.body.organization.missingFields).toEqual([]);

      const list = await request(app).get("/organizations");
      expect(list.body.data.map((o: { name: string }) => o.name)).toContain(
        organization.name,
      );

      const profile = await request(app).get(`/organizations/${userName}`);
      expect(profile.status).toBe(200);
      expect(profile.body.handle).toBe(userName);
    });
  });

  describe("the public shape", () => {
    it("never exposes the owner's email or the member list", async () => {
      const { cookie, userName } = await signUpOrganization();
      await request(app).patch("/organizations/me").set("Cookie", cookie).send(completeProfile);

      const res = await request(app).get(`/organizations/${userName}`);

      expect(res.status).toBe(200);
      expect(res.body.ownerEmail).toBeUndefined();
      expect(res.body.members).toBeUndefined();
      expect(res.body.status).toBeUndefined();
    });
  });

  describe("paging the directory", () => {
    it("never repeats or skips one when records tie on the sort fields", async () => {
      const createdAt = new Date("2026-01-01T00:00:00Z");
      for (const [index, letter] of ["a", "b", "c", "d", "e"].entries()) {
        const handle = `tie-${letter}`;
        const ownerEmail = `${handle}@example.com`;
        await ensureAccount(ownerEmail, { userType: "organization" });
        await db.insert(organizations).values({
          id: `00000000-0000-4000-8000-00000000000${index + 1}`,
          handle,
          name: `Tie ${letter}`,
          ownerEmail,
          status: "live",
          createdAt,
        });
      }

      const seen: string[] = [];
      for (const page of [1, 2, 3]) {
        const res = await request(app)
          .get("/organizations")
          .query({ page, limit: 2 });
        expect(res.status).toBe(200);
        seen.push(
          ...res.body.data.map((item: { handle: string }) => item.handle),
        );
      }

      // Highest id first.
      expect(seen).toEqual(["tie-e", "tie-d", "tie-c", "tie-b", "tie-a"]);
    });
  });

  describe("filters", () => {
    it("narrows the directory by search term and by domain", async () => {
      const { cookie } = await signUpOrganization();
      await request(app).patch("/organizations/me").set("Cookie", cookie).send(completeProfile);

      const byCity = await request(app).get("/organizations").query({ search: "kolk" });
      expect(byCity.body.data).toHaveLength(1);

      const byDomain = await request(app)
        .get("/organizations")
        .query({ domain: "Animal welfare" });
      expect(byDomain.body.data).toHaveLength(0);
    });
  });

  describe("what an organization may not set about itself", () => {
    it("rejects an attempt to write status or verified with 400", async () => {
      const { cookie } = await signUpOrganization();

      const res = await request(app)
        .patch("/organizations/me")
        .set("Cookie", cookie)
        .send({ ...completeProfile, verified: true, status: "live" });

      expect(res.status).toBe(400);
    });
  });

  describe("contact details", () => {
    it("accepts a phone number written the ordinary way", async () => {
      const { cookie } = await signUpOrganization();

      const res = await request(app)
        .patch("/organizations/me")
        .set("Cookie", cookie)
        .send({
          website: "https://helpinghands.org",
          contactEmail: "hello@helpinghands.org",
          contactPhone: "+91 98300 00000",
        });

      expect(res.status).toBe(200);
      expect(res.body.organization.contactPhone).toBe("+91 98300 00000");
    });

    it.each([
      ["punctuation that is not a separator", "8245034+======"],
      ["too few digits", "82450"],
      ["more digits than E.164 allows", "1234567890123456"],
      ["letters", "call me maybe"],
    ])("rejects a contactPhone with %s", async (_case, contactPhone) => {
      const { cookie } = await signUpOrganization();

      const res = await request(app)
        .patch("/organizations/me")
        .set("Cookie", cookie)
        .send({ contactPhone });

      expect(res.status).toBe(400);
    });
  });

  describe("public presence fields", () => {
    it("round-trips socialLinks, leadership, sponsorship and location extras", async () => {
      const { cookie, userName } = await signUpOrganization();

      const presence = {
        address: "12 MG Road",
        mapIframe: "https://maps.example.com/embed?q=12+MG+Road",
        socialLinks: {
          instagram: "https://instagram.com/helpinghands",
          twitter: "https://x.com/helpinghands",
        },
        leadership: [
          { name: "Asha Verma", title: "Founder", bio: "Started it all in 2020." },
        ],
        sponsorship: { enabled: true },
      };

      const res = await request(app)
        .patch("/organizations/me")
        .set("Cookie", cookie)
        .send({ ...completeProfile, ...presence });

      expect(res.status).toBe(200);
      expect(res.body.organization.sponsorship).toEqual({ enabled: true });
      expect(res.body.organization.leadership).toHaveLength(1);

      const profile = await request(app).get(`/organizations/${userName}`);
      expect(profile.status).toBe(200);
      expect(profile.body.location.address).toBe(presence.address);
      expect(profile.body.location.mapIframe).toBe(presence.mapIframe);
      expect(profile.body.socialLinks).toEqual(presence.socialLinks);
      expect(profile.body.leadership).toEqual(presence.leadership);
      expect(profile.body.sponsorship).toEqual({ enabled: true });
      // Never credited by anything but a verified payment — see payments.test.ts.
      expect(profile.body.raisedViaPlatform).toBe(0);
    });

    it("caps leadership at 8 entries", async () => {
      const { cookie } = await signUpOrganization();

      const leadership = Array.from({ length: 9 }, (_, i) => ({
        name: `Person ${i}`,
        title: "Volunteer",
      }));

      const res = await request(app)
        .patch("/organizations/me")
        .set("Cookie", cookie)
        .send({ leadership });

      expect(res.status).toBe(400);
    });

    it("rejects an unknown socialLinks platform (schema is .strict())", async () => {
      const { cookie } = await signUpOrganization();

      const res = await request(app)
        .patch("/organizations/me")
        .set("Cookie", cookie)
        .send({ socialLinks: { myspace: "https://myspace.com/x" } });

      expect(res.status).toBe(400);
    });
  });

  describe("GET /organizations/taxonomy", () => {
    it("serves the tag and domain lists the setup form renders", async () => {
      const res = await request(app).get("/organizations/taxonomy");

      expect(res.status).toBe(200);
      expect(res.body.tags).toContain("NGO");
      expect(res.body.domains).toContain("Animal welfare");
    });
  });
});
