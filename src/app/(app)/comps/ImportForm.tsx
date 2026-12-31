"use client";

import { useActionState } from "react";
import { importComps } from "./actions";

const initial = { imported: 0, errors: [] as string[] };

export default function ImportForm() {
  const [state, formAction, pending] = useActionState(importComps, initial);

  return (
    <form
      action={formAction}
      className="mb-6 rounded-lg border border-line bg-panel p-4"
    >
      <label htmlFor="comp-lines">Make, model, year, price, asking or sold, date, source and optional reference</label>
      <textarea
        id="comp-lines"
        required
        name="lines"
        rows={5}
        placeholder={`One recorded price per line:\nMAKE, MODEL, YEAR, PRICE, sold|asking, YYYY-MM-DD, SOURCE, REFERENCE`}
        className="w-full rounded border border-line bg-bg2 px-3 py-2 font-mono text-xs text-ink placeholder:text-dim focus:border-acc focus:outline-none"
      />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <select
          aria-label="Default source"
          name="source"
          defaultValue="manual"
          className="rounded border border-line bg-panel2 px-3 py-2 text-sm text-ink focus:border-acc focus:outline-none"
        >
          <option value="controller">Default source: Controller</option>
          <option value="jetnet">Default source: JETNET</option>
          <option value="amstat">Default source: AMSTAT</option>
          <option value="vref">Default source: VREF</option>
          <option value="broker-report">Default source: broker report</option>
          <option value="manual">Default source: manual</option>
        </select>
        <button
          type="submit"
          disabled={pending}
          className="rounded border border-acc/40 bg-acc/10 px-4 py-2 text-sm text-acc2 hover:bg-acc/20 transition-colors disabled:opacity-50"
        >
          {pending ? "Importing…" : "⇪ Import comps"}
        </button>
        {state.imported > 0 && (
          <span className="font-mono text-xs text-good">
            {state.imported} comparable{state.imported === 1 ? "" : "s"} imported
          </span>
        )}
      </div>
      {state.errors.length > 0 && (
        <ul role="alert" className="mt-2 space-y-0.5 font-mono text-xs text-warn">
          {state.errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}
    </form>
  );
}
