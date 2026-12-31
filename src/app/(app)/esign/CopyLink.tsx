"use client";

import { useState } from "react";

/** Copy the public signing URL — the broker pastes it into email/SMS. */
export default function CopyLink({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState("");
  if (manual) return <label>Copy this link<input readOnly value={manual} onFocus={event => event.target.select()} /></label>;
  return (
    <button
      type="button"
      onClick={async () => {
        const url = `${window.location.origin}${path}`;
        if (!navigator.clipboard) return setManual(url);
        try {
          await navigator.clipboard.writeText(url);
        } catch (error) {
          if (!(error instanceof DOMException)) throw error;
          return setManual(url);
        }
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className={`rounded border px-2 py-1 text-[11px] transition-colors ${
        copied
          ? "border-good/40 text-good"
          : "border-acc/40 text-acc2 hover:bg-acc/10"
      }`}
    >
      <span aria-live="polite">{copied ? "Copied" : "Copy link"}</span>
    </button>
  );
}
