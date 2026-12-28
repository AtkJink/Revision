"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  LearnerSet,
  Question,
  QuestionAttempt,
  SubTopic,
} from "@/types/revision";
import { getLearnerSetById, upsertLearnerSet } from "@/lib/storage";
import { safePostJson } from "@/lib/api-client";
import {
  computeMasteryAfterAttempt,
  getSetProgress,
  getSubTopicPriority,
  MASTERY_LABELS,
} from "@/lib/mastery";
import {
  ActivityMatrixItem,
  AiActivityVisualizer,
} from "@/components/AiActivityVisualizer";
import { WrittenQuestionCard } from "@/components/WrittenQuestionCard";
import { TerminologyView } from "@/components/TerminologyView";
import { ExamPracticeView } from "@/components/ExamPracticeView";
import {
  ArrowLeft,
  BookA,
  CheckCircle2,
  ClipboardList,
  FileText,
  Flag,
  History,
  Layers,
  Play,
  RotateCcw,
  Sparkles,
  Target,
} from "lucide-react";

type Tab =
  | "checklist"
  | "diagnostic"
  | "terminology"
  | "revision"
  | "exam"
  | "history";

const VALID_TABS: Tab[] = [
  "checklist",
  "diagnostic",
  "terminology",
  "revision",
  "exam",
  "history",
];

// Keep up to 10 unanswered questions (2 sub-topics) buffered ahead while answering
const PREFETCH_BUFFER_QUESTIONS = 10;

export default function LearnerSetPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen p-12 text-center text-sm text-zinc-500">
          Loading workspace...
        </div>
      }
    >
      <LearnerSetContent />
    </Suspense>
  );
}

function LearnerSetContent() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();

  const [set, setSet] = useState<LearnerSet | null>(null);
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("checklist");
  const [termFilterSubTopicId, setTermFilterSubTopicId] = useState<
    string | null
  >(null);

  // Foreground & background chunked generation states
  const [generatingDiagnostic, setGeneratingDiagnostic] = useState(false);
  const [pausingDiagnostic, setPausingDiagnostic] = useState(false);
  const pauseDiagnosticRef = useRef(false);
  const [diagnosticMatrix, setDiagnosticMatrix] = useState<
    ActivityMatrixItem[]
  >([]);
  const [showDiagnosticQuizRunner, setShowDiagnosticQuizRunner] =
    useState(false);

  // Non-clashing background prefetch lock
  const [isGradingAnswer, setIsGradingAnswer] = useState(false);
  const [backgroundPrefetchingSub, setBackgroundPrefetchingSub] = useState<
    string | null
  >(null);
  const prefetchInFlightRef = useRef(false);

  // Adaptive revision states
  const [loadingRevision, setLoadingRevision] = useState(false);
  const [revisionMatrix, setRevisionMatrix] = useState<ActivityMatrixItem[]>(
    []
  );
  const [revisionQuestions, setRevisionQuestions] = useState<Question[]>([]);
  const [revisionIndex, setRevisionIndex] = useState(0);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const requestedTab = searchParams?.get("tab") as Tab | null;
    const frame = requestAnimationFrame(() => {
      if (params?.id) {
        const loaded = getLearnerSetById(params.id);
        setSet(loaded);
        if (
          loaded &&
          loaded.diagnosticQuestions.length > loaded.diagnosticIndex
        ) {
          setShowDiagnosticQuizRunner(true);
        }
      }
      if (requestedTab && VALID_TABS.includes(requestedTab)) {
        setActiveTab(requestedTab);
      }
      setMounted(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [params?.id, searchParams]);

  const updateSetFunctional = useCallback(
    (updater: (prev: LearnerSet) => LearnerSet) => {
      setSet((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        upsertLearnerSet(next);
        return next;
      });
    },
    []
  );

  const progress = useMemo(() => (set ? getSetProgress(set) : null), [set]);

  const allSubTopics = useMemo(() => {
    if (!set) return [];
    return set.topics.flatMap((t) =>
      t.subTopics.map((s) => ({ ...s, topicTitle: t.title }))
    );
  }, [set]);

  const ungeneratedDiagnosticSubs = useMemo(() => {
    if (!set) return [];
    const generatedIds = new Set(set.diagnosticGeneratedSubTopicIds || []);
    return allSubTopics.filter((s) => !generatedIds.has(s.id));
  }, [set, allSubTopics]);

  const weakSubTopics = useMemo(() => {
    return allSubTopics
      .filter((s) => s.mastery !== "mastered")
      .sort((a, b) => getSubTopicPriority(a) - getSubTopicPriority(b));
  }, [allSubTopics]);

  /**
   * Polite, non-clashing background prefetcher:
   * Only runs while the user is actively sitting the Initialisation Quiz,
   * keeps a 2-sub-topic buffer ahead (so zero tokens are wasted if they stop early),
   * and yields immediately whenever `isGradingAnswer` is true so it NEVER clashes with marking!
   */
  useEffect(() => {
    if (
      activeTab !== "diagnostic" ||
      !showDiagnosticQuizRunner ||
      generatingDiagnostic ||
      isGradingAnswer ||
      prefetchInFlightRef.current ||
      !set
    ) {
      return;
    }

    const unansweredReady =
      set.diagnosticQuestions.length - set.diagnosticIndex;
    if (
      unansweredReady >= PREFETCH_BUFFER_QUESTIONS ||
      ungeneratedDiagnosticSubs.length === 0
    ) {
      return;
    }

    const nextSub = ungeneratedDiagnosticSubs[0];
    prefetchInFlightRef.current = true;

    const timer = setTimeout(async () => {
      setBackgroundPrefetchingSub(nextSub.title);
      try {
        const res = await safePostJson<{ questions: Question[] }>(
          "/api/generate-questions",
          {
            level: set.level,
            subject: set.subject,
            examBoard: set.examBoard,
            mode: "diagnostic",
            questionsPerSubTopic: 5,
            subTopics: [
              {
                id: nextSub.id,
                title: nextSub.title,
                topicTitle: nextSub.topicTitle,
                description: nextSub.description,
                keyTerms: nextSub.keyTerms,
                mastery: nextSub.mastery,
              },
            ],
          },
          { maxRetries: 2 }
        );

        const newQuestions = res.questions || [];
        updateSetFunctional((prev) => {
          if ((prev.diagnosticGeneratedSubTopicIds || []).includes(nextSub.id)) {
            return prev;
          }
          return {
            ...prev,
            diagnosticQuestions: [
              ...prev.diagnosticQuestions,
              ...newQuestions,
            ],
            diagnosticGeneratedSubTopicIds: [
              ...(prev.diagnosticGeneratedSubTopicIds || []),
              nextSub.id,
            ],
          };
        });
      } catch {
        // Silent in background; foreground or next cycle will handle if needed
      } finally {
        prefetchInFlightRef.current = false;
        setBackgroundPrefetchingSub(null);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
    };
  }, [
    activeTab,
    showDiagnosticQuizRunner,
    generatingDiagnostic,
    isGradingAnswer,
    set,
    ungeneratedDiagnosticSubs,
    updateSetFunctional,
  ]);

  function toggleFlagWeak(topicId: string, subTopicId: string) {
    updateSetFunctional((prev) => ({
      ...prev,
      topics: prev.topics.map((t) =>
        t.id !== topicId
          ? t
          : {
              ...t,
              subTopics: t.subTopics.map((s) =>
                s.id !== subTopicId
                  ? s
                  : {
                      ...s,
                      userFlaggedWeak: !s.userFlaggedWeak,
                      mastery:
                        !s.userFlaggedWeak &&
                        (s.mastery === "strong" || s.mastery === "mastered")
                          ? "struggling"
                          : s.mastery,
                    }
              ),
            }
      ),
    }));
  }

  function toggleManualMastered(topicId: string, subTopicId: string) {
    updateSetFunctional((prev) => ({
      ...prev,
      topics: prev.topics.map((t) =>
        t.id !== topicId
          ? t
          : {
              ...t,
              subTopics: t.subTopics.map((s) =>
                s.id !== subTopicId
                  ? s
                  : {
                      ...s,
                      mastery:
                        s.mastery === "mastered" ? "developing" : "mastered",
                      userFlaggedWeak:
                        s.mastery === "mastered" ? s.userFlaggedWeak : false,
                    }
              ),
            }
      ),
    }));
  }

  async function generateDiagnosticChunks(
    maxChunksToRun?: number,
    autoOpenRunnerAfterFirst = false
  ) {
    if (!set || ungeneratedDiagnosticSubs.length === 0) return;

    const targets = maxChunksToRun
      ? ungeneratedDiagnosticSubs.slice(0, maxChunksToRun)
      : ungeneratedDiagnosticSubs;

    setGeneratingDiagnostic(true);
    setPausingDiagnostic(false);
    pauseDiagnosticRef.current = false;
    setError(null);

    const generatedAlready = new Set(set.diagnosticGeneratedSubTopicIds || []);
    const matrix: ActivityMatrixItem[] = allSubTopics.map((s) => ({
      id: s.id,
      label: s.title,
      status: generatedAlready.has(s.id) ? "done" : "pending",
      meta: generatedAlready.has(s.id) ? "Saved" : undefined,
    }));
    setDiagnosticMatrix(matrix);

    for (const sub of targets) {
      if (pauseDiagnosticRef.current) break;

      setDiagnosticMatrix((prev) =>
        prev.map((m) => (m.id === sub.id ? { ...m, status: "active" } : m))
      );

      try {
        const res = await safePostJson<{ questions: Question[] }>(
          "/api/generate-questions",
          {
            level: set.level,
            subject: set.subject,
            examBoard: set.examBoard,
            mode: "diagnostic",
            questionsPerSubTopic: 5,
            subTopics: [
              {
                id: sub.id,
                title: sub.title,
                topicTitle: sub.topicTitle,
                description: sub.description,
                keyTerms: sub.keyTerms,
                mastery: sub.mastery,
              },
            ],
          },
          {
            maxRetries: 2,
            onRetry: (attempt) => {
              setDiagnosticMatrix((prev) =>
                prev.map((m) =>
                  m.id === sub.id
                    ? { ...m, meta: `Retry ${attempt}/2` }
                    : m
                )
              );
            },
          }
        );

        const newQuestions = res.questions || [];

        updateSetFunctional((prev) => {
          if ((prev.diagnosticGeneratedSubTopicIds || []).includes(sub.id)) {
            return prev;
          }
          return {
            ...prev,
            diagnosticQuestions: [
              ...prev.diagnosticQuestions,
              ...newQuestions,
            ],
            diagnosticGeneratedSubTopicIds: [
              ...(prev.diagnosticGeneratedSubTopicIds || []),
              sub.id,
            ],
            diagnosticCompleted: false,
          };
        });

        setDiagnosticMatrix((prev) =>
          prev.map((m) =>
            m.id === sub.id
              ? {
                  ...m,
                  status: "done",
                  meta: `+${newQuestions.length} Qs`,
                }
              : m
          )
        );

        if (autoOpenRunnerAfterFirst) {
          setShowDiagnosticQuizRunner(true);
          break;
        }
      } catch (err) {
        setDiagnosticMatrix((prev) =>
          prev.map((m) => (m.id === sub.id ? { ...m, status: "error" } : m))
        );
        setError(
          err instanceof Error
            ? err.message
            : "Paused due to an error on this chunk. All previously generated questions remain saved!"
        );
        break;
      }
    }

    setGeneratingDiagnostic(false);
    setPausingDiagnostic(false);
  }

  function handleResetDiagnostic() {
    if (
      !window.confirm(
        "Reset the Initialisation Quiz? This clears generated diagnostic questions so you can rebuild them cleanly."
      )
    ) {
      return;
    }
    updateSetFunctional((prev) => ({
      ...prev,
      diagnosticQuestions: [],
      diagnosticGeneratedSubTopicIds: [],
      diagnosticIndex: 0,
      diagnosticCompleted: false,
    }));
    setShowDiagnosticQuizRunner(false);
  }

  async function startAdaptiveRevision(
    specificSubTopic?: SubTopic & { topicTitle: string }
  ) {
    if (!set) return;
    const targets = specificSubTopic
      ? [specificSubTopic]
      : weakSubTopics.slice(0, 4);

    if (targets.length === 0) {
      setError("All sub-topics are already mastered!");
      return;
    }

    setLoadingRevision(true);
    setError(null);
    setRevisionQuestions([]);
    setRevisionIndex(0);

    const matrix: ActivityMatrixItem[] = targets.map((s) => ({
      id: s.id,
      label: s.title,
      status: "pending",
    }));
    setRevisionMatrix(matrix);

    const collected: Question[] = [];

    for (const sub of targets) {
      setRevisionMatrix((prev) =>
        prev.map((m) => (m.id === sub.id ? { ...m, status: "active" } : m))
      );

      try {
        const res = await safePostJson<{ questions: Question[] }>(
          "/api/generate-questions",
          {
            level: set.level,
            subject: set.subject,
            examBoard: set.examBoard,
            mode: "revision",
            questionsPerSubTopic: specificSubTopic ? 2 : 1,
            subTopics: [
              {
                id: sub.id,
                title: sub.title,
                topicTitle: sub.topicTitle,
                description: sub.description,
                keyTerms: sub.keyTerms,
                mastery: sub.mastery,
              },
            ],
          },
          { maxRetries: 2 }
        );

        collected.push(...(res.questions || []));
        setRevisionQuestions([...collected]);

        setRevisionMatrix((prev) =>
          prev.map((m) =>
            m.id === sub.id
              ? {
                  ...m,
                  status: "done",
                  meta: `+${res.questions?.length || 1} Q`,
                }
              : m
          )
        );
      } catch (err) {
        setRevisionMatrix((prev) =>
          prev.map((m) => (m.id === sub.id ? { ...m, status: "error" } : m))
        );
        setError(
          err instanceof Error
            ? err.message
            : "Stopped generating remaining revision questions."
        );
        break;
      }
    }

    setLoadingRevision(false);
  }

  function handleAttemptGraded(attempt: QuestionAttempt) {
    updateSetFunctional((prev) => ({
      ...prev,
      attempts: [attempt, ...prev.attempts],
      topics: prev.topics.map((t) => ({
        ...t,
        subTopics: t.subTopics.map((s) => {
          if (s.id !== attempt.subTopicId) return s;
          const nextMastery = computeMasteryAfterAttempt(
            s,
            attempt.percentage,
            attempt.maxMarks,
            attempt.mode === "diagnostic" ? "diagnostic" : "revision"
          );
          return {
            ...s,
            mastery: nextMastery,
            userFlaggedWeak:
              nextMastery === "mastered" ? false : s.userFlaggedWeak,
            scoreHistory: [...s.scoreHistory, attempt.percentage],
            lastPracticedAt: attempt.createdAt,
          };
        }),
      })),
    }));
  }

  function handleDiagnosticNext() {
    if (!set) return;
    const nextIdx = set.diagnosticIndex + 1;
    const allSubsGenerated = ungeneratedDiagnosticSubs.length === 0;
    const reachedEndOfGenerated = nextIdx >= set.diagnosticQuestions.length;

    updateSetFunctional((prev) => ({
      ...prev,
      diagnosticIndex: nextIdx,
      diagnosticCompleted: allSubsGenerated && reachedEndOfGenerated,
    }));

    if (reachedEndOfGenerated) {
      if (!allSubsGenerated) {
        // User caught up with background buffer; generate the very next sub-topic right away
        generateDiagnosticChunks(1, true);
      } else {
        setShowDiagnosticQuizRunner(false);
      }
    }
  }

  function handleRevisionNext() {
    const nextIdx = revisionIndex + 1;
    if (nextIdx >= revisionQuestions.length) {
      setRevisionQuestions([]);
      setRevisionIndex(0);
    } else {
      setRevisionIndex(nextIdx);
    }
  }

  if (!mounted) {
    return (
      <div className="min-h-screen p-12 text-center text-sm text-zinc-500">
        Loading workspace...
      </div>
    );
  }

  if (!set || !progress) {
    return (
      <div className="min-h-screen p-12 text-center">
        <p className="text-lg font-bold text-zinc-100">Learner set not found</p>
        <Link
          href="/"
          className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-indigo-400 hover:text-indigo-300"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Dashboard
        </Link>
      </div>
    );
  }

  const readyUnansweredCount = Math.max(
    0,
    set.diagnosticQuestions.length - set.diagnosticIndex
  );
  const generatedSubCount =
    allSubTopics.length - ungeneratedDiagnosticSubs.length;
  const estimatedTotalQuestions =
    set.diagnosticQuestions.length + ungeneratedDiagnosticSubs.length * 5;

  return (
    <div className="min-h-screen">
      {/* Workspace Header */}
      <header className="border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-6 pt-5 pb-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All Learner Sets
            </Link>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full border border-indigo-500/30 bg-indigo-500/15 px-2.5 py-0.5 font-semibold text-indigo-300">
                {set.level}
              </span>
              <span className="rounded-full border border-zinc-700 bg-zinc-800 px-2.5 py-0.5 font-medium text-zinc-200">
                {set.subject}
              </span>
              {set.examBoard && (
                <span className="rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-zinc-400">
                  {set.examBoard}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
                {set.title}
              </h1>
              <p className="mt-1 text-xs text-zinc-400">
                {progress.mastered}/{progress.total} sub-topics mastered •{" "}
                {progress.struggling} weak areas • {progress.masteredTerms}/
                {progress.totalTerms} terms mastered
              </p>
            </div>

            <div className="flex flex-col items-start sm:items-end">
              <span className="font-mono text-xs font-semibold text-zinc-300">
                {progress.completionPercent}% Course Mastery
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {allSubTopics.map((s) => (
                  <span
                    key={s.id}
                    title={`${s.title}: ${MASTERY_LABELS[s.mastery].label}`}
                    className={`h-2 w-4 rounded-full ${
                      MASTERY_LABELS[s.mastery].dotClass
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Navigation Bar */}
          <nav className="mt-6 flex gap-1.5 overflow-x-auto pb-1">
            {[
              { id: "checklist", label: "Checklist", icon: ClipboardList },
              {
                id: "diagnostic",
                label: set.diagnosticCompleted
                  ? "Initialisation Quiz ✓"
                  : `Initialisation Quiz (${set.diagnosticIndex}/${
                      estimatedTotalQuestions || allSubTopics.length * 5
                    })`,
                icon: Sparkles,
              },
              {
                id: "terminology",
                label: "Terminology",
                icon: BookA,
              },
              { id: "revision", label: "Adaptive Revision", icon: Target },
              { id: "exam", label: "Exam Practice", icon: FileText },
              {
                id: "history",
                label: `History (${set.attempts.length})`,
                icon: History,
              },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as Tab)}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
                    active
                      ? "bg-indigo-600 text-white shadow-lg shadow-indigo-500/20"
                      : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {error && (
          <div className="mb-6 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">
            {error}
          </div>
        )}

        {/* TAB 1: CHECKLIST */}
        {activeTab === "checklist" && (
          <div className="space-y-6">
            {!set.diagnosticCompleted && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-indigo-500/30 bg-gradient-to-r from-indigo-950/50 to-violet-950/30 p-6">
                <div>
                  <span className="rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-0.5 text-xs font-semibold text-indigo-300">
                    Diagnostic Foundation
                  </span>
                  <h2 className="mt-2 text-lg font-bold text-zinc-100">
                    {set.diagnosticQuestions.length === 0
                      ? "Start Your Deep Initialisation Quiz"
                      : `Continue Initialisation Quiz (${set.diagnosticIndex} answered)`}
                  </h2>
                  <p className="mt-1 max-w-2xl text-sm text-zinc-300/90">
                    Generates ~5 varied-mark written questions per sub-topic
                    just-in-time while you answer—pausing automatically whenever
                    your answer is being marked.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("diagnostic");
                    if (readyUnansweredCount === 0 && ungeneratedDiagnosticSubs.length > 0) {
                      generateDiagnosticChunks(1, true);
                    } else if (readyUnansweredCount > 0) {
                      setShowDiagnosticQuizRunner(true);
                    }
                  }}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 hover:bg-indigo-500"
                >
                  <Play className="h-4 w-4" />
                  {set.diagnosticQuestions.length === 0
                    ? "Start Quiz Immediately"
                    : "Resume Quiz"}
                </button>
              </div>
            )}

            {set.topics.map((topic) => (
              <div
                key={topic.id}
                className="rounded-3xl border border-zinc-800 bg-zinc-900/75 p-6 shadow-lg"
              >
                <div className="mb-5">
                  <h3 className="text-lg font-bold text-zinc-100">
                    {topic.title}
                  </h3>
                  {topic.description && (
                    <p className="mt-0.5 text-xs text-zinc-400">
                      {topic.description}
                    </p>
                  )}
                </div>

                <div className="space-y-3">
                  {topic.subTopics.map((sub) => {
                    const badge = MASTERY_LABELS[sub.mastery];
                    const avgScore =
                      sub.scoreHistory.length > 0
                        ? Math.round(
                            sub.scoreHistory.reduce((a, b) => a + b, 0) /
                              sub.scoreHistory.length
                          )
                        : null;

                    return (
                      <div
                        key={sub.id}
                        className="flex flex-col justify-between gap-4 rounded-2xl border border-zinc-800/90 bg-zinc-950/60 p-4 lg:flex-row lg:items-center"
                      >
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-zinc-100">
                              {sub.title}
                            </span>
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.badgeClass}`}
                            >
                              {badge.label}
                            </span>
                            {sub.userFlaggedWeak && (
                              <span className="rounded-full border border-rose-500/30 bg-rose-500/15 px-2.5 py-0.5 text-xs font-medium text-rose-300">
                                Flagged Weak
                              </span>
                            )}
                            {avgScore !== null && (
                              <span className="font-mono text-xs text-zinc-400">
                                Avg: {avgScore}% ({sub.scoreHistory.length}{" "}
                                {sub.scoreHistory.length === 1 ? "try" : "tries"}
                                )
                              </span>
                            )}
                          </div>
                          <p className="text-xs leading-relaxed text-zinc-400">
                            {sub.description}
                          </p>
                          {(sub.terms?.length > 0 ||
                            sub.keyTerms?.length > 0) && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <BookA className="h-3.5 w-3.5 text-violet-400" />
                              {(sub.terms?.length
                                ? sub.terms.map((t) => t.term)
                                : sub.keyTerms
                              )
                                .slice(0, 5)
                                .map((termName, idx) => (
                                  <span
                                    key={idx}
                                    className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300"
                                  >
                                    {termName}
                                  </span>
                                ))}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setTermFilterSubTopicId(sub.id);
                              setActiveTab("terminology");
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-violet-300 hover:border-violet-500/40"
                          >
                            <BookA className="h-3.5 w-3.5" />
                            Terms ({sub.terms?.length || sub.keyTerms?.length || 0})
                          </button>

                          <button
                            type="button"
                            onClick={() => toggleFlagWeak(topic.id, sub.id)}
                            className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                              sub.userFlaggedWeak
                                ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                                : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            <Flag className="h-3.5 w-3.5" />
                            {sub.userFlaggedWeak ? "Unflag" : "Struggling"}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              toggleManualMastered(topic.id, sub.id)
                            }
                            className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                              sub.mastery === "mastered"
                                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                                : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {sub.mastery === "mastered"
                              ? "Mastered"
                              : "Tick Off"}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab("revision");
                              startAdaptiveRevision({
                                ...sub,
                                topicTitle: topic.title,
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                          >
                            Practice
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 2: CHUNKED + BACKGROUND-PREFETCHED INITIALISATION QUIZ */}
        {activeTab === "diagnostic" && (
          <div className="space-y-6">
            {generatingDiagnostic ? (
              <AiActivityVisualizer
                title="Preparing Initialisation Quiz Chunk"
                subtitle="Generating 5 varied-mark written questions per sub-topic with automatic retry resilience."
                stages={[
                  "Selecting sub-topic scope & terminology...",
                  "Writing 5 multi-angle questions (2 to 6 marks)...",
                  "Saving chunk safely to browser storage...",
                ]}
                matrixItems={diagnosticMatrix}
                isPausing={pausingDiagnostic}
                onPause={() => {
                  pauseDiagnosticRef.current = true;
                  setPausingDiagnostic(true);
                }}
              />
            ) : showDiagnosticQuizRunner && readyUnansweredCount > 0 ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/80 px-5 py-3">
                  <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-300">
                    <span className="font-semibold text-indigo-300">
                      Initialisation Quiz
                    </span>
                    <span>•</span>
                    <span>
                      {generatedSubCount}/{allSubTopics.length} sub-topics ready
                    </span>
                    {backgroundPrefetchingSub && !isGradingAnswer && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] text-indigo-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-indigo-400 animate-ping" />
                        Quietly preparing &ldquo;{backgroundPrefetchingSub}&rdquo;...
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowDiagnosticQuizRunner(false)}
                    className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                  >
                    Quiz Overview
                  </button>
                </div>

                <WrittenQuestionCard
                  key={set.diagnosticQuestions[set.diagnosticIndex].id}
                  question={set.diagnosticQuestions[set.diagnosticIndex]}
                  questionNumber={set.diagnosticIndex + 1}
                  totalQuestions={estimatedTotalQuestions}
                  level={set.level}
                  subject={set.subject}
                  examBoard={set.examBoard}
                  mode="diagnostic"
                  onGradingChange={setIsGradingAnswer}
                  onGraded={handleAttemptGraded}
                  onNext={handleDiagnosticNext}
                  isLast={
                    ungeneratedDiagnosticSubs.length === 0 &&
                    set.diagnosticIndex + 1 >= set.diagnosticQuestions.length
                  }
                />
              </div>
            ) : set.diagnosticCompleted &&
              ungeneratedDiagnosticSubs.length === 0 ? (
              <div className="rounded-3xl border border-emerald-500/30 bg-zinc-900/80 p-10 text-center shadow-xl">
                <CheckCircle2 className="mx-auto mb-3 h-12 w-12 text-emerald-400" />
                <h2 className="text-2xl font-bold text-zinc-100">
                  Initialisation Quiz Complete
                </h2>
                <p className="mx-auto mt-2 max-w-lg text-sm text-zinc-400">
                  You completed all {set.diagnosticQuestions.length} diagnostic
                  questions across {allSubTopics.length} sub-topics. Your weak
                  spots and strong areas are now mapped.
                </p>
                <div className="mt-7 flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab("revision")}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500"
                  >
                    <Target className="h-4 w-4" />
                    Start Adaptive Revision
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("exam")}
                    className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-800 px-5 py-2.5 text-sm font-semibold text-zinc-200 hover:bg-zinc-700"
                  >
                    <FileText className="h-4 w-4" />
                    Try Exam Scenario
                  </button>
                  <button
                    type="button"
                    onClick={handleResetDiagnostic}
                    className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm font-medium text-zinc-400 hover:text-zinc-200"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Rebuild Quiz
                  </button>
                </div>
              </div>
            ) : (
              /* Chunk Blueprint Hub */
              <div className="rounded-3xl border border-zinc-800 bg-zinc-900/80 p-8 shadow-xl">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-0.5 text-xs font-semibold text-indigo-300">
                      <Layers className="h-3.5 w-3.5" /> Just-in-Time Chunked
                      Diagnostic (~5 Qs / Sub-Topic)
                    </div>
                    <h2 className="mt-2 text-2xl font-bold text-zinc-100">
                      Initialisation Quiz
                    </h2>
                    <p className="mt-1 max-w-2xl text-sm leading-relaxed text-zinc-400">
                      Start in seconds: Sub-topic 1 generates immediately (~3s)
                      so you can begin answering right away, while upcoming
                      sub-topics quietly prefetch in the background (pausing
                      automatically whenever your answer is being marked).
                    </p>
                  </div>

                  {set.diagnosticQuestions.length > 0 && (
                    <button
                      type="button"
                      onClick={handleResetDiagnostic}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-400 hover:text-rose-300"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset Quiz
                    </button>
                  )}
                </div>

                {/* Sub-topic Chunk Status Grid */}
                <div className="mt-6">
                  <div className="mb-2.5 flex items-center justify-between text-xs text-zinc-400">
                    <span className="font-semibold uppercase tracking-wider">
                      Sub-Topic Chunks ({generatedSubCount} /{" "}
                      {allSubTopics.length} Ready)
                    </span>
                    <span className="font-mono">
                      {set.diagnosticQuestions.length} Questions Saved •{" "}
                      {set.diagnosticIndex} Answered
                    </span>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {allSubTopics.map((s) => {
                      const isBuilt = (
                        set.diagnosticGeneratedSubTopicIds || []
                      ).includes(s.id);
                      const qCount = set.diagnosticQuestions.filter(
                        (q) => q.subTopicId === s.id
                      ).length;
                      return (
                        <div
                          key={s.id}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                            isBuilt
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                              : "border-zinc-800 bg-zinc-950/60 text-zinc-400"
                          }`}
                        >
                          <span className="truncate font-medium">
                            {s.title}
                          </span>
                          <span className="shrink-0 font-mono text-[11px]">
                            {isBuilt ? `✓ ${qCount} Qs` : "On-demand"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="mt-7 flex flex-wrap items-center gap-3 border-t border-zinc-800/80 pt-6">
                  {readyUnansweredCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowDiagnosticQuizRunner(true)}
                      className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 hover:bg-indigo-500"
                    >
                      <Play className="h-4 w-4" />
                      Resume Answering ({readyUnansweredCount} buffered, auto-prefetches more)
                    </button>
                  ) : (
                    ungeneratedDiagnosticSubs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => generateDiagnosticChunks(1, true)}
                        className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 hover:bg-indigo-500"
                      >
                        <Play className="h-4 w-4" />
                        Start Quiz Immediately (Prefetches as you go)
                      </button>
                    )
                  )}

                  {ungeneratedDiagnosticSubs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => generateDiagnosticChunks()}
                      className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-3 text-xs font-semibold text-zinc-200 hover:bg-zinc-700"
                    >
                      <Sparkles className="h-4 w-4" />
                      Pre-Generate All Remaining ({ungeneratedDiagnosticSubs.length}{" "}
                      sub-topics)
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: TERMINOLOGY LAB */}
        {activeTab === "terminology" && (
          <TerminologyView
            key={termFilterSubTopicId || "all"}
            set={set}
            initialSubTopicId={termFilterSubTopicId}
            onUpdateSet={updateSetFunctional}
          />
        )}

        {/* TAB 4: ADAPTIVE REVISION */}
        {activeTab === "revision" && (
          <div className="space-y-6">
            {loadingRevision ? (
              <AiActivityVisualizer
                title="Crafting Targeted Revision Questions"
                subtitle="Focusing on weak & flagged sub-topics and active application of technical terminology."
                stages={[
                  "Analysing your past gaps & flagged weak areas...",
                  "Writing multi-mark conceptual & applied questions...",
                  "Building examiner mark schemes...",
                ]}
                matrixItems={revisionMatrix}
              />
            ) : revisionQuestions.length > 0 ? (
              <WrittenQuestionCard
                key={revisionQuestions[revisionIndex].id}
                question={revisionQuestions[revisionIndex]}
                questionNumber={revisionIndex + 1}
                totalQuestions={revisionQuestions.length}
                level={set.level}
                subject={set.subject}
                examBoard={set.examBoard}
                mode="revision"
                onGraded={handleAttemptGraded}
                onNext={handleRevisionNext}
                isLast={revisionIndex + 1 >= revisionQuestions.length}
              />
            ) : (
              <div className="rounded-3xl border border-zinc-800 bg-zinc-900/80 p-8 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-2xl font-bold text-zinc-100">
                      Adaptive Revision Queue
                    </h2>
                    <p className="mt-1 max-w-2xl text-sm text-zinc-400">
                      Prioritizes sub-topics you flagged as struggling and areas
                      with lower scores. Score 80%+ twice in a row (or 85%+ on a
                      5+ mark question) to tick off a sub-topic as Mastered.
                    </p>
                  </div>

                  {weakSubTopics.length > 0 && (
                    <button
                      type="button"
                      onClick={() => startAdaptiveRevision()}
                      className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 hover:bg-indigo-500"
                    >
                      <Play className="h-4 w-4" />
                      Practice Top {Math.min(4, weakSubTopics.length)} Priority
                      Areas
                    </button>
                  )}
                </div>

                {weakSubTopics.length === 0 ? (
                  <div className="mt-8 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-8 text-center">
                    <CheckCircle2 className="mx-auto mb-2 h-9 w-9 text-emerald-400" />
                    <p className="text-base font-bold text-emerald-200">
                      Every sub-topic is Mastered!
                    </p>
                    <p className="mt-1 text-xs text-emerald-300/80">
                      Put your mastery to the test in Exam Practice or flag any
                      sub-topic in Checklist to revisit it.
                    </p>
                  </div>
                ) : (
                  <div className="mt-6 space-y-3">
                    {weakSubTopics.map((sub) => {
                      const badge = MASTERY_LABELS[sub.mastery];
                      return (
                        <div
                          key={sub.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800/90 bg-zinc-950/60 p-4"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs text-zinc-500">
                                {sub.topicTitle}
                              </span>
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.badgeClass}`}
                              >
                                {badge.label}
                              </span>
                              {sub.userFlaggedWeak && (
                                <span className="rounded-full border border-rose-500/30 bg-rose-500/15 px-2.5 py-0.5 text-xs font-medium text-rose-300">
                                  Flagged Weak
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-sm font-bold text-zinc-100">
                              {sub.title}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setTermFilterSubTopicId(sub.id);
                                setActiveTab("terminology");
                              }}
                              className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-violet-300 hover:border-violet-500/40"
                            >
                              Drill Terms
                            </button>
                            <button
                              type="button"
                              onClick={() => startAdaptiveRevision(sub)}
                              className="rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-1.5 text-xs font-semibold text-zinc-100 hover:bg-zinc-700"
                            >
                              Practice Sub-Topic
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 5: EXAM PRACTICE */}
        {activeTab === "exam" && (
          <ExamPracticeView set={set} onUpdateSet={updateSetFunctional} />
        )}

        {/* TAB 6: HISTORY */}
        {activeTab === "history" && (
          <div className="space-y-4">
            {set.attempts.length === 0 ? (
              <div className="rounded-3xl border border-zinc-800 bg-zinc-900/70 p-12 text-center text-sm text-zinc-500">
                No graded attempts yet. Complete diagnostic questions,
                terminology drills, revision, or exam papers to track your full
                history here.
              </div>
            ) : (
              set.attempts.map((attempt) => (
                <div
                  key={attempt.id}
                  className="rounded-3xl border border-zinc-800 bg-zinc-900/75 p-6 shadow-md"
                >
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="rounded-full border border-zinc-700 bg-zinc-800 px-2.5 py-0.5 font-medium capitalize text-zinc-300">
                        {attempt.mode}
                      </span>
                      <span className="font-semibold text-indigo-300">
                        {attempt.subTopicTitle}
                      </span>
                    </div>
                    <span className="font-mono text-sm font-bold text-zinc-100">
                      {attempt.awardedMarks} / {attempt.maxMarks} marks (
                      {attempt.percentage}%)
                    </span>
                  </div>
                  <p className="mb-3 text-sm font-semibold text-zinc-100">
                    {attempt.prompt}
                  </p>
                  <div className="rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-3.5 text-xs text-zinc-300 whitespace-pre-wrap">
                    <span className="font-semibold text-zinc-400">
                      Your answer:{" "}
                    </span>
                    {attempt.userAnswer}
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-zinc-400">
                    <span className="font-semibold text-indigo-300">
                      Feedback:{" "}
                    </span>
                    {attempt.feedback}
                  </p>
                </div>
              ))
            )}
          </div>
        )}
      </main>
    </div>
  );
}
