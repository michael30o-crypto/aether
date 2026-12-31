import { expect, it } from "vitest";
import { australianRows, brazilianRows, norwegianRows } from "../../../scripts/registry-data";
import { dutchSheet, registerPage } from "../../../scripts/registry-documents";

it("limits national files to eligible technical fields and preserves leading zeros", () => {
  const au = australianRows([
    "Mark,Manu,Model,Serial,Yearmanu,ICAOtypedesig,regType,Regexpirydate,suspendstatus,suspenddate,regholdname",
    'A1B,"Maker, Inc.",PC-24,0015,2020,PC24,Full Registration,,,,private',
    "ABC,Maker,PC-24,0016,2021,PC24,Full Registration,,Suspended,,private",
  ].join("\n"));
  expect(au).toEqual({ excluded: 1, rows: [{
    registration: "VH-A1B", manufacturer: "Maker, Inc.", model: "PC-24",
    serialNumber: "0015", built: "2020", typecode: "PC24",
  }] });
  const no = norwegianRows({ data: [{
    Registreringsmerke: "LN-ABC", Type: "Falcon 7X", Produsent: "Dassault", Serienummer: "00401",
    Registreringsdato: "2021-12-12", "Eier(e)": ["private"], "ICAO 24-bits adresse": [{ Heksadesimal: "478ABC" }],
  }] });
  expect(no).toEqual([{
    registration: "LN-ABC", manufacturer: "Dassault", model: "Falcon 7X",
    serialNumber: "00401", built: undefined, icao24: "478ABC",
  }]);
  const br = brazilianRows([
    "RAB",
    "MARCAS;NR_SERIE;DS_MODELO;NM_FABRICANTE;CD_TIPO_ICAO;NR_PASSAGEIROS_MAX;NR_ANO_FABRICACAO;DT_CANC;CD_INTERDICAO;DT_VENDA;DS_MOEDA;NR_PRECO_VENDA",
    "PPABC;0012;PC-24;Pilatus;PC24;6;2018;;N;01022023;R$;123.456,78",
    "PPDEF;0014;PC-24;Pilatus;PC24;6;2019;01022025;N;;;",
  ].join("\n"));
  expect(br.excluded).toBe(1);
  expect(br.rows[0]).toMatchObject({ serialNumber: "0012", maxPassengers: 6, saleDate: "2023-02-01", saleCurrency: "BRL", saleCents: 12345678 });
});

it("reads only the Dutch register sheet and keeps columns aligned across repeated empty cells", () => {
  const cell = (text: string) => `<table:table-cell><text:p>${text}</text:p></table:table-cell>`;
  const row = (cells: string) => `<table:table-row>${cells}</table:table-row>`;
  const headers = "Flag|Registration|Registered|LatestOwnerChange|PrevCountry|PrevMark|Manufacturer|ManufacturedIn|Model|Serial|X-Ponder|Built|Group|Configuration|MTOM|MLM|ICAO-code";
  const data = (flag: string, group: string) => row(
    cell(flag) + cell("PH-12") + '<table:table-cell table:number-columns-repeated="4"/>' +
    ["A &amp; B", "NL", "525C", "0009", "484123", "2020", group, "", "", "", "C25C"].map(cell).join(""),
  );
  const xml = `<doc><table:table table:name="CivilACRegisterNether2026-01-01">
    ${row(headers.split("|").map(cell).join(""))}
    ${data("4 Changed", "Small aeroplane")}${data("2 Deregistered", "Other")}${data("3 New", "Drones")}
    </table:table><table:table table:name="History">${data("5 -", "Other")}</table:table></doc>`;
  expect(dutchSheet(xml, "2026-01-01")).toEqual({ excluded: 2, rows: [{
    registration: "PH-12", manufacturer: "A & B", serialNumber: "0009", built: "2020",
    model: "525C", typecode: "C25C", icao24: "484123",
  }] });
  expect(() => dutchSheet(xml.replace("Serial", "Changed"), "2026-01-01")).toThrow(/columns/);
});

it("reconstructs wrapped PDF cells by registration, excludes operators and rejects layout drift", () => {
  const item = (x: number, y: number, str: string) => ({ x, y, str });
  const lu = [
    item(46, 518, "Immat"), item(100, 518, "Constructeur"), item(259, 518, "Type d'a\u00e9ronef"), item(392, 518, "SN a\u00e9ronef"),
    item(46, 500, "LX-ABC"), item(392, 500, "0012"), item(100, 500, "BOMBARDIER"),
    item(259, 500, "BD-100-1A10"), item(259, 491, "CHALLENGER 350"), item(463, 500, "private"),
  ];
  expect(registerPage("lu", lu)).toEqual([{
    registration: "LX-ABC", serialNumber: "0012", manufacturer: "BOMBARDIER", model: "BD-100-1A10 CHALLENGER 350",
  }]);
  const es = [
    item(16, 473, "Matr\u00edcula"), item(162, 473, "Fabricante"), item(322, 473, "Modelo"),
    item(427, 473, "N\u00ba serie"), item(485, 478, "A\u00f1o"),
    item(21, 448, "EC-A01"), item(62, 448, "01/01/2019"), item(110, 452, "CESSNA"), item(110, 444, "AIRCRAFT"),
    item(266, 448, "525C"), item(415, 448, "001"), item(484, 448, "2017"), item(514, 448, "Engine"),
    item(21, 424, "EC-A02"), item(62, 424, "01/01/2020"), item(110, 424, "Pilatus"), item(266, 424, "PC-24"), item(415, 424, "002"),
  ];
  expect(registerPage("es", es)).toEqual([
    { registration: "EC-A01", serialNumber: "001", manufacturer: "CESSNA AIRCRAFT", model: "525C", built: "2017" },
    { registration: "EC-A02", serialNumber: "002", manufacturer: "Pilatus", model: "PC-24" },
  ]);
  expect(() => registerPage("es", [...es, item(290, 424, "Unexpected")])).toThrow(/Misaligned/);
});
