# Recorder acceptance tests

## Run the browser suite

Install dependencies with `npm ci`, then run the following from the project root.

```sh
npx playwright install chromium
npm run test:e2e
```

Playwright starts a local Next.js dev server at `http://127.0.0.1:3732` and closes it when the suite ends. If Next.js is already running in this checkout, point the tests at that server to avoid a second dev server competing for the same build directory.

```sh
E2E_BASE_URL=http://127.0.0.1:3000 npm run test:e2e
```

Use a local test instance only. To run against an installed browser instead of downloading Playwright Chromium, set `E2E_CHANNEL=chrome` or `E2E_CHANNEL=msedge`. Run a single scenario with `npm run test:e2e -- -g "three takes"`. On failure, find screenshots and traces under `coverage/playwright`. Open a trace with `npx playwright show-trace path/to/trace.zip`.

## What the suite measures

- The browser uses Chromium's synthetic devices. A test shim replaces the display picker with a generated track and can delay or deny specific inputs. The recorder, compositor, media encoder and download path run in the app. The tests independently decode and seek downloaded bytes.
- The suite covers keyboard activation, three takes with both stop paths, cancellation, double-clicks, disconnected inputs, cleanup after late grants, camera plus shared sound and microphone, and a phone-sized viewport with display capture unavailable.
- Session tests simulate authentication responses in the test browser. They check the return path, session restoration, sign-out and recovery after a failed sign-in. No real identity provider or account is needed.

## Before a release

Run these checks in both desktop Chrome and Edge with approved test content and a test account. Use a clean browser profile and avoid capturing any personal tabs.

1. **Sign in.** Complete the configured provider's hosted flow. Verify the recorder opens directly, a reload keeps the session, and signing out returns to the guest recorder. Confirm the guest path still works when no provider is configured.
2. **Record another tab.** Share a tab showing a moving clock for 60 seconds. Leave the recorder tab in the background and narrate a timestamp every ten seconds. Stop from the sharing bar. Repeat with camera overlay and shared audio enabled, this time stopping in the recorder. Check that clock motion and camera motion continue throughout both files, that speech and tab sound are audible and synchronized, and that the downloaded videos seek.
3. **Try failure paths.** Cancel the native picker and deny each device separately. Verify the browser's sharing indicators disappear after cancellation or Stop. Check that the message identifies the failed input, retry works, and a previous undownloaded take remains accessible. Attempt a reload while recording and while reviewing an unsaved take. Confirm the browser offers a leave warning where supported.
4. **Observe first-time users.** Follow the [recording task and timing targets](recorder-ux-plan.md#release-checks). Record actual results separately from automated tests. Include a keyboard-only pass and a screen reader check for status changes, controls and camera adjustments.

## Local validation on 13 December 2026

The optimized local build passed all 17 Playwright tests in Chrome with synthetic sources. TypeScript, lint, the production build and the production dependency audit passed. A separate axe scan reported no violations in setup, framing, recording, review and discard at 1280 × 720 and 390 × 844. These automated checks do not cover screen reader usability.

- A two-minute synthetic screen, camera and microphone take reached its first preview frame about 46 ms after the final permission and playable replay about 328 ms after Stop. This is one local sample. The downloaded WebM decoded through 120 seconds with VP9 video and Opus audio. FFmpeg reported an unknown-sized element warning while reading the container.
- Two 60-second synthetic recordings with animation callbacks disabled retained motion and audio, with and without the overlay. This simulates one background constraint. The headless browser still reported a visible tab.
- The hosted Google consent exchange, actual camera and mic, true background capture in desktop Chrome and Edge, native sharing and the first-time user study remain manual checks.
