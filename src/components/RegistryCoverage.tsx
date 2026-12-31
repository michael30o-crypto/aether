import Link from "next/link";
import { dataMode } from "@/lib/data-mode";
import { coverageGroups, type LoadedRegisters } from "@/lib/international";
import { observationDate } from "@/lib/signals";

export function CountryField({ name, value, registers }: {
  name: "country" | "countryPref"; value: string; registers: LoadedRegisters;
}) {
  if (dataMode() !== "registry") return (
    <label>Non-US country<input name={name} defaultValue={value} maxLength={100} placeholder="Switzerland" /></label>
  );
  const regions = coverageGroups(registers).filter((g) => g.members.length > 1);
  const choices = [...regions, ...registers.map((r) => ({ value: r.country, label: r.country }))];
  const selected = choices.find((c) => c.value.toLowerCase() === value.toLowerCase());
  return (
    <label>Country or region
      <select name={name} defaultValue={selected?.value ?? value}>
        <option value="">{name === "country" ? "Any country" : "All international registers"}</option>
        {value && !selected && <option value={value}>{value}</option>}
        {choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
      </select>
    </label>
  );
}

export function RegisterSource({ source, registers }: { source: string; registers: LoadedRegisters }) {
  if (dataMode() === "sample") return "Sample data";
  const register = registers.find((r) => r.source === source);
  if (!register) return source === "OpenSky" ? "OpenSky · ICAO block" : source;
  return (
    <span className="registry-ref">
      <a href={register.url} target="_blank" rel="noreferrer" title={register.publisher}>{source}</a>
      {register.date && <time>{register.date}</time>}
    </span>
  );
}

export function RegisterCredits({ registers, expanded }: { registers: LoadedRegisters; expanded: boolean }) {
  if (!registers.length) return null;
  const total = registers.reduce((sum, r) => sum + r.count, 0);
  return (
    <details className="surface feeds mb-3" id="registers" open={expanded}>
      <summary>International coverage <span className="hint">
        {registers.length} registers · {total.toLocaleString("en-US")} records · Sources and dates
      </span></summary>
      <div className="pad">
        <p>These technical extracts use standardized marks and model names for search.
          Registration country is not aircraft location. No authority endorses these matches or estimates.</p>
        {registers.map((r) => (
          <p key={r.source} className="between">
            <Link href={`/registry?country=${r.country}`} className="text-link" prefetch={false}>
              {r.country} · {r.count.toLocaleString("en-US")}
            </Link>
            <span className="registry-ref">
              <a href={r.url} target="_blank" rel="noreferrer">{r.publisher} ({r.source})</a>
              {r.license && <a href={r.license.url} target="_blank" rel="noreferrer">{r.license.name}</a>}
            </span>
            <span>{r.date ? `Published ${r.date}` : "Publication date unavailable"} · Imported {observationDate(r.imported)}</span>
          </p>
        ))}
      </div>
    </details>
  );
}
