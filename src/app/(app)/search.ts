"use server";

import { and, eq, ilike, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { takeSlot } from "@/lib/limits";
import { containsText, identifyModel, makeFilter, modelFilter } from "@/lib/aircraft-models";
import { domesticFields, internationalFields } from "@/lib/clients";
import { internationalRecords, registrationFilter, worldKey } from "@/lib/international";

export type SearchHit = { type: string; title: string; detail: string; href: string };

export async function findRecords(input: string): Promise<{ results: SearchHit[]; error?: string }> {
  const { org, user } = await requireSession();
  const q = typeof input === "string" ? input.trim() : "";
  if (q.length < 2 || q.length > 80) return { results: [], error: "Enter 2 to 80 characters." };
  if (!await takeSlot("search", user.id, 90, 60))
    return { results: [], error: "Please wait a minute before searching again." };

  const tail = q.toUpperCase().replace(/^N(?=\d)/, "");
  const like = containsText(q);
  const r = schema.faaRegistrations;
  const a = schema.faaAircraftRef;
  const c = schema.contacts;
  const b = schema.clients;
  const d = schema.deals;
  const w = schema.worldAircraft;
  const [aircraft, foreign, people, buyers, deals] = await Promise.all([
    db.select({ tail: r.nNumber, owner: r.registrantName, make: a.make, model: a.model, serial: r.serialNumber })
      .from(r).leftJoin(a, eq(a.code, r.mfrMdlCode))
      .where(or(eq(r.nNumber, tail), eq(r.serialNumber, q.toUpperCase()),
        ilike(r.registrantName, like), makeFilter(domesticFields, q), modelFilter(domesticFields, q)))
      .orderBy(sql`case when ${r.nNumber} = ${tail} then 0 else 1 end`, r.nNumber)
      .limit(5),
    db.select({ id: worldKey, registration: w.registration, make: w.manufacturer, model: w.model,
      typecode: w.typecode, serial: w.serialNumber, country: w.country }).from(w)
      .where(and(internationalRecords(), or(registrationFilter(q), eq(w.icao24, q.toLowerCase()), makeFilter(internationalFields, q),
        eq(sql`upper(${w.serialNumber})`, q.toUpperCase()), modelFilter(internationalFields, q)))).orderBy(w.registration).limit(4),
    db.select({ id: c.id, name: c.name, company: c.company, tail: c.registryNNumber })
      .from(c).where(and(eq(c.organizationId, org.id), or(ilike(c.name, like),
        ilike(c.company, like), ilike(c.email, like), eq(c.registryNNumber, tail)))).orderBy(c.name).limit(4),
    db.select({ id: b.id, name: b.name, company: b.company, make: b.wantMake, model: b.wantModel })
      .from(b).where(and(eq(b.organizationId, org.id), or(ilike(b.name, like), ilike(b.company, like),
        ilike(b.wantMake, like), ilike(b.wantModel, like)))).orderBy(b.name).limit(4),
    db.select({ id: d.id, title: d.title, stage: d.stage, aircraft: d.aircraft })
      .from(d).where(and(eq(d.organizationId, org.id), or(ilike(d.title, like), ilike(d.aircraft, like))))
      .orderBy(d.title).limit(4),
  ]);
  return {
    results: [
      ...aircraft.map(row => {
        const model = identifyModel(row.make, row.model, row.serial);
        return { type: "Aircraft", title: `N${row.tail}`, detail: [row.make, model.name, model.serialRule && "(verify variant)", row.owner].filter(Boolean).join(" "), href: `/registry/N${row.tail}` };
      }),
      ...foreign.map(row => {
        const model = identifyModel(row.make, row.model || row.typecode, row.serial);
        return { type: "International", title: row.registration ?? row.id,
          detail: [row.make, model.name, model.serialRule && "(verify variant)", row.country].filter(Boolean).join(" "),
          href: `/registry?q=${encodeURIComponent(row.id)}&country=${encodeURIComponent(row.country ?? "")}` };
      }),
      ...people.map(row => ({ type: "Contact", title: row.name, detail: row.company ?? (row.tail ? `N${row.tail}` : ""), href: `/contacts?person=${row.id}` })),
      ...buyers.map(row => ({ type: "Buyer", title: row.company ?? row.name, detail: [row.make, row.model].filter(Boolean).join(" "), href: `/clients?buyer=${row.id}` })),
      ...deals.map(row => ({ type: "Deal", title: row.title, detail: [row.stage, row.aircraft].filter(Boolean).join(" · "), href: `/pipeline?view=list#deal-${row.id}` })),
    ],
  };
}
