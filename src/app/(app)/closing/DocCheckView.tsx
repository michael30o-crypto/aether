"use client";

import { useActionState } from "react";
import { analyzeDocument, type AnalyzeState } from "../doccheck/actions";
import type { Verdict } from "@/lib/doccheck";

const VERDICT_STYLE: Record<Verdict, { chip: string; label: string }> = {
  match: { chip: "bg-good/10 text-good", label: "✓ MATCH" },
  mismatch: { chip: "bg-bad/10 text-bad", label: "✕ MISMATCH" },
  flag: { chip: "bg-bad/10 text-bad", label: "⚑ FLAG" },
  info: { chip: "bg-panel2 text-mut", label: "○ CONTEXT" },
  unverifiable: { chip: "bg-warn/10 text-warn", label: "? UNVERIFIED" },
};

const initial: AnalyzeState = { report: null, fileName: null };

export default function DocCheckPage() {
  const [state, formAction, pending] = useActionState(analyzeDocument, initial);
  const r = state.report;

  const counts = r?.ok
    ? r.findings.reduce(
        (acc, f) => ((acc[f.verdict] = (acc[f.verdict] ?? 0) + 1), acc),
        {} as Record<Verdict, number>,
      )
    : null;

  return (
    <div>

      {/* Print-only report header */}
      {r?.ok && (
        <div className="mb-4 hidden print:block">
          <div className="font-mono font-bold tracking-widest">
            ▲ AETHER
          </div>
          <div className="mt-1 text-sm">
            Document verification report
            {state.fileName ? ` — ${state.fileName}` : ""} ·{" "}
            {new Date().toISOString().slice(0, 10)}
          </div>
        </div>
      )}

      <form
        action={formAction}
        className="mb-6 rounded-lg border border-line bg-panel px-4 py-4 print:hidden"
      >
        <div className="doc-entry flex flex-wrap items-end gap-4">
          <label className="min-w-0 max-w-full">
            Spec sheet or listing (PDF or text, 15 MB max)
            <input
              type="file"
              name="file"
              accept=".pdf,.txt,.md,.csv"
              className="file:mr-3 file:text-acc file:cursor-pointer"
            />
          </label>
          <span className="pb-2 text-xs text-dim">or</span>
          <label className="min-w-0 basis-64 grow">
            Paste the document text
            <textarea
              name="pasted"
              maxLength={250000}
              rows={2}
              placeholder="Paste an email, ad, or spec sheet here…"
              className="mt-1 w-full rounded border border-line bg-bg2 px-3 py-2 text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={pending}
            className="primary-button"
          >
            {pending ? "Checking…" : "Check document"}
          </button>
        </div>
        <div className="mt-3 text-[11px] text-dim">
          Compare a US registration with imported records and your active sale listing.
          Pasted text takes priority over a file. No document is saved by this check.
        </div>
      </form>

      {r && !r.ok && (
        <div role="alert" className="rounded-lg border border-warn/30 bg-warn/5 px-4 py-4 text-sm text-warn">
          {r.error}
        </div>
      )}

      {r?.ok && (
        <div className="rounded-lg border border-line bg-panel">
          <div className="flex flex-wrap items-baseline gap-3 border-b border-line px-4 py-3">
            <span className="font-mono font-semibold text-ink">
              N{r.subject}
            </span>
            {r.aircraftTitle && (
              <span className="text-sm text-mut">{r.aircraftTitle}</span>
            )}
            <span className="ml-auto flex flex-wrap items-center gap-2 font-mono text-[11px]">
              {(Object.keys(VERDICT_STYLE) as Verdict[]).map((v) =>
                counts?.[v] ? (
                  <span
                    key={v}
                    className={`rounded px-2 py-0.5 ${VERDICT_STYLE[v].chip}`}
                  >
                    {counts[v]} {VERDICT_STYLE[v].label.slice(2)}
                  </span>
                ) : null,
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="rounded border border-acc/40 px-2 py-0.5 text-acc2 hover:bg-acc/10 transition-colors print:hidden"
              >
                ⎙ Print / save PDF
              </button>
            </span>
          </div>

          <div className="divide-y divide-line/50">
            {r.findings.map((f, i) => (
              <div key={i} className="flex flex-col sm:flex-row gap-3 px-4 py-3">
                <span
                  className={`mt-0.5 h-fit shrink-0 rounded px-2 py-0.5 font-mono text-[11px] ${VERDICT_STYLE[f.verdict].chip}`}
                >
                  {VERDICT_STYLE[f.verdict].label}
                </span>
                <div className="min-w-0">
                  <div className="text-sm text-ink">
                    {f.label}
                    {(f.doc || f.registry) && (
                      <span className="ml-2 font-mono text-xs text-mut">
                        {f.doc && <>document: {f.doc}</>}
                        {f.doc && f.registry && " · "}
                        {f.registry && <>record: {f.registry}</>}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-mut">{f.detail}</div>
                </div>
              </div>
            ))}
          </div>

          {r.otherTails.length > 0 && (
            <div className="border-t border-line px-4 py-2 text-[11px] text-dim">
              Other tail numbers mentioned in the document:{" "}
              {r.otherTails.join(", ")} — run them separately if relevant.
            </div>
          )}
          <div className="border-t border-line px-4 py-2 text-[11px] text-dim">
            Check hours and maintenance against the original logbooks. This report does not establish clear title or airworthiness.
          </div>
        </div>
      )}
    </div>
  );
}
