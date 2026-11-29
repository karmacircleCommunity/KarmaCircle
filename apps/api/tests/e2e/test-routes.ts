/**
 * Test-only routes for the Playwright E2E server (./server.ts), mounted in
 * front of the real app so they never exist in `createApp()` itself and can
 * never ship with the API.
 *
 * Why this exists: the API deliberately refuses to create an event that
 * starts in the past, and refuses to let anyone join an event that has
 * already started. A browser test that needs a completed event, or a past
 * registration on My Events, therefore has no way to build one through the
 * public routes. It creates a future event, lets people join it, and then
 * calls `POST /__test__/events/:uid/backdate` to move it into the past, the
 * same state a real event reaches when its start time goes by.
 */
import { eq } from "drizzle-orm";
import express, { Router } from "express";
import { db } from "../../src/config/database";
import { events } from "../../src/modules/events/event.model";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function createE2eTestRouter() {
  const router = Router();
  router.use(express.json());

  /**
   * Moves an event so it started `daysAgo` days ago and ended two hours
   * later. Registrations are untouched. 404 when the event does not exist.
   */
  router.post("/__test__/events/:uid/backdate", async (req, res) => {
    const daysAgo = Number(req.body?.daysAgo ?? 1);
    if (!Number.isFinite(daysAgo) || daysAgo <= 0) {
      res.status(400).json({ message: "daysAgo must be a positive number" });
      return;
    }

    const startTime = new Date(Date.now() - daysAgo * DAY_MS);
    const endTime = new Date(startTime.getTime() + 2 * HOUR_MS);
    const startOfDay = new Date(startTime);
    startOfDay.setUTCHours(0, 0, 0, 0);
    const endOfDay = new Date(endTime);
    endOfDay.setUTCHours(0, 0, 0, 0);

    const updated = await db
      .update(events)
      .set({ startTime, endTime, startDate: startOfDay, endDate: endOfDay })
      .where(eq(events.uid, req.params.uid))
      .returning({ uid: events.uid });

    if (updated.length === 0) {
      res.status(404).json({ message: "Event not found" });
      return;
    }
    res.status(204).end();
  });

  /**
   * Gives an event a fundraiser (the money it is raising alongside the
   * volunteering). The create and edit routes deliberately cannot set one yet
   * (PG-26 is undecided), so a browser test of the event page's "Contribute"
   * button has no other way to build an event that shows the panel. 404 when
   * the event does not exist.
   */
  router.post("/__test__/events/:uid/fundraiser", async (req, res) => {
    const updated = await db
      .update(events)
      .set({
        fundraiser: {
          purpose: "Tools, gloves and bags for the clean-up crew.",
          goal: 50000,
          raised: 12000,
          currency: "INR",
          supporters: 18,
        },
      })
      .where(eq(events.uid, req.params.uid))
      .returning({ uid: events.uid });

    if (updated.length === 0) {
      res.status(404).json({ message: "Event not found" });
      return;
    }
    res.status(204).end();
  });

  return router;
}
