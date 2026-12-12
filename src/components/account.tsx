"use client";

import { useEffect, useState } from "react";
import { LogOut, UserRound, X } from "lucide-react";
import type { Session } from "next-auth";

type Identity = { name?: string; csrfToken: string };

async function readIdentity(signal: AbortSignal): Promise<Identity | null> {
  const options = { cache: "no-store", signal } as const;
  const response = await fetch("/api/auth/session", options);
  if (!response.ok) return null;
  const session: Partial<Session> & { disabled?: boolean } =
    await response.json();
  if (session.disabled) return null;

  // Fetch sequentially so session and form use the same CSRF cookie.
  const csrf = await fetch("/api/auth/csrf", options);
  if (!csrf.ok) return null;
  const { csrfToken } = await csrf.json();
  if (!csrfToken) return null;
  const user = session.user;
  return { csrfToken, name: user && (user.name || user.email || "Signed in") };
}

export function Account({ locked }: { locked: boolean }) {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [showError, setShowError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const next = await readIdentity(controller.signal);
        if (!controller.signal.aborted) {
          setIdentity(next);
          setShowError(
            new URLSearchParams(window.location.search).has("error"),
          );
        }
      } catch {
        if (!controller.signal.aborted) setIdentity(null);
      }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
    };
  }, []);

  if (!identity) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-slate-500">
        <UserRound size={16} aria-hidden /> Guest
      </span>
    );
  }

  const { name, csrfToken } = identity;
  const label = name ? "Sign out" : "Sign in with Google";
  return (
    <div className="relative">
      <form
        method="post"
        action={name ? "/api/auth/signout" : "/api/auth/signin/google"}
      >
        <input name="csrfToken" value={csrfToken} type="hidden" />
        <input name="callbackUrl" value="/" type="hidden" />
        <button
          type="submit"
          disabled={locked}
          title={locked ? "Finish and download your recordings first" : label}
          aria-label={name ? `Sign out of ${name}` : label}
          className="inline-flex h-[38px] items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {name ? (
            <>
              <span className="max-w-24 truncate sm:max-w-40">{name}</span>
              <span className="hidden sm:inline">Sign out</span>
              <LogOut size={15} aria-hidden />
            </>
          ) : (
            <>
              <UserRound size={16} aria-hidden />
              <span>
                Sign in<span className="hidden sm:inline"> with Google</span>
              </span>
            </>
          )}
        </button>
      </form>
      {showError && (
        <div
          role="status"
          className="absolute top-full right-0 z-10 mt-2 flex w-60 items-start gap-2 rounded-xl border bg-white p-3 text-sm text-slate-800 shadow-sm"
        >
          Sign-in didn’t finish. Try again or continue as a guest.
          <button
            aria-label="Dismiss sign-in message"
            onClick={() => {
              setShowError(false);
              window.history.replaceState(window.history.state, "", "/");
            }}
          >
            <X size={18} aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
