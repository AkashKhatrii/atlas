import { expect, type Locator, type Page } from "@playwright/test";

/** Stop names per day, read from the drag handles ("Drag Zurich"). */
export async function itinerary(page: Page) {
  return page
    .locator("section[aria-label^='Day ']")
    .evaluateAll((days) =>
      days.map((d) =>
        [...d.querySelectorAll("[aria-label^='Drag ']:not([aria-label^='Drag day '])")].map((b) => b.getAttribute("aria-label")!.slice(5)),
      ),
    );
}

export async function addPlace(day: Locator, query: string, name: string) {
  await day.getByRole("button", { name: "Add a place" }).click();
  await day.getByRole("combobox").fill(query);
  await day
    .getByRole("option", { name: new RegExp(`^${name}`) })
    .first()
    .click();
  await expect(day.getByRole("button", { name: `Drag ${name}` })).toBeVisible();
}

/** Creates "Switzerland 2027" with 3 days: [Zurich, Interlaken] [Lucerne] [Grindelwald]. */
export async function buildTrip(page: Page) {
  await page.goto("/trips");
  await page
    .getByRole("button", { name: /New trip/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("Switzerland 2027");
  await dialog.getByLabel("Start date").fill("2027-06-14");
  await dialog.getByLabel("Days").fill("2");
  await dialog.getByRole("button", { name: /Create trip/ }).click();
  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("textbox", { name: "Trip name" })).toHaveValue("Switzerland 2027");

  const days = page.locator("section[aria-label^='Day ']");
  await expect(days).toHaveCount(2);
  await addPlace(days.nth(0), "Zurich", "Zurich");
  await addPlace(days.nth(0), "Interlaken", "Interlaken");
  await addPlace(days.nth(1), "Lucerne", "Lucerne");
  await page.getByRole("button", { name: "Add day 3" }).click();
  await expect(days).toHaveCount(3);
  await addPlace(days.nth(2), "Grindelwald", "Grindelwald");
  await expect.poll(() => itinerary(page)).toEqual([["Zurich", "Interlaken"], ["Lucerne"], ["Grindelwald"]]);
  return days;
}

/** The numbers shown on the stop cards, top to bottom. */
export async function stopNumbers(page: Page) {
  return page.locator("section[aria-label^='Day '] [data-stop-number]").evaluateAll((els) => els.map((e) => Number(e.textContent)));
}
