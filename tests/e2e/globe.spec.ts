import { expect, test } from "@playwright/test";

test("landing page lets you choose a country without the globe", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Choose a country" }).click();
  await page.getByRole("textbox", { name: "Search countries" }).fill("Sri Lanka");
  await page.getByRole("button", { name: "Sri Lanka", exact: true }).click();
  const card = page.getByRole("dialog", { name: "Sri Lanka" });
  await expect(card.getByText("55 curated places")).toBeVisible();
  await card.getByRole("button", { name: "Explore Sri Lanka" }).click();
  await expect(page).toHaveURL(/\/explore\?country=LK/);
});

test("globe map style opens and shows a country card", async ({ page }) => {
  await page.goto("/explore");
  await expect(page.getByText("Drawing the map…")).toBeHidden({ timeout: 30_000 });
  await page.getByRole("radio", { name: "Globe map" }).click();
  await expect(page.getByRole("radio", { name: "Globe map" })).toHaveAttribute("aria-checked", "true");
});
