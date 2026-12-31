"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleHelp, X } from "lucide-react";

const steps = [
  ["/", "Start with a match", "The dashboard pairs an active buyer mandate with an aircraft. Compare the estimated value or recorded ask with the budget before reaching out."],
  ["/registry", "Look up an aircraft", "Search by registration, serial, owner or model. Open a US registration to see its owner, history and valuation. Choose Watch to track observations."],
  ["/clients", "Record a buyer’s needs", "Start with a model or a mission. Enter two airport codes, passengers, age or range. Check recorded asks separately from estimates. A match does not mean the aircraft is for sale."],
  ["/prospect?tab=signals", "Read the evidence", "A gap in observations can mean missing coverage. Check the last observation and source before drawing conclusions."],
  ["/prospect", "Plan your calls", "Promised follow-ups come first. Log the outcome and choose a date for the next call. Marking someone not interested stops their current outreach."],
  ["/contacts", "Open a deal", "Choose a contact to review call history and open a deal. Add a phone or email address to reach them directly."],
  ["/pipeline", "Move the deal forward", "Each card has a stage and an estimated value. The pipeline total adds recorded amounts, not commissions."],
  ["/market", "Check a price", "Use your listings and comparable sales to review an asking price. A report link shares only the public aircraft report and your client note."],
  ["/sequences", "Plan outreach", "Choose a playbook and a contact. The daily brief shows each due step. You decide what to send."],
  ["/closing", "Review documents", "Check the registration and price in a spec sheet against your records. Use only sample documents in the signing pilot."],
] as const;

export default function Tour() {
  const dialog = useRef<HTMLDialogElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const [step, setStep] = useState(-1);
  const [voice, setVoice] = useState(false);
  const [auto, setAuto] = useState(false);
  const [replay, setReplay] = useState(0);
  const router = useRouter();
  const current = steps[step];

  useEffect(() => {
    if (current) router.push(current[0]);
  }, [current, router]);

  useEffect(() => {
    if (!current) return;
    const [, title, description] = current;
    const speech = voice && "speechSynthesis" in window ? window.speechSynthesis : null;
    if (speech) speech.speak(new SpeechSynthesisUtterance(`${title}. ${description}`));
    const timer = auto ? window.setTimeout(() => {
      if (step === steps.length - 1) dialog.current?.close();
      else setStep(step + 1);
    }, Math.max(10_000, description.length * 90)) : undefined;
    return () => {
      speech?.cancel();
      window.clearTimeout(timer);
    };
  }, [auto, current, replay, step, voice]);

  function next() {
    if (step === steps.length - 1) dialog.current?.close();
    else setStep(step + 1);
  }
  return (
    <>
      <button type="button" ref={launcher} className="icon-button" aria-label="Guided tour" title="Guided tour" onClick={() => {
        setStep(0);
        dialog.current?.showModal();
      }}><CircleHelp /></button>
      <dialog ref={dialog} className="tour sheet" aria-label="Guided tour"
        onClose={() => { setStep(-1); setAuto(false); setVoice(false); launcher.current?.focus(); }}
        onKeyDown={event => {
          if (event.key === "ArrowLeft" && step > 0) setStep(step - 1);
          if (event.key === "ArrowRight") next();
        }}>
        <div className="panel-heading">
          <span className="eyebrow">Guided tour · {step + 1} / {steps.length}</span>
          <button className="icon-button" onClick={() => dialog.current?.close()} aria-label="End tour"><X /></button>
        </div>
        {current && <div className="tour-copy" aria-live="polite"><h2>{current[1]}</h2><p>{current[2]}</p></div>}
        <div className="actions">
          <button className="secondary-button" aria-pressed={voice} onClick={() => setVoice(!voice)}>Voice {voice ? "on" : "off"}</button>
          {voice && <button className="secondary-button" onClick={() => setReplay(r => r + 1)}>Replay</button>}
          <button className="secondary-button" aria-pressed={auto} onClick={() => setAuto(!auto)}>Auto {auto ? "on" : "off"}</button>
          <button className="secondary-button" onClick={() => setStep(step - 1)} disabled={step <= 0}>Back</button>
          <button className="primary-button" onClick={next}>{step === steps.length - 1 ? "Finish" : "Next"}</button>
        </div>
      </dialog>
    </>
  );
}
