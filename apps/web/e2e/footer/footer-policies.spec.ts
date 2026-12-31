import { expect, test } from "@playwright/test";

test("footer policy links lead to existing pages", async ({ page, context }) => {
  await page.goto("/");
  const footer = page.locator("footer");
  await expect(footer).toBeVisible();

  const policies = footer.getByRole("link", {
    name: /^(Terms of Use|Privacy Policy|Cookies Policy)$/,
  });
  const links = await policies.evaluateAll((elements) =>
    elements.map((element) => (element as HTMLAnchorElement).href),
  );

  await expect(footer.getByRole("heading", { name: "Policies" })).toHaveCount(
    Number(links.length > 0),
  );

  for (const href of links) {
    const destination = await context.newPage();
    await destination.goto(href);
    const main = destination.getByRole("main");
    await expect(destination.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(main).toBeVisible();
    await expect(main).not.toContainText("This page isn't here.");
    await destination.close();
  }
});
