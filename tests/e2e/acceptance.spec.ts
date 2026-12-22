import { expect, test } from "@playwright/test";
import { addPlace, buildTrip, itinerary, stopNumbers } from "./helpers";

test.describe("first delivery acceptance flow", () => {
  test("explore the map, find Lauterbrunnen and filter by category", async ({ page }) => {
    await page.goto("/explore");
    await expect(page.getByRole("region", { name: "Interactive map" })).toBeVisible();
    await expect(page.getByText("Drawing the map…")).toBeHidden({ timeout: 30_000 });

    // Search
    await page.getByRole("combobox", { name: "Search destinations" }).fill("Lauterbr");
    await page
      .getByRole("option", { name: /Lauterbrunnen/ })
      .first()
      .click();

    // Destination panel with licensed photography and attribution
    const panel = page.locator("article").filter({ has: page.getByRole("heading", { name: "Lauterbrunnen", level: 1 }) });
    await expect(panel).toBeVisible();
    const photo = panel.locator("img").first();
    await expect(photo).toBeVisible();
    expect(await photo.getAttribute("src")).toMatch(/wikimedia|wikipedia/);
    await expect(panel.getByText(/Wikimedia Commons/).first()).toBeVisible();

    // Visit virtually (mocked street-view API — no live Google/Mapillary in CI)
    await page.route("**/api/street-view**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          source: "mapillary",
          imageId: "test-image",
          embedUrl: "https://www.mapillary.com/embed?map_image_key=test-image&style=photo",
          externalUrl: "https://www.mapillary.com/app/?pKey=test-image",
          camera: { lat: 46.6, lng: 7.91 },
          distanceM: 8,
        }),
      });
    });
    await panel.getByRole("button", { name: "Visit virtually" }).click();
    const visit = page.getByRole("dialog");
    await expect(visit).toBeVisible();
    await expect(visit.getByRole("region", { name: /Map around this place/ })).toBeVisible();
    // Mocked Mapillary path still uses an iframe; Google uses the interactive JS viewer.
    await expect(visit.getByRole("link", { name: /Open in Mapillary|Open in Google/ })).toBeVisible();
    await expect(visit.locator("iframe[title*='Street-level'], [aria-label='Interactive street view']")).toBeVisible();
    await visit.getByRole("button", { name: "Close" }).click();
    await expect(visit).toBeHidden();

    // Category filter
    const lakes = page.getByRole("button", { name: /^Lakes/ });
    await lakes.click();
    await expect(lakes).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "All", exact: true }).click();
    await expect(lakes).toHaveAttribute("aria-pressed", "false");
  });

  test("travel to a country, pick places north to south and start a trip with them", async ({ page }) => {
    await page.goto("/explore");
    await expect(page.getByText("Drawing the map…")).toBeHidden({ timeout: 30_000 });

    const where = page.getByRole("combobox", { name: "Where do you want to travel?" });
    await where.fill("swit");
    await page.getByRole("option", { name: /Switzerland/ }).click();
    await expect(where).toHaveValue("Switzerland");
    await page.getByRole("button", { name: "Travel", exact: true }).click();

    const panel = page.getByRole("complementary", { name: "Switzerland overview" });
    await expect(panel.getByRole("heading", { name: "Switzerland" })).toBeVisible();
    const list = panel.getByRole("list", { name: /north to south/ });
    const names = await list
      .getByRole("checkbox")
      .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")!.replace("Select ", "")));
    expect(names.length).toBeGreaterThan(20);
    // Schaffhausen and the Rhine Falls are in the far north; Lugano is south of the Alps.
    expect(names.indexOf("Rhine Falls")).toBeLessThan(names.indexOf("Lucerne"));
    expect(names.indexOf("Lucerne")).toBeLessThan(names.indexOf("Lugano"));

    // Ticked out of order, added north to south
    await list.getByRole("checkbox", { name: "Select Lugano" }).click();
    await list.getByRole("checkbox", { name: "Select Lucerne" }).click();
    await expect(list.getByRole("checkbox", { name: "Select Lucerne" })).toHaveAttribute("aria-checked", "true");
    await panel.getByRole("button", { name: "Add 2 places to trip" }).click();
    await page.getByRole("menuitem", { name: /Start “Switzerland trip” with 2 places/ }).click();
    await expect(page.getByText("Added 2 places to Day 1")).toBeVisible();

    await page.goto("/trips");
    await page
      .getByRole("link", { name: /Switzerland trip/ })
      .first()
      .click();
    await expect.poll(() => itinerary(page)).toEqual([["Lucerne", "Lugano"]]);
  });

  test("plan Switzerland 2027: days, stops, drag and drop, routes and budget", async ({ page }) => {
    // Room for day 1 and day 3 on screen at once, now that each day ends with its night's stay.
    await page.setViewportSize({ width: 1440, height: 1200 });
    const days = await buildTrip(page);
    await days.nth(0).evaluate((el) => el.scrollIntoView({ block: "start" }));

    // Pointer drag: Interlaken from day 1 to just before Grindelwald on day 3.
    const handle = page.getByRole("button", { name: "Drag Interlaken" });
    const from = (await handle.boundingBox())!;
    const x = from.x + from.width / 2;
    const grindelwald = (await days.nth(2).getByRole("button", { name: "Drag Grindelwald" }).boundingBox())!;
    await page.mouse.move(x, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, from.y + from.height / 2 + 12, { steps: 4 });
    await page.mouse.move(x, grindelwald.y + 80, { steps: 25 });
    // Move back up until the live preview places Interlaken above Grindelwald, as a person would.
    const top = async (name: string) =>
      (
        await days
          .nth(2)
          .getByRole("button", { name: `Drag ${name}` })
          .boundingBox()
      )?.y ?? Infinity;
    for (let y = grindelwald.y + 80; y > grindelwald.y - 120 && (await top("Interlaken")) > (await top("Grindelwald")); y -= 15) {
      await page.mouse.move(x, y, { steps: 2 });
    }
    await page.mouse.up();
    await expect.poll(() => itinerary(page)).toEqual([["Zurich"], ["Lucerne"], ["Interlaken", "Grindelwald"]]);
    await expect.poll(() => stopNumbers(page)).toEqual([1, 2, 3, 4]);

    // Keyboard drag: move Grindelwald above Interlaken, guided by the screen-reader announcements
    const announcement = page.locator("[id^='DndLiveRegion']");
    await page.getByRole("button", { name: "Drag Grindelwald" }).focus();
    await page.keyboard.press("Space");
    await expect(announcement).toContainText("Grindelwald");
    for (let i = 0; i < 3 && !(await announcement.textContent())?.includes("position 1 of 2 in day 3"); i++) {
      const before = await announcement.textContent();
      await page.keyboard.press("ArrowUp");
      await expect
        .poll(() => announcement.textContent(), { timeout: 2000 })
        .not.toBe(before)
        .catch(() => {});
    }
    await expect(announcement).toContainText("position 1 of 2 in day 3");
    await page.keyboard.press("Space");
    await expect.poll(() => itinerary(page)).toEqual([["Zurich"], ["Lucerne"], ["Grindelwald", "Interlaken"]]);

    // The itinerary is on the map
    for (const [i, name] of ["Zurich", "Lucerne", "Grindelwald", "Interlaken"].entries()) {
      await expect(page.getByRole("button", { name: `Stop ${i + 1}: ${name}` })).toBeVisible();
    }

    // Route connections, each labelled with how it was computed
    await expect(page.getByRole("button", { name: /^From Zurich .*(Live|Timetable\*|Demo)$/ })).toBeVisible({ timeout: 45_000 });
    await page.getByRole("radio", { name: "Routes" }).click();
    await expect(page.getByText(/Zurich.*Lucerne/).first()).toBeVisible();

    // Budget keeps estimates separate from verified prices
    await page.getByRole("radio", { name: "Budget" }).click();
    await expect(page.getByText("Estimated trip cost")).toBeVisible();
    await expect(page.getByText("Verified", { exact: true })).toBeVisible();
    await expect(page.getByText("Estimated", { exact: true })).toBeVisible();

    // Three travellers sharing one room: lodging is priced for the rooms booked
    const rooms = page.getByRole("group", { name: "Hotel rooms" });
    await page.getByRole("button", { name: "More travellers" }).click();
    await expect(rooms).toContainText("2 rooms");
    await expect(rooms).toContainText("auto");
    await page.getByRole("button", { name: /Accommodation/ }).click();
    await expect(page.getByText("2 rooms for 3").first()).toBeVisible();
    await rooms.getByRole("button", { name: "Fewer rooms" }).click();
    await expect(rooms).toContainText("1 room");
    await expect(rooms).not.toContainText("auto");
    await expect(page.getByText("1 room for 3").first()).toBeVisible();
    await expect(page.getByText(/3 people in 1 room/)).toBeVisible();

    // Persisted on this device
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await page.reload();
    await expect.poll(() => itinerary(page)).toEqual([["Zurich"], ["Lucerne"], ["Grindelwald", "Interlaken"]]);
    await expect(page.getByRole("group", { name: "Hotel rooms" })).toContainText("1 room");
  });

  test("whole days can be dragged into a new order, and undone", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1200 });
    const days = await buildTrip(page);
    const announcement = page.locator("[id^='DndLiveRegion']");

    // Keyboard: day 3 becomes day 1.
    await page.getByRole("button", { name: "Drag day 3" }).focus();
    await page.keyboard.press("Space");
    await expect(announcement).toContainText(/Picked up Day 3|Day 3 is over position 3/);
    for (let i = 0; i < 4 && !(await announcement.textContent())?.includes("position 1 of 3 days"); i++) {
      const before = await announcement.textContent();
      await page.keyboard.press("ArrowUp");
      await expect.poll(() => announcement.textContent(), { timeout: 2000 }).not.toBe(before);
    }
    await page.keyboard.press("Space");
    await expect.poll(() => itinerary(page)).toEqual([["Grindelwald"], ["Zurich", "Interlaken"], ["Lucerne"]]);
    await expect.poll(() => stopNumbers(page)).toEqual([1, 2, 3, 4]);
    // Dates belong to positions, so the moved day now starts the trip.
    await expect(days.nth(0).locator("header")).toContainText(/\b14\b/);

    // Undo from the toast restores the original order.
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => itinerary(page)).toEqual([["Zurich", "Interlaken"], ["Lucerne"], ["Grindelwald"]]);

    // Pointer: drag day 1 below day 2.
    await days.nth(0).evaluate((el) => el.scrollIntoView({ block: "start" }));
    const handle = (await page.getByRole("button", { name: "Drag day 1" }).boundingBox())!;
    const source = (await days.nth(0).boundingBox())!;
    const target = (await days.nth(1).boundingBox())!;
    const x = handle.x + handle.width / 2;
    // Days land by their centre, so bring day 1's centre just past day 2's.
    const shift = target.y + target.height / 2 - (source.y + source.height / 2) + 10;
    await page.mouse.move(x, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, handle.y + 20, { steps: 4 });
    await page.mouse.move(x, handle.y + handle.height / 2 + shift, { steps: 20 });
    await page.mouse.up();
    await expect.poll(() => itinerary(page)).toEqual([["Lucerne"], ["Zurich", "Interlaken"], ["Grindelwald"]]);
    await expect.poll(() => stopNumbers(page)).toEqual([1, 2, 3, 4]);
  });

  test("places outside the catalogue come from Wikipedia and work as trip stops (needs network)", async ({ page }) => {
    await page.goto("/trips");
    await page
      .getByRole("button", { name: /New trip/ })
      .first()
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name", { exact: true }).fill("Japan test");
    await dialog.getByLabel("Days").fill("1");
    await dialog.getByRole("button", { name: /Create trip/ }).click();
    await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}$/);

    const day = page.locator("section[aria-label='Day 1']");
    await addPlace(day, "Kyoto Tower", "Kyoto Tower");
    await expect(page.getByRole("button", { name: "Stop 1: Kyoto Tower" })).toBeVisible({ timeout: 20_000 });

    // The card is labelled as open data, with no invented guidance.
    await page.goto("/explore?place=wd-q1201304");
    await expect(page.getByRole("heading", { name: "Kyoto Tower" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Open data, not curated by ATLAS.")).toBeVisible();
    await expect(page.getByText("Recommended time")).toHaveCount(0);
    // The map followed the place to its continent.
    await expect(page.getByRole("button", { name: "Region: Asia" })).toBeVisible();
  });

  test("continents and the illustrated map style", async ({ page }) => {
    await page.goto("/explore");
    await page.getByRole("button", { name: "Region: Europe" }).click();
    await page.getByRole("menuitemradio", { name: /South America/ }).click();
    await expect(page.getByRole("button", { name: "Region: South America" })).toBeVisible();
    await expect(page.getByText("ATLAS hasn’t curated places in South America yet.")).toBeVisible();

    await page.getByRole("radio", { name: "Illustrated map" }).click();
    await expect(page.getByRole("radio", { name: "Illustrated map" })).toHaveAttribute("aria-checked", "true");
    await expect(page.locator(".atlas-illustrated .atlas-grain")).toBeVisible();
    await expect(page.getByRole("button", { name: "Toggle 3D terrain" })).toHaveCount(0);
  });

  test("switching map styles with 3D terrain on doesn't break the map", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/explore");
    await expect(page.getByText("Drawing the map…")).toBeHidden({ timeout: 30_000 });
    for (const next of ["Illustrated map", "Cartoon map", "Classic map"]) {
      await page.getByRole("radio", { name: "Terrain map" }).click();
      const toggle = page.getByRole("button", { name: "Toggle 3D terrain" });
      if ((await toggle.getAttribute("aria-pressed")) !== "true") await toggle.click();
      await page.waitForTimeout(800);
      await page.getByRole("radio", { name: next }).click();
      await page.waitForTimeout(1500);
      // Only the terrain style can be tilted into 3D; the cartoon board stays flat.
      await expect(page.getByRole("button", { name: "Toggle 3D terrain" })).toBeHidden();
    }
    expect(errors).toEqual([]);
  });

  test("returning to a trip page rebuilds its map cleanly", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && /style/i.test(m.text()) && errors.push(m.text()));
    await page.goto("/trips");
    await page.getByRole("button", { name: /Example: Switzerland 2027/ }).click();
    await expect(page).toHaveURL(/\/trips\//);
    await expect(page.getByText("Drawing the map…")).toBeHidden({ timeout: 30_000 });
    await page.getByRole("radio", { name: "Illustrated map" }).click();
    await page.waitForTimeout(1500);
    for (let i = 0; i < 2; i++) {
      await page.getByRole("link", { name: "Destinations" }).click();
      await expect(page).toHaveURL(/\/destinations/);
      await page.goBack();
      await expect(page).toHaveURL(/\/trips\//);
      await page.waitForTimeout(2000);
    }
    await expect(page.getByRole("button", { name: /^Stop 1:/ })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("trip legs show their travel time on the map and open the route", async ({ page }) => {
    await page.goto("/trips");
    await page.getByRole("button", { name: /Example: Switzerland 2027/ }).click();
    await expect(page.getByText("Drawing the map…")).toBeHidden({ timeout: 30_000 });
    // Stops are pins showing what the place is; the number stays in the accessible name.
    await expect(page.getByRole("button", { name: "Stop 1: Zurich" })).toBeVisible();
    const label = page.getByRole("button", { name: /(Train|Bus|Public transport|Cable car|Boat), .*Show route details/ }).first();
    await expect(label).toBeVisible({ timeout: 45_000 });
    await expect(label).toHaveText(/\d+ (min|h)/);
    await label.click();
    await expect(page.getByRole("radio", { name: "Routes" })).toHaveAttribute("aria-checked", "true");
  });

  test("each day starts from that night's stay, which the traveller can change or let ATLAS plan", async ({ page }) => {
    await page.goto("/trips");
    await page.getByRole("button", { name: /Example: Switzerland 2027/ }).click();
    const night1 = page.locator("[data-stay-night='1']");
    await expect(night1).toContainText("Stay in Zurich");
    await expect(night1).toContainText("Suggested");
    await expect(page.getByText("From Zurich (stay)")).toBeVisible();

    await page.getByRole("button", { name: "Change where you stay on night 1" }).click();
    await page.getByRole("menuitem", { name: /^Lucerne/ }).click();
    await expect(night1).toContainText("Stay in Lucerne");
    await expect(night1).not.toContainText("Suggested");
    await expect(page.getByText("To Lucerne").first()).toBeVisible();
    await expect(page.getByText("From Zurich (stay)")).toHaveCount(0);

    await page.getByRole("button", { name: "Change where you stay on night 1" }).click();
    await page.getByRole("menuitem", { name: /Let ATLAS suggest/ }).click();
    await expect(night1).toContainText("Stay in Zurich");

    await page.getByRole("button", { name: "Plan stays" }).click();
    const dialog = page.getByRole("dialog", { name: "Where to stay" });
    await expect(dialog.getByText(/hotel changes \d+ → \d+/)).toBeVisible({ timeout: 90_000 });
    await expect(dialog.getByText(/counts as 45 min/)).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(night1).toContainText("Stay in Zurich");
  });

  test("the planner works on a phone @mobile", async ({ page }) => {
    await page.goto("/trips");
    await page.getByRole("button", { name: /Example: Switzerland 2027/ }).click();
    await expect(page).toHaveURL(/\/trips\//);
    await expect(page.locator("section[aria-label^='Day ']").first()).toBeVisible();
    await page.getByRole("button", { name: "Show map" }).click();
    await expect(page.getByRole("button", { name: /^Stop 1:/ })).toBeVisible();
  });
});
