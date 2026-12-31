import { and, ilike, inArray, or, sql, type SQLWrapper } from "drizzle-orm";

export type ModelSpec = {
  make: string;
  name: string;
  aliases: string[];
  rangeNm: number;
  passengers: number;
  source: string;
};

const gulfstream = "https://www.gulfstream.com/en/aircraft/gulfstream-";
const falcon = "https://www.dassaultfalcon.com/aircraft/compare-aircraft/?id_aircraft=144";
const bd100 = "https://www.easa.europa.eu/en/downloads/7364/en";
const falcon7x = "https://www.easa.europa.eu/en/downloads/7288/en";

// Published configurations, not a claim about the cabin or usable range of a particular tail.
export const models: ModelSpec[] = [
  {
    make: "Gulfstream",
    name: "G280",
    aliases: [],
    rangeNm: 3600,
    passengers: 10,
    source: "https://www.gulfstreamnews.com/en/news/?id=2a6bbf69-f48c-4246-ac70-5afb0af1c171",
  },
  {
    make: "Gulfstream",
    name: "G450",
    aliases: ["GIV-X (G450)"],
    rangeNm: 4350,
    passengers: 19,
    source: "https://s3.amazonaws.com/cms.ipressroom.com/3/files/201210/G450Specsheet_GS151E_V2.pdf",
  },
  {
    make: "Gulfstream",
    name: "G550",
    aliases: ["GV-SP (G550)"],
    rangeNm: 6750,
    passengers: 18,
    source: "https://gulfstreamnews.com/en/news/?id=35691470-d457-4670-9200-2e314ade17b2",
  },
  {
    make: "Gulfstream",
    name: "G650",
    aliases: ["GVI (G650)"],
    rangeNm: 7000,
    passengers: 19,
    source: "https://www.icarus-ag.cz/uploads/types/gulfstream-g650.en.pdf",
  },
  {
    make: "Gulfstream",
    name: "G650ER",
    aliases: ["GVI (G650ER)"],
    rangeNm: 7500,
    passengers: 19,
    source:
      "https://resources.globalair.com/specs/aircraftbrochures/3945_ProductSpecSheet_Rebrand_G650ER.pdf",
  },
  {
    make: "Gulfstream",
    name: "G500",
    aliases: ["GVII-G500", "GVII-G500 (G500)"],
    rangeNm: 5300,
    passengers: 19,
    source: `${gulfstream}g500/`,
  },
  {
    make: "Gulfstream",
    name: "G600",
    aliases: ["GVII-G600", "GVII-G600 (G600)"],
    rangeNm: 6600,
    passengers: 19,
    source: `${gulfstream}g600/`,
  },
  {
    make: "Gulfstream",
    name: "G700",
    aliases: ["GVIII-G700", "GVIII-G700 (G700)"],
    rangeNm: 7750,
    passengers: 19,
    source: `${gulfstream}g700/`,
  },
  {
    make: "Gulfstream",
    name: "G800",
    aliases: ["GVIII-G800"],
    rangeNm: 8200,
    passengers: 19,
    source: `${gulfstream}g800/`,
  },
  {
    make: "Dassault",
    name: "Falcon 6X",
    aliases: ["6X", "F6X", "FA6X"],
    rangeNm: 5500,
    passengers: 16,
    source: falcon,
  },
  {
    make: "Dassault",
    name: "Falcon 7X",
    aliases: ["7X", "F7X", "FA7X"],
    rangeNm: 5950,
    passengers: 19,
    source:
      "https://www.dassault-aviation.com/wp-content/blogs.dir/2/files/2013/05/Falcon_Family_of_Business_Jets_-_at_a_glance.pdf",
  },
  {
    make: "Dassault",
    name: "Falcon 8X",
    aliases: ["8X", "F8X", "FA8X"],
    rangeNm: 6450,
    passengers: 16,
    source: falcon,
  },
  {
    make: "Dassault",
    name: "Falcon 2000LXS",
    aliases: ["2000LXS"],
    rangeNm: 4000,
    passengers: 10,
    source: falcon,
  },
  {
    make: "Bombardier",
    name: "Challenger 300",
    aliases: ["CL300", "CL30"],
    rangeNm: 3100,
    passengers: 8,
    source: bd100,
  },
  {
    make: "Bombardier",
    name: "Challenger 350",
    aliases: ["CL350", "CL35", "BD-100-1A10 Challenger 350"],
    rangeNm: 3200,
    passengers: 9,
    source:
      "https://www.aerocontact.com/public/img/aviaexpo/produits/catalogues/87/Challenger350_Factsheets-April2016_EN.pdf",
  },
  {
    make: "Bombardier",
    name: "Challenger 3500",
    aliases: ["CL3500"],
    rangeNm: 3400,
    passengers: 10,
    source: "https://bombardier.com/en/aircraft/challenger-3500",
  },
  {
    make: "Bombardier",
    name: "Challenger 650",
    aliases: ["CL650"],
    rangeNm: 4000,
    passengers: 12,
    source: "https://bombardier.com/en/aircraft/challenger-650",
  },
  {
    make: "Bombardier",
    name: "Global 6000",
    aliases: ["BD-700-1A10 Global 6000"],
    rangeNm: 6000,
    passengers: 17,
    source: "https://bombardier.com/en/media/2516/download",
  },
  {
    make: "Bombardier",
    name: "Global 6500",
    aliases: ["BD-700-1A10 Global 6500"],
    rangeNm: 6600,
    passengers: 17,
    source: "https://bombardier.com/en/aircraft/global-6500",
  },
  {
    make: "Bombardier",
    name: "Global 7500",
    aliases: ["G7500", "BD-700-2A12 Global 7500"],
    rangeNm: 7700,
    passengers: 19,
    source: "https://bombardier.com/en/Bombardier--EPD-Global7500--en.pdf?attachment",
  },
  {
    make: "Pilatus",
    name: "PC-24",
    aliases: [],
    rangeNm: 2040,
    passengers: 10,
    source: "https://www.pilatus-aircraft.com/en/pc-24/technical-data",
  },
  {
    make: "Embraer",
    name: "Phenom 300",
    aliases: ["EMB-505", "E55P", "EMB-505 Phenom 300"],
    rangeNm: 1971,
    passengers: 9,
    source: "https://embraer.com/media-center/en/?mediatype=NEWS&detail=30317",
  },
  {
    make: "Cessna",
    name: "Citation CJ4",
    aliases: ["CJ4", "525C", "C25C"],
    rangeNm: 1926,
    passengers: 10,
    source: "https://www.jubilantenpro.com/Uploads/prospectus/9pfile_CJ4_Brochure.pdf",
  },
  {
    make: "Cessna",
    name: "Citation XLS",
    aliases: ["XLS", "560XLS"],
    rangeNm: 1800,
    passengers: 9,
    source: "https://www.quantumjets.com/aircraft/cessna-citation-xls-specs-performance-guide",
  },
];

const compact = (s: string) =>
  s
    .toUpperCase()
    .replaceAll("+", "PLUS")
    .replace(/[^A-Z0-9]/g, "");
const aliases = (m: ModelSpec) => [m.name, ...m.aliases, `${m.make} ${m.name}`].map(compact);
const byAlias = new Map(models.flatMap((m) => aliases(m).map((a) => [a, m] as const)));

const series = [
  {
    make: "Dassault",
    types: ["FALCON7X", "F7X", "FA7X"],
    first: 401,
    last: null,
    name: "Falcon 8X",
    source: falcon7x,
    reason: "8X candidate by serial number. Verify the M1000 modification.",
  },
  {
    make: "Bombardier",
    types: ["BD1001A10"],
    first: 20001,
    last: 20500,
    name: "Challenger 300",
    source: bd100,
    reason: "Challenger 300 designation by serial number.",
  },
  {
    make: "Bombardier",
    types: ["BD1001A10"],
    first: 20501,
    last: null,
    name: "Challenger 350",
    source: bd100,
    reason: "Challenger 350 family by serial number. Verify the exact cabin variant.",
  },
];

export function identifyModel(make?: string | null, model?: string | null, serial?: string | null) {
  const key = compact(model ?? "");
  const number = serial?.trim();
  const serialRule =
    number && /^\d{1,9}$/.test(number)
      ? series.find(
          (rule) =>
            rule.types.includes(key) &&
            make?.toUpperCase().includes(rule.make.toUpperCase()) &&
            Number(number) >= rule.first &&
            (rule.last == null || Number(number) <= rule.last),
        )
      : undefined;
  const spec = byAlias.get(serialRule ? compact(serialRule.name) : key);
  const profile =
    spec &&
    (!make ||
      make.toUpperCase().includes(spec.make.toUpperCase()) ||
      (spec.make === "Cessna" && /TEXTRON AVIATION/i.test(make)))
      ? spec
      : undefined;
  return { name: profile?.name ?? model ?? null, profile, serialRule };
}

type ModelFields = { make: SQLWrapper; model: SQLWrapper; serial: SQLWrapper };
const keySql = (model: SQLWrapper) =>
  sql<string>`regexp_replace(upper(replace(${model}, '+', 'PLUS')), '[^A-Z0-9]', '', 'g')`;
export const containsText = (q: string) => `%${q.trim().replace(/[\\%_]/g, "\\$&")}%`;

export function makeFilter(fields: ModelFields, query: string) {
  const make = sql<string>`${fields.make}`;
  const direct = ilike(make, containsText(query));
  if (compact(query) !== "CESSNA") return direct;
  return or(
    direct,
    and(
      ilike(make, "%TEXTRON AVIATION%"),
      inArray(keySql(fields.model), models.filter((m) => m.make === "Cessna").flatMap(aliases)),
    ),
  );
}

// Keep serial-dependent variants separate even when two aircraft have the same FAA type and year.
export function variantSql(fields: ModelFields) {
  const number = sql`substring(trim(${fields.serial}) from '^[0-9]{1,9}$')::int`;
  return sql<string>`case ${sql.join(
    series.map(
      (rule) => sql`
    when ${fields.make} ilike ${containsText(rule.make)} and ${inArray(keySql(fields.model), rule.types)}
    and ${number} >= ${rule.first} ${rule.last == null ? sql`` : sql`and ${number} <= ${rule.last}`}
    then ${rule.name}`,
    ),
    sql` `,
  )} else ${fields.model} end`;
}

export function modelFilter(fields: ModelFields, query: string, rangeNm = 0, passengers = 0) {
  const wanted = byAlias.get(compact(query));
  const raw = sql<string>`${fields.model}`;
  const variant = variantSql(fields);
  const literal =
    query && !wanted ? or(ilike(raw, containsText(query)), ilike(variant, containsText(query))) : undefined;
  if (!wanted && !rangeNm && !passengers) return literal;
  const compatible = models.filter(
    (m) => (!wanted || m === wanted) && m.rangeNm >= rangeNm && m.passengers >= passengers,
  );
  if (!compatible.length) return sql`false`;
  const makes = [...new Set(compatible.map((m) => m.make))];
  return and(
    literal,
    or(
      ...makes.map((make) =>
        and(
          makeFilter(fields, make),
          inArray(keySql(variant), compatible.filter((m) => m.make === make).flatMap(aliases)),
        ),
      ),
    ),
  );
}

export function matchesModelText(
  query: string,
  make: string | null,
  model: string | null,
  serial: string | null,
) {
  const wanted = byAlias.get(compact(query));
  const resolved = identifyModel(make, model, serial);
  if (wanted) return resolved.profile === wanted;
  return [resolved.name, model].some((text) => text?.toLowerCase().includes(query.trim().toLowerCase()));
}
