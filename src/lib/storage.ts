import { LearnerSet } from "@/types/revision";

const STORAGE_KEY = "revision_learner_sets_v1";

export function loadLearnerSets(): LearnerSet[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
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
  const timestamped: LearnerSet = {
    ...updated,
    updatedAt: new Date().toISOString(),
  };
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
