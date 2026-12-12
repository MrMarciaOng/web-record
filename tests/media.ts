import { expect, type Page } from "@playwright/test";

type Scenario =
  | "normal"
  | "cancel"
  | "hold-picker"
  | "deny-mic"
  | "no-camera"
  | "no-display"
  | "tab-audio";

declare global {
  interface Window {
    recorderTest: {
      scenario: Scenario;
      requests: string[];
      tracks: MediaStreamTrack[];
      display?: MediaStreamTrack;
      resolvePicker?: () => void;
    };
  }
}

// Only the device boundary is simulated. Chromium still records, encodes,
// decodes and downloads the actual stream assembled by the app.
export async function openRecorder(page: Page, scenario: Scenario = "normal") {
  await page.addInitScript((initial: Scenario) => {
    const state: Window["recorderTest"] = {
      scenario: initial,
      requests: [],
      tracks: [],
    };
    window.recorderTest = state;

    const devices = navigator.mediaDevices;
    const fakeDevice = devices.getUserMedia.bind(devices);
    async function acquire(video: boolean, audio: boolean) {
      const stream = await fakeDevice({ video, audio });
      state.tracks.push(...stream.getTracks());
      return stream;
    }
    if (initial === "no-display") {
      Object.defineProperty(devices, "getDisplayMedia", { value: undefined });
    } else {
      devices.getDisplayMedia = async (options) => {
        state.requests.push("display");
        if (state.scenario === "hold-picker") {
          await new Promise<void>((resolve) => {
            state.resolvePicker = resolve;
          });
        }
        if (state.scenario === "cancel") {
          throw new DOMException("Picker dismissed", "NotAllowedError");
        }
        const stream = await acquire(
          true,
          state.scenario === "tab-audio" && !!options?.audio,
        );
        state.display = stream.getVideoTracks()[0];
        return stream;
      };
    }
    devices.getUserMedia = async (options = {}) => {
      if (options.audio) state.requests.push("mic");
      if (options.video) state.requests.push("camera");
      if (state.scenario === "deny-mic" && options.audio) {
        throw new DOMException("Mic blocked", "NotAllowedError");
      }
      if (state.scenario === "no-camera" && options.video) {
        throw new DOMException("No camera", "NotFoundError");
      }
      return acquire(!!options.video, !!options.audio);
    };
  }, scenario);
  await page.goto("/");
}

export function requests(page: Page) {
  return page.evaluate(() => window.recorderTest.requests);
}

export async function expectReleased(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.recorderTest.tracks
          .filter((track) => track.readyState === "live")
          .map((track) => track.kind),
      ),
    )
    .toEqual([]);
}

export function endSharing(page: Page) {
  return page.evaluate(() => {
    const display = window.recorderTest.display;
    if (!display) throw new Error("No active display");
    display.stop();
    // Calling stop() ourselves does not fire the browser's ended event.
    display.dispatchEvent(new Event("ended"));
  });
}
