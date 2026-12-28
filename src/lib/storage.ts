import { LearnerSet, SubTopic, Topic } from "@/types/revision";

const STORAGE_KEY = "revision_learner_sets_v1";

function normalizeSubTopic(raw: Partial<SubTopic>): SubTopic {
  return {
    id: raw.id || crypto.randomUUID(),
    title: raw.title || "Untitled sub-topic",
    description: raw.description || "",
    mastery: raw.mastery || "untested",
    userFlaggedWeak: Boolean(raw.userFlaggedWeak),
    scoreHistory: Array.isArray(raw.scoreHistory) ? raw.scoreHistory : [],
    keyTerms: Array.isArray(raw.keyTerms) ? raw.keyTerms : [],
    terms: Array.isArray(raw.terms) ? raw.terms : [],
    lastPracticedAt: raw.lastPracticedAt,
  };
}

function normalizeTopic(raw: Partial<Topic>): Topic {
  return {
    id: raw.id || crypto.randomUUID(),
    title: raw.title || "Untitled topic",
    description: raw.description || "",
    subTopics: Array.isArray(raw.subTopics)
      ? raw.subTopics.map(normalizeSubTopic)
      : [],
  };
}

function normalizeLearnerSet(raw: Partial<LearnerSet>): LearnerSet {
  const diagnosticQuestions = Array.isArray(raw.diagnosticQuestions)
    ? raw.diagnosticQuestions
    : [];
  const inferredGeneratedIds = Array.from(
    new Set(diagnosticQuestions.map((q) => q.subTopicId))
  );

  return {
    id: raw.id || crypto.randomUUID(),
    title: raw.title || "Untitled Set",
    level: raw.level || "",
    subject: raw.subject || "",
    examBoard: raw.examBoard,
    topicsInput: raw.topicsInput || "",
    sourceNotes: raw.sourceNotes,
    topics: Array.isArray(raw.topics) ? raw.topics.map(normalizeTopic) : [],
    diagnosticCompleted: Boolean(raw.diagnosticCompleted),
    diagnosticQuestions,
    diagnosticGeneratedSubTopicIds: Array.isArray(
      raw.diagnosticGeneratedSubTopicIds
    )
      ? raw.diagnosticGeneratedSubTopicIds
      : inferredGeneratedIds,
    diagnosticIndex:
      typeof raw.diagnosticIndex === "number" ? raw.diagnosticIndex : 0,
    attempts: Array.isArray(raw.attempts) ? raw.attempts : [],
    examAttempts: Array.isArray(raw.examAttempts) ? raw.examAttempts : [],
    preloadedExamScenarios: Array.isArray(raw.preloadedExamScenarios)
      ? raw.preloadedExamScenarios
      : [],
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

export function loadLearnerSets(): LearnerSet[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeLearnerSet);
  } catch {
    return [];
  }
}

export function saveLearnerSets(sets: LearnerSet[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sets));
  } catch (error) {
    console.error("Failed to save learner sets to localStorage:", error);
  }
}

export function getLearnerSetById(id: string): LearnerSet | null {
  const sets = loadLearnerSets();
  return sets.find((s) => s.id === id) ?? null;
}

export function upsertLearnerSet(updated: LearnerSet): LearnerSet[] {
  const sets = loadLearnerSets();
  const idx = sets.findIndex((s) => s.id === updated.id);
  const next = [...sets];
  const timestamped: LearnerSet = normalizeLearnerSet({
    ...updated,
    updatedAt: new Date().toISOString(),
  });
  if (idx >= 0) {
    next[idx] = timestamped;
  } else {
    next.unshift(timestamped);
  }
  saveLearnerSets(next);
  return next;
}

export function deleteLearnerSet(id: string): LearnerSet[] {
  const sets = loadLearnerSets().filter((s) => s.id !== id);
  saveLearnerSets(sets);
  return sets;
}
