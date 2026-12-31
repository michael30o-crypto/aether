import { download, parseCsv } from "./registry-source";
import { z } from "zod";
import { registries, type RegisterCode } from "../src/lib/registries";
import { readDutchArchive, readRegisterPdf } from "./registry-documents";

export type AircraftFields = {
  registration: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  typecode?: string;
  built?: string;
  icao24?: string;
  maxPassengers?: number | null;
  saleDate?: string;
  saleCurrency?: string;
  saleCents?: number;
};

export type RegisterFile = { rows: AircraftFields[]; excluded: number; publishedAt: Date | null };

function columns(headers: string[], names: string[]) {
  const positions = names.map((name) => headers.indexOf(name));
  if (positions.includes(-1)) throw new Error("Missing required aircraft register columns.");
  return (row: string[]) => {
    if (row.length !== headers.length) throw new Error("Misaligned aircraft register record.");
    return positions.map((i) => row[i].trim());
  };
}

function transfer(rawDate: string, currency: string, rawPrice: string) {
  const saleDate = rawDate.replace(/^(\d{2})(\d{2})(\d{4})$/, "$3-$2-$1");
  const saleCurrency = currency === "R$" ? "BRL" : ["US$", "USD"].includes(currency) ? "USD" : null;
  if (
    !saleCurrency ||
    !z.iso.date().safeParse(saleDate).success ||
    saleDate > new Date().toISOString().slice(0, 10)
  )
    return null;
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{2}$/.test(rawPrice)) return null;
  const saleCents = Number(rawPrice.replace(/[.,]/g, ""));
  return Number.isSafeInteger(saleCents) && saleCents > 0 ? { saleDate, saleCurrency, saleCents } : null;
}

export function brazilianRows(csv: string) {
  const [, headers, ...data] = parseCsv(csv, ";");
  const select = columns(headers, [
    "MARCAS", "NR_SERIE", "DS_MODELO", "NM_FABRICANTE", "CD_TIPO_ICAO", "NR_PASSAGEIROS_MAX",
    "NR_ANO_FABRICACAO", "DT_CANC", "CD_INTERDICAO", "DT_VENDA", "DS_MOEDA", "NR_PRECO_VENDA",
  ]);
  const rows: AircraftFields[] = [];
  for (const record of data) {
    const [registration, serialNumber, model, manufacturer, typecode, passengers, built,
      cancelled, status, date, currency, price] = select(record);
    if (!cancelled && status === "N") {
      rows.push({
        registration, serialNumber, model, manufacturer, typecode, built,
        maxPassengers: /^\d{1,3}$/.test(passengers) && Number(passengers) > 0 ? Number(passengers) : null,
        ...transfer(date, currency, price),
      });
    }
  }
  return { rows, excluded: data.length - rows.length };
}

export function australianRows(csv: string) {
  const [headers, ...data] = parseCsv(csv);
  const select = columns(headers, [
    "Mark", "Manu", "Model", "Serial", "Yearmanu", "ICAOtypedesig",
    "regType", "Regexpirydate", "suspendstatus", "suspenddate",
  ]);
  const rows: AircraftFields[] = [];
  for (const record of data) {
    const [mark, manufacturer, model, serialNumber, built, typecode, status, expiry, suspended, since] = select(record);
    if (status === "Full Registration" && !expiry && !suspended && !since)
      rows.push({ registration: `VH-${mark}`, manufacturer, model, serialNumber, built, typecode });
  }
  return { rows, excluded: data.length - rows.length };
}

const norway = z.object({
  data: z.array(z.object({
    Registreringsmerke: z.string(),
    Produsent: z.string().optional(),
    Type: z.string(),
    Serienummer: z.string(),
    "Bygge\u00e5r": z.string().optional(),
    "ICAO 24-bits adresse": z.array(z.object({ Heksadesimal: z.string().optional() })).optional(),
  })),
});

export function norwegianRows(json: unknown) {
  const result = norway.safeParse(json);
  if (!result.success) throw new Error("Unexpected Norwegian CAA file layout.");
  return result.data.data.map((r) => ({
    registration: r.Registreringsmerke,
    manufacturer: r.Produsent ?? "",
    model: r.Type,
    serialNumber: r.Serienummer,
    built: r["Bygge\u00e5r"],
    icao24: r["ICAO 24-bits adresse"]?.find((part) => part.Heksadesimal)?.Heksadesimal,
  }));
}

const colombia = z.object({
  numero_matricula: z.string(),
  estado_matricula: z.string(),
  marca_fabricante: z.string(),
  modelo: z.string(),
  numero_serie: z.string(),
});

async function colombianRegister(): Promise<RegisterFile> {
  const base = "https://www.datos.gov.co";
  const { res } = await download(`${base}/api/views/qsim-wdzj.json`);
  const info = z.object({
    licenseId: z.literal("CC_40_BY"),
    rowsUpdatedAt: z.number().positive(),
    columns: z.array(z.object({
      fieldName: z.string(),
      cachedContents: z.object({ count: z.coerce.number().int().positive() }).optional(),
    })),
  }).safeParse(await res.json());
  if (!info.success) throw new Error("Aerocivil metadata or license changed.");
  const total = info.data.columns.find((c) => c.fieldName === "numero_matricula")?.cachedContents?.count;
  if (!total) throw new Error("Aerocivil record count unavailable.");
  const rows: AircraftFields[] = [];
  let received = 0;
  while (received < total) {
    const query = new URLSearchParams({
      $select: Object.keys(colombia.shape).join(","),
      $order: "numero_matricula",
      $offset: String(received),
      $limit: "5000",
    });
    const page = await download(`${base}/resource/qsim-wdzj.json?${query}`);
    const result = z.array(colombia).nonempty().safeParse(await page.res.json());
    if (!result.success) throw new Error("Incomplete Aerocivil register.");
    received += result.data.length;
    for (const r of result.data) {
      // The file also contains foreign aircraft operated in Colombia.
      if (r.estado_matricula !== "VIGENTE" || !/^H[JK]/.test(r.numero_matricula)) continue;
      rows.push({
        registration: r.numero_matricula, manufacturer: r.marca_fabricante,
        model: r.modelo, serialNumber: r.numero_serie,
      });
    }
  }
  if (received !== total) throw new Error("Aerocivil record count changed during download.");
  return { rows, excluded: total - rows.length, publishedAt: new Date(info.data.rowsUpdatedAt * 1000) };
}

async function luxembourgRegister(): Promise<RegisterFile> {
  const metadata = await download("https://data.public.lu/api/1/datasets/releve-luxembourgeois-des-immatriculations/");
  const info = z.object({
    license: z.literal("odc-by"),
    resources: z.array(z.object({ type: z.string(), format: z.string(), url: z.string(), last_modified: z.string() })),
  }).safeParse(await metadata.res.json());
  if (!info.success) throw new Error("Luxembourg DAC metadata or license changed.");
  const file = info.data.resources
    .filter((r) => r.type === "main" && r.format === "pdf")
    .sort((a, b) => Date.parse(b.last_modified) - Date.parse(a.last_modified))[0];
  if (!file || !file.url.startsWith("https://download.data.public.lu/resources/releve-luxembourgeois-des-immatriculations/"))
    throw new Error("Official Luxembourg register PDF missing.");
  const { res } = await download(file.url);
  const rows = await readRegisterPdf("lu", new Uint8Array(await res.arrayBuffer()));
  return { rows, excluded: 0, publishedAt: new Date(file.last_modified) };
}

async function dutchRegister(): Promise<RegisterFile> {
  const url = registries.nl.url;
  const index = await download(url);
  const html = await index.res.text();
  const links = [...html.matchAll(/href=["']([^"'<>]*luchtvaartuigregister-ilt-[^"'<>]*?(\d{4}-\d{2}-\d{2})\.ods)["']/gi)];
  const file = links.sort((a, b) => b[2].localeCompare(a[2]))[0];
  if (!file || !z.iso.date().safeParse(file[2]).success) throw new Error("Dated ILT register download missing.");
  const sheet = new URL(file[1], url);
  if (sheet.origin !== new URL(url).origin) throw new Error("Unexpected ILT download host.");
  const { res, publishedAt } = await download(sheet.href);
  const data = readDutchArchive(new Uint8Array(await res.arrayBuffer()), file[2]);
  return { ...data, publishedAt: publishedAt ?? new Date(file[2]) };
}

export const registerFiles: Record<RegisterCode, () => Promise<RegisterFile>> = {
  au: async () => {
    const { res, publishedAt } = await download("https://services.casa.gov.au/CSV/acrftreg.csv");
    return { ...australianRows(await res.text()), publishedAt };
  },
  br: async () => {
    const { res, publishedAt } = await download("https://sistemas.anac.gov.br/dadosabertos/Aeronaves/RAB/dados_aeronaves.csv");
    return { ...brazilianRows(await res.text()), publishedAt };
  },
  co: colombianRegister,
  lu: luxembourgRegister,
  nl: dutchRegister,
  no: async () => {
    const { res, publishedAt } = await download("https://data.caa.no/nlr/norgesluftfartoyregister.json");
    return { rows: norwegianRows(await res.json()), excluded: 0, publishedAt };
  },
  es: async () => {
    const { res, publishedAt } = await download(registries.es.url);
    const rows = await readRegisterPdf("es", new Uint8Array(await res.arrayBuffer()));
    return { rows, excluded: 0, publishedAt };
  },
};
