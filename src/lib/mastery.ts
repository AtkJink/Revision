import { LearnerSet, MasteryStatus, SubTopic } from "@/types/revision";

export function computeMasteryAfterAttempt(
  subTopic: SubTopic,
  percentage: number,
  maxMarks: number,
  mode: "diagnostic" | "revision"
): MasteryStatus {
  const updatedScores = [...subTopic.scoreHistory, percentage];

  if (mode === "diagnostic") {
    if (subTopic.userFlaggedWeak) {
      return percentage < 50 ? "struggling" : "developing";
    }
    if (percentage < 50) return "struggling";
    if (percentage < 75) return "developing";
    return "strong";
  }

  // Adaptive revision mode
  if (subTopic.userFlaggedWeak && percentage < 80) {
    return "struggling";
  }

  const recentTwo = updatedScores.slice(-2);
  const twoStrongInARow =
    recentTwo.length >= 2 && recentTwo.every((score) => score >= 80);
  const highMarkMastery = maxMarks >= 5 && percentage >= 85;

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
    (s) => s.mastery === "struggling" || s.userFlaggedWeak
  ).length;
  const developing = allSubTopics.filter(
    (s) => s.mastery === "developing"
  ).length;
  const untested = allSubTopics.filter((s) => s.mastery === "untested").length;

  const completionPercent =
    total === 0 ? 0 : Math.round(((mastered + strong * 0.6) / total) * 100);

  return {
    total,
    mastered,
    strong,
    struggling,
    developing,
    untested,
    completionPercent,
  };
}

export const MASTERY_LABELS: Record<
  MasteryStatus,
  { label: string; badgeClass: string }
> = {
  untested: {
    label: "Untested",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
  struggling: {
    label: "Needs Work",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  },
  developing: {
    label: "Developing",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
  },
  strong: {
    label: "Strong",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  mastered: {
    label: "Mastered",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
};
