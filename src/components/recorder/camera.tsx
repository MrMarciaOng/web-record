import { useEffect, useRef, useState } from "react";
import { SlidersHorizontal, Video, X } from "lucide-react";
import { drawFrame, framing, type CameraLayout } from "@/lib/capture-overlay";
import { defaultLayout } from "./use-recorder";

type Props = {
  value: CameraLayout;
  change: (next: CameraLayout) => void;
  live?: MediaStream;
  cameraAspect?: number;
};

function FramingPreview({
  value,
  setAspect,
}: {
  value?: CameraLayout;
  setAspect?: (value: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const layout = useRef(value);
  const [notice, setNotice] = useState("Waiting for camera access…");
  useEffect(() => {
    layout.current = value;
  }, [value]);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const backdrop = document.createElement("canvas");
    backdrop.width = 800;
    backdrop.height = 450;
    const bg = backdrop.getContext("2d")!;
    bg.fillStyle = "#e6e6f1";
    bg.fillRect(0, 0, 800, 450);
    bg.fillStyle = "#78748a";
    bg.font = "500 24px sans-serif";
    bg.textAlign = "center";
    bg.fillText("Sample screen", 400, 230);
    const video = document.createElement("video");
    video.playsInline = true;
    video.muted = true;
    let disposed = false;
    let frame = 0;
    let stream: MediaStream | undefined;
    const release = () => stream?.getTracks().forEach((t) => t.stop());
    async function preview() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
        if (disposed) return release();
        video.srcObject = stream;
        await video.play();
        if (disposed) return;
        if (setAspect) setAspect(video.videoWidth / video.videoHeight);
        else
          ctx!.canvas.height = Math.round(
            (800 * video.videoHeight) / video.videoWidth,
          );
        setNotice("");
        function draw() {
          if (video.readyState >= 2) {
            if (layout.current)
              drawFrame(ctx!, backdrop, video, layout.current);
            else
              ctx!.drawImage(
                video,
                0,
                0,
                ctx!.canvas.width,
                ctx!.canvas.height,
              );
          }
          frame = requestAnimationFrame(draw);
        }
        draw();
      } catch {
        release();
        if (!disposed)
          setNotice("Camera unavailable. Check your camera permissions.");
      }
    }
    queueMicrotask(() => {
      if (!disposed) void preview();
    });
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      release();
      video.srcObject = null;
    };
  }, [setAspect]);
  return (
    <>
      {notice && (
        <p className="preview-wait" role="status">
          {notice}
        </p>
      )}
      <canvas
        hidden={!!notice}
        aria-label={
          value ? "Camera position on a sample screen" : "Your camera preview"
        }
        ref={canvas}
        width={800}
        height={450}
      />
    </>
  );
}

export function CameraCheck() {
  const [show, setShow] = useState(false);
  return (
    <>
      {show && <FramingPreview />}
      <button
        className="text-action"
        aria-expanded={show}
        onClick={() => setShow(!show)}
      >
        <Video size={16} />
        {show ? "Close camera preview" : "Preview camera"}
      </button>
    </>
  );
}

export function CameraSettings({ value, change, live, cameraAspect }: Props) {
  const [aspect, setAspect] = useState(16 / 9);
  const scaled = framing(value, cameraAspect ?? aspect);
  const disableX = scaled.width <= 1.00001;
  const disableY = scaled.height <= 1.00001;
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const update = (patch: Partial<CameraLayout>) =>
    change({ ...value, ...patch });
  return (
    <>
      <button
        type="button"
        className="text-action"
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        <SlidersHorizontal size={16} />
        Adjust camera
      </button>
      <dialog
        aria-labelledby="framing-title"
        className="sheet framing"
        ref={dialog}
        onClose={() => setOpen(false)}
      >
        <div className="row">
          <h2 id="framing-title">Camera framing</h2>
          <button
            aria-label="Close"
            className="icon"
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        {open &&
          (live ? (
            <video
              autoPlay
              muted
              playsInline
              aria-label="Live recording"
              ref={(node) => {
                if (node && node.srcObject !== live) node.srcObject = live;
              }}
            />
          ) : (
            <FramingPreview value={value} setAspect={setAspect} />
          ))}
        <div className="settings">
          <label>
            Position
            <select
              value={value.position}
              onChange={(e) =>
                update({ position: e.target.value as CameraLayout["position"] })
              }
            >
              <option value="top-left">Top left</option>
              <option value="top-right">Top right</option>
              <option value="bottom-left">Bottom left</option>
              <option value="bottom-right">Bottom right</option>
            </select>
          </label>
          <label>
            Shape
            <select
              value={value.shape}
              onChange={(e) =>
                update({ shape: e.target.value as CameraLayout["shape"] })
              }
            >
              <option value="circle">Circle</option>
              <option value="rectangle">Rectangle</option>
              <option value="oval">Wide oval</option>
              <option value="oval-tall">Tall oval</option>
              <option value="squircle">Squircle</option>
              <option value="diamond">Diamond</option>
            </select>
          </label>
          <label>
            Fit
            <select
              value={value.fit}
              onChange={(e) =>
                update({ fit: e.target.value as CameraLayout["fit"] })
              }
            >
              <option value="cover">Fill frame</option>
              <option value="contain">Show full view</option>
            </select>
          </label>
          {(
            [
              ["size", "Size", 15, 45, 1],
              ["zoom", "Zoom", 1, 2.5, 0.1],
              ["panX", "Move left/right", -100, 100, 1],
              ["panY", "Move up/down", -100, 100, 1],
            ] as const
          ).map(([key, label, min, max, step]) => (
            <label key={key}>
              {label}
              <input
                type="range"
                disabled={
                  (key === "panX" && disableX) || (key === "panY" && disableY)
                }
                aria-label={label}
                min={min}
                max={max}
                step={step}
                value={value[key]}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  update({ [key]: n });
                }}
              />
              <output>
                {key.startsWith("pan") &&
                (!value[key] || (key === "panX" ? disableX : disableY))
                  ? "Center"
                  : value[key] + (key === "zoom" ? "×" : "%")}
              </output>
            </label>
          ))}
        </div>
        {(disableX || disableY) && (
          <p className="hint">
            Zoom in to move your image beyond the frame edges.
          </p>
        )}
        <div className="row">
          <button className="text-action" onClick={() => change(defaultLayout)}>
            Reset
          </button>
          <button className="primary" onClick={() => dialog.current?.close()}>
            Done
          </button>
        </div>
      </dialog>
    </>
  );
}
