"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  Check,
  CircleHelp,
  LoaderCircle,
  LockKeyhole,
  Mic,
  MicOff,
  Monitor,
  Video,
  VideoOff,
  X,
} from "lucide-react";
import { Account } from "@/components/account";
import { Live, Playback } from "@/components/recorder/playback";
import { CameraCheck, CameraSettings } from "@/components/recorder/camera";
import { formatTime, useRecorder } from "@/components/recorder/use-recorder";

function Header({ locked }: { locked: boolean }) {
  const help = useRef<HTMLDialogElement>(null);
  return (
    <header>
      <div className="brand">
        <svg aria-hidden="true" width="38" height="36" viewBox="0 0 38 36">
          <rect
            x="1"
            y="4"
            width="28"
            height="28"
            rx="10"
            fill="currentColor"
          />
          <path
            fill="currentColor"
            d="M26 14 34 8Q37 6 37 10V26Q37 30 34 28L26 22Z"
          />
          <circle cx="15" cy="18" r="6.5" fill="white" />
        </svg>
        Rollo
      </div>
      <div className="nav">
        <button
          className="help"
          onClick={() => help.current?.showModal()}
          aria-label="How it works"
        >
          <CircleHelp size={18} />
          <span>How it works</span>
        </button>
        <div className="account">
          <Account locked={locked} />
        </div>
      </div>
      <dialog className="sheet" ref={help} aria-labelledby="help-title">
        <div className="row">
          <h2 id="help-title">How to record</h2>
          <button
            className="icon"
            aria-label="Close"
            onClick={() => help.current?.close()}
          >
            <X />
          </button>
        </div>
        <ol>
          <li>
            <strong>Pick your inputs.</strong> Turn on the microphone to
            narrate. Add your camera for a picture-in-picture view, or use
            Camera only.
          </li>
          <li>
            <strong>Start recording.</strong> For screen recordings, choose
            another tab, window or screen. Select “Share audio” in the browser
            if you want tab sound. Recording begins once you grant access.
          </li>
          <li>
            <strong>Stop and review.</strong> Use Stop recording here or Stop
            sharing in your browser. You can make another take without losing
            this one.
          </li>
          <li>
            <strong>Download to keep it.</strong> Videos stay in this tab, even
            when signed in. Closing or reloading the tab clears your takes.
          </li>
        </ol>
        <button className="secondary" onClick={() => help.current?.close()}>
          Got it
        </button>
      </dialog>
    </header>
  );
}

function InputToggle({
  name,
  enabled,
  onChange,
  detail,
}: {
  name: "Microphone" | "Camera";
  enabled: boolean;
  onChange: () => void;
  detail: string;
}) {
  const Icon =
    name === "Microphone"
      ? enabled
        ? Mic
        : MicOff
      : enabled
        ? Video
        : VideoOff;
  const id = useId();
  return (
    <div className="input-toggle">
      <span className="device">
        <Icon size={21} strokeWidth={1.9} />
      </span>
      <div className="device-copy">
        <button
          role="switch"
          aria-checked={enabled}
          aria-describedby={id}
          onClick={onChange}
        >
          {name}
        </button>
        <small id={id}>{detail}</small>
      </div>
      <span className="switch">
        <span />
      </span>
    </div>
  );
}

function useInputPreference(input: string) {
  const [enabled, setEnabled] = useState(false);
  const key = "rollo." + input;
  useEffect(() => {
    queueMicrotask(() => {
      try {
        setEnabled(sessionStorage.getItem(key) === "on");
      } catch {
        /* The recorder can run with storage disabled. */
      }
    });
  }, [key]);
  function update(next: boolean) {
    setEnabled(next);
    try {
      sessionStorage.setItem(key, next ? "on" : "off");
    } catch {
      /* Keep the preference in memory. */
    }
  }
  return [enabled, update] as const;
}

export default function Home() {
  const recorder = useRecorder();
  const { phase, error, take, capture, locked, busy } = recorder;
  const [support, setSupport] = useState<{
    screen: boolean;
    devices: boolean;
  }>();
  const [mode, setMode] = useState<"screen" | "camera">("screen");
  const [mic, setMic] = useInputPreference("mic");
  const [camera, setCamera] = useInputPreference("camera");

  const problem = useRef<HTMLDivElement>(null);
  const record = useRef<HTMLButtonElement>(null);
  const cameraOnly = mode === "camera" || !!(support && !support.screen);
  const unsupported = support && !support.screen && !support.devices;

  useEffect(() => {
    const supported = typeof MediaRecorder !== "undefined";
    const features = {
      screen: supported && !!navigator.mediaDevices?.getDisplayMedia,
      devices: supported && !!navigator.mediaDevices?.getUserMedia,
    };
    // Perform capability checks only after hydration, without requesting access.
    queueMicrotask(() => setSupport(features));
  }, []);
  useEffect(() => {
    if (error) problem.current?.focus();
  }, [error]);

  const settings = (
    <CameraSettings
      live={capture?.stream}
      cameraAspect={capture?.cameraAspect}
      value={recorder.layout}
      change={recorder.updateLayout}
    />
  );
  function start(without?: "camera" | "mic") {
    if (without === "camera") setCamera(false);
    if (without === "mic") setMic(false);
    void recorder.start({
      mic: !!support?.devices && mic && without !== "mic",
      camera: !!support?.devices && camera && without !== "camera",
      cameraOnly,
    });
  }
  function back() {
    recorder.cancel();
    recorder.review();
    requestAnimationFrame(() => record.current?.focus());
  }
  return (
    <div className="app">
      <Header locked={locked} />
      <main>
        <span className="sr-only" role="status">
          {
            {
              ready: unsupported ? "Recording unavailable" : "Ready to record",
              choosing: "Waiting for access",
              recording: "Recording started",
              finishing: "Preparing video",
              review: "Your recording is ready",
            }[phase]
          }
        </span>
        <div
          className={
            phase === "recording" || phase === "review"
              ? "studio wide"
              : "studio"
          }
        >
          {phase === "ready" && (
            <>
              <h1>
                {unsupported ? "Recording unavailable" : "Ready to record?"}
              </h1>
              <p className="subtitle">
                {unsupported
                  ? "Your browser doesn’t support video capture here."
                  : cameraOnly
                    ? "Record a video using just your camera."
                    : "Choose a tab, window or screen when you start."}
              </p>
              <section className="panel setup" aria-label="Recording setup">
                {unsupported ? (
                  <p>
                    Open this page in Chrome or Edge on a desktop over a secure
                    connection.
                  </p>
                ) : (
                  <>
                    {support && !support.screen && (
                      <p className="hint">
                        For screen recording, open Rollo on a desktop. You can
                        still use your camera here.
                      </p>
                    )}
                    {(!support || (support.screen && support.devices)) && (
                      <div
                        className="modes"
                        role="group"
                        aria-label="Recording mode"
                      >
                        <button
                          aria-pressed={!cameraOnly}
                          onClick={() => {
                            setMode("screen");
                            recorder.clearError();
                          }}
                        >
                          <Monitor size={19} />
                          Screen
                        </button>
                        <button
                          aria-pressed={cameraOnly}
                          onClick={() => {
                            setMode("camera");
                            recorder.clearError();
                          }}
                        >
                          <Video size={19} />
                          Camera only
                        </button>
                      </div>
                    )}
                    {support?.devices !== false && (
                      <div
                        className="inputs"
                        style={{ visibility: support ? "visible" : "hidden" }}
                      >
                        <InputToggle
                          name="Microphone"
                          enabled={mic}
                          onChange={() => {
                            setMic(!mic);
                            recorder.clearError();
                          }}
                          detail={
                            mic
                              ? "Your voice will be recorded"
                              : cameraOnly
                                ? "No audio · Turn on to record your voice"
                                : "Your voice won’t be recorded"
                          }
                        />
                        {!cameraOnly && (
                          <InputToggle
                            name="Camera"
                            enabled={camera}
                            onChange={() => {
                              setCamera(!camera);
                              recorder.clearError();
                            }}
                            detail={
                              camera
                                ? "You’ll appear over your screen"
                                : "Show yourself on screen"
                            }
                          />
                        )}
                        {cameraOnly ? <CameraCheck /> : camera && settings}
                      </div>
                    )}
                    {error && (
                      <div
                        role="alert"
                        className="problem"
                        tabIndex={-1}
                        ref={problem}
                      >
                        {error.message}
                        {(error.input === "mic" ||
                          (error.input === "camera" && !cameraOnly)) && (
                          <button
                            onClick={() =>
                              start(error.input === "mic" ? "mic" : "camera")
                            }
                          >
                            Try without{" "}
                            {error.input === "mic" ? "microphone" : "camera"}
                          </button>
                        )}
                      </div>
                    )}
                    <button
                      className="primary record"
                      disabled={!support}
                      onClick={() => start()}
                      ref={record}
                    >
                      <span className="record-dot" />
                      Record {cameraOnly ? "camera" : "screen"}
                    </button>
                    {!cameraOnly && (
                      <p className="hint">
                        For tab audio, select “Share audio” in the browser.
                      </p>
                    )}
                  </>
                )}
              </section>
              {!unsupported && (
                <div className="privacy">
                  <LockKeyhole size={15} /> Recordings stay in this tab until
                  you download them.
                </div>
              )}
            </>
          )}
          {(phase === "choosing" || phase === "finishing") && (
            <section className="panel waiting">
              <LoaderCircle className="spin" size={34} />
              <h1>
                {phase === "finishing"
                  ? "Preparing your video…"
                  : cameraOnly
                    ? "Allow camera access"
                    : "Choose what to share"}
              </h1>
              {phase === "choosing" && (
                <>
                  <p>Recording starts after you approve the browser prompts.</p>
                  <button autoFocus className="secondary" onClick={back}>
                    Cancel
                  </button>
                </>
              )}
            </section>
          )}
          {phase === "recording" && capture && (
            <section className="panel player">
              <Live
                session={capture}
                started={recorder.started}
                stop={recorder.stop}
              >
                {cameraOnly ? <CameraCheck /> : camera && settings}
              </Live>
              {!cameraOnly && (
                <p className="hint">
                  You can also stop from your browser’s sharing bar.
                </p>
              )}
            </section>
          )}
          {phase === "review" && take && (
            <section className="panel player">
              <Playback
                key={take.id}
                take={take}
                again={back}
                discard={() => recorder.discard(take)}
                downloaded={() => recorder.downloaded(take.id)}
              />
            </section>
          )}
          {recorder.warning && (
            <p className="problem" role="alert">
              {recorder.warning}
            </p>
          )}
          {!busy && recorder.takes.length > (take ? 1 : 0) && (
            <nav aria-label="Takes in this tab" className="takes">
              {recorder.takes.map((item) => (
                <button
                  key={item.id}
                  aria-current={take?.id === item.id}
                  onClick={() => recorder.review(item.id)}
                >
                  {item.downloaded && <Check size={14} />}Take {item.id}{" "}
                  <small>{formatTime(item.duration)}</small>
                </button>
              ))}
            </nav>
          )}
        </div>
      </main>
    </div>
  );
}
