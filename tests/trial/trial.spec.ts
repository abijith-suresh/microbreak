import { expect, test } from "@playwright/test";

// Temporary: only the trial workflows named "Case ..." run this file.
const workflow = process.env.GITHUB_WORKFLOW ?? "";

test("loads the home page", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/microbreak/i);
});

test("breaks on purpose in the cases that need it", async ({ page }) => {
  await page.goto("/");
  if (workflow === "Case 4") await expect(page).toHaveTitle("this title does not exist");
  // Hang one shard until the job reaches its time limit.
  if (workflow === "Case 5" && process.env.JOB === "1") {
    test.setTimeout(0);
    await page.waitForFunction(() => false, undefined, { timeout: 0 });
  }
  // Leave time to cancel the run while the browser job is busy.
  if (workflow.startsWith("Case 6")) {
    test.setTimeout(0);
    await page.waitForTimeout(600_000);
  }
});
