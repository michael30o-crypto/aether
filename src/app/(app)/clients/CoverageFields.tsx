"use client";

import { useState, type ReactNode } from "react";

export default function CoverageFields({
  scope,
  us,
  international,
}: {
  scope: string;
  us: ReactNode;
  international: ReactNode;
}) {
  const [selected, setSelected] = useState(scope);
  return (
    <>
      <label>
        Coverage
        <select name="scope" value={selected} onChange={(event) => setSelected(event.target.value)}>
          <option value="us">US registrations</option>
          <option value="world">International (non-US)</option>
        </select>
      </label>
      {selected === "us" ? us : international}
    </>
  );
}
