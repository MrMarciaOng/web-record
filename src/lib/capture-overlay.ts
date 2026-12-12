export type CameraLayout = {
  position: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  shape: "rectangle" | "oval" | "oval-tall" | "circle" | "squircle" | "diamond";
  size: number;
  zoom: number;
  panX: number;
  panY: number;
  fit: "cover" | "contain";
};

type Picture = HTMLVideoElement | VideoFrame;
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function dimensions(picture: Picture) {
  return "videoWidth" in picture
    ? { width: picture.videoWidth, height: picture.videoHeight }
    : { width: picture.displayWidth, height: picture.displayHeight };
}

function frameRatio(shape: CameraLayout["shape"]) {
  return shape === "oval-tall"
    ? 9 / 16
    : shape === "rectangle" || shape === "oval"
      ? 16 / 9
      : 1;
}

// Calculate overflow in units of the overlay frame so controls and output agree.
export function framing(layout: CameraLayout, aspect: number) {
  const relative = aspect / frameRatio(layout.shape);
  const height =
    (layout.fit === "cover" ? Math.max : Math.min)(1, 1 / relative) *
    layout.zoom;
  return { width: height * relative, height };
}

export function drawFrame(
  ctx: Context,
  screen: CanvasImageSource,
  camera: Picture,
  layout: CameraLayout,
) {
  const { width, height } = ctx.canvas;
  ctx.drawImage(screen, 0, 0, width, height);

  const { shape, position, size, panX, panY } = layout;
  const ratio = frameRatio(shape);
  const padding = Math.min(width, height) * 0.025;
  const w = Math.min((width * size) / 100, (height - 2 * padding) * ratio);
  const h = w / ratio;
  const x = position.endsWith("left") ? padding : width - w - padding;
  const y = position.startsWith("top") ? padding : height - h - padding;

  ctx.save();
  ctx.beginPath();
  if (shape === "diamond") {
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w / 2, y + h);
    ctx.lineTo(x, y + h / 2);
    ctx.closePath();
  } else if (shape === "rectangle" || shape === "squircle") {
    ctx.roundRect(
      x,
      y,
      w,
      h,
      Math.min(w, h) * (shape === "squircle" ? 0.3 : 0.06),
    );
  } else {
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  }
  ctx.clip();
  ctx.fillStyle = "#111";
  ctx.fillRect(x, y, w, h);

  const source = dimensions(camera);
  const scaled = framing(layout, source.width / source.height);
  const dw = w * scaled.width;
  const dh = h * scaled.height;
  const dx = (w - dw) / 2 + (Math.min(0, w - dw) * panX) / 200;
  const dy = (h - dh) / 2 + (Math.min(0, h - dh) * panY) / 200;
  ctx.drawImage(camera, x + dx, y + dy, dw, dh);
  ctx.restore();
}

type OverlayOptions = {
  screen: MediaStreamTrack;
  camera: MediaStreamTrack;
  layout: () => CameraLayout;
  signal: AbortSignal;
  onFailure: () => void;
  onWarning: (message: string) => void;
};

// Chromium exposes these on the main thread. Other browsers may only support
// video processing in workers, so feature-detect both sides of the pipeline.
type TrackAPIs = {
  MediaStreamTrackProcessor?: new (opts: { track: MediaStreamTrack }) => {
    readable: ReadableStream<VideoFrame>;
  };
  MediaStreamTrackGenerator?: new (opts: {
    kind: "video";
  }) => MediaStreamTrack & {
    writable: WritableStream<VideoFrame>;
  };
};

export async function createOverlay(
  options: OverlayOptions,
): Promise<MediaStreamTrack> {
  const { screen, camera, signal, layout, onFailure } = options;
  const {
    MediaStreamTrackProcessor: Processor,
    MediaStreamTrackGenerator: Generator,
  } = window as TrackAPIs;
  if (
    !Processor ||
    !Generator ||
    !window.OffscreenCanvas ||
    !window.VideoFrame
  ) {
    return canvasOverlay(options);
  }

  // Camera frames drive the compositor even if the shared screen is static
  // or the recorder tab is hidden. Keep just the latest display frame.
  const displayReader = new Processor({ track: screen }).readable.getReader();
  const cameraReader = new Processor({ track: camera }).readable.getReader();
  const output = new Generator({ kind: "video" });
  const writer = output.writable.getWriter();
  let latest: VideoFrame | undefined;
  signal.addEventListener(
    "abort",
    () => {
      latest?.close();
      void displayReader.cancel().catch(() => {});
      void cameraReader.cancel().catch(() => {});
      void writer.abort().catch(() => {});
      output.stop();
    },
    { once: true },
  );

  latest = (await displayReader.read()).value;
  if (!latest || signal.aborted) {
    latest?.close();
    throw new Error("Screen ended");
  }
  const canvas = new OffscreenCanvas(latest.displayWidth, latest.displayHeight);
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Missing canvas context");

  async function readDisplay() {
    while (!signal.aborted) {
      const { value } = await displayReader.read();
      if (!value) break;
      latest?.close();
      latest = value;
      if (signal.aborted) value.close();
    }
  }

  async function compose(context: OffscreenCanvasRenderingContext2D) {
    while (!signal.aborted) {
      const { value } = await cameraReader.read();
      if (!value) break;
      try {
        if (signal.aborted || !latest) break;
        drawFrame(context, latest, value, layout());
        const frame = new VideoFrame(canvas, { timestamp: value.timestamp });
        try {
          await writer.write(frame);
        } finally {
          frame.close();
        }
      } finally {
        value.close();
      }
    }
  }

  const ended = () => {
    if (!signal.aborted) onFailure();
  };
  void readDisplay().then(ended, ended);
  void compose(ctx).then(ended, ended);
  return output;
}

async function canvasOverlay({
  screen,
  camera,
  layout,
  signal,
  onFailure,
  onWarning,
}: OverlayOptions) {
  const videos = [screen, camera].map((track) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = new MediaStream([track]);
    return video;
  });
  signal.addEventListener(
    "abort",
    () => {
      videos.forEach((video) => {
        video.srcObject = null;
      });
    },
    { once: true },
  );
  await Promise.all(videos.map((video) => video.play()));
  signal.throwIfAborted();

  const [display, webcam] = videos;
  const canvas = document.createElement("canvas");
  canvas.width = display.videoWidth;
  canvas.height = display.videoHeight;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Missing canvas context");
  const track = canvas.captureStream(30).getVideoTracks()[0];
  const draw = () => {
    try {
      drawFrame(ctx, display, webcam, layout());
    } catch {
      onFailure();
    }
  };
  const timer = window.setInterval(draw, 1000 / 30);
  signal.addEventListener(
    "abort",
    () => {
      window.clearInterval(timer);
      track.stop();
    },
    { once: true },
  );
  draw();
  onWarning(
    "Keep this tab visible. Your browser may pause the camera overlay in the background.",
  );
  return track;
}
