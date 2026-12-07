import { expect, test } from "@playwright/test";

test("new user completes the short onboarding", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "להתחיל מאפס" }).click();
  await page.waitForURL("**/onboarding");
  await page.getByRole("button", { name: "בואו נתחיל" }).click();
  await page.getByLabel("איך לקרוא לך?").fill("נועה");
  await page.getByRole("button", { name: "בלשון נקבה" }).click();
  await page.getByRole("button", { name: /המשך/ }).click();
  await page.getByLabel("הכנסה חודשית נטו").fill("14000");
  await page.getByLabel("הוצאות בחודש, בערך").fill("9000");
  await page.getByLabel("יתרה בעו״ש היום").fill("12000");
  await page.getByRole("button", { name: /המשך/ }).click();
  await page.getByRole("button", { name: /קרן חירום/ }).click();
  await page.getByRole("button", { name: "יאללה, מתחילים" }).click();
  await page.waitForURL((u) => u.pathname === "/", { timeout: 60_000 });
  await expect(page.getByText("השווי הנקי שלך")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: /נועה/ })).toBeVisible();
});
