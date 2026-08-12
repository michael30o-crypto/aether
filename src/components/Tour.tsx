"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Step = { route: string; selector?: string; title: string; text: string };

const STEPS: Step[] = [
  {
    route: "/",
    title: "Welcome aboard",
    text: "Welcome to ALTIMETER — your aviation deal intelligence system. I'm going to walk you through every room of this machine and explain exactly what it does and why it makes you money. Sit back, I'll drive. You can pause me, skip around, or exit any time with the controls below.",
  },
  {
    route: "/",
    selector: '[data-tour="nav"]',
    title: "Mission control",
    text: "This sidebar is mission control. Nine rooms: Dashboard, Registry, Signals, Intelligence, Prospecting, Sequences, Clients, Contacts, and Pipeline. Public records flow in at the top, and closed deals come out the bottom. Let's take them one at a time.",
  },
  {
    route: "/",
    selector: '[data-tour="kpis"]',
    title: "Eight live gauges",
    text: "Eight live tiles, pulled straight from the database — nothing here is cached or fake. Pipeline value, calls due, sell-side signals, buy-side clients, your call count for the week, the fleet radar, the size of the FAA registry on file, and the health of the last data sync. Every tile is a button — click it and you land in the room it measures.",
  },
  {
    route: "/",
    selector: '[data-tour="stages"]',
    title: "Pipeline by stage",
    text: "Pipeline by stage. Every deal moves through five gates: Lead, Qualified, Offer, Diligence, and Closing. These bars show where your money is concentrated, so you instantly see if the top of the funnel is starving or a deal is stuck in diligence.",
  },
  {
    route: "/",
    selector: '[data-tour="next-actions"]',
    title: "Next actions",
    text: "Next actions — the top of your call queue, right on the dashboard. This is the Monday morning answer. You open the app and it literally tells you who to call first and why. No thinking required before coffee.",
  },
  {
    route: "/",
    selector: '[data-tour="feed"]',
    title: "Data feed health",
    text: "Data feed health. The system pulls live aircraft positions every thirty minutes on its own, and this table shows the last five runs — what ran, whether it succeeded, and how many rows it touched. If a feed ever fails, it shows up red, right here.",
  },
  {
    route: "/registry?make=GULFSTREAM",
    selector: "main form",
    title: "The Registry",
    text: "The Registry — all three hundred fifteen thousand civil aircraft registered with the F A A, plus over half a million aircraft worldwide from the global Mode S database. Search by owner name, manufacturer, model, US state, or country. Type Gulfstream and you get every Gulfstream owner in America — and every Gulfstream registered in Germany, Dubai, or Hong Kong.",
  },
  {
    route: "/registry?make=GULFSTREAM",
    selector: "main table",
    title: "Every row is a lead",
    text: "Every row is a lead. The tail number is a link to a full dossier. Plus Contact adds the owner to your contact list, already verified against the federal registry. Watch puts the aircraft on live radar, so the system tracks every flight it makes from now on.",
  },
  {
    route: "/registry/N107AB",
    selector: '[data-tour="dossier-head"]',
    title: "The aircraft dossier",
    text: "This is the aircraft dossier — one page with everything the system knows about a single aircraft. The chip up top gives the verdict at a glance: active, slowing, or gone quiet. Quiet is the magic word — a jet that stopped flying is a jet whose owner might sell.",
  },
  {
    route: "/registry/N107AB",
    selector: '[data-tour="owner"]',
    title: "Current owner",
    text: "Current owner: who they are, where they are, and — the key number — how long they've held the aircraft. This owner has held it for over twenty years. Long holds mean attachment, or they mean it's finally time. Either way, you walk into the call knowing.",
  },
  {
    route: "/registry/N107AB",
    selector: '[data-tour="flightpic"]',
    title: "Flight picture",
    text: "The flight picture: recent flights with dates and airports, days since it last flew, and the trend. This comes from live A D S B transponder data — the same signals air traffic control sees.",
  },
  {
    route: "/registry/N107AB",
    selector: '[data-tour="history"]',
    title: "Registry history",
    text: "Registry history. I loaded three hundred eighty three thousand F A A deregistration records. If this airframe was ever cancelled and re-registered — new tail number, new owner — the full chain shows here with dates, matched on serial number, so it's verifiable public record.",
  },
  {
    route: "/registry/N107AB",
    selector: '[data-tour="fleet"]',
    title: "The owner's fleet",
    text: "And here's the money section: the owner's fleet — every other aircraft registered to the same name. This owner holds a dozen airplanes. That's not a contact, that's a relationship worth a dozen future deals. One phone call, twelve tails.",
  },
  {
    route: "/signals",
    selector: "main table",
    title: "Signals — the watchlist",
    text: "Signals — your watchlist. Every aircraft you hit Watch on gets tracked continuously, and the system computes days-quiet for each one. Green is flying, yellow is slowing, red has gone quiet. The red rows are your best sell-side calls.",
  },
  {
    route: "/intel",
    selector: "main table",
    title: "Market intelligence",
    text: "Intelligence — the whole-market view. Not just your watchlist: the system sweeps the entire sky and joins everything that's flying against the full F A A registry and the worldwide registry. Flip the scope to Worldwide and you see business jets over Europe, Asia, and the Gulf — who operates them, and which ones have gone dark.",
  },
  {
    route: "/prospect",
    selector: "main table",
    title: "The call queue",
    text: "Prospecting — the call queue, and the heart of the system. It ranks everyone you could call by evidence: follow-ups you promised come first, then due sequence steps, then owners gone quiet, then slowing, then fresh first touches. You never decide who to call — start at row one and dial.",
  },
  {
    route: "/prospect",
    selector: "main table",
    title: "Log every call",
    text: "Every row has a log form: pick an outcome — connected, voicemail, no answer, not interested — add a note, and optionally schedule a follow-up. Logging feeds everything else: follow-ups re-enter the queue on the right day, and sequence call steps complete themselves automatically.",
  },
  {
    route: "/sequences",
    selector: "main .grid",
    title: "Sequences — outreach on rails",
    text: "Sequences — outreach on rails. Three ready playbooks: Quiet Owner Outreach for the strongest sell-side signal, New Contact Welcome for fresh names, and Deal Revival for cold deals. Every step has a pre-written call script or email draft with the contact's name and aircraft already filled in.",
  },
  {
    route: "/sequences",
    selector: "main table",
    title: "Enrollments",
    text: "Enroll a contact and the machine handles the timing. This table shows who's in which playbook, what step they're on, and when the next touch is due. Due steps appear at the top of your prospecting queue on the right day — you never track cadence in your head again.",
  },
  {
    route: "/clients",
    selector: "main form",
    title: "Clients — the buy side",
    text: "Clients — the buy side. Tell it what your buyer wants: make, model, budget, preferred state. That becomes a want-list, and it hunts continuously.",
  },
  {
    route: "/clients",
    selector: "main table",
    title: "Automatic matchmaking",
    text: "The instant a client exists, the system scans all three hundred fifteen thousand registrations and ranks the best-fit aircraft — quiet owners first, because the owner who stopped flying is the one most likely to sell. You represent the buyer, and the seller lead comes with it. That's both sides of the commission.",
  },
  {
    route: "/contacts",
    selector: "main table",
    title: "Verified contacts",
    text: "Contacts — but with a twist. Every one carries a verification badge tied to the actual F A A registry record it came from. You never call a stale list. You call the registered owner of a specific tail number.",
  },
  {
    route: "/pipeline",
    selector: "main .grid",
    title: "The deal board",
    text: "Pipeline — the deal board. Promote any contact into a deal and move it through Lead, Qualified, Offer, Diligence, and Closing, with the dollar value tracked at every stage. This board is what feeds the pipeline value tile on the dashboard.",
  },
  {
    route: "/",
    title: "That's the whole machine",
    text: "That's the full machine. Public records flow in, flight signals grade every owner, the queue tells you who to call, sequences keep the touches on schedule, clients match buyers to quiet sellers, and the pipeline counts the money. Your Monday morning: open the dashboard, read next actions, hit the phones. Tour's over — go sell some airplanes.",
  },
];

type Box = { top: number; left: number; width: number; height: number };

export default function Tour() {
  const [active, setActive] = useState(false);
  const [idx, setIdx] = useState(0);
  const [nonce, setNonce] = useState(0); // bump to replay current step
  const [muted, setMuted] = useState(false);
  const [autoplay, setAutoplay] = useState(true);
  const [box, setBox] = useState<Box | null>(null);
  const router = useRouter();

  const gen = useRef(0);
  const timers = useRef<number[]>([]);
  const lastRoute = useRef<string | null>(null);
  const idxRef = useRef(idx);
  const mutedRef = useRef(muted);
  const autoRef = useRef(autoplay);
  idxRef.current = idx;
  mutedRef.current = muted;
  autoRef.current = autoplay;

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  const stopSpeech = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  };

  const exit = useCallback(() => {
    gen.current++;
    clearTimers();
    stopSpeech();
    setActive(false);
    setBox(null);
    lastRoute.current = null;
  }, []);

  const go = useCallback(
    (next: number) => {
      if (next < 0) return;
      if (next >= STEPS.length) {
        exit();
        return;
      }
      setIdx(next);
      setNonce((n) => n + 1);
    },
    [exit],
  );

  const start = () => {
    // warm the voice list (loads async in Chromium)
    if ("speechSynthesis" in window) window.speechSynthesis.getVoices();
    lastRoute.current = null;
    setIdx(0);
    setNonce((n) => n + 1);
    setActive(true);
  };

  // keyboard shortcuts
  useEffect(() => {
    if (!active) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(idxRef.current + 1);
      else if (e.key === "ArrowLeft") go(idxRef.current - 1);
      else if (e.key === "Escape") exit();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [active, go, exit]);

  // run a step: navigate, spotlight, narrate
  useEffect(() => {
    if (!active) return;
    const step = STEPS[idx];
    const myGen = ++gen.current;
    clearTimers();
    stopSpeech();
    setBox(null);

    if (lastRoute.current !== step.route) {
      lastRoute.current = step.route;
      router.push(step.route);
    }

    // find the element (retry while the page loads), then spotlight it
    let tries = 0;
    const find = () => {
      if (gen.current !== myGen) return;
      const el = step.selector ? document.querySelector(step.selector) : null;
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        timers.current.push(
          window.setTimeout(() => {
            if (gen.current !== myGen) return;
            const r = el.getBoundingClientRect();
            setBox({
              top: r.top - 8,
              left: r.left - 8,
              width: r.width + 16,
              height: r.height + 16,
            });
          }, 550),
        );
      } else if (step.selector && ++tries < 25) {
        timers.current.push(window.setTimeout(find, 300));
      }
    };
    timers.current.push(window.setTimeout(find, 350));

    // narration
    const advance = () => {
      if (gen.current === myGen && autoRef.current) go(idxRef.current + 1);
    };
    const canSpeak =
      typeof window !== "undefined" && "speechSynthesis" in window;
    if (!mutedRef.current && canSpeak) {
      const sentences =
        step.text.match(/[^.!?]+[.!?]+["')]?|[^.!?]+$/g) ?? [step.text];
      const speakAt = (i: number) => {
        if (gen.current !== myGen) return;
        if (i >= sentences.length) {
          timers.current.push(window.setTimeout(advance, 900));
          return;
        }
        const u = new SpeechSynthesisUtterance(sentences[i].trim());
        const voices = window.speechSynthesis.getVoices();
        const voice =
          voices.find(
            (v) =>
              /en[-_]US/i.test(v.lang) && /natural|neural|online/i.test(v.name),
          ) ??
          voices.find((v) => v.name === "Google US English") ??
          voices.find((v) => /en[-_]US/i.test(v.lang));
        if (voice) u.voice = voice;
        u.rate = 1.04;
        u.onend = () => speakAt(i + 1);
        u.onerror = () => speakAt(i + 1);
        window.speechSynthesis.speak(u);
      };
      timers.current.push(window.setTimeout(() => speakAt(0), 500));
    } else {
      // muted: allow reading time, then advance
      timers.current.push(
        window.setTimeout(advance, Math.max(5000, step.text.length * 55)),
      );
    }
  }, [active, idx, nonce, router, go]);

  if (!active) {
    return (
      <button
        onClick={start}
        className="fixed bottom-6 right-6 z-50 rounded-lg border border-acc/40 bg-panel px-4 py-2.5 text-sm text-acc2 shadow-lg hover:bg-acc/10 transition-colors font-mono print:hidden"
        title="Voice-narrated walkthrough of the whole system"
      >
        🎧 Guided tour
      </button>
    );
  }

  const step = STEPS[idx];
  const pct = ((idx + 1) / STEPS.length) * 100;

  return (
    <>
      {/* spotlight / dim layer */}
      {box ? (
        <div
          className="pointer-events-none fixed z-[90] rounded-xl border border-acc/70 transition-all duration-500"
          style={{
            top: box.top,
            left: box.left,
            width: box.width,
            height: box.height,
            boxShadow: "0 0 0 9999px rgba(4, 8, 16, 0.78)",
          }}
        />
      ) : (
        <div className="pointer-events-none fixed inset-0 z-[90] bg-[rgba(4,8,16,0.55)] transition-opacity duration-500" />
      )}

      {/* caption + controls */}
      <div className="fixed bottom-5 left-1/2 z-[100] w-[min(680px,94vw)] -translate-x-1/2 rounded-xl border border-line bg-panel shadow-2xl">
        <div className="h-1 overflow-hidden rounded-t-xl bg-panel2">
          <div
            className="h-full bg-acc transition-all duration-500"
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="px-5 pt-3 pb-2">
          <div className="flex items-baseline gap-3">
            <span className="font-mono text-[10px] uppercase tracking-widest text-acc">
              Guided tour · {idx + 1} / {STEPS.length}
            </span>
            <span className="text-sm font-semibold text-ink">{step.title}</span>
          </div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-mut">
            {step.text}
          </p>
        </div>
        <div className="flex items-center gap-2 border-t border-line px-4 py-2.5">
          <button
            onClick={() => go(idx - 1)}
            disabled={idx === 0}
            className="rounded border border-line px-3 py-1 text-xs text-mut hover:bg-panel2 disabled:opacity-40 transition-colors"
          >
            ⏮ Back
          </button>
          <button
            onClick={() => go(idx + 1)}
            className="rounded border border-acc/40 bg-acc/10 px-3 py-1 text-xs text-acc2 hover:bg-acc/20 transition-colors"
          >
            {idx === STEPS.length - 1 ? "Finish ✓" : "Next ⏭"}
          </button>
          <button
            onClick={() => setNonce((n) => n + 1)}
            className="rounded border border-line px-3 py-1 text-xs text-mut hover:bg-panel2 transition-colors"
            title="Repeat this step"
          >
            🔊 Replay
          </button>
          <button
            onClick={() => {
              const next = !muted;
              setMuted(next);
              if (next) stopSpeech();
              else setNonce((n) => n + 1);
            }}
            className="rounded border border-line px-3 py-1 text-xs text-mut hover:bg-panel2 transition-colors"
          >
            {muted ? "🔇 Voice off" : "🔊 Voice on"}
          </button>
          <button
            onClick={() => setAutoplay((a) => !a)}
            className="rounded border border-line px-3 py-1 text-xs text-mut hover:bg-panel2 transition-colors"
            title="Advance to the next step automatically when narration ends"
          >
            {autoplay ? "▶ Auto: on" : "⏸ Auto: off"}
          </button>
          <span className="ml-auto hidden text-[10px] text-dim sm:block">
            ← → keys · Esc to exit
          </span>
          <button
            onClick={exit}
            className="rounded border border-bad/40 px-3 py-1 text-xs text-bad hover:bg-bad/10 transition-colors"
          >
            ✕ End
          </button>
        </div>
      </div>
    </>
  );
}
