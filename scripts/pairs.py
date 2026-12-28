"""Public paired fixtures. Each candidate gets the same two public identifiers."""

from urllib.parse import quote


def plans():
    def web(name, operator, urls):
        return name, operator, urls

    def mcp(key):
        return key, None, None

    def pair(task, keys, expected, *routes):
        return task, keys, expected, routes

    keys = ["Prague", "Berlin"]
    yield pair(
        "geocode_place",
        keys,
        [["50.08", "14.4"], ["52.5", "13.4"]],
        web(
            "Open-Meteo",
            "open-meteo",
            [
                f"https://geocoding-api.open-meteo.com/v1/search?name={k}&count=1"
                for k in keys
            ],
        ),
        mcp("dogoda"),
        mcp("sidetrip_weather"),
    )
    keys = ["NL", "DE"]
    yield pair(
        "country_profile",
        keys,
        [["amsterdam"], ["berlin"]],
        web(
            "mledoze Countries",
            "mledoze",
            [
                "https://raw.githubusercontent.com/mledoze/countries/master/countries.json"
            ]
            * 2,
        ),
        web(
            "World Bank",
            "worldbank",
            [f"https://api.worldbank.org/v2/country/{k}?format=json" for k in keys],
        ),
        mcp("sidetrip_countries"),
    )
    keys = ["1706.03762", "1810.04805"]
    yield pair(
        "arxiv_paper",
        keys,
        [["attention is all you need", "vaswani"], ["bert", "devlin"]],
        web("arXiv", "arxiv", [f"https://arxiv.org/abs/{k}" for k in keys]),
        web(
            "Hugging Face Papers",
            "huggingface",
            [f"https://huggingface.co/papers/{k}" for k in keys],
        ),
        web(
            "Semantic Scholar",
            "allenai",
            [
                f"https://api.semanticscholar.org/graph/v1/paper/ARXIV:{k}?fields=title,authors"
                for k in keys
            ],
        ),
        mcp("papers"),
    )
    keys = ["react", "vue"]
    yield pair(
        "npm_version",
        keys,
        "npm",
        web("npm", "npm", [f"https://registry.npmjs.org/{k}/latest" for k in keys]),
        web(
            "jsDelivr",
            "jsdelivr",
            [
                f"https://data.jsdelivr.com/v1/package/resolve/npm/{k}@latest"
                for k in keys
            ],
        ),
        web(
            "UNPKG",
            "unpkg",
            [f"https://unpkg.com/{k}@latest/package.json" for k in keys],
        ),
        mcp("packages"),
    )
    keys = ["facebook/react", "vuejs/core"]
    yield pair(
        "repo_readme",
        keys,
        [["react", "license"], ["vue", "license"]],
        web(
            "GitHub",
            "github",
            [f"https://raw.githubusercontent.com/{k}/HEAD/README.md" for k in keys],
        ),
        web(
            "jsDelivr",
            "jsdelivr",
            [f"https://cdn.jsdelivr.net/gh/{k}@main/README.md" for k in keys],
        ),
        web(
            "GitHub API",
            "github",
            [f"https://api.github.com/repos/{k}/readme" for k in keys],
        ),
        mcp("gitmcp"),
    )
    yield pair(
        "repo_wiki",
        keys,
        [["react"], ["vue"]],
        web("DeepWiki web", "deepwiki", [f"https://deepwiki.com/{k}" for k in keys]),
        web("GitHub Wiki", "github", [f"https://github.com/{k}/wiki" for k in keys]),
        mcp("deepwiki"),
    )
    keys = ["google-bert/bert-base-uncased", "openai-community/gpt2"]
    yield pair(
        "hf_model",
        keys,
        [["fill-mask"], ["text-generation"]],
        web(
            "Hugging Face",
            "huggingface",
            [f"https://huggingface.co/api/models/{k}" for k in keys],
        ),
        web(
            "Hugging Face model card",
            "huggingface",
            [f"https://huggingface.co/{k}" for k in keys],
        ),
        mcp("hf"),
    )
    keys = ["17 U.S.C. 107", "17 U.S.C. 106"]
    yield pair(
        "us_code",
        keys,
        [["fair use", "notwithstanding"], ["exclusive rights", "copyright"]],
        web(
            "GovInfo 2024 edition",
            "govinfo",
            [
                f"https://www.govinfo.gov/content/pkg/USCODE-2024-title17/html/USCODE-2024-title17-chap1-sec{k}.htm"
                for k in (107, 106)
            ],
        ),
        web(
            "Cornell LII",
            "cornell",
            [f"https://www.law.cornell.edu/uscode/text/17/{k}" for k in (107, 106)],
        ),
        web(
            "Justia",
            "justia",
            [
                f"https://law.justia.com/codes/us/title-17/chapter-1/sec-{k}/"
                for k in (107, 106)
            ],
        ),
        mcp("groundrules"),
    )
    keys = ["101.9", "101.4"]
    yield pair(
        "us_cfr",
        ["21 CFR " + k for k in keys],
        [["nutrition labeling of food"], ["designation of ingredients"]],
        web(
            "eCFR",
            "ecfr",
            [f"https://www.ecfr.gov/current/title-21/section-{k}" for k in keys],
        ),
        web(
            "Cornell LII",
            "cornell",
            [f"https://www.law.cornell.edu/cfr/text/21/{k}" for k in keys],
        ),
        web(
            "GovInfo",
            "govinfo",
            [
                f"https://www.govinfo.gov/content/pkg/CFR-2025-title21-vol2/xml/CFR-2025-title21-vol2-sec{k.replace('.','-')}.xml"
                for k in keys
            ],
        ),
        mcp("rules"),
    )
    keys = ["17", "21"]
    yield pair(
        "ecfr_title",
        keys,
        [["commodity and securities exchanges"], ["food and drugs"]],
        web("eCFR", "ecfr", [f"https://www.ecfr.gov/current/title-{k}" for k in keys]),
        web(
            "Cornell LII",
            "cornell",
            [f"https://www.law.cornell.edu/cfr/text/{k}" for k in keys],
        ),
        web(
            "CustomsMobile",
            "customsmobile",
            [f"https://www.customsmobile.com/regulations/title{k}" for k in keys],
        ),
    )
    for task in ("sec_cik", "sec_company"):
        keys = ["0000320193", "0000789019"]
        symbols = ["AAPL", "MSFT"]
        if task == "sec_cik":
            yield pair(
                task,
                keys,
                [["apple", "aapl"], ["microsoft", "msft"]],
                web(
                    "SEC",
                    "sec",
                    [f"https://data.sec.gov/submissions/CIK{k}.json" for k in keys],
                ),
                web(
                    "SEC.report",
                    "sec.report",
                    [f"https://sec.report/CIK/{k}" for k in keys],
                ),
                web(
                    "SEC exchange directory",
                    "sec",
                    ["https://www.sec.gov/files/company_tickers_exchange.json"] * 2,
                ),
            )
        else:
            yield pair(
                task,
                symbols,
                [[k.lstrip("0")] for k in keys],
                web(
                    "SEC", "sec", ["https://www.sec.gov/files/company_tickers.json"] * 2
                ),
                web(
                    "Stock Analysis",
                    "stockanalysis",
                    [
                        f"https://stockanalysis.com/stocks/{k.lower()}/company/"
                        for k in symbols
                    ],
                ),
                web(
                    "SEC.report",
                    "sec.report",
                    [f"https://sec.report/Ticker/{k}" for k in symbols],
                ),
                mcp("us_public_data"),
            )
    keys = ["Artificial Intelligence Act", "General Data Protection Regulation"]
    regs = ["2024/1689", "2016/679"]
    for task in ("eu_celex", "eu_regulation"):
        ids = (
            ["32016R0679", "32024R1689"]
            if task == "eu_celex"
            else ["32024R1689", "32016R0679"]
        )
        codes = regs[::-1] if task == "eu_celex" else regs
        yield pair(
            task,
            ids if task == "eu_celex" else keys,
            [[k] for k in codes],
            web(
                "EUR-Lex",
                "eu",
                [
                    f"https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:{k}"
                    for k in ids
                ],
            ),
            web(
                "EU Publications Office",
                "eu",
                [
                    "https://publications.europa.eu/resource/cellar/"
                    + (
                        "5f2552c2-cc45-11e6-ad7c-01aa75ed71a1.0022.03"
                        if k == "32016R0679"
                        else "dc8116a1-3fe6-11ef-865a-01aa75ed71a1.0006.03"
                    )
                    + "/DOC_1"
                    for k in ids
                ],
            ),
            web(
                "Specialist references (different publishers)",
                "specialist",
                [
                    (
                        "https://gdpr-info.eu/"
                        if k == "32016R0679"
                        else "https://artificialintelligenceact.eu/the-act/"
                    )
                    for k in ids
                ],
            ),
            web(
                "Wikipedia",
                "wikimedia",
                [
                    "https://en.wikipedia.org/wiki/"
                    + (
                        "General_Data_Protection_Regulation"
                        if k == "32016R0679"
                        else "Artificial_Intelligence_Act"
                    )
                    for k in ids
                ],
            ),
            *([mcp("regulations_ai")] if task == "eu_regulation" else []),
        )
    keys = ["BWBR0001840", "BWBR0005289"]
    yield pair(
        "nl_law",
        keys,
        [["grondwet"], ["burgerlijk wetboek boek 6"]],
        web("Wettenbank", "koop", [f"https://wetten.overheid.nl/{k}/" for k in keys]),
        web(
            "KOOP WTI",
            "koop",
            [
                f"https://repository.officiele-overheidspublicaties.nl/bwb/{k}/{k}.WTI"
                for k in keys
            ],
        ),
        web(
            "InView",
            "wolterskluwer",
            [
                "https://www.inview.nl/openCitation/idd5b247459d18f62e26c2ac9f700efdb3/grondwet",
                "https://www.inview.nl/openCitation/id56005436c4ff530be444014fc67c050a/burgerlijk-wetboek-boek-6-boek-6",
            ],
        ),
        web(
            "Lawreader",
            "lawreader",
            [f"https://wetten.lawreader.nl/bwb/{k}" for k in keys],
        ),
    )
    keys = ["ECLI:NL:HR:2019:2006", "ECLI:NL:HR:1965:AB7079"]
    yield pair(
        "nl_judgment",
        keys,
        [[k, "hoge raad"] for k in keys],
        web(
            "Rechtspraak",
            "rechtspraak",
            [f"https://data.rechtspraak.nl/uitspraken/content?id={k}" for k in keys],
        ),
        web(
            "InView",
            "wolterskluwer",
            [
                "https://www.inview.nl/document/id4353831af7344d9eaac0136e9c33d7f7/hr-20-12-2019-nr-19-00135",
                "https://www.inview.nl/document/id24219651105admusp4/hr-05-11-1965",
            ],
        ),
        web(
            "Lawreader",
            "lawreader",
            ["https://rechtspraak.lawreader.nl/ecli/" + quote(k) for k in keys],
        ),
        web(
            "Lexboost",
            "lexboost",
            [f"https://www.lexboost.com/rechtspraak/{k}" for k in keys],
        ),
        web(
            "Uitspraken.nl",
            "uitspraken",
            [
                f"https://www.uitspraken.nl/uitspraak/hoge-raad/civiel-recht/civiel-recht-overig/cassatie/{k.lower().replace(chr(58),chr(45))}"
                for k in keys
            ],
        ),
    )
    keys = ["stb-2023-89", "stb-2016-156"]
    yield pair(
        "nl_gazette",
        keys,
        [["omgevingswet"], ["omgevingswet"]],
        *[
            web(
                "Staatsblad " + ext,
                "koop",
                [f"https://zoek.officielebekendmakingen.nl/{k}.{ext}" for k in keys],
            )
            for ext in ("xml", "html")
        ],
        web(
            "Official publications",
            "koop",
            [f"https://www.officielebekendmakingen.nl/{k}.html" for k in keys],
        ),
    )
    keys = ["2021-01765", "2021-01766"]
    yield pair(
        "us_register",
        keys,
        [["protecting public health"], ["protecting the federal workforce"]],
        web(
            "Federal Register",
            "nara",
            [
                f"https://www.federalregister.gov/api/v1/documents/{k}.json"
                for k in keys
            ],
        ),
        web(
            "GovInfo",
            "gpo",
            [
                f"https://www.govinfo.gov/content/pkg/FR-2021-01-25/html/{k}.htm"
                for k in keys
            ],
        ),
        web(
            "American Presidency Project",
            "ucsb",
            [
                "https://www.presidency.ucsb.edu/documents/executive-order-13990-protecting-public-health-and-the-environment-and-restoring-science",
                "https://www.presidency.ucsb.edu/documents/executive-order-13991-protecting-the-federal-workforce-and-requiring-mask-wearing",
            ],
        ),
        web(
            "Federal Register web",
            "nara",
            [f"https://www.federalregister.gov/d/{k}" for k in keys],
        ),
    )
    keys = ["2024", "2022"]
    yield pair(
        "population",
        ["DEU " + k for k in keys],
        [["83516593"], ["83177813"]],
        web(
            "World Bank",
            "worldbank",
            [
                f"https://api.worldbank.org/v2/country/DEU/indicator/SP.POP.TOTL?format=json&date={k}"
                for k in keys
            ],
        ),
        web(
            "DBnomics",
            "dbnomics",
            [
                "https://api.db.nomics.world/v22/series/WB/WDI/DEU-SP.POP.TOTL?observations=1"
            ]
            * 2,
        ),
        web(
            "DataHub population",
            "datahub",
            [
                "https://raw.githubusercontent.com/datasets/population/master/data/population.csv"
            ]
            * 2,
        ),
        mcp("countrystats"),
    )
    keys = ["NL", "DE"]
    yield pair(
        "eurostat_population",
        [k + " 2023" for k in keys],
        [["17811291"], ["83118501"]],
        web(
            "Eurostat",
            "eu",
            [
                f"https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/demo_pjan?geo={k}&age=TOTAL&sex=T&time=2023"
                for k in keys
            ],
        ),
        web(
            "DBnomics",
            "dbnomics",
            [
                f"https://api.db.nomics.world/v22/series/Eurostat/demo_pjan/A.NR.TOTAL.T.{k}?observations=1"
                for k in keys
            ],
        ),
        web(
            "Eurostat SDMX",
            "eu",
            [
                f"https://ec.europa.eu/eurostat/api/dissemination/sdmx/2.1/data/demo_pjan/A.NR.TOTAL.T.{k}?startPeriod=2023&endPeriod=2023"
                for k in keys
            ],
        ),
    )
    keys = ["2023", "2024"]
    yield pair(
        "nl_cpi",
        keys,
        [["126.09"], ["130.31"]],
        *[
            web(
                "CBS " + api,
                "cbs",
                [
                    f"https://opendata.cbs.nl/{api}/OData/83131NED/TypedDataSet?$filter=Perioden%20eq%20%27{k}JJ00%27&$top=1"
                    for k in keys
                ],
            )
            for api in ("ODataApi", "ODataFeed")
        ],
        web(
            "CBS StatLine",
            "cbs",
            [
                "https://opendata.cbs.nl/ODataApi/OData/83131NED/TypedDataSet?$filter=Bestedingscategorieen%20eq%20%27T001112%20%20%27&$select=Perioden,CPI_1,Bestedingscategorieen"
            ]
            * 2,
        ),
    )
    keys = ["2024-01-02", "2024-01-03"]
    yield pair(
        "us_debt",
        keys,
        [["33990127522066.83"], ["33994219872567.85"]],
        web(
            "Fiscal Data",
            "treasury",
            [
                f"https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?filter=record_date:eq:{k}"
                for k in keys
            ],
        ),
        web(
            "Treasury CSV",
            "treasury",
            [
                f"https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?filter=record_date:eq:{k}&format=csv"
                for k in keys
            ],
        ),
        web(
            "Treasury XML",
            "treasury",
            [
                f"https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?filter=record_date:eq:{k}&format=xml"
                for k in keys
            ],
        ),
    )
    keys = ["USD", "GBP"]
    yield pair(
        "ecb_rate",
        keys,
        "ecb",
        web(
            "ECB",
            "ecb",
            [
                f"https://data-api.ecb.europa.eu/service/data/EXR/D.{k}.EUR.SP00.A?lastNObservations=1&format=csvdata"
                for k in keys
            ],
        ),
        web(
            "Frankfurter",
            "frankfurter",
            [
                f"https://api.frankfurter.dev/v1/latest?base=EUR&symbols={k}"
                for k in keys
            ],
        ),
        web(
            "DBnomics ECB",
            "dbnomics",
            [
                f"https://api.db.nomics.world/v22/series/ECB/EXR/D.{k}.EUR.SP00.A?observations=1"
                for k in keys
            ],
        ),
        web(
            "ECB daily XML",
            "ecb",
            ["https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"] * 2,
        ),
    )
    keys = ["EUR", "USD"]
    yield pair(
        "pln_rate",
        keys,
        "nbp",
        web(
            "NBP",
            "nbp",
            [
                f"https://api.nbp.pl/api/exchangerates/rates/a/{k.lower()}/?format=json"
                for k in keys
            ],
        ),
        web(
            "NBP table A",
            "nbp",
            ["https://api.nbp.pl/api/exchangerates/tables/a/?format=json"] * 2,
        ),
        web(
            "Frankfurter NBP",
            "frankfurter",
            [
                f"https://api.frankfurter.dev/v2/rate/{k}/PLN?providers=NBP"
                for k in keys
            ],
        ),
        mcp("nbp"),
    )
    keys = ["react", "django"]
    yield pair(
        "library_id",
        keys,
        [["react"], ["django"]],
        web(
            "Context7 search",
            "context7",
            [f"https://context7.com/api/v1/search?query={k}" for k in keys],
        ),
        web(
            "Context7 library pages",
            "context7",
            [
                "https://context7.com/facebook/react",
                "https://context7.com/django/django",
            ],
        ),
        mcp("context7"),
    )
    keys = ["Goldman Sachs", "JPMorgan Chase"]
    yield pair(
        "ny_entity",
        keys,
        [[k] for k in keys],
        web(
            "NY Department of State",
            "ny",
            [
                f"https://data.ny.gov/resource/n9v6-gdp6.json?$where=starts_with(current_entity_name,'{quote(k.upper())}')&$limit=10"
                for k in keys
            ],
        ),
        web(
            "OpenCorporates",
            "opencorporates",
            [f"https://opencorporates.com/companies/us_ny?q={quote(k)}" for k in keys],
        ),
        mcp("greyridge"),
    )
    keys = ["Volkswagen AG", "SAP SE"]
    yield pair(
        "company_search",
        keys,
        [["wolfsburg"], ["walldorf"]],
        web(
            "Wikipedia",
            "wikimedia",
            [
                "https://en.wikipedia.org/wiki/Volkswagen_Group",
                "https://en.wikipedia.org/wiki/SAP",
            ],
        ),
        web(
            "GLEIF",
            "gleif",
            [
                f"https://api.gleif.org/api/v1/lei-records?filter[entity.legalName]={quote(k)}&filter[entity.headquartersAddress.country]=DE&page[size]=100"
                for k in keys
            ],
        ),
        web(
            "DBpedia",
            "dbpedia",
            [
                "https://dbpedia.org/data/Volkswagen_Group.json",
                "https://dbpedia.org/data/SAP_SE.json",
            ],
        ),
        mcp("atlas"),
    )
    yield pair(
        "aws_regions",
        ["AWS Frankfurt", "AWS Tokyo"],
        [["eu-central-1"], ["ap-northeast-1"]],
        web(
            "AWS",
            "aws",
            [
                "https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-regions.html"
            ]
            * 2,
        ),
        web(
            "AWS SDK for JavaScript",
            "aws",
            [
                "https://raw.githubusercontent.com/aws/aws-sdk-js/master/lib/region_config_data.json"
            ]
            * 2,
        ),
        web(
            "Botocore",
            "aws",
            [
                "https://raw.githubusercontent.com/boto/botocore/develop/botocore/data/endpoints.json"
            ]
            * 2,
        ),
        web("CloudPing.info", "cloudping.info", ["https://www.cloudping.info/"] * 2),
        web("CloudPing.co", "cloudping.co", ["https://www.cloudping.co/"] * 2),
        mcp("aws"),
    )
    from registry import read_registry

    for task, slug, expected in [
        ("astro_docs", "astro", [["content collections"], ["client:load"]]),
        ("microsoft_docs", "mslearn", [["system.int32"], ["system.int64"]]),
        ("cloudflare_docs", "cfdocs", [["cpu", "limit"], ["cachettl", "60"]]),
    ]:
        s = next(s for s in read_registry()["servers"] if s["key"] == slug)
        calls = [s["anchor"], s["rotating"][0]]
        urls = [c["source"] for c in calls]
        yield pair(
            task,
            [next(iter(c["args"].values())) for c in calls],
            expected,
            web("Publisher pages", slug, urls),
            web(
                "Cloudflare Markdown",
                "cloudflare",
                ["https://markdown.new/" + u for u in urls],
            ),
            web("Defuddle", "defuddle", ["https://defuddle.md/" + u for u in urls]),
            mcp(slug),
        )
