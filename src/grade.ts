import type { DepthRun, DepthServer } from "./depth";
import { gradeFor } from "./engine/score";
import type { AuditIndex, Grade } from "./engine/types";

export const MIN_FACTS = 30;
export const MAX_AGE_DAYS = 30;
export const NOT_GRADED = "Not graded: fewer than 30 questions tested";

/** Share of all depth questions handled correctly, made-up inputs included. Null when the test cannot carry a grade. */
export function depthPercent(s: DepthServer | undefined): { percent: number; questions: number } | null {
  const x = s?.status === "tested" ? s.summary : null;
  if (!x) return null;
  const facts = x.correct + x.wrong + x.no_answer;
  if (facts < MIN_FACTS) return null;
  const questions = facts + x.invented + x.correct_unknown;
  return { percent: Math.floor((100 * (x.correct + x.correct_unknown)) / questions), questions };
}

/** A letter follows the lower of the daily composite and the depth test. Without a recent depth test there is no letter. */
export function applyGrades(audit: AuditIndex, depth: DepthRun | null): void {
  const age = depth ? (Date.parse(audit.audit.started_at) - Date.parse(depth.started_at)) / 86400000 : Infinity;
  for (const s of audit.servers) {
    const d = age <= MAX_AGE_DAYS ? depthPercent(depth!.servers.find((x) => x.server === s.slug)) : null;
    const grade: Grade | null = d ? gradeFor(Math.min(s.score, d.percent)) : null;
    s.grade = grade;
    s.grade_note = d
      ? `Lower of the daily score (${s.score}) and the depth test (${d.percent}% of ${d.questions} questions, ${depth!.started_at.slice(0, 10)})`
      : NOT_GRADED;
  }
}
