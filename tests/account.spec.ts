import { expect, test } from "@playwright/test";

// Keep the entire login exchange in this test browser. No provider or user account needed.
test("sign-in and sign-out return directly to the recorder and a reload restores the session", async ({
  page,
}) => {
  let signedIn = false;
  const submitted: string[] = [];
  await page.route("**/api/auth/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/auth/session") {
      return route.fulfill({
        json: signedIn ? { user: { name: "Taylor" } } : {},
      });
    }
    if (path === "/api/auth/csrf")
      return route.fulfill({ json: { csrfToken: "fixture" } });
    expect(request.method()).toBe("POST");
    const body = new URLSearchParams(request.postData() ?? "");
    expect(body.get("csrfToken")).toBe("fixture");
    expect(body.get("callbackUrl")).toBe("/");
    submitted.push(path);
    signedIn = path === "/api/auth/signin/google";
    return route.fulfill({ status: 303, headers: { Location: "/" } });
  });
  await page.goto("/");
  const login = page.getByRole("button", { name: "Sign in with Google" });
  const logout = page.getByRole("button", { name: "Sign out of Taylor" });
  await login.click();
  await expect(logout).toBeVisible();
  await page.reload();
  await expect(logout).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Record screen/i }),
  ).toBeVisible();
  await logout.click();
  await expect(login).toBeVisible();
  await expect(page).toHaveURL("/");
  expect(submitted).toEqual(["/api/auth/signin/google", "/api/auth/signout"]);
});

test("a cancelled sign-in can be dismissed and the recorder remains usable", async ({
  page,
}) => {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: {} }),
  );
  await page.route("**/api/auth/csrf", (route) =>
    route.fulfill({ json: { csrfToken: "fixture" } }),
  );
  await page.goto("/?error=OAuthCallback");
  await page.getByRole("button", { name: "Dismiss sign-in message" }).click();
  await expect(page).toHaveURL("/");
  await expect(
    page.getByRole("button", { name: /Record screen/i }),
  ).toBeEnabled();
});
