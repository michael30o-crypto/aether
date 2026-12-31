"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => { console.error("[aether] page unavailable", error.digest ?? error.name); }, [error]);
  return (
    <main className="fallback">
      <div className="surface">
        <p className="eyebrow">Aether</p>
        <h1>We couldn&apos;t load this page.</h1>
        <p>Check your connection. If you were saving a change, check the record before submitting it again.</p>
        {error.digest && <p className="hint">Reference: {error.digest}</p>}
        <div className="actions">
          <button className="primary-button" onClick={() => retry()}>Try again</button>
          <Link className="secondary-button" href="/">Dashboard</Link>
        </div>
      </div>
    </main>
  );
}
