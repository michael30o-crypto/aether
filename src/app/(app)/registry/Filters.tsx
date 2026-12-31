"use client";

import { SlidersHorizontal, X } from "lucide-react";
import { useRef } from "react";

export default function Filters({ count, children }: { count: number; children: React.ReactNode }) {
  const modal = useRef<HTMLDialogElement>(null);
  return <>
    <button className="secondary-button" aria-haspopup="dialog" type="button" onClick={() => modal.current?.showModal()}>
      <SlidersHorizontal />Filters{count > 0 ? ` (${count})` : ""}
    </button>
    <dialog ref={modal} aria-label="Aircraft filters" className="sheet">
      <div className="panel-heading"><h2>Aircraft filters</h2>
        <button className="icon-button" type="button" aria-label="Close filters" onClick={() => modal.current?.close()}><X /></button>
      </div>
      <div className="editor">{children}</div>
    </dialog>
  </>;
}
