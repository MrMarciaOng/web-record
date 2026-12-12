import { useEffect, useRef, useState } from "react";
import { fixWebmDuration } from "@fix-webm-duration/fix";
import {
  CaptureError,
  startCapture,
  type CameraLayout,
  type Capture,
} from "@/lib/capture";

export type Take = {
  id: number;
  duration: number;
  file: File;
  url: string;
  downloaded: boolean;
  audio: boolean;
};

type Phase = "ready" | "choosing" | "recording" | "finishing" | "review";
type Sources = { mic: boolean; camera: boolean; cameraOnly: boolean };
export const defaultLayout: CameraLayout = {
  position: "bottom-right",
  shape: "circle",
  size: 22,
  zoom: 1,
  panX: 0,
  panY: 0,
  fit: "cover",
};

export function formatTime(ms: number) {
  const s = Math.floor(ms / 1000);
  return [Math.floor(s / 60), s % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

export function useRecorder() {
  const [phase, setPhase] = useState<Phase>("ready");
  const [error, setError] = useState<CaptureError>();
  const [warning, setWarning] = useState("");
  const [takes, setTakes] = useState<Take[]>([]);
  const [selected, setSelected] = useState<number>();
  const [capture, setCapture] = useState<Capture>();
  const [started, setStarted] = useState(0);
  const attempt = useRef<AbortController | null>(null);
  const urls = useRef(new Set<string>());
  const counter = useRef(0);
  const [layout, setLayout] = useState(defaultLayout);
  const currentLayout = useRef(defaultLayout);
  useEffect(() => {
    queueMicrotask(() => {
      try {
        const saved = JSON.parse(
          sessionStorage.getItem("rollo.framing") ?? "null",
        );
        if (
          !saved ||
          !["top-left", "top-right", "bottom-left", "bottom-right"].includes(
            saved.position,
          ) ||
          ![
            "rectangle",
            "circle",
            "oval",
            "oval-tall",
            "squircle",
            "diamond",
          ].includes(saved.shape) ||
          !["cover", "contain"].includes(saved.fit) ||
          ![saved.size, saved.zoom, saved.panX, saved.panY].every(
            Number.isFinite,
          ) ||
          saved.size < 15 ||
          saved.size > 45 ||
          saved.zoom < 1 ||
          saved.zoom > 2.5 ||
          Math.abs(saved.panX) > 100 ||
          Math.abs(saved.panY) > 100
        )
          return;
        currentLayout.current = saved;
        setLayout(saved);
      } catch {
        /* Unavailable or outdated session data. */
      }
    });
  }, []);
  const busy = phase !== "ready" && phase !== "review";
  const locked = busy || takes.some((take) => !take.downloaded);

  useEffect(() => {
    const activeUrls = urls.current;
    return () => {
      attempt.current?.abort();
      activeUrls.forEach((url) => URL.revokeObjectURL(url));
      activeUrls.clear();
    };
  }, []);

  useEffect(() => {
    if (!locked) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [locked]);

  function cancel() {
    attempt.current?.abort();
    attempt.current = null;
    setPhase("ready");
    setWarning("");
  }

  function review(id?: number) {
    if (attempt.current) return;
    setSelected(id);
    setPhase(id ? "review" : "ready");
    setError(undefined);
    setWarning("");
  }

  function discard(take: Take) {
    URL.revokeObjectURL(take.url);
    urls.current.delete(take.url);
    const rest = takes.filter((item) => item !== take);
    setTakes(rest);
    review(rest[0]?.id);
  }

  async function start(sources: Sources) {
    if (attempt.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    attempt.current = controller;
    setError(undefined);
    setWarning("");
    setPhase("choosing");
    const timeout = window.setTimeout(() => {
      fail(
        new CaptureError(
          "recorder",
          "Setup timed out. Check your permissions and try again.",
        ),
      );
    }, 90000);
    signal.addEventListener("abort", () => clearTimeout(timeout), {
      once: true,
    });

    function fail(reason: unknown) {
      if (signal.aborted) return;
      cancel();
      setCapture(undefined);
      setError(
        reason instanceof CaptureError
          ? reason
          : new CaptureError("recorder", "Recording failed. Try again."),
      );
    }

    let startTime = 0;
    let audio = false;
    async function finish(blob: Blob) {
      if (signal.aborted) return;
      setPhase("finishing");
      setCapture(undefined);
      const duration = Math.max(1, performance.now() - startTime);
      const type = blob.type.split(";")[0];
      if (type === "video/webm") {
        // Keep the original recording available even if repairing metadata fails.
        blob = await fixWebmDuration(blob, duration, { logger: false }).catch(
          () => blob,
        );
      }
      if (signal.aborted) return;
      const id = ++counter.current;
      const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-");
      const file = new File(
        [blob],
        `Rollo-${stamp}-take-${id}.${type.split("/")[1] || "webm"}`,
        { type },
      );
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      const take = { id, file, duration, audio, url, downloaded: false };
      setTakes((previous) => [take, ...previous]);
      attempt.current = null;
      setSelected(id);
      setPhase("review");
    }

    try {
      const session = await startCapture({
        ...sources,
        signal,
        getLayout: () => currentLayout.current,
        onError: fail,
        onStop: (blob) => void finish(blob).catch(fail),
        onWarning: setWarning,
      });
      if (signal.aborted) return;
      clearTimeout(timeout);
      startTime = performance.now();
      audio = !!session.stream.getAudioTracks().length;
      setStarted(startTime);
      setCapture(session);
      setPhase("recording");
    } catch (reason) {
      fail(reason);
    }
  }

  return {
    phase,
    capture,
    takes,
    started,
    busy,
    locked,
    warning,
    error,
    layout,
    updateLayout: (next: CameraLayout) => {
      currentLayout.current = next;
      setLayout(next);
      try {
        sessionStorage.setItem("rollo.framing", JSON.stringify(next));
      } catch {
        /* Retain in-memory framing when browser storage is disabled. */
      }
    },
    take: takes.find((take) => take.id === selected),
    start,
    review,
    discard,
    cancel,
    clearError: () => setError(undefined),
    downloaded: (id: number) =>
      setTakes((list) =>
        list.map((t) => (t.id === id ? { ...t, downloaded: true } : t)),
      ),
    stop: () => {
      setPhase("finishing");
      capture?.stop();
    },
  };
}
