import { unzipSync } from "fflate";
import { SaxesParser } from "saxes";
import { extractTextItems } from "unpdf";
import { registries } from "../src/lib/registries";
import type { AircraftFields } from "./registry-data";

const dutchColumns = [
  "Flag", "Registration", "Registered", "LatestOwnerChange", "PrevCountry", "PrevMark",
  "Manufacturer", "ManufacturedIn", "Model", "Serial", "X-Ponder", "Built", "Group",
  "Configuration", "MTOM", "MLM", "ICAO-code",
];

export function dutchSheet(xml: string, date: string) {
  const parser = new SaxesParser();
  const rows: AircraftFields[] = [];
  let table = false;
  let header = false;
  let excluded = 0;
  let cells: string[] = [];
  let repeat = 1;
  let repeatRow = false;
  let text = "";
  let paragraph = false;

  parser.on("doctype", () => { throw new Error("Unexpected DTD in ILT spreadsheet."); });
  parser.on("opentag", ({ name, attributes }) => {
    if (name === "table:table") {
      table = attributes["table:name"] === `CivilACRegisterNether${date}`;
      return;
    }
    if (!table) return;
    if (name === "table:table-row") {
      cells = [];
      repeatRow = Number(attributes["table:number-rows-repeated"] ?? 1) !== 1;
    } else if (name === "table:table-cell" || name === "table:covered-table-cell") {
      text = "";
      repeat = Number(attributes["table:number-columns-repeated"] ?? 1);
      if (!Number.isSafeInteger(repeat) || repeat < 1) throw new Error("Invalid ILT cell repeat.");
    } else if (name === "text:p") {
      paragraph = true;
      if (text) text += " ";
    } else if (paragraph && (name === "text:s" || name === "text:line-break")) {
      text += " ";
    }
  });
  parser.on("text", (value) => {
    if (table && paragraph && cells.length < dutchColumns.length) text += value;
  });
  parser.on("closetag", ({ name }) => {
    if (!table) return;
    if (name === "table:table") table = false;
    if (name === "text:p") paragraph = false;
    if (name === "table:table-cell" || name === "table:covered-table-cell") {
      for (let i = 0; i < repeat && cells.length < dutchColumns.length; i++) cells.push(text.trim());
    }
    if (name !== "table:table-row" || !cells.some(Boolean)) return;
    if (repeatRow) throw new Error("Unexpected repeated ILT registration row.");
    if (!header) {
      if (!dutchColumns.every((col, i) => cells[i]?.split("[")[0].trim() === col))
        throw new Error("Unexpected ILT register columns.");
      header = true;
      return;
    }
    const flag = cells[0];
    if (flag === "1 Info") return;
    if (flag === "2 Deregistered" || cells[12] === "Drones") {
      excluded++;
      return;
    }
    if (!["3 New", "4 Changed", "5 -"].includes(flag) || cells.length !== dutchColumns.length)
      throw new Error("Unexpected ILT registration status or row layout.");
    rows.push({
      registration: cells[1], manufacturer: cells[6], model: cells[8], serialNumber: cells[9],
      icao24: cells[10], built: cells[11], typecode: cells[16],
    });
  });
  parser.write(xml).close();
  if (!header) throw new Error("Dated ILT registration sheet missing.");
  return { rows, excluded };
}

export function readDutchArchive(bytes: Uint8Array, date: string) {
  const xml = unzipSync(bytes, {
    filter: (entry) => entry.name === "content.xml" && entry.originalSize <= 64 * 1024 * 1024,
  })["content.xml"];
  if (!xml) throw new Error("Missing or oversized ILT spreadsheet content.");
  return dutchSheet(new TextDecoder("utf-8", { fatal: true }).decode(xml), date);
}

type PdfItem = { x: number; y: number; str: string };

// Both registers print each row in reading order, but center wrapped cells differently.
// Anchor on the mark, not the nearest baseline, so adjacent airframes cannot share a serial.
export function registerPage(code: "lu" | "es", items: PdfItem[]) {
  const spain = code === "es";
  const headings = spain
    ? ["Matr\u00edcula", "Fabricante", "Modelo", "N\u00ba serie", "A\u00f1o"]
    : ["Immat", "Constructeur", "Type d'a\u00e9ronef", "SN a\u00e9ronef"];
  const top = items.find((item) => item.str.trim() === headings[0])?.y;
  if (!top || !headings.every((s) => items.some((i) => i.str.trim() === s && Math.abs(top - i.y) < 7)))
    throw new Error(`Unexpected ${code} PDF headings.`);

  const rows: AircraftFields[] = [];
  let row: AircraftFields | undefined;
  let markY = 0;
  let dates = 0;
  const fail = () => new Error(`Misaligned ${code} PDF registration table.`);
  for (const item of items) {
    const x = Math.round(item.x);
    const text = item.str.trim();
    if (!text || item.y < 45 || item.y >= top - 9 || x >= (spain ? 510 : 450)) continue;
    if (x < (spain ? 50 : 80)) {
      if (!registries[code].mark.test(text)) throw fail();
      row = { registration: text, manufacturer: "", model: "", serialNumber: "" };
      markY = item.y;
      rows.push(row);
      continue;
    }
    if (!row) throw fail();
    if (spain && x === 62) {
      if (Math.abs(item.y - markY) > 1 || !/^\d{2}\/\d{2}\/\d{4}$/.test(text)) throw fail();
      dates++;
    } else if (x === (spain ? 110 : 100)) {
      row.manufacturer = `${row.manufacturer} ${text}`.trim();
    } else if (spain ? x === 266 : x === 259 || x === 261) {
      row.model = `${row.model} ${text}`.trim();
    } else if (x === (spain ? 415 : 392)) {
      if (!spain && (row.serialNumber || Math.abs(item.y - markY) > 1)) throw fail();
      row.serialNumber = `${row.serialNumber} ${text}`.trim();
    } else if (spain && x === 484 && !row.built && /^\d{4}$/.test(text) && Math.abs(item.y - markY) < 1) {
      row.built = text;
    } else throw fail();
  }
  if (!rows.length || (spain && dates !== rows.length) || rows.some((r) => !r.serialNumber || !r.manufacturer))
    throw fail();
  return rows;
}

export async function readRegisterPdf(code: "lu" | "es", bytes: Uint8Array) {
  const { items, totalPages } = await extractTextItems(bytes);
  if (!totalPages || items.length !== totalPages) throw new Error(`Incomplete ${code} register PDF.`);
  return items.flatMap((page) => registerPage(code, page));
}
