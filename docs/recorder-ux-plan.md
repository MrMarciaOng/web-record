# From sign-in to a playable recording

**Make the recorder the home screen.** After sign-in, one click on **Record screen** opens the browser picker. Choosing a source starts the take. Stopping brings playback and **Download** into the same space. No dashboard, setup wizard or separate preview step.

The browser requires a [fresh user action and permission for each screen capture](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia#security). Remembering a session can skip another login. It cannot skip the screen picker.

## Implementation review

The local build includes the recorder, optional [Google sign-in](sign-in.md), a camera-only mode and session-scoped input preferences. Videos remain local. Camera-only recording is included as a fallback for devices without display capture. Audience preference between modes has yet to be measured.

Independent reviewers examined 18 UI states, including consent, recovery and multiple takes. Opus 5.5 scored the first version 8.2/10 and Fable 5.2 scored it 8.5/10. After fixes to camera framing, input feedback, contrast, dialogs and other details, both gave **9.0/10 and PASS**. These are agent reviews. The first-time user study and physical hardware checks remain separate [release checks](testing.md#before-a-release).

## Original findings before implementation

Reviewed the local app before the redesign. The first take can work. A synthetic recording downloaded and decoded with 67 video frames and an audio track. Both the app's Stop button and a simulated end of screen sharing reached playback. The following problems make that outcome hard to repeat.

| Moment | What I observed | Impact |
| --- | --- | --- |
| Arrive | At 1280 × 800, 1366 × 768 and 1440 × 900, Start Recording began 1,019 px down. A mock meeting marked Live filled the first screen. | Users see a live indicator before anything is recording. The first button they reach starts a camera preview. |
| Choose inputs | Start requested screen, camera and mic together. Cancelling screen selection left camera and mic tracks live. Simulating missing input left the screen track live. | The app said idle while capture continued. Both failures gave the same permissions advice below the viewport. |
| Start twice | With a delayed picker, a double-click started two sets of inputs. Stop left one set active. | Users can start overlapping sessions while waiting for feedback. |
| Record | The live video element had no attached stream. With mock preview enabled, the mock kept moving while the actual preview stayed blank. | Users cannot tell what the file will contain. |
| Finish and retry | Download was over a viewport below the visible controls after Stop. Starting take two removed take one, stopped the new streams and produced a zero-byte file. | A retake can cost the user both recordings. |
| Use a narrow screen or keyboard | At 390 px the meeting text overlapped. Mobile users get a warning only after Start. Four sliders had no accessible names in Chromium. | People encounter unusable controls before discovering limitations. |

## Target experience

1. **Enter.** Reuse a valid web session. If sign-in is required, offer the app's sign-in method once, then return directly to the recorder. Keep account controls secondary. No media requests on page load. For unsupported devices, show available modes and desktop guidance immediately.
2. **Ready.** Show **Record screen**, **Mic off** and **Camera off** together. Say “Choose a tab, window or screen. Recording starts when you share.” Show “Your voice won’t be recorded” beside an off mic. Explain where to include tab audio. Show camera framing only when enabled, with the existing shape, fit and crop controls under **Adjust camera**.
3. **Choosing.** Immediately show “Choose what to share” and prevent another start. If no screen is selected, return to Ready with “No screen selected. Try again.” If a requested device fails, name it and offer Retry or an explicit choice to continue without it. Never silently drop narration.
4. **Recording.** Replace setup with the actual output, an elapsed timer, input indicators, a mic meter when active and a prominent **Stop**. Put elapsed time in the tab title. Tell users they can stop from the browser's sharing bar. Show tab audio only when an audio track was received.
5. **Review.** Replace the preview in place with playback, **Download**, **Record again** and **Share file** when supported. Say “This video is only in this tab. Download it to keep it.” Preserve earlier takes in a compact list until explicitly discarded or the tab closes. Warn before leaving with an active or unsaved take where supported.

## Original delivery plan

### 1 · Make recording safe to repeat

- Give each attempt its own streams, chunks and cleanup. Lock Start synchronously. Release all tracks on cancellation, failure, timeout, Stop and unmount, including streams that resolve late. Handle an ended screen track during setup. Finalize once even if two stop events arrive.
- Separate recording cleanup from playback URL disposal. Attach the stream after the preview mounts. Keep the previous clip available if the next attempt fails. Reject empty output and explain how to retry.
- Capture the display directly when the camera is off. Mix audio only when needed. Verify camera overlays while another tab is active. The current canvas relies on [animation frames that browsers may pause in hidden tabs](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame). If motion stalls, change the composition method before shipping that mode.

The implementation now separates the [capture engine](../src/lib/capture.ts), [session and take management](../src/components/recorder/use-recorder.ts) and [live view and playback](../src/components/recorder/playback.tsx).

### 2 · Ship the short path from login through download

- **Account integration.** This checkout has no user sign-in or session. Verify whether the deployed app already supplies a session. Reuse it if present. Otherwise add a hosted sign-in flow, session restoration and sign-out for the signed-in path. Keep today's direct guest entry unless accounts are required. Never interrupt a local take with a session-expiry redirect.
- Replace the stacked cards in the [recorder page](../src/app/page.tsx) with the five states above. Check capture and recording capabilities on load. Call the picker directly from the click, request only selected devices, and let users see the actual camera framing. Use the real file type and a dated filename. Check sharing support with the finished file.
- Use keyboard-operable controls, label each [camera slider](../src/components/recorder/camera.tsx), announce state changes without reading every timer tick, and move focus to errors or the finished recording. Replace the proof-of-concept tab title.

### 3 · Validate what to add next

Test whether people primarily want narrated screen demos or talking-head video. If the latter is common, add **Camera only** without the display picker, including on capable phones. Test recalling input preferences with visible confirmation. Treat account-backed storage and share links as separate decisions. Signing in alone does not save a video.

## Release checks

| Test | Pass condition |
| --- | --- |
| First and returning visits | At 1280 × 720, Record is visible without scrolling. Sign-in returns directly there. A valid session skips sign-in. One click opens one picker. No unsolicited device prompts. |
| Failure and retry | Cancel, deny each input, disconnect a device, double-click and retry. No abandoned tracks remain. Errors and recovery actions appear beside Record. |
| Real desktop capture | On desktop Chrome and Edge, record a moving clock in another tab for 60 seconds, with and without camera and with narration. Confirm continuous motion, audible synced speech and correct input indicators. Test both stop methods. |
| Three takes in a row | Each clip plays, seeks and downloads with the right format. Cancelling or failing a fourth attempt preserves the others. Test keyboard-only completion, unsupported sharing and the leave warning. |

**Proposed usability test.** Give five first-time users the task “Record a short walkthrough with your voice, download it, then make a second take.” Aim for at least four to finish without help, with zero lost takes. If anyone misses the mic, test a prominent **Record with voice** option before accepting the default. Measure sign-in time, recorder-ready to click, picker time, final permission to first frame, and Stop to playable replay separately. Initial targets are under one second from final permission to first frame and under two seconds from Stop to playable replay for a two-minute clip.

**Original review and limits.** Independent Opus 5.5 and Fable 5.2 reviews moved background capture and repeated takes into release checks. Both questioned adding a compulsory account gate to local recording. Browser checks used local Chromium with synthetic inputs and a silent audio output for the successful playback test. Real permissions, physical devices, background motion and deployed login remain unverified.
