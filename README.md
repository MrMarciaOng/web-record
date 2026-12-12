# Rollo

Open the recorder as a guest or [configure Google sign-in](docs/sign-in.md). Both paths land on the same recording screen. Your videos stay in the current tab. Download each take before closing or reloading the page.

## Run locally

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Camera, microphone and display capture need a secure origin such as localhost or HTTPS.

## Make a recording

1. Choose **Screen** or **Camera only**. Switch on **Microphone** to narrate. To include your face over a shared screen, enable **Camera** and use **Adjust camera** to check framing.
2. Click **Record screen** and choose a source in the browser. Include tab audio in the picker if available. Camera-only recordings skip the picker. Recording starts after the requested permissions are granted.
3. Stop in Rollo or use the browser’s sharing bar. Play back and download your video, or use **Share file** if the browser supports it.
4. Choose **Record again** for another take. Previous videos remain available in this tab until discarded or the page is closed. Input preferences and camera framing survive a reload in the same tab.

Desktop Chrome and Edge are the main screen-recording targets. Devices without screen sharing can still use camera-only mode when supported. The export uses the browser’s recording format. There is no server upload or account video library.

## Development

- [Recorder UX plan](docs/recorder-ux-plan.md)
- [Browser tests and manual release checks](docs/testing.md)
- [Capture engine](src/lib/capture.ts) and [camera overlay](src/lib/capture-overlay.ts)
- [Recording states and local takes](src/components/recorder/use-recorder.ts)
