export const notice =
  "Selected editions and cases only. Verify governing law, effective date, amendments, exceptions and subsequent decisions with the publisher. This is issue spotting, not a legal opinion.";
export const editions = {
  bw6: ["NL", "Burgerlijk Wetboek Boek 6", "2026-12-09"],
  bw3: ["NL", "Burgerlijk Wetboek Boek 3", "2025-07-01"],
  awb: ["NL", "Algemene wet bestuursrecht", "2026-12-17"],
  aw: ["NL", "Auteurswet", "2026-01-01"],
  gdpr: ["EU", "GDPR", "02016R0679-20160504, EN"],
  aia: ["EU", "AI Act", "32024R1689 as published, EN"],
  usc17: ["US", "17 USC · Copyright", "119-162 except 119-155"],
  usc05: [
    "US",
    "5 USC · Government Organization and Employees",
    "119-162 except 119-155",
  ],
} as const;
const nl = "https://uitspraken.rechtspraak.nl/details?id=";
const eu = "https://publications.europa.eu/resource/cellar/";
const us = "https://www.supremecourt.gov/opinions/";
function decision(
  id: string,
  court: string,
  date: string,
  title: string,
  pinpoint: string,
  holding: string,
  limit: string,
  related: string[],
  url: string,
) {
  return { id, court, date, title, pinpoint, holding, limit, related, url };
}
export const cases = [
  decision(
    "ECLI:NL:HR:1965:AB7079",
    "Hoge Raad",
    "1965-11-05",
    "Kelderluik",
    "Reasoning on the second complaint",
    "An open cellar hatch posed a foreseeable risk to inattentive visitors. Weigh expected inattention, accident likelihood, severity and the burden of precautions together.",
    "Predates the current BW. Compare actual visibility and feasible safeguards. Danger alone does not establish liability.",
    ["bw6/162", "bw6/163"],
    nl + "ECLI:NL:HR:1965:AB7079",
  ),
  decision(
    "ECLI:NL:HR:2019:2006",
    "Hoge Raad",
    "2019-12-20",
    "Urgenda",
    "§§ 5.9, 7.5 and 8",
    "The Court upheld the order for the Dutch State to reduce greenhouse gas emissions by at least 25% by end 2020 against 1990 levels under ECHR Articles 2 and 8.",
    "State duties and collective standing under the then applicable procedure. Do not transpose the target to a company or use the present standing provision retroactively.",
    ["bw3/305a"],
    nl + "ECLI:NL:HR:2019:2006",
  ),
  decision(
    "ECLI:NL:RVS:2020:899",
    "Afdeling bestuursrechtspraak",
    "2020-04-01",
    "Privacy damages",
    "§§ 29–39",
    "The Division rejected the damages request. The alleged infringement alone did not establish the claimed personal injury.",
    "Read alongside subsequent C-300/21. A national seriousness threshold cannot restrict GDPR compensation.",
    ["bw6/106", "gdpr/82"],
    nl + "ECLI:NL:RVS:2020:899",
  ),
  decision(
    "C-300/21",
    "CJEU",
    "2023-05-04",
    "Österreichische Post",
    "§§ 32–42 and operative part",
    "Infringement, damage and causation are cumulative. Non-material harm need not reach a minimum gravity.",
    "Evidence of harm remains necessary. National rules on quantification must respect effectiveness and equivalence.",
    ["gdpr/82"],
    eu + "b3fcbc6d-ea58-11ed-a05c-01aa75ed71a1.0006.05/DOC_1",
  ),
  decision(
    "C-340/21",
    "CJEU",
    "2023-12-14",
    "Natsionalna agentsia za prihodite",
    "Operative points 1–5",
    "An intrusion alone does not establish inadequate security. The controller must demonstrate appropriate measures. Well-founded fear of misuse can itself constitute harm.",
    "Check the actual risk, the measures and evidence of fear. A third party attack does not automatically exempt a controller.",
    ["gdpr/32", "gdpr/82"],
    eu + "4ee050f1-9a62-11ee-b164-01aa75ed71a1.0007.05/DOC_1",
  ),
  decision(
    "C-311/18",
    "CJEU",
    "2020-07-16",
    "Schrems II",
    "Operative part",
    "The Court invalidated the Privacy Shield decision. Standard clauses require an assessment of effective protection in the destination country.",
    "Historical framework. Verify any later adequacy decision and the recipient’s coverage separately.",
    ["gdpr/45", "gdpr/46"],
    eu + "d17ef5a0-c749-11ea-adf7-01aa75ed71a1.0001.01/DOC_1",
  ),
  decision(
    "510 US 569",
    "US Supreme Court",
    "1994-03-07",
    "Campbell v. Acuff-Rose",
    "510 US 569, 578–594",
    "Parody may justify borrowing to evoke the original. Commercial character alone does not decide fair use.",
    "Remanded for further analysis. Distinguish commentary on the original from an unrelated use and assess market substitution.",
    ["usc17/107"],
    "https://www.govinfo.gov/content/pkg/USREPORTS-510/pdf/USREPORTS-510-569.pdf",
  ),
  decision(
    "18-956",
    "US Supreme Court",
    "2021-04-05",
    "Google v. Oracle",
    "Opinion parts IV–V",
    "The particular reuse of API declaring code to allow programmers to use familiar calls on a new platform was fair use.",
    "Copyrightability was assumed. Compare the function, amount and market before extending the reasoning to other software.",
    ["usc17/107"],
    us + "20pdf/18-956_d18f.pdf",
  ),
  decision(
    "21-869",
    "US Supreme Court",
    "2023-05-18",
    "Warhol Foundation v. Goldsmith",
    "Opinion part II",
    "The similar commercial purpose of licensing an image to illustrate a magazine story weighed against the Foundation on factor one.",
    "Specific license and first factor only. A change in visual meaning alone does not resolve other uses.",
    ["usc17/107"],
    us + "22pdf/21-869_87ad.pdf",
  ),
];
type Question = [key: string, question: string, yes: string, no: string];
type Issue = {
  id: string;
  title: string;
  refs: string[];
  questions: Question[];
};
export const issues: Issue[] = [
  {
    id: "nl_hazard",
    title: "NL · Hazard and civil liability",
    refs: ["bw6/162", "bw6/163", "bw6/101"],
    questions: [
      [
        "foreseeable",
        "Could a visitor reasonably overlook the hazard?",
        "Examine expected inattention and accident likelihood.",
        "Check warnings and visibility.",
      ],
      [
        "severe",
        "Was serious injury plausible?",
        "Stronger reason for precautions.",
        "Consider frequency even for minor injuries.",
      ],
      [
        "preventable",
        "Were simple safeguards omitted?",
        "Compare cost and effectiveness of safeguards.",
        "Document alternative safeguards and burden.",
      ],
      [
        "attribution",
        "Is the conduct attributable to the defendant?",
        "Record the basis for attribution.",
        "Attribution is an obstacle under 162(3).",
      ],
      [
        "damage",
        "Was damage suffered?",
        "Document loss.",
        "Damage element missing for compensation.",
      ],
      [
        "causal",
        "Did the conduct cause this loss?",
        "Check other causes and own contribution.",
        "Causation obstacle.",
      ],
      [
        "protected",
        "Does the norm protect against this loss?",
        "Record the protected interest.",
        "Check the relativity rule in 163.",
      ],
    ],
  },
  {
    id: "nl_objection",
    title: "NL · Administrative objection timing",
    refs: ["awb/6:7", "awb/6:8", "awb/6:9", "awb/6:10", "awb/6:11"],
    questions: [
      [
        "ordinary",
        "Does the ordinary Awb period govern?",
        "Check the six-week period.",
        "Find the special period before calculating.",
      ],
      [
        "notice",
        "Was notice given in the prescribed manner?",
        "Verify the start under 6:8 and exceptions.",
        "Start date unresolved.",
      ],
      [
        "within",
        "Was it received within the applicable window?",
        "Supports timeliness if the dates are correct.",
        "Check premature filing, postal dispatch and excusable delay under 6:9–11.",
      ],
    ],
  },
  {
    id: "eu_privacy",
    title: "EU · GDPR damages",
    refs: ["gdpr/2", "gdpr/3", "gdpr/82", "gdpr/99"],
    questions: [
      [
        "scope",
        "Do material and territorial scope both apply?",
        "Document the processing and EU nexus.",
        "Resolve scope before applying Article 82.",
      ],
      [
        "period",
        "Did the relevant processing occur from 25 May 2018?",
        "Check the applicable version.",
        "Check the prior regime and any continuing processing.",
      ],
      [
        "breach",
        "Is a GDPR infringement established?",
        "Identify the violated provision.",
        "Infringement element missing.",
      ],
      [
        "harm",
        "Is material or non-material harm supported?",
        "Document evidence without a minimum gravity test.",
        "A breach alone is insufficient. Check substantiated fear.",
      ],
      [
        "cause",
        "Did that infringement cause the harm?",
        "Preserve evidence linking harm to processing.",
        "Causal link missing.",
      ],
      [
        "responsibility",
        "Does Article 82(2) cover this defendant?",
        "Review the exemption in 82(3).",
        "Check controller involvement or processor-specific duties and instructions.",
      ],
    ],
  },
  {
    id: "us_fair_use",
    title: "US · Fair use",
    refs: ["usc17/107", "usc17/106"],
    questions: [
      [
        "purpose",
        "Does the specific use serve a different purpose?",
        "Potential support. Weigh commercial context too.",
        "Similar purpose may count against, especially in competing licenses.",
      ],
      [
        "creative",
        "Is the work highly creative?",
        "Nature may weigh against.",
        "Factual character may support use.",
      ],
      [
        "amount",
        "Was borrowing limited to what the purpose required?",
        "Consider qualitative importance too.",
        "Excess borrowing may weigh against.",
      ],
      [
        "market",
        "Would it substitute in an actual or plausible licensing market?",
        "Potential market harm weighs against.",
        "Check evidence of markets and effects of widespread use.",
      ],
    ],
  },
];
export function assess(id: unknown, facts: unknown = {}) {
  const issue = issues.find((x) => x.id === id);
  if (!issue || !facts || typeof facts !== "object" || Array.isArray(facts))
    return;
  const values = facts as Record<string, unknown>;
  if (
    Object.entries(values).some(
      ([k, v]) =>
        typeof v !== "boolean" || !issue.questions.some((q) => q[0] === k),
    )
  )
    return;
  const missing = issue.questions
    .filter(([key]) => !Object.hasOwn(values, key))
    .map(([key, question]) => ({ key, question }));
  const analysis = issue.questions.flatMap(([key, question, yes, no]) =>
    Object.hasOwn(values, key)
      ? [
          {
            key,
            question,
            answer: values[key],
            implication: values[key] ? yes : no,
          },
        ]
      : [],
  );
  return {
    issue: id,
    status: missing.length ? "incomplete" : "requires_legal_review",
    missing,
    analysis,
    refs: issue.refs,
    cases: cases
      .filter((c) => c.related.some((r) => issue.refs.includes(r)))
      .map((c) => c.id),
    notice,
  };
}
