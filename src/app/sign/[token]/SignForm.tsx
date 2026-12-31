"use client";

import { useActionState, useRef, useState } from "react";
import { submitSignature, type SignState } from "./actions";

const INITIAL: SignState = { ok: false, error: null };

/** Canvas signature pad + legal-name form. No printer involved. */
export default function SignForm({ token }: { token: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const moved = useRef(false);
  const typed = useRef(false);
  const [hasInk, setHasInk] = useState(false);
  const [sigData, setSigData] = useState("");
  const [state, formAction, pending] = useActionState(submitSignature, INITIAL);

  function ctx() {
    const c = canvasRef.current;
    if (!c) return null;
    const g = c.getContext("2d");
    if (g) {
      g.lineWidth = 2.5;
      g.lineCap = "round";
      g.lineJoin = "round";
      g.strokeStyle = "#101828";
    }
    return g;
  }

  function pos(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * e.currentTarget.width) / r.width,
      y: ((e.clientY - r.top) * e.currentTarget.height) / r.height,
    };
  }

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!e.isPrimary || pending) return;
    if (typed.current) clear();
    e.currentTarget.setPointerCapture(e.pointerId);
    const g = ctx();
    if (!g) return;
    drawing.current = true;
    moved.current = false;
    const { x, y } = pos(e);
    g.beginPath();
    g.moveTo(x, y);
  }

  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !e.isPrimary) return;
    const g = ctx();
    if (!g) return;
    const { x, y } = pos(e);
    g.lineTo(x, y);
    g.stroke();
    moved.current = true;
  }

  function up() {
    if (!drawing.current) return;
    drawing.current = false;
    const c = canvasRef.current;
    if (c && moved.current) {
      setSigData(c.toDataURL("image/png"));
      setHasInk(true);
    }
  }

  function clear() {
    typed.current = false;
    const c = canvasRef.current;
    const g = c?.getContext("2d");
    if (c && g) g.clearRect(0, 0, c.width, c.height);
    setHasInk(false);
    setSigData("");
  }

  return (
    <form action={formAction}>
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="signatureData" value={sigData} />

      <div>
        <h2>Your signature</h2>
        <canvas
          ref={canvasRef}
          width={720}
          height={290}
          aria-label="Draw your signature"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          className="mt-3 w-full cursor-crosshair touch-none rounded border border-line bg-white"
        />
        <div className="mt-2 flex items-center justify-between">
          <span className="text-xs text-dim">Draw here, or use your typed name below.</span>
          <button
            type="button"
            onClick={clear}
            className="rounded border border-line px-2 py-1 text-[11px] text-mut hover:bg-panel2 hover:text-ink transition-colors"
          >
            Clear
          </button>
        </div>

        <label className="mt-4">
          Full legal name
          <input
            name="signedName"
            onChange={() => {
              if (typed.current) clear();
            }}
            required
            maxLength={160}
            autoComplete="name"
            placeholder="As shown on your invitation"
            className="mt-1 w-full rounded border border-line bg-bg2 px-3 py-2 text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
          />
        </label>
        <button
          type="button"
          className="text-link mt-2"
          disabled={pending}
          onClick={(event) => {
            const input = event.currentTarget.form?.elements.namedItem("signedName");
            if (!(input instanceof HTMLInputElement) || !input.reportValidity() || !input.value.trim())
              return;
            const canvas = canvasRef.current;
            const context = ctx();
            if (!context || !canvas) return;
            clear();
            context.fillStyle = "#101828";
            context.font = "italic 52px Georgia, serif";
            context.fillText(input.value.trim(), 32, 160, canvas.width - 64);
            typed.current = true;
            setSigData(canvas.toDataURL("image/png"));
            setHasInk(true);
          }}
        >
          Use typed name as signature
        </button>

        <label className="mt-4 flex items-start gap-2 text-xs text-mut">
          <input type="checkbox" name="agree" required className="mt-0.5" />
          <span>I have reviewed this test document and agree to record my electronic signature.</span>
        </label>

        {state.error && (
          <div className="form-error mt-4" role="alert">
            {state.error}
          </div>
        )}

        <button type="submit" disabled={pending || !hasInk} className="primary-button mt-5 w-full">
          {pending ? "Saving…" : "Sign test document"}
        </button>
      </div>
    </form>
  );
}
