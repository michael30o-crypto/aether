"use client";

import { CheckCircle2, Volume2, VolumeX } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";

const SOUND_KEY = "aether:audio";
const Feedback = createContext<{ done: (message: string) => void; chime: () => void } | null>(null);

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<{ message: string; soundError: boolean }>();
  const timer = useRef<number | undefined>(undefined);
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function notify(message: string, soundError = false) {
    window.clearTimeout(timer.current);
    setNotice({ message, soundError });
    timer.current = window.setTimeout(() => setNotice(undefined), 3200);
  }

  function chime(preview = true) {
    const player = audio.current;
    if (!player || !soundEnabled()) return;
    player.currentTime = 0;
    void player.play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.warn("Confirmation sound unavailable.", error instanceof Error ? error.name : "Playback failed");
      if (preview) notify("Sound could not play. Check your browser’s audio settings.", true);
    });
  }

  function done(message: string) {
    notify(message);
    chime(false);
  }

  return (
    <Feedback.Provider value={{ done, chime }}>
      {children}
      <audio ref={audio} src="/confirmation.wav" preload="none" />
      <div role="status" aria-live="polite" className="toast-host">
        {notice && <div className="toast">
          {notice.soundError ? <VolumeX size={18} /> : <CheckCircle2 size={18} />}{notice.message}
        </div>}
      </div>
    </Feedback.Provider>
  );
}

function soundEnabled() {
  try {
    return localStorage.getItem(SOUND_KEY) === "on";
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    console.warn("Audio preferences unavailable.");
    return false;
  }
}

export function SoundSwitch() {
  const feedback = useContext(Feedback);
  const [on, setOn] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    const sync = () => setOn(soundEnabled());
    const frame = requestAnimationFrame(sync);
    window.addEventListener("storage", sync);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("storage", sync);
    };
  }, []);
  function toggle() {
    try {
      localStorage.setItem(SOUND_KEY, on ? "off" : "on");
      setOn(!on);
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
      return setUnavailable(true);
    }
    if (!on) feedback?.chime();
  }
  if (unavailable) return <span role="status" className="hint">Audio unavailable</span>;
  return (
    <button type="button" className="icon-button" title={`Confirmation sounds: ${on ? "on" : "off"}`} aria-pressed={on} onClick={toggle} aria-label="Confirmation sounds">
      {on ? <Volume2 /> : <VolumeX />}
    </button>
  );
}

type Result = { error: string } | { ok: string; href?: string };

export function ActionForm({ action, children, className, confirm, reset = false }: {
  action: (data: FormData) => Promise<Result>;
  children: ReactNode;
  className?: string;
  confirm?: string;
  reset?: boolean;
}) {
  const feedback = useContext(Feedback);
  if (!feedback) throw new Error("ActionForm requires a FeedbackProvider.");
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  return (
    <form
      method="post"
      className={className}
      aria-busy={pending}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || (confirm && !window.confirm(confirm))) return;
        const form = event.currentTarget;
        const data = new FormData(form);
        setError("");
        start(async () => {
          const result = await action(data);
          if ("error" in result) {
            setError(result.error);
          } else {
            if (reset) {
              form.reset();
              const panel = form.closest("details");
              if (panel?.open) {
                panel.open = false;
                panel.querySelector("summary")?.focus();
              }
            }
            feedback.done(result.ok);
            if (result.href) router.push(result.href);
          }
        });
      }}
    >
      <fieldset disabled={pending} className="contents">{children}</fieldset>
      {error && <div className="form-error" role="alert">{error}</div>}
    </form>
  );
}
