import type { Grade, GatedStatus } from "./types";

const GRADE_FILL: Record<Grade, string> = {
  A: "#1b4332",
  B: "#3d5a3d",
  C: "#8a6d1f",
  D: "#9a4a16",
  F: "#8c1d1d",
};

function xml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function gradeBadgeSvg(slug: string, grade: Grade | null, score: number): string {
  const label = "SourceAudit";
  const value = grade ? `${grade} ${score}` : "Not graded";
  const left = 86;
  const right = grade ? 58 : 80;
  const w = left + right;
  const fill = grade ? GRADE_FILL[grade] : "#5c5852";
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${xml(label)}: ${xml(value)}">
  <title>${xml(label)} ${xml(slug)} ${xml(value)}</title>
  <rect width="${left}" height="20" fill="#161410"/>
  <rect x="${left}" width="${right}" height="20" fill="${fill}"/>
  <rect width="${w}" height="20" fill="none" stroke="#161410" stroke-width="1"/>
  <text x="8" y="14" fill="#f3efe6" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">${xml(label)}</text>
  <text x="${left + right / 2}" y="14" text-anchor="middle" fill="#f3efe6" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11" font-weight="700">${xml(value)}</text>
</svg>
`;
}

export function gatedBadgeSvg(slug: string, status: GatedStatus): string {
  const label = "SourceAudit";
  const value = status === "auth_gated" ? "Gated" : status === "handshake_ok_unscored" ? "N/A" : "Down";
  const left = 86;
  const right = 52;
  const w = left + right;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${xml(label)}: ${xml(value)}">
  <title>${xml(label)} ${xml(slug)} ${xml(value)}</title>
  <rect width="${left}" height="20" fill="#161410"/>
  <rect x="${left}" width="${right}" height="20" fill="#5c5852"/>
  <rect width="${w}" height="20" fill="none" stroke="#161410" stroke-width="1"/>
  <text x="8" y="14" fill="#f3efe6" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">${xml(label)}</text>
  <text x="${left + right / 2}" y="14" text-anchor="middle" fill="#f3efe6" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11" font-weight="700">${xml(value)}</text>
</svg>
`;
}
