import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { endSharing, expectReleased, openRecorder, requests } from "./media";

function controls(page: Page) {
  const button = (name: RegExp) => page.getByRole("button", { name });
  return {
    start: button(/^Record screen$/i),
    mic: page.getByRole("switch", { name: "Microphone" }),
    camera: page.getByRole("switch", { name: "Camera" }),
    stop: button(/^Stop recording$/i),
    again: button(/^Record again$/i),
    download: page.getByRole("link", { name: /Download/i }),
  };
}

async function expectLive(page: Page) {
  await expect(controls(page).stop).toBeInViewport({ ratio: 1 });
  // Wait for real frames, long enough for at least a second of recorded data.
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll("video")].some(
        (video) =>
          video.srcObject instanceof MediaStream &&
          video.videoWidth > 0 &&
          video.currentTime >= 1.1 &&
          !video.paused &&
          video.clientWidth > 0,
      ),
    undefined,
    { timeout: 8_000 },
  );
  await expect(page).toHaveTitle(/\d+:\d{2}/);
}

async function expectDownload(page: Page, hasAudio = false) {
  const { download } = controls(page);
  await expect(download).toBeInViewport({ ratio: 1 });
  const pending = page.waitForEvent("download");
  await download.press("Enter");
  const file = await pending;
  expect(file.suggestedFilename()).toMatch(/\.(webm|mp4)$/i);
  const bytes = await readFile(await file.path());
  expect(bytes.length).toBeGreaterThan(1_000);

  // Decode the saved bytes independently of the still-mounted replay player.
  const type = file.suggestedFilename().endsWith(".mp4")
    ? "video/mp4"
    : "video/webm";
  const result = await page.evaluate(
    async (src) => {
      const video = document.createElement("video");
      video.src = src;
      video.muted = true;
      await video.play();
      const stream = (
        video as HTMLVideoElement & { captureStream(): MediaStream }
      ).captureStream();
      const audio = stream.getAudioTracks().length > 0;
      const duration = video.duration;
      if (!Number.isFinite(duration))
        throw new Error("Missing duration metadata");
      await new Promise<void>((resolve, reject) => {
        video.onseeked = () => resolve();
        video.onerror = () => reject(video.error);
        video.currentTime = duration / 2;
      });
      video.pause();
      stream.getTracks().forEach((track) => track.stop());
      return {
        width: video.videoWidth,
        duration,
        position: video.currentTime,
        audio,
      };
    },
    "data:" + type + ";base64," + bytes.toString("base64"),
  );
  expect(result.width).toBeGreaterThan(0);
  expect(result.duration).toBeGreaterThan(0.5);
  expect(result.position).toBeGreaterThan(0.2);
  expect(result.audio).toBe(hasAudio);
}

test("three takes play, seek and download, then a cancelled picker preserves them", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", { value: () => false });
  });
  await openRecorder(page);
  const { start, mic, camera, stop, again, download } = controls(page);
  await expect(start).toBeInViewport({ ratio: 1 });
  await expect(mic).toHaveAttribute("aria-checked", "false");
  await expect(camera).toHaveAttribute("aria-checked", "false");
  expect(await requests(page)).toEqual([]);

  const urls: string[] = [];
  for (let i = 0; i < 3; i++) {
    await start.press("Enter");
    await expectLive(page);
    expect(
      await page.evaluate(() => {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      }),
    ).toBe(true);
    if (i === 1) await endSharing(page);
    else await stop.press("Space");
    await expect(download).toBeVisible();
    await expectReleased(page);
    await expectDownload(page);
    await expect(download).toBeFocused();
    await expect(page.getByRole("button", { name: /Share file/i })).toHaveCount(
      0,
    );
    const url = await download.getAttribute("href");
    expect(url).toMatch(/^blob:/);
    urls.push(url!);
    await again.press("Enter");
  }
  await page.evaluate(() => {
    window.recorderTest.scenario = "cancel";
  });
  await start.click();
  await expect(
    page.getByText(/no screen selected|cancelled|canceled/i),
  ).toBeInViewport();
  await expect(start).toBeEnabled();
  await expectReleased(page);
  expect(await requests(page)).toEqual([
    "display",
    "display",
    "display",
    "display",
  ]);
  expect(new Set(urls).size).toBe(3);
  for (const [index, url] of urls.entries()) {
    await page
      .getByRole("button", {
        name: new RegExp("Take " + (index + 1) + "\\b", "i"),
      })
      .click();
    await expect(download).toHaveAttribute("href", url);
    await expect
      .poll(() =>
        page
          .locator("video[controls]")
          .evaluate((video: HTMLVideoElement) => video.videoWidth),
      )
      .toBeGreaterThan(0);
    if (index !== 2) await again.click();
  }
});

test("camera overlay, tab audio and narration produce a playable video with audio", async ({
  page,
}) => {
  await openRecorder(page, "tab-audio");
  const { mic, camera, start, stop } = controls(page);
  await mic.press("Space");
  await camera.press("Space");
  await expect(mic).toHaveAttribute("aria-checked", "true");
  await expect(camera).toHaveAttribute("aria-checked", "true");
  await start.click();
  await expectLive(page);
  await expect(page.getByText("Shared audio on")).toBeVisible();
  await expect(
    page.getByRole("meter", { name: "Microphone level" }),
  ).toBeVisible();
  expect(await requests(page)).toEqual(
    expect.arrayContaining(["display", "mic", "camera"]),
  );
  await stop.click();
  await expectDownload(page, true);
  await expectReleased(page);
});

test("a display granted after cancellation is immediately released", async ({
  page,
}) => {
  await openRecorder(page, "hold-picker");
  const { start, mic, camera } = controls(page);
  await mic.click();
  await camera.click();
  await start.click();
  await expect.poll(() => requests(page)).toEqual(["display"]);
  await page.getByRole("button", { name: /cancel/i }).click();
  await expect(start).toBeEnabled();
  await page.evaluate(() => window.recorderTest.resolvePicker!());
  await expect
    .poll(() => page.evaluate(() => window.recorderTest.display?.readyState))
    .toBe("ended");
  expect(await requests(page)).toEqual(["display"]);
  await expectReleased(page);
});

test("a disconnected mic ends a narrated take and keeps the captured portion", async ({
  page,
}) => {
  await openRecorder(page);
  const { mic, start } = controls(page);
  await mic.click();
  await start.click();
  await expectLive(page);
  await page.evaluate(() => {
    const track = window.recorderTest.tracks.find(
      (track) => track.kind === "audio",
    );
    if (!track) throw new Error("No microphone");
    track.stop();
    track.dispatchEvent(new Event("ended"));
  });
  await expect(page.getByText(/microphone stopped/i)).toBeInViewport();
  await expectDownload(page, true);
  await expectReleased(page);
});

test("a slow picker cannot start overlapping captures", async ({ page }) => {
  await openRecorder(page, "hold-picker");
  const { start, stop } = controls(page);
  await start.dblclick();
  await expect.poll(() => requests(page)).toEqual(["display"]);
  await page.evaluate(() => window.recorderTest.resolvePicker!());
  await expectLive(page);
  await stop.click();
  await expect(controls(page).download).toBeVisible();
  await expectReleased(page);
  expect(await requests(page)).toEqual(["display"]);
});

for (const scenario of ["deny-mic", "no-camera"] as const) {
  test(
    scenario + " explains the failure, releases inputs and allows retry",
    async ({ page }) => {
      await openRecorder(page, scenario);
      const { start, mic, camera, stop } = controls(page);
      const input = scenario === "deny-mic" ? mic : camera;
      await input.click();
      await start.click();
      const alert = page
        .getByRole("alert")
        .filter({ hasText: scenario === "deny-mic" ? /mic/i : /camera/i });
      await expect(alert).toBeInViewport();
      await expectReleased(page);
      await expect(stop).toHaveCount(0);
      await page.evaluate(() => {
        window.recorderTest.scenario = "normal";
      });
      await start.click();
      await expectLive(page);
      await stop.click();
      await expect(controls(page).download).toBeVisible();
      await expectReleased(page);
    },
  );
}

test("narrow screens without display capture get guidance before attempting to record", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openRecorder(page, "no-display");
  await expect(page.getByText(/desktop|laptop/i).first()).toBeInViewport();
  await expect(
    page.getByRole("button", { name: /Record screen/i, disabled: false }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  expect(await requests(page)).toEqual([]);
});

test("continuing without a blocked microphone requires explicit consent", async ({
  page,
}) => {
  await openRecorder(page, "deny-mic");
  const { mic, start, stop } = controls(page);
  await mic.click();
  await start.click();
  await expect(
    page.getByRole("alert").filter({ hasText: /microphone/i }),
  ).toBeFocused();
  await expectReleased(page);
  expect(await requests(page)).toEqual(["display", "mic"]);
  await page.getByRole("button", { name: "Try without microphone" }).click();
  await expectLive(page);
  await expect(page.getByText("Video only")).toBeVisible();
  expect(await requests(page)).toEqual(["display", "mic", "display"]);
  await stop.click();
  await expectDownload(page);
  await expectReleased(page);
});

test("camera adjustments expose labeled controls and release the preview on Escape", async ({
  page,
}) => {
  await openRecorder(page);
  await controls(page).camera.press("Space");
  const adjust = page.getByRole("button", { name: "Adjust camera" });
  await adjust.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("canvas")).toBeVisible();
  expect(await requests(page)).toEqual(["camera"]);
  // Chromium's 4:3 camera fills a circular crop horizontally before zoom.
  const horizontal = dialog.getByRole("slider", { name: "Move left/right" });
  const vertical = dialog.getByRole("slider", { name: "Move up/down" });
  await expect(horizontal).toBeEnabled();
  await expect(vertical).toBeDisabled();
  await dialog.getByLabel("Fit").selectOption("contain");
  await expect(horizontal).toBeDisabled();
  await expect(vertical).toBeDisabled();
  await dialog.getByLabel("Fit").selectOption("cover");
  for (const name of ["Size", "Zoom", "Move left/right", "Move up/down"]) {
    const slider = dialog.getByRole("slider", { name });
    await expect(slider).toBeEnabled();
    const before = await slider.inputValue();
    await slider.press("ArrowRight");
    await expect(slider).not.toHaveValue(before);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(adjust).toBeFocused();
  await expectReleased(page);
});

test("camera-only recording on a phone-sized screen skips the picker and confirms discard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openRecorder(page, "no-display");
  const record = page.getByRole("button", { name: "Record camera" });
  await expect(record).toBeInViewport({ ratio: 1 });
  await record.click();
  await expectLive(page);
  await controls(page).stop.click();
  await expectDownload(page);
  await expectReleased(page);
  expect(await requests(page)).toEqual(["camera"]);
  const discard = page.getByRole("button", { name: "Discard recording" });
  await discard.click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(controls(page).download).toBeVisible();
  await discard.click();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(record).toBeEnabled();
  await expect(controls(page).download).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: /takes/i })).toHaveCount(0);
});

test("input choices survive reload without requesting access", async ({
  page,
}) => {
  await openRecorder(page);
  const { mic, camera } = controls(page);
  await mic.click();
  await camera.click();
  await page.reload();
  await expect(mic).toHaveAttribute("aria-checked", "true");
  await expect(camera).toHaveAttribute("aria-checked", "true");
  expect(await requests(page)).toEqual([]);
});

test("adjusting a live overlay reuses the recording stream", async ({
  page,
}) => {
  await openRecorder(page);
  const { camera, start, stop } = controls(page);
  await camera.click();
  await start.click();
  await expectLive(page);
  await page.getByRole("button", { name: "Adjust camera" }).click();
  const dialog = page.getByRole("dialog", { name: "Camera framing" });
  await expect
    .poll(() =>
      dialog.locator("video").evaluate((v: HTMLVideoElement) => v.videoWidth),
    )
    .toBeGreaterThan(0);
  await dialog.getByLabel("Position").selectOption("top-left");
  await dialog.getByRole("button", { name: "Done" }).click();
  expect(await requests(page)).toEqual(["display", "camera"]);
  await stop.click();
  await expectDownload(page);
  await expectReleased(page);
});

test("a camera-only preview requests only video and releases it when closed", async ({
  page,
}) => {
  await openRecorder(page, "no-display");
  const preview = page.getByRole("button", { name: "Preview camera" });
  await preview.click();
  await expect(page.locator("canvas")).toBeVisible();
  expect(await requests(page)).toEqual(["camera"]);
  await page.getByRole("button", { name: "Close camera preview" }).click();
  await expectReleased(page);
});

test("framing survives reload without turning on the camera", async ({
  page,
}) => {
  await openRecorder(page);
  await controls(page).camera.click();
  const adjust = page.getByRole("button", { name: "Adjust camera" });
  await adjust.click();
  await page
    .getByRole("combobox", { name: "Position", exact: true })
    .selectOption("top-left");
  await page.getByRole("button", { name: "Done" }).click();
  await page.reload();
  await expect(adjust).toBeVisible();
  expect(await requests(page)).toEqual([]);
  await adjust.click();
  await expect(
    page.getByRole("combobox", { name: "Position", exact: true }),
  ).toHaveValue("top-left");
});
