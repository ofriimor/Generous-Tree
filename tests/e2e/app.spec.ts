import { expect, test } from "@playwright/test";

/** End-to-end smoke tests in DEMO_MODE (synthetic data, in-memory store). */

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "כניסה עם נתוני הדגמה" }).click();
  await page.waitForURL("**/", { timeout: 60_000 });
});

test("home is Hebrew RTL and shows net worth", async ({ page }) => {
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "he");
  await expect(page.getByText("השווי הנקי שלך")).toBeVisible();
  await expect(page.getByText("החודש במספרים")).toBeVisible();
});

test("privacy mode hides amounts", async ({ page }) => {
  await page.getByRole("button", { name: "הסתרת סכומים" }).click();
  await expect(page.locator(".privacy-blur").first()).toBeVisible();
});

test("record an expense with automatic categorization", async ({ page }) => {
  await page.getByRole("button", { name: "הוספת פעולה" }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "הוספת פעולה" });
  await dialog.getByLabel("סכום").fill("42.50");
  await dialog.getByLabel("איפה").fill("Wolt");
  await dialog.getByRole("button", { name: "שמירה" }).click();
  await expect(page.getByText("ההוצאה נרשמה")).toBeVisible();
  await page.goto("/money?tab=transactions");
  await page.getByLabel("חיפוש").fill("Wolt");
  await expect(page.getByText("42.50").first()).toBeVisible();
});

test("navigation reaches every primary destination", async ({ page }) => {
  for (const [label, heading] of [
    ["ניהול כסף", "לאן הכסף שלי הולך?"],
    ["השקעות", "ההשקעות שלי"],
    ["היעדים שלי", "העתיד שאני בונה"],
    ["העוזר שלי", "העוזר שלי"],
  ]) {
    await page.getByRole("link", { name: label, exact: true }).filter({ visible: true }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible({ timeout: 30_000 });
  }
});

test("assistant answers from calculated data without an AI provider", async ({ page }) => {
  await page.goto("/assistant");
  await page.getByRole("button", { name: /על מה .* הכי הרבה כסף/ }).click();
  await expect(page.getByText(/ההוצאות הגדולות ביותר|עוד אין הוצאות/)).toBeVisible({ timeout: 30_000 });
});

test("ingestion endpoint rejects unauthenticated requests", async ({ request }) => {
  const res = await request.post("/api/transactions/ingest", { data: { amount: "10", merchant: "x" } });
  expect(res.status()).toBe(401);
});
