import { expect, test } from "@playwright/test";

test("new user completes onboarding and receives a plan", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "להתחיל מאפס" }).click();
  await page.waitForURL("**/onboarding");
  await page.getByRole("button", { name: "בואו נתחיל" }).click();
  await page.getByLabel("איך לקרוא לך?").fill("נועה");
  await page.getByRole("button", { name: "בלשון נקבה" }).click();
  await page.getByRole("button", { name: /המשך/ }).click();
  await page.getByLabel("משכורת נטו").fill("14000");
  await page.getByRole("button", { name: /המשך/ }).click();
  await page.getByLabel("שכירות / משכנתא").fill("4500");
  await page.getByLabel("סופר וקניות לבית").fill("1600");
  await page.getByLabel("מסעדות ואוכל בחוץ").fill("900");
  for (let i = 0; i < 2; i++) await page.getByRole("button", { name: /המשך/ }).click(); // categories → assets
  await page.getByLabel("יתרה בעו״ש").fill("12000");
  await page.getByRole("button", { name: /המשך/ }).click();
  await page.getByRole("button", { name: /קרן חירום/ }).click();
  await page.getByRole("button", { name: /המשך/ }).click();
  await page.getByRole("button", { name: /המשך/ }).click();
  await page.getByRole("button", { name: "בניית התוכנית שלי" }).click();
  await page.waitForURL("**/plan", { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1, name: /נועה/ })).toBeVisible();
  await expect(page.getByText("קרן חירום").first()).toBeVisible();
  await page.goto("/");
  await expect(page.getByText("השווי הנקי שלך")).toBeVisible();
});
