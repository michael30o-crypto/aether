const ccBy = { name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" };

export const registries = {
  au: {
    country: "Australia",
    region: "Oceania",
    source: "CASA",
    run: "au-casa",
    mark: /^VH-[A-Z0-9]{3}$/,
    publisher: "Civil Aviation Safety Authority",
    url: "https://www.casa.gov.au/aircraft/aircraft-registration/data-files-registered-aircraft",
    license: ccBy,
  },
  br: {
    country: "Brazil",
    region: "South America",
    source: "ANAC RAB",
    run: "anac-rab",
    mark: /^P[PRSTU]-[A-Z]{3}$/,
    publisher: "Ag\u00eancia Nacional de Avia\u00e7\u00e3o Civil",
    url: "https://www.gov.br/anac/pt-br/sistemas/rab/dados-abertos-rab",
    license: null,
  },
  co: {
    country: "Colombia",
    region: "South America",
    source: "Aerocivil",
    run: "co-aerocivil",
    mark: /^H[JK]-\d{2,4}$/,
    publisher: "Unidad Administrativa Especial de Aeron\u00e1utica Civil",
    url: "https://www.datos.gov.co/Transporte/Aeronaves-registradas-en-Colombia-con-matr-cula-vi/qsim-wdzj",
    license: ccBy,
  },
  lu: {
    country: "Luxembourg",
    region: "Europe",
    source: "DAC",
    run: "lu-dac",
    mark: /^LX-[A-Z0-9]{3}$/,
    publisher: "Direction de l'Aviation Civile",
    url: "https://data.public.lu/fr/datasets/releve-luxembourgeois-des-immatriculations/",
    license: { name: "ODC Attribution 1.0", url: "https://opendatacommons.org/licenses/by/1-0/" },
  },
  nl: {
    country: "Netherlands",
    region: "Europe",
    source: "ILT",
    run: "nl-ilt",
    mark: /^PH-[A-Z0-9]{2,4}$/,
    publisher: "Inspectie Leefomgeving en Transport",
    url: "https://www.ilent.nl/documenten/lijsten/luchtvaart/databestanden/luchtvaartregister-data",
    license: { name: "CC0 1.0", url: "https://creativecommons.org/publicdomain/zero/1.0/" },
  },
  no: {
    country: "Norway",
    region: "Europe",
    source: "CAA Norway",
    run: "no-nlr",
    mark: /^LN-[A-Z0-9]{3}$/,
    publisher: "Luftfartstilsynet",
    url: "https://data.norge.no/en/datasets/e30322e6-edef-3fe7-bbc6-8a917046d8eb/registrerte-luftfartoy-med-eiere",
    license: ccBy,
  },
  es: {
    country: "Spain",
    region: "Europe",
    source: "AESA",
    run: "es-aesa",
    mark: /^EC-[A-Z0-9]{3}$/,
    publisher: "Agencia Estatal de Seguridad A\u00e9rea",
    url: "https://www.seguridadaerea.gob.es/sites/default/files/aeronaves_inscritas.pdf",
    license: {
      name: "AESA reuse terms",
      url: "https://www.seguridadaerea.gob.es/en/politica-de-privacidad-y-aviso-legal",
    },
  },
} as const;

export type RegisterCode = keyof typeof registries;
export const nationalRegisters = Object.values(registries);

export function regionCountries(value: string) {
  return nationalRegisters
    .filter((r) => r.region.toLowerCase() === value.toLowerCase())
    .map((r) => r.country);
}

export function nationalMark(value: string) {
  const mark = value.trim().toUpperCase().replace(/^([A-Z]{2})([A-Z0-9]{2,4})$/, "$1-$2");
  return nationalRegisters.some((r) => r.mark.test(mark)) ? mark : null;
}

export function isInternationalKey(key: string) {
  return /^[0-9a-f]{6}$/.test(key) || nationalMark(key) === key;
}
