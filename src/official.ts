// Identifiers only. Callers never control a host, raw query, header or redirect.
type Fields = Record<string, string | number>;
type Provider = {
  id: string;
  jurisdiction: "NL" | "EU" | "US";
  name: string;
  title: string;
  help: string;
  pattern: RegExp;
  samples: [string, string];
  expected: [string, string];
  url: (key: string) => string;
  parse: (raw: string, key: string, url: string) => Fields;
  latest?: boolean;
};
function need(ok: unknown): asserts ok {
  if (!ok) throw Error("Official record missing or unexpected format");
}
function field(raw: string, re: RegExp) {
  const match = raw.match(re)?.[1];
  need(match);
  const text = match
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replaceAll("&amp;", "&");
  need(text && text.length <= 2500);
  return text;
}
function date(value: string) {
  need(
    /^\d{4}-\d\d-\d\d$/.test(value) &&
      new Date(value).toISOString().startsWith(value),
  );
  return value;
}
function cellar(key: string) {
  const query =
    'PREFIX cdm: <http://publications.europa.eu/ontology/cdm#> SELECT ?s ?title WHERE { ?s cdm:resource_legal_id_celex "' +
    key +
    '"^^<http://www.w3.org/2001/XMLSchema#string> . ?e cdm:expression_belongs_to_work ?s ; cdm:expression_uses_language <http://publications.europa.eu/resource/authority/language/ENG> ; cdm:expression_title ?title . } LIMIT 1';
  return (
    "https://publications.europa.eu/webapi/rdf/sparql?query=" +
    encodeURIComponent(query) +
    "&format=application%2Fsparql-results%2Bjson"
  );
}
export const providers: Provider[] = [
  {
    id: "nl_law",
    jurisdiction: "NL",
    name: "Wettenbank",
    title: "Dutch legislation by BWB number",
    help: "BWBR + seven digits. Returns title and published version URL, not applicability.",
    pattern: /^BWBR\d{7}$/,
    samples: ["BWBR0001840", "BWBR0005289"],
    expected: ["Grondwet", "Burgerlijk Wetboek Boek 6"],
    url: (k) => "https://wetten.overheid.nl/" + k + "/",
    parse: (raw, k, url) => {
      const title = field(raw, /<title>([^<]+)<\/title>/i);
      need(
        title.includes(k) && new URL(url).pathname.startsWith("/" + k + "/"),
      );
      return { title };
    },
  },
  {
    id: "nl_judgment",
    jurisdiction: "NL",
    name: "Rechtspraak",
    title: "Dutch court ruling by ECLI",
    help: "Published Dutch ECLI only. Court and date, no party details or legal interpretation.",
    pattern: /^ECLI:NL:[A-Z0-9]{2,12}:\d{4}:[A-Z0-9]{1,14}$/,
    samples: ["ECLI:NL:HR:2019:2006", "ECLI:NL:HR:1965:AB7079"],
    expected: ["2019-12-20", "1965-11-05"],
    url: (k) => "https://data.rechtspraak.nl/uitspraken/content?id=" + k,
    parse: (raw, k) => {
      const title = field(raw, /<dcterms:title[^>]*>([^<]+)<\/dcterms:title>/);
      need(title.startsWith(k + " "));
      const court = field(
        raw,
        /<dcterms:creator[^>]*>([^<]+)<\/dcterms:creator>/,
      );
      return {
        court,
        decision_date: date(
          field(raw, /<dcterms:date[^>]*>([^<]+)<\/dcterms:date>/),
        ),
        link: "https://uitspraken.rechtspraak.nl/details?id=" + k,
      };
    },
  },
  {
    id: "nl_gazette",
    jurisdiction: "NL",
    name: "Officiële bekendmakingen",
    title: "Dutch Staatsblad publication",
    help: "Staatsblad ID stb-YYYY-number. Original publication, not consolidated legislation.",
    pattern: /^STB-\d{4}-\d{1,5}$/,
    samples: ["STB-2023-89", "STB-2016-156"],
    expected: ["inwerkingtreding van de Omgevingswet", "Omgevingswet"],
    url: (k) =>
      "https://zoek.officielebekendmakingen.nl/" + k.toLowerCase() + ".xml",
    parse: (raw, k) => {
      need(
        raw.includes("/" + k.toLowerCase() + "/") &&
          raw.includes("<staatsblad"),
      );
      return {
        title: field(raw, /<intitule[^>]*>([\s\S]*?)<\/intitule>/),
        link:
          "https://zoek.officielebekendmakingen.nl/" +
          k.toLowerCase() +
          ".html",
      };
    },
  },
  {
    id: "nl_cpi",
    jurisdiction: "NL",
    name: "CBS StatLine",
    title: "Dutch annual consumer price index",
    help: "Year 1996–2025. All expenditure, series 83131NED, 2015 = 100.",
    pattern: /^(199[6-9]|20[01]\d|202[0-5])$/,
    samples: ["2023", "2024"],
    expected: ["126.09", "130.31"],
    url: (k) =>
      "https://opendata.cbs.nl/ODataApi/OData/83131NED/TypedDataSet?$filter=Perioden%20eq%20%27" +
      k +
      "JJ00%27&$top=1",
    parse: (raw, k) => {
      const row = JSON.parse(raw).value[0];
      need(
        row?.Perioden === k + "JJ00" &&
          row.Bestedingscategorieen.trim() === "T001112" &&
          Number.isFinite(row.CPI_1),
      );
      return { year: k, cpi: row.CPI_1, base: "2015 = 100" };
    },
  },
  {
    id: "eu_celex",
    jurisdiction: "EU",
    name: "EU Publications Office · CELLAR",
    title: "EU legislation by CELEX number",
    help: "Sector 3 regulation, directive or decision number. English title only. Check status and amendments in EUR-Lex.",
    pattern: /^3\d{4}[RLD]\d{4}$/,
    samples: ["32016R0679", "32024R1689"],
    expected: ["2016/679", "2024/1689"],
    url: cellar,
    parse: (raw, k) => {
      const row = JSON.parse(raw).results.bindings[0];
      need(
        typeof row?.title?.value === "string" &&
          row.title.value.length > 0 &&
          row.title.value.length < 2500,
      );
      return {
        title: row.title.value,
        link: "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:" + k,
      };
    },
  },
  {
    id: "ecb_rate",
    jurisdiction: "EU",
    name: "European Central Bank",
    title: "ECB euro reference exchange rate",
    help: "Three-letter currency code. Foreign units per EUR, latest published observation.",
    latest: true,
    pattern: /^[A-Z]{3}$/,
    samples: ["USD", "GBP"],
    expected: ["USD", "GBP"],
    url: (k) =>
      "https://data-api.ecb.europa.eu/service/data/EXR/D." +
      k +
      ".EUR.SP00.A?lastNObservations=1&format=csvdata",
    parse: (raw, k) => {
      const cols = raw.trim().split(/\r?\n/)[1]?.split(",");
      need(
        cols?.[0] === "EXR.D." + k + ".EUR.SP00.A" &&
          cols[2] === k &&
          cols[3] === "EUR" &&
          Number(cols[7]) > 0 &&
          Number.isFinite(Number(cols[7])),
      );
      return { currency: k, per_eur: Number(cols[7]), as_of: date(cols[6]) };
    },
  },
  {
    id: "eurostat_population",
    jurisdiction: "EU",
    name: "Eurostat",
    title: "Eurostat population on 1 January",
    help: "Eurostat country code and year (NL-2023). All ages and sexes. Figures can be revised.",
    pattern: /^[A-Z]{2}-\d{4}$/,
    samples: ["NL-2023", "DE-2023"],
    expected: ["NL", "DE"],
    url: (k) =>
      "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/demo_pjan?geo=" +
      k.slice(0, 2) +
      "&age=TOTAL&sex=T&time=" +
      k.slice(3),
    parse: (raw, k) => {
      const d = JSON.parse(raw),
        [country, year] = k.split("-");
      for (const [dim, key] of Object.entries({
        geo: country,
        time: year,
        age: "TOTAL",
        sex: "T",
      }))
        need(d.dimension[dim].category.index[key] === 0);
      need(Number.isSafeInteger(d.value[0]) && d.value[0] > 0);
      return { country, year, population: d.value[0], dataset: "demo_pjan" };
    },
  },
  {
    id: "sec_cik",
    jurisdiction: "US",
    name: "SEC EDGAR",
    title: "SEC issuer identity by CIK",
    help: "Numeric CIK, up to 10 digits. Identity and tickers only.",
    pattern: /^\d{1,10}$/,
    samples: ["320193", "789019"],
    expected: ["AAPL", "MSFT"],
    url: (k) =>
      "https://data.sec.gov/submissions/CIK" + k.padStart(10, "0") + ".json",
    parse: (raw, k) => {
      const d = JSON.parse(raw);
      need(
        Number(d.cik) === Number(k) &&
          typeof d.name === "string" &&
          d.name.length &&
          Array.isArray(d.tickers),
      );
      return {
        name: d.name,
        cik: String(d.cik),
        tickers: d.tickers.slice(0, 20).join(", "),
      };
    },
  },
  {
    id: "us_debt",
    jurisdiction: "US",
    name: "US Treasury · Fiscal Data",
    title: "US public debt outstanding",
    help: "LATEST or YYYY-MM-DD reporting date. Debt to the Penny in USD.",
    latest: true,
    pattern: /^(LATEST|\d{4}-\d\d-\d\d)$/,
    samples: ["LATEST", "2024-01-02"],
    expected: ["USD", "33990127522066.83"],
    url: (k) =>
      "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?" +
      (k === "LATEST"
        ? "sort=-record_date&page%5Bsize%5D=1"
        : "filter=record_date:eq:" + date(k)),
    parse: (raw, k) => {
      const d = JSON.parse(raw).data[0];
      need(
        d &&
          (k === "LATEST" || k === d.record_date) &&
          /^\d+\.\d{2}$/.test(d.tot_pub_debt_out_amt),
      );
      return {
        as_of: date(d.record_date),
        currency: "USD",
        total: d.tot_pub_debt_out_amt,
      };
    },
  },
  {
    id: "us_register",
    jurisdiction: "US",
    name: "Federal Register",
    title: "US Federal Register document by number",
    help: "YYYY-number. Publication metadata. Consult the linked official PDF for the text.",
    pattern: /^\d{4}-\d{4,6}$/,
    samples: ["2021-01765", "2021-01766"],
    expected: ["Climate Crisis", "Federal Workforce"],
    url: (k) =>
      "https://www.federalregister.gov/api/v1/documents/" + k + ".json",
    parse: (raw, k) => {
      const d = JSON.parse(raw);
      need(
        d.document_number === k &&
          typeof d.title === "string" &&
          d.title.length > 0,
      );
      return {
        title: d.title,
        publication_date: date(d.publication_date),
        link: d.pdf_url,
      };
    },
  },
  {
    id: "ecfr_title",
    jurisdiction: "US",
    name: "eCFR",
    title: "US CFR title and currency date",
    help: "Title number 1–50. Editorial compilation metadata only. Not a section lookup.",
    pattern: /^([1-9]|[1-4]\d|50)$/,
    samples: ["17", "21"],
    expected: ["Commodity and Securities Exchanges", "Food and Drugs"],
    url: () => "https://www.ecfr.gov/api/versioner/v1/titles.json",
    parse: (raw, k) => {
      const d = JSON.parse(raw).titles.find(
        (t: { number: number }) => t.number === Number(k),
      );
      need(d?.name && !d.reserved);
      return { title: d.name, up_to_date_as_of: date(d.up_to_date_as_of) };
    },
  },
];

export const cpiUrl =
  "https://opendata.cbs.nl/ODataApi/OData/83131NED/TypedDataSet?$filter=Bestedingscategorieen%20eq%20%27T001112%20%20%27&$select=Perioden,CPI_1,Bestedingscategorieen";

export function annualCpi(raw: string) {
  const values: Record<string, number> = {};
  for (const row of JSON.parse(raw).value) {
    if (!/^\d{4}JJ00$/.test(row.Perioden)) continue;
    const year = row.Perioden.slice(0, 4);
    need(
      row.Bestedingscategorieen.trim() === "T001112" &&
        Number.isFinite(row.CPI_1) &&
        !(year in values),
    );
    values[year] = row.CPI_1;
  }
  for (let y = 1996; y <= 2025; y++) need(y in values);
  return values;
}

async function alternateDutchRecord(p: Provider, key: string) {
  const url =
    p.id === "nl_law"
      ? "https://repository.officiele-overheidspublicaties.nl/bwb/" +
        key +
        "/" +
        key +
        ".WTI"
      : cpiUrl;
  const r = await fetch(url, {
    signal: AbortSignal.timeout(12000),
    redirect: "error",
  });
  need(r.status === 200 && r.body);
  const retrieved_at = new Date().toISOString();
  if (p.id === "nl_cpi") {
    const values = annualCpi(await r.text());
    return {
      key,
      url,
      retrieved_at,
      record: { year: key, cpi: values[key], base: "2015 = 100" },
    };
  }
  // The citation title precedes the potentially very large amendment history.
  const reader = r.body.getReader(),
    decoder = new TextDecoder();
  let raw = "";
  try {
    while (raw.length < 65536 && !raw.includes("</citeertitel>")) {
      const { done, value } = await reader.read();
      if (done) break;
      raw += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel();
  }
  need(raw.includes('bwb-id="' + key + '"'));
  const title = field(
    raw,
    /<citeertitel status="officieel">([^<]+)<\/citeertitel>/,
  );
  return { key, url, retrieved_at, record: { title, link: p.url(key) } };
}

export async function lookup(p: Provider, input: string) {
  const key = input.trim().toUpperCase();
  if (!p.pattern.test(key)) throw Error("Invalid key. " + p.help);
  try {
    return await direct(p, key);
  } catch (error) {
    if (p.id === "nl_law" || p.id === "nl_cpi")
      return alternateDutchRecord(p, key);
    throw error;
  }
}

async function direct(p: Provider, input: string) {
  const key = input.trim().toUpperCase();
  if (!p.pattern.test(key)) throw Error("Invalid key. " + p.help);
  let url = p.url(key);
  const signal = AbortSignal.timeout(20000);
  for (let i = 0; i < 3; i++) {
    const r = await fetch(url, {
      redirect: "manual",
      signal,
      headers: {
        "User-Agent":
          "SourceAudit/0.6 (public-source audit; https://sourceaudit.org)",
      },
    });
    if (r.status >= 300 && r.status < 400 && r.headers.has("location")) {
      const next = new URL(r.headers.get("location")!, url);
      need(next.origin === new URL(url).origin);
      url = next.href;
      continue;
    }
    if (r.status !== 200) throw Error("Upstream HTTP " + r.status);
    const raw = await r.text();
    const record = p.parse(raw, key, url);
    return { key, url, record, retrieved_at: new Date().toISOString() };
  }
  throw Error("Unexpected redirect");
}

export async function check(p: Provider, key: string, index: number) {
  try {
    const hit = await lookup(p, key);
    need(JSON.stringify(hit.record).includes(p.expected[index]));
    if ("as_of" in hit.record && (p.id === "ecb_rate" || key === "LATEST")) {
      const age = Date.now() - Date.parse(String(hit.record.as_of));
      need(age >= 0 && age < 8 * 86400000);
    }
    return { ...hit, ok: true as const };
  } catch (e) {
    return {
      key,
      url: p.url(key),
      ok: false as const,
      error: e instanceof Error ? e.message.slice(0, 130) : "Lookup failed",
    };
  }
}
export type Snapshot = {
  cpi?: { url: string; retrieved_at: string; values: Record<string, number> };
  started_at: string;
  sources: { id: string; checks: Awaited<ReturnType<typeof check>>[] }[];
};
