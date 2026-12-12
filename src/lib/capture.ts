import { createOverlay, type CameraLayout } from "./capture-overlay";

export type { CameraLayout };

type Input = "screen" | "camera" | "mic" | "recorder";

export class CaptureError extends Error {
  readonly input: Input;

  constructor(input: Input, message: string) {
    super(message);
    this.name = "CaptureError";
    this.input = input;
  }
}

type CaptureOptions = {
  mic: boolean;
  camera: boolean;
  cameraOnly: boolean;
  getLayout: () => CameraLayout;
  signal: AbortSignal;
  onStop: (blob: Blob) => void;
  onError: (error: Error) => void;
  onWarning: (message: string) => void;
};

export type Capture = {
  stream: MediaStream;
  micStream: MediaStream | null;
  hasSharedAudio: boolean;
  cameraAspect?: number;
  stop: () => void;
};

const labels = {
  screen: "Screen sharing",
  camera: "Camera",
  mic: "Microphone",
};

function inputError(input: Exclude<Input, "recorder">, error: unknown) {
  const reason = error instanceof Error ? error.name : "";
  if (input === "screen") {
    return new CaptureError(
      input,
      reason === "NotAllowedError" || reason === "AbortError"
        ? "No screen selected. Try again."
        : "Screen sharing is unavailable. Check your browser and system permissions, then try again.",
    );
  }
  const label = labels[input];
  if (reason === "NotFoundError") {
    return new CaptureError(
      input,
      `${label} not found. Connect one and try again.`,
    );
  }
  if (reason === "NotAllowedError" || reason === "SecurityError") {
    return new CaptureError(
      input,
      `${label} access is blocked. Allow it in site settings and try again.`,
    );
  }
  return new CaptureError(
    input,
    `${label} unavailable. Close other apps using it and try again.`,
  );
}

async function mixAudio(
  shared: MediaStreamTrack,
  mic: MediaStreamTrack,
  signal: AbortSignal,
) {
  // An output device isn't needed for a recording-only graph.
  const context = new AudioContext({
    sinkId: { type: "none" },
  } as AudioContextOptions);
  const destination = context.createMediaStreamDestination();
  const output = destination.stream.getAudioTracks()[0];
  signal.addEventListener(
    "abort",
    () => {
      output.stop();
      void context.close().catch(() => {});
    },
    { once: true },
  );
  // Leave headroom when the tab audio and the narrator both peak.
  const mix = context.createGain();
  mix.gain.value = 0.5;
  mix.connect(destination);
  for (const input of [shared, mic]) {
    context.createMediaStreamSource(new MediaStream([input])).connect(mix);
  }
  await context.resume();
  return output;
}

function createRecorder(stream: MediaStream) {
  // Let the browser choose its native format if none of our preferences work.
  const mimeType = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4",
  ].find((type) => MediaRecorder.isTypeSupported?.(type));
  return new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
}

export async function startCapture(options: CaptureOptions): Promise<Capture> {
  const { signal, onStop, onError, onWarning } = options;
  signal.throwIfAborted();

  // Only this attempt owns these resources. End setup immediately on cancellation,
  // even if a native permission picker is still unresolved.
  const lifetime = new AbortController();
  const active = lifetime.signal;
  const interrupted = new Promise<never>((_, reject) => {
    active.addEventListener("abort", () => reject(active.reason), {
      once: true,
    });
  });
  let recorder: MediaRecorder | undefined;
  let done = false;

  function stop() {
    if (active.aborted) return;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    lifetime.abort();
  }

  function ended(input: Input) {
    if (active.aborted) return;
    const label = input === "recorder" ? "Video capture" : labels[input];
    if (!recorder) {
      lifetime.abort(
        new CaptureError(
          input,
          `${label} ended before recording started. Try again.`,
        ),
      );
      return;
    }
    if (input !== "screen") {
      onWarning(`${label} stopped unexpectedly. Recording ended early.`);
    }
    stop();
  }

  signal.addEventListener("abort", stop, { once: true });
  active.addEventListener(
    "abort",
    () => signal.removeEventListener("abort", stop),
    { once: true },
  );

  async function request(input: Exclude<Input, "recorder">) {
    active.throwIfAborted();
    let stream: MediaStream;
    try {
      // Display capture must happen in the original click, before any await.
      if (input === "screen") {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 30, max: 30 } },
          audio: true,
        });
      } else {
        stream = await navigator.mediaDevices.getUserMedia(
          input === "camera"
            ? {
                video: {
                  frameRate: { ideal: 30, max: 30 },
                  ...(options.cameraOnly && {
                    width: { ideal: 1280 },
                    height: { ideal: 720 },
                  }),
                },
                audio: false,
              }
            : {
                audio: { echoCancellation: true, noiseSuppression: true },
                video: false,
              },
        );
      }
    } catch (error) {
      throw inputError(input, error);
    }

    const tracks = stream.getTracks();
    const release = () => tracks.forEach((track) => track.stop());
    if (active.aborted) {
      release();
      throw active.reason;
    }
    active.addEventListener("abort", release, { once: true });
    const primary =
      input === "mic" ? stream.getAudioTracks()[0] : stream.getVideoTracks()[0];
    if (!primary || primary.readyState === "ended") {
      throw new CaptureError(input, `${labels[input]} ended. Try again.`);
    }
    primary.addEventListener("ended", () => ended(input), { signal: active });
    return stream;
  }

  try {
    const screen = options.cameraOnly
      ? null
      : await Promise.race([request("screen"), interrupted]);
    const camera =
      options.cameraOnly || options.camera
        ? await Promise.race([request("camera"), interrupted])
        : null;
    const micStream = options.mic
      ? await Promise.race([request("mic"), interrupted])
      : null;
    active.throwIfAborted();

    const screenTrack = screen?.getVideoTracks()[0];
    const cameraTrack = camera?.getVideoTracks()[0];
    const shared = screen
      ?.getAudioTracks()
      .find((track) => track.readyState === "live");
    shared?.addEventListener(
      "ended",
      () => {
        if (screenTrack?.readyState === "live" && !active.aborted) {
          onWarning("Shared audio ended. Check the sound before continuing.");
        }
      },
      { signal: active },
    );
    const mic = micStream?.getAudioTracks()[0];
    let video = screenTrack ?? cameraTrack;
    if (screenTrack && cameraTrack) {
      video = await Promise.race([
        createOverlay({
          screen: screenTrack,
          camera: cameraTrack,
          layout: options.getLayout,
          signal: active,
          onFailure: () => ended("recorder"),
          onWarning,
        }),
        interrupted,
      ]);
      active.throwIfAborted();
    }
    if (!video)
      throw new CaptureError(
        "recorder",
        "No video source. Try recording again.",
      );
    const audio =
      shared && mic
        ? await Promise.race([mixAudio(shared, mic, active), interrupted])
        : (shared ?? mic);
    active.throwIfAborted();

    const stream = new MediaStream(audio ? [video, audio] : [video]);
    const chunks: Blob[] = [];
    const encoder = createRecorder(stream);
    recorder = encoder;
    encoder.ondataavailable = (event) => {
      if (event.data.size && !done && !signal.aborted) chunks.push(event.data);
    };
    encoder.onerror = () => {
      if (done) return;
      done = true;
      stop();
      if (!signal.aborted)
        onError(
          new CaptureError(
            "recorder",
            "Recording failed. Try again with fewer inputs.",
          ),
        );
    };
    encoder.onstop = () => {
      if (done) return;
      done = true;
      lifetime.abort();
      if (signal.aborted) return;
      if (!chunks.length) {
        onError(
          new CaptureError(
            "recorder",
            "No video was captured. Try recording for a little longer.",
          ),
        );
        return;
      }
      onStop(new Blob(chunks, { type: chunks[0].type || encoder.mimeType }));
    };
    encoder.start(1000);
    return {
      stream,
      micStream,
      stop,
      cameraAspect: cameraTrack?.getSettings().aspectRatio,
      get hasSharedAudio() {
        return shared?.readyState === "live";
      },
    };
  } catch (error) {
    done = true;
    lifetime.abort();
    if (signal.aborted) throw signal.reason;
    if (error instanceof CaptureError) throw error;
    throw new CaptureError(
      "recorder",
      "Couldn’t start the recorder. Try again in desktop Chrome or Edge.",
    );
  }
}
