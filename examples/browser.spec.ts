import { expect, test } from "@playwright/test";

test("saves a display name", async ({ page }) => {
  await page.setContent(`
    <form><label>Display name <input required></label><button>Save</button></form>
    <output></output>
    <script>
      document.querySelector("form").onsubmit = event => {
        event.preventDefault();
        document.querySelector("output").textContent = "Saved " + document.querySelector("input").value;
      };
    </script>
  `);
  await page.getByLabel("Display name").fill("Ada");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("output")).toHaveText("Saved Ada");
});

test("accepts a native confirmation dialog", async ({ page }) => {
  await page.setContent(`
    <button onclick="if (confirm('Archive note?')) this.textContent = 'Archived'">Archive</button>
  `);
  const opened = page.waitForEvent("dialog");
  const click = page.getByRole("button", { name: "Archive" }).click();
  const dialog = await opened;
  expect(dialog.message()).toBe("Archive note?");
  await dialog.accept();
  await click;
  await expect(page.getByRole("button", { name: "Archived" })).toBeVisible();
});
