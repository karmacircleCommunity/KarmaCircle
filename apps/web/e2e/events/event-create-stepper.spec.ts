import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_API_URL } from "../env";
import {
  chooseKind,
  chooseOption,
  createEvent,
  openCreateStep,
  publishFromCreateForm,
  signUpOrganization,
  TINY_PNG_BASE64,
  uniqueStamp,
} from "./event-helpers";

/**
 * The create flow's four-step stepper at phone, tablet, laptop and very wide
 * sizes. Phone sizes run with touch input (and mobile emulation where the
 * browser supports it).
 */

const SIZES = [
  { label: "small phone", width: 320, height: 640 },
  { label: "phone", width: 390, height: 844 },
  { label: "large phone", width: 430, height: 932 },
  { label: "phone on its side", width: 844, height: 390 },
  { label: "tablet", width: 768, height: 1024 },
  { label: "small laptop", width: 1280, height: 720 },
  { label: "laptop", width: 1470, height: 800 },
  { label: "very wide screen", width: 2560, height: 1440 },
] as const;

/** From this width the stepper names every step; below it, only the open one. */
const NAMED_STEPS_FROM = 768;
/** From this width the live preview sits beside the form on every step. */
const SIDE_PREVIEW_FROM = 1024;

function slugFromName(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function openCreateForm(page: Page, width: number, height: number) {
  await signUpOrganization(page, uniqueStamp());
  await page.setViewportSize({ width, height });
  await page.goto("/organization/events/new");
  await expect(
    page.getByRole("heading", { level: 1, name: "Bring people together" }),
  ).toBeVisible();
}

/** Nothing pushes the page sideways, and no part of the form is cut off. */
async function expectFitsWidth(page: Page) {
  const problems = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("main *")]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        // Screen-reader-only text is a clipped 1px box.
        if (box.width <= 1) return false;
        return box.right > width + 0.5 || box.left < -0.5;
      })
      .map(
        (element) =>
          `${element.tagName.toLowerCase()}.${element.getAttribute("class")}`,
      );
    window.scrollTo(9999, window.scrollY);
    if (window.scrollX !== 0) wide.push("the page scrolls sideways");
    return wide;
  });
  expect(problems).toEqual([]);
}

/** Big enough to press with a thumb. */
async function expectTouchTarget(target: Locator) {
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.round(box!.height)).toBeGreaterThanOrEqual(44);
}

/** The red asterisk drawn beside a field's label. */
const requiredMark = (page: Page, id: string) =>
  page.locator(`label[for="${id}"] + span[aria-hidden="true"]`);

const next = (page: Page) =>
  page.getByRole("button", { name: "Next", exact: true });

const stepButtons = (page: Page) =>
  page.getByRole("navigation", { name: "Event steps" }).getByRole("button");

async function fillBasics(page: Page, name: string) {
  await page.getByLabel("Event name").fill(name);
  await page
    .getByLabel("About this event")
    .fill("A morning of practical help for the neighbourhood, open to all.");
  await chooseKind(page);
  await page.locator("#coverImage").setInputFiles({
    name: "event.png",
    mimeType: "image/png",
    buffer: Buffer.from(TINY_PNG_BASE64, "base64"),
  });
  await expect(page.getByAltText("Event cover preview")).toBeVisible();
  await expect(page.getByText("Uploading…")).toHaveCount(0);
  await expect(page.getByText("Change image")).toBeVisible();
}

async function fillVenue(page: Page) {
  await page
    .getByLabel("Street address")
    .fill("12 River Road, beside the old municipal boathouse and ferry stairs");
  await page.getByLabel("City").fill("Guwahati");
  await page.getByLabel("State or region").fill("Assam");
}

for (const size of SIZES) {
  test.describe(`${size.label} (${size.width}px)`, () => {
    const phone = size.width < NAMED_STEPS_FROM;
    test.use({
      hasTouch: phone,
      isMobile: async ({ browserName }, use) => {
        await use(phone && browserName !== "firefox");
      },
    });

    test("walks all four steps, holds Next for required fields, and publishes", async ({
      page,
    }) => {
      const name = `Stepper Cleanup ${uniqueStamp()}`;
      const uid = slugFromName(name);
      await openCreateForm(page, size.width, size.height);

      // The stepper is one horizontal row at every size.
      await expect(stepButtons(page)).toHaveCount(4);
      const tops = await stepButtons(page).evaluateAll((buttons) =>
        buttons.map((button) => Math.round(button.getBoundingClientRect().top)),
      );
      expect(new Set(tops).size).toBe(1);
      const counter = page.getByText("Step 1 of 4");
      await expect(counter).toBeVisible({
        visible: size.width < NAMED_STEPS_FROM,
      });
      for (const button of await stepButtons(page).all()) {
        await expectTouchTarget(button);
      }
      const preview = page.getByText("Live preview").filter({ visible: true });
      await expect(preview).toHaveCount(
        size.width >= SIDE_PREVIEW_FROM ? 1 : 0,
      );

      // Step 1: Next stays put and brings the first problem into view.
      for (const id of ["name", "uid", "description", "eventType"]) {
        await expect(requiredMark(page, id)).toHaveText("*");
      }
      await expectFitsWidth(page);
      await next(page).click();
      await expect(page.getByText("Name is required")).toBeVisible();
      await expect(page.locator("#name")).toBeFocused();
      await expect(page.locator("#name")).toBeInViewport();
      await expectFitsWidth(page);

      await fillBasics(page, name);
      await expectFitsWidth(page);
      await expectTouchTarget(next(page));
      await expectTouchTarget(
        page.getByRole("button", { name: "Save as draft" }),
      );
      await next(page).click();

      // Step 2: who can attend comes before when and where.
      await expect(
        page.getByRole("heading", { level: 2, name: "Who can attend" }),
      ).toBeFocused();
      await chooseOption(page, "Who can join", "Approval required");
      await page.getByLabel("Maximum attendees (optional)").fill("25");
      await expect(page.getByLabel("Allow a waitlist when full")).toBeChecked();
      await expectFitsWidth(page);
      await next(page).click();

      // Step 3: date, time and the whole venue are required.
      for (const id of [
        "startDate",
        "startTime",
        "address",
        "city",
        "state",
        "country",
      ]) {
        await expect(requiredMark(page, id)).toHaveText("*");
      }
      await next(page).click();
      await expect(
        page.getByText("Address is required", { exact: true }),
      ).toBeVisible();
      await expect(page.getByText("City is required")).toBeVisible();
      await expect(page.getByText("State is required")).toBeVisible();
      await expect(page.locator("#address")).toBeFocused();
      await expect(page.locator("#address")).toBeInViewport();

      await page.locator("#startDate").fill("");
      await page.locator("#startTime").fill("");
      await next(page).click();
      await expect(page.getByText("Start date is required")).toBeVisible();
      await expect(page.getByText("Start time is required")).toBeVisible();
      const day = new Date(Date.now() + 9 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      await page.locator("#startDate").fill(day);
      await page.locator("#startTime").fill("10:00");
      await page.locator("#endDate").fill(day);
      await page.locator("#endTime").fill("12:00");

      await page.getByLabel("Timezone", { exact: true }).click();
      const list = page.getByRole("listbox");
      await expect(list).toBeVisible();
      await expect(list).toBeInViewport();
      await expectFitsWidth(page);
      // Picking the chosen zone again closes the list, as a tap would.
      await list.getByRole("option", { selected: true }).click();
      await expect(list).toHaveCount(0);

      // Hybrid is the longest version of this step.
      await page.getByRole("button", { name: /^Hybrid/ }).click();
      await page
        .getByLabel("Meeting link")
        .fill(
          "https://meet.example.com/a-very-long-room-address-that-must-not-widen-the-page",
        );
      await fillVenue(page);
      await expectFitsWidth(page);
      await next(page).click();

      // Step 4: everything entered, then publish.
      await expect(
        page.getByRole("heading", { level: 2, name: "Review and publish" }),
      ).toBeFocused();
      await expect(preview).toHaveCount(1);
      await expect(page.getByText("25, with a waitlist")).toBeVisible();
      await expectFitsWidth(page);
      const publish = page.getByRole("button", { name: "Publish event" });
      await expectTouchTarget(publish);
      await publish.click();
      await expect(page).toHaveURL(new RegExp(`/events/${uid}$`), {
        timeout: 15_000,
      });
    });
  });
}

test.describe("on a phone", () => {
  test.use({
    hasTouch: true,
    isMobile: async ({ browserName }, use) => {
      await use(browserName !== "firefox");
    },
  });

  test("saves a draft without a venue, and its edit form fits the screen", async ({
    page,
  }) => {
    const name = `Phone Draft ${uniqueStamp()}`;
    const uid = slugFromName(name);
    await openCreateForm(page, 320, 640);
    await page.getByLabel("Event name").fill(name);
    await page.getByRole("button", { name: "Save as draft" }).click();
    await expect(page).toHaveURL(/\/events\/mine\?tab=hosting&show=drafts$/);

    await page.goto(`/organization/events/${uid}/edit`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Edit your draft" }),
    ).toBeVisible();
    for (const tab of [
      "Basics",
      "Attendance",
      "Date & place",
      "More details",
    ]) {
      await page.getByRole("tab", { name: new RegExp(tab) }).click();
      await expectFitsWidth(page);
    }

    // Publishing it incomplete opens the first section with something missing.
    await page.getByRole("button", { name: "Publish event" }).click();
    await expect(page.getByRole("tab", { name: /Basics/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByText("Description is required")).toBeVisible();
  });

  test("any step opens from the stepper and the review lists what is missing", async ({
    page,
  }) => {
    await openCreateForm(page, 390, 844);
    await openCreateStep(page, "Review and publish");
    await expect(page.getByText("Name is required")).toBeVisible();
    await expect(
      page.getByText("Address is required", { exact: true }),
    ).toBeVisible();
    await expectFitsWidth(page);

    await publishFromCreateForm(page);
    await expect(page.getByText("Step 1 of 4")).toBeVisible();
    await expect(page.locator("#name")).toBeFocused();

    await openCreateStep(page, "When and where");
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByText("Step 2 of 4")).toBeVisible();
  });

  test("Enter moves on, the end follows the start, and old messages clear", async ({
    page,
  }) => {
    await openCreateForm(page, 390, 844);
    await next(page).click();
    await expect(page.getByText("Name is required")).toBeVisible();
    await page.getByLabel("Event name").fill("Enter Key Cleanup");
    await expect(page.getByText("Name is required")).toHaveCount(0);

    await fillBasics(page, "Enter Key Cleanup");
    await page.getByLabel("Event name").press("Enter");
    await expect(page.getByText("Step 2 of 4")).toBeVisible();

    await openCreateStep(page, "When and where");
    await page.locator("#startDate").fill("2031-03-04");
    await page.locator("#startTime").fill("23:30");
    await expect(page.locator("#endDate")).toHaveValue("2031-03-05");
    await expect(page.locator("#endTime")).toHaveValue("00:30");
  });

  test("leaving a half-filled form asks first", async ({ page }) => {
    await openCreateForm(page, 390, 844);
    await page.getByLabel("Event name").fill("Half Filled Cleanup");

    const asked: string[] = [];
    page.once("dialog", async (dialog) => {
      asked.push(dialog.message());
      await dialog.dismiss();
    });
    await page.getByRole("link", { name: "My events" }).first().click();
    await expect.poll(() => asked.length).toBe(1);
    await expect(page).toHaveURL(/\/organization\/events\/new$/);
    await expect(page.getByLabel("Event name")).toHaveValue(
      "Half Filled Cleanup",
    );

    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("link", { name: "My events" }).first().click();
    await expect(page).toHaveURL(/\/events\/mine/);
  });

  test("a taken page address is marked on its own box", async ({ page }) => {
    const uid = `evt-e2e-taken-${uniqueStamp()}`;
    await openCreateForm(page, 390, 844);
    await createEvent(page, { uid, name: "Already Here Cleanup" });

    await page.getByLabel("Event name").fill("Second Arrival Cleanup");
    await page.getByLabel("Event page address").fill(uid);
    await openCreateStep(page, "When and where");
    await page.getByRole("button", { name: "Save as draft" }).click();

    await expect(page.getByText("Step 1 of 4")).toBeVisible();
    await expect(page.locator("#uid")).toBeFocused();
    await expect(page.locator("#uid").locator("xpath=../..")).toContainText(
      "That event page address is taken",
    );
    const stored = await page.request.get(`${E2E_API_URL}/events?uid=${uid}`);
    expect((await stored.json()).name).toBe("Already Here Cleanup");
  });
});
