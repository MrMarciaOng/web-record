import { defineConfig } from "@playwright/test";

const server = process.env.E2E_BASE_URL;
const baseURL = server || "http://127.0.0.1:3732";

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  outputDir: "./coverage/playwright",
  workers: 1,
  timeout: 45_000,
  use: {
    baseURL,
    browserName: "chromium",
    channel: process.env.E2E_CHANNEL,
    viewport: { width: 1280, height: 720 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    launchOptions: {
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        "--autoplay-policy=no-user-gesture-required",
      ],
    },
  },
  webServer: server
    ? undefined
    : {
        command: "npm run dev -- --hostname 127.0.0.1 --port 3732",
        url: baseURL,
        timeout: 120_000,
      },
});
