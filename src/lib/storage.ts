import { LearnerSet, SubTopic, Topic } from "@/types/revision";

const STORAGE_KEY = "revision_learner_sets_v1";
const DELETED_SETS_KEY = "revision_deleted_sets_v1";
const ACCOUNT_SESSION_KEY = "revision_sync_account_v1";

export interface SyncAccountSession {
  username: string;
  password: string;
  lastSyncedAt?: string;
}

export type SyncState = "idle" | "syncing" | "synced" | "error";

let debounceSyncTimer: ReturnType<typeof setTimeout> | null = null;
let currentSyncState: SyncState = "idle";
let lastSyncError: string | null = null;

function emitSetsUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("revision:sets-updated"));
  }
}

function setSyncStatus(state: SyncState, errorMsg: string | null = null) {
  currentSyncState = state;
  lastSyncError = errorMsg;
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("revision:sync-status", {
        detail: { state, error: errorMsg },
      })
    );
  }
}

export function getSyncStatus(): { state: SyncState; error: string | null } {
  return { state: currentSyncState, error: lastSyncError };
}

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

export function normalizeLearnerSet(raw: Partial<LearnerSet>): LearnerSet {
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
    diagnosticSkippedIds: Array.isArray(raw.diagnosticSkippedIds)
      ? raw.diagnosticSkippedIds
      : [],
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

export function loadDeletedSetIds(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(DELETED_SETS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveDeletedSetIds(deleted: Record<string, string>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DELETED_SETS_KEY, JSON.stringify(deleted));
  } catch {
    // ignore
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
  scheduleAutoSync();
  return next;
}

export function deleteLearnerSet(id: string): LearnerSet[] {
  const sets = loadLearnerSets().filter((s) => s.id !== id);
  saveLearnerSets(sets);

  const deleted = loadDeletedSetIds();
  deleted[id] = new Date().toISOString();
  saveDeletedSetIds(deleted);

  scheduleAutoSync();
  return sets;
}

// --- Cloud Account Session & Sync ---
export function loadAccountSession(): SyncAccountSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ACCOUNT_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SyncAccountSession;
    return parsed?.username && parsed?.password ? parsed : null;
  } catch {
    return null;
  }
}

export function saveAccountSession(session: SyncAccountSession | null): void {
  if (typeof window === "undefined") return;
  if (!session) {
    window.localStorage.removeItem(ACCOUNT_SESSION_KEY);
    setSyncStatus("idle", null);
    return;
  }
  window.localStorage.setItem(ACCOUNT_SESSION_KEY, JSON.stringify(session));
}

export function scheduleAutoSync(delayMs = 1800): void {
  if (typeof window === "undefined") return;
  const session = loadAccountSession();
  if (!session) return;

  if (debounceSyncTimer) {
    clearTimeout(debounceSyncTimer);
  }
  debounceSyncTimer = setTimeout(() => {
    syncAccountNow().catch(() => {
      // Status is already emitted inside syncAccountNow
    });
  }, delayMs);
}

export async function authenticateOrSyncAccount(
  action: "register" | "login" | "sync",
  username: string,
  password: string
): Promise<LearnerSet[]> {
  setSyncStatus("syncing", null);
  try {
    const res = await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        username,
        password,
        sets: loadLearnerSets(),
        deletedSetIds: loadDeletedSetIds(),
      }),
    });

    const data = (await res.json()) as {
      username?: string;
      sets?: LearnerSet[];
      deletedSetIds?: Record<string, string>;
      syncedAt?: string;
      error?: string;
    };

    if (!res.ok) {
      throw new Error(data.error || `Sync failed (HTTP ${res.status}).`);
    }

    const normalizedSets = (data.sets || []).map(normalizeLearnerSet);
    saveLearnerSets(normalizedSets);
    if (data.deletedSetIds) {
      saveDeletedSetIds(data.deletedSetIds);
    }

    saveAccountSession({
      username: data.username || username.trim().toLowerCase(),
      password,
      lastSyncedAt: data.syncedAt || new Date().toISOString(),
    });

    setSyncStatus("synced", null);
    emitSetsUpdated();
    return normalizedSets;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to sync.";
    setSyncStatus("error", msg);
    throw err;
  }
}

export async function syncAccountNow(): Promise<LearnerSet[] | null> {
  const session = loadAccountSession();
  if (!session) return null;
  return authenticateOrSyncAccount(
    "sync",
    session.username,
    session.password
  );
}

// --- Offline File Backup / Device Transfer ---
export function exportSetsAsJsonBlob(): Blob {
  const payload = {
    exportedAt: new Date().toISOString(),
    version: 1,
    sets: loadLearnerSets(),
  };
  return new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
}

export function importSetsFromJsonString(jsonText: string): LearnerSet[] {
  const parsed = JSON.parse(jsonText) as
    | LearnerSet[]
    | { sets?: LearnerSet[] };
  const incomingRaw = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.sets)
    ? parsed.sets
    : null;

  if (!incomingRaw) {
    throw new Error("Invalid backup file: no learner sets array found.");
  }

  const incoming = incomingRaw.map(normalizeLearnerSet);
  const current = loadLearnerSets();
  const byId = new Map<string, LearnerSet>();

  for (const s of [...current, ...incoming]) {
    const existing = byId.get(s.id);
    if (!existing || (s.updatedAt || "") >= (existing.updatedAt || "")) {
      byId.set(s.id, s);
    }
  }

  const merged = Array.from(byId.values()).sort((a, b) =>
    (b.updatedAt || "").localeCompare(a.updatedAt || "")
  );

  saveLearnerSets(merged);
  emitSetsUpdated();
  scheduleAutoSync(500);
  return merged;
}
