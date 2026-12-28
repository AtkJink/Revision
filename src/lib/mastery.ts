import { LearnerSet, MasteryStatus, SubTopic } from "@/types/revision";

export function computeMasteryAfterAttempt(
  subTopic: SubTopic,
  percentage: number,
  maxMarks: number,
  mode: "diagnostic" | "revision" | "exam"
): MasteryStatus {
  const updatedScores = [...subTopic.scoreHistory, percentage];

  if (mode === "diagnostic") {
    // Aggregate across all diagnostic scores so far for this sub-topic (e.g. ~5 questions)
    const recentDiagnostic = updatedScores.slice(-5);
    const avg =
      recentDiagnostic.reduce((sum, val) => sum + val, 0) /
      recentDiagnostic.length;

    if (subTopic.userFlaggedWeak) {
      return avg < 55 ? "struggling" : "developing";
    }
    if (avg < 50) return "struggling";
    if (avg < 75) return "developing";
    return "strong";
  }

  // Adaptive revision or exam mode
  if (subTopic.userFlaggedWeak && percentage < 80) {
    return "struggling";
  }

  const recentTwo = updatedScores.slice(-2);
  const twoStrongInARow =
    recentTwo.length >= 2 && recentTwo.every((score) => score >= 80);
  const highMarkMastery =
    maxMarks >= 5 && percentage >= 85 && updatedScores.length >= 2;

  if (twoStrongInARow || highMarkMastery) {
    return "mastered";
  }

  if (percentage >= 75) return "strong";
  if (percentage >= 50) return "developing";
  return "struggling";
}

export function getSubTopicPriority(subTopic: SubTopic): number {
  if (subTopic.userFlaggedWeak && subTopic.mastery !== "mastered") return 0;
  switch (subTopic.mastery) {
    case "struggling":
      return 1;
    case "developing":
      return 2;
    case "untested":
      return 3;
    case "strong":
      return 4;
    case "mastered":
      return 5;
  }
}

export function getSetProgress(set: LearnerSet) {
  const allSubTopics = set.topics.flatMap((t) => t.subTopics);
  const total = allSubTopics.length;
  const mastered = allSubTopics.filter((s) => s.mastery === "mastered").length;
  const strong = allSubTopics.filter((s) => s.mastery === "strong").length;
  const struggling = allSubTopics.filter(
    (s) =>
      s.mastery === "struggling" ||
      (s.userFlaggedWeak && s.mastery !== "mastered")
  ).length;
  const developing = allSubTopics.filter(
    (s) => s.mastery === "developing" && !s.userFlaggedWeak
  ).length;
  const untested = allSubTopics.filter((s) => s.mastery === "untested").length;

  const completionPercent =
    total === 0 ? 0 : Math.round(((mastered + strong * 0.6) / total) * 100);

  const allTerms = allSubTopics.flatMap((s) => s.terms || []);
  const totalTerms = allTerms.length;
  const masteredTerms = allTerms.filter((t) => t.mastery === "mastered").length;

  return {
    total,
    mastered,
    strong,
    struggling,
    developing,
    untested,
    completionPercent,
    totalTerms,
    masteredTerms,
  };
}

export const MASTERY_LABELS: Record<
  MasteryStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  untested: {
    label: "Untested",
    badgeClass: "bg-zinc-800/90 text-zinc-300 border-zinc-700",
    dotClass: "bg-zinc-500",
  },
  struggling: {
    label: "Needs Work",
    badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/30",
    dotClass: "bg-rose-400",
  },
  developing: {
    label: "Developing",
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    dotClass: "bg-amber-400",
  },
  strong: {
    label: "Strong",
    badgeClass: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    dotClass: "bg-sky-400",
  },
  mastered: {
    label: "Mastered",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    dotClass: "bg-emerald-400",
  },
};
