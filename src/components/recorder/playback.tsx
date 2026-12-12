import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Download,
  Mic,
  MicOff,
  RefreshCcw,
  Share2,
  Square,
  Trash2,
} from "lucide-react";
import type { Capture } from "@/lib/capture";
import { formatTime, type Take } from "./use-recorder";

function Meter({ stream }: { stream: MediaStream }) {
  const [silent, setSilent] = useState(false);
  const meter = useRef<HTMLMeterElement>(null);
  useEffect(() => {
    if (!window.AudioContext) return;
    const ctx = new AudioContext({
      sinkId: { type: "none" },
    } as AudioContextOptions);
    const analyser = ctx.createAnalyser();
    ctx.createMediaStreamSource(stream).connect(analyser);
    void ctx.resume().catch(() => {});
    const data = new Uint8Array(analyser.fftSize);
    let lastSound = performance.now();
    const timer = window.setInterval(() => {
      analyser.getByteTimeDomainData(data);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
      if (peak > 2) lastSound = performance.now();
      setSilent(performance.now() - lastSound > 4000);
      if (meter.current)
        meter.current.value = Math.min(1, Math.sqrt(peak / 90));
    }, 100);
    return () => {
      clearInterval(timer);
      void ctx.close();
    };
  }, [stream]);
  return (
    <>
      <meter ref={meter} min={0} max={1} aria-label="Microphone level" />
      {silent && (
        <span role="status" className="silence">
          No sound detected
        </span>
      )}
    </>
  );
}

export function Live({
  session,
  started,
  stop,
  children,
}: {
  session: Capture;
  started: number;
  stop: () => void;
  children?: ReactNode;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState("00:00");
  useEffect(() => {
    const el = video.current!;
    el.srcObject = session.stream;
    const previous = document.title;
    function tick() {
      const now = formatTime(performance.now() - started);
      document.title = "● " + now + " Recording · Rollo";
      setTime(now);
    }
    tick();
    const interval = setInterval(tick, 500);
    return () => {
      clearInterval(interval);
      document.title = previous;
      el.srcObject = null;
    };
  }, [session, started]);

  return (
    <>
      <div className="row">
        <h1 className="live-title">
          <i />
          Recording <time>{time}</time>
        </h1>
        <button autoFocus className="primary" onClick={stop}>
          <Square size={14} fill="currentColor" />
          Stop recording
        </button>
      </div>
      <video
        aria-label="Recording preview"
        ref={video}
        muted
        playsInline
        autoPlay
      />
      <div className="actions indicators">
        {session.micStream ? (
          <>
            <Mic size={17} /> Mic on <Meter stream={session.micStream} />
          </>
        ) : (
          <>
            <MicOff size={17} /> Mic off
          </>
        )}
        {session.hasSharedAudio && (
          <span className="audio-label">Shared audio on</span>
        )}
        {!session.stream.getAudioTracks().length && <span>Video only</span>}
        {children}
      </div>
    </>
  );
}

export function Playback({
  take,
  again,
  discard,
  downloaded,
}: {
  take: Take;
  again: () => void;
  discard: () => void;
  downloaded: () => void;
}) {
  const [notice, setNotice] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  const confirm = useRef<HTMLDialogElement>(null);
  const share = { files: [take.file] };
  const canShare =
    typeof navigator.share === "function" && navigator.canShare?.(share);
  return (
    <>
      <div className="row">
        <h1 tabIndex={-1} ref={title}>
          Take {take.id}{" "}
          <small>
            {formatTime(take.duration)}
            {!take.audio && " · No audio"}
          </small>
        </h1>
        <button
          className="icon"
          aria-label="Discard recording"
          title="Discard recording"
          onClick={() => confirm.current?.showModal()}
        >
          <Trash2 size={19} />
        </button>
      </div>
      <video
        src={take.url}
        aria-label={`Play take ${take.id}`}
        controls
        playsInline
        preload="auto"
        onError={() =>
          setNotice(
            "Playback unavailable. Download the file to try another player.",
          )
        }
      />
      <div className="actions">
        <a
          className="primary"
          href={take.url}
          download={take.file.name}
          onClick={downloaded}
        >
          <Download size={18} />
          Download
        </a>
        {canShare && (
          <button
            className="secondary"
            onClick={async () => {
              try {
                await navigator.share(share);
              } catch (error) {
                if (!(
                  error instanceof DOMException && error.name === "AbortError"
                ))
                  setNotice(
                    "Sharing failed. Download and send the file instead.",
                  );
              }
            }}
          >
            <Share2 size={17} />
            Share file
          </button>
        )}
        <button className="secondary" onClick={again}>
          <RefreshCcw size={17} />
          Record again
        </button>
      </div>
      <p className="hint" role="status">
        {notice ||
          (take.downloaded
            ? "Download requested. Check your downloads before leaving."
            : "This video is only in this tab. Download it to keep it.")}
      </p>
      <dialog className="sheet" aria-labelledby="discard-title" ref={confirm}>
        <h2 id="discard-title">Discard take {take.id}?</h2>
        <p>This removes the video from this tab. You can’t undo this.</p>
        <div className="actions">
          <button
            className="secondary"
            onClick={() => confirm.current?.close()}
          >
            Cancel
          </button>
          <button className="primary" onClick={discard}>
            Discard
          </button>
        </div>
      </dialog>
    </>
  );
}
