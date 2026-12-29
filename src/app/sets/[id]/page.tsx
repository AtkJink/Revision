"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
  CourseProvisioner,
  getCourseReadiness,
} from "@/components/CourseProvisioner";
import {
  BackgroundMarkingTray,
  QueuedGradingJob,
} from "@/components/BackgroundMarkingTray";
import {
  SkippedQuestionEntry,
  SkippedQuestionsHud,
} from "@/components/SkippedQuestionsHud";
import { AccountSyncButton } from "@/components/AccountSyncModal";
import { HistoryAnalyticsView } from "@/components/HistoryAnalyticsView";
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

const PREFETCH_BUFFER_QUESTIONS = 8;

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

  // Full-course sequential preloader panel state
  const [showProvisioner, setShowProvisioner] = useState(false);
  const [autoStartProvisioner, setAutoStartProvisioner] = useState(false);

  // Foreground & background chunked generation states
  const [generatingDiagnostic, setGeneratingDiagnostic] = useState(false);
  const [pausingDiagnostic, setPausingDiagnostic] = useState(false);
  const pauseDiagnosticRef = useRef(false);
  const [diagnosticMatrix, setDiagnosticMatrix] = useState<
    ActivityMatrixItem[]
  >([]);
  const [showDiagnosticQuizRunner, setShowDiagnosticQuizRunner] =
    useState(false);
  const [reviewingDiagnosticSkippedId, setReviewingDiagnosticSkippedId] =
    useState<string | null>(null);

  // Sequential Background Marking Queue + Inline Grading Lock
  const [isInlineGrading, setIsInlineGrading] = useState(false);
  const [gradingJobs, setGradingJobs] = useState<QueuedGradingJob[]>([]);
  const gradingWorkerBusyRef = useRef(false);

  // Non-clashing background prefetch lock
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
  const [revisionSkippedIds, setRevisionSkippedIds] = useState<string[]>([]);
  const [reviewingRevisionSkippedId, setReviewingRevisionSkippedId] = useState<
    string | null
  >(null);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const requestedTab = searchParams?.get("tab") as Tab | null;
    const shouldProvision = searchParams?.get("provision") === "1";

    const frame = requestAnimationFrame(() => {
      if (params?.id) {
        const loaded = getLearnerSetById(params.id);
        setSet(loaded);
        if (
          loaded &&
          (loaded.diagnosticQuestions.length > loaded.diagnosticIndex ||
            (loaded.diagnosticSkippedIds?.length || 0) > 0)
        ) {
          setShowDiagnosticQuizRunner(true);
        }
        if (loaded && !getCourseReadiness(loaded).isFullyLoaded) {
          setShowProvisioner(true);
        }
      }
      if (shouldProvision) {
        setShowProvisioner(true);
        setAutoStartProvisioner(true);
      }
      if (requestedTab && VALID_TABS.includes(requestedTab)) {
        setActiveTab(requestedTab);
      }
      setMounted(true);
    });

    function handleCloudRefresh() {
      if (params?.id) {
        const refreshed = getLearnerSetById(params.id);
        if (refreshed) setSet(refreshed);
      }
    }

    window.addEventListener("revision:sets-updated", handleCloudRefresh);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("revision:sets-updated", handleCloudRefresh);
    };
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

  const handleAttemptGraded = useCallback(
    (attempt: QuestionAttempt) => {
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
    },
    [updateSetFunctional]
  );

  // True whenever inline or background grading is active -> halts all other background generation!
  const hasActiveGradingWork = useMemo(
    () =>
      isInlineGrading ||
      gradingJobs.some((j) => j.status === "queued" || j.status === "grading"),
    [isInlineGrading, gradingJobs]
  );

  /**
   * Dedicated Sequential Background Grading Worker:
   * Processes queued answers ONE at a time so requests never stack,
   * while allowing the user to immediately continue answering the next questions!
   */
  useEffect(() => {
    if (!set || gradingWorkerBusyRef.current || isInlineGrading) return;

    const nextQueued = gradingJobs.find((j) => j.status === "queued");
    if (!nextQueued) return;

    gradingWorkerBusyRef.current = true;
    const { jobId, question, userAnswer, mode } = nextQueued;

    (async () => {
      await Promise.resolve();
      setGradingJobs((prev) =>
        prev.map((j) => (j.jobId === jobId ? { ...j, status: "grading" } : j))
      );

      try {
        const data = await safePostJson<{
          awardedMarks: number;
          percentage: number;
          feedback: string;
          strengths: string[];
          gaps: string[];
          modelAnswer: string;
        }>(
          "/api/grade-answer",
          {
            level: set.level,
            subject: set.subject,
            examBoard: set.examBoard,
            question: {
              prompt: question.prompt,
              maxMarks: question.maxMarks,
              expectedKeyPoints: question.expectedKeyPoints,
              modelAnswer: question.modelAnswer,
            },
            userAnswer,
          },
          { maxRetries: 2 }
        );

        const attempt: QuestionAttempt = {
          id: crypto.randomUUID(),
          questionId: question.id,
          subTopicId: question.subTopicId,
          subTopicTitle: question.subTopicTitle,
          mode,
          prompt: question.prompt,
          maxMarks: question.maxMarks,
          userAnswer,
          awardedMarks: data.awardedMarks,
          percentage: data.percentage,
          feedback: data.feedback,
          strengths: data.strengths || [],
          gaps: data.gaps || [],
          modelAnswer: data.modelAnswer || question.modelAnswer || "",
          createdAt: new Date().toISOString(),
        };

        handleAttemptGraded(attempt);

        setGradingJobs((prev) =>
          prev.map((j) =>
            j.jobId === jobId ? { ...j, status: "done", attempt } : j
          )
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Marking interrupted.";
        setGradingJobs((prev) =>
          prev.map((j) =>
            j.jobId === jobId ? { ...j, status: "error", error: msg } : j
          )
        );
      } finally {
        gradingWorkerBusyRef.current = false;
      }
    })();
  }, [gradingJobs, set, isInlineGrading, handleAttemptGraded]);

  function enqueueBackgroundGrade(
    question: Question,
    userAnswer: string,
    questionNumber: number,
    mode: "diagnostic" | "revision"
  ) {
    const newJob: QueuedGradingJob = {
      jobId: crypto.randomUUID(),
      questionNumber,
      question,
      userAnswer,
      mode,
      status: "queued",
    };
    setGradingJobs((prev) => [...prev, newJob]);
  }

  function retryGradingJob(jobId: string) {
    setGradingJobs((prev) =>
      prev.map((j) =>
        j.jobId === jobId ? { ...j, status: "queued", error: undefined } : j
      )
    );
  }

  const progress = useMemo(() => (set ? getSetProgress(set) : null), [set]);
  const readiness = useMemo(
    () => (set ? getCourseReadiness(set) : null),
    [set]
  );

  const allSubTopics = useMemo(() => {
    if (!set) return [];
    return set.topics.flatMap((t) =>
      t.subTopics.map((s) => ({ ...s, topicTitle: t.title }))
    );
  }, [set]);

  const ungeneratedDiagnosticSubs = useMemo(() => {
    if (!set) return [];
    const generatedIds = new Set(set.diagnosticGeneratedSubTopicIds || []);
    return allSubTopics.filter((s) => {
      if (generatedIds.has(s.id)) return false;
      const qCount = set.diagnosticQuestions.filter(
        (q) => q.subTopicId === s.id
      ).length;
      return qCount < 5;
    });
  }, [set, allSubTopics]);

  const weakSubTopics = useMemo(() => {
    return allSubTopics
      .filter((s) => s.mastery !== "mastered")
      .sort((a, b) => getSubTopicPriority(a) - getSubTopicPriority(b));
  }, [allSubTopics]);

  /**
   * Helper: Generates up to 5 diagnostic questions for ONE sub-topic
   * in two tiny sub-4s micro-batches (3 core + 2 extended), saving each immediately.
   */
  const generateSingleSubTopicMicroBatches = useCallback(
    async (
      currentSet: LearnerSet,
      sub: SubTopic & { topicTitle: string }
    ): Promise<number> => {
      let existing = currentSet.diagnosticQuestions.filter(
        (q) => q.subTopicId === sub.id
      );
      let addedCount = 0;

      if (existing.length < 3) {
        const resA = await safePostJson<{ questions: Question[] }>(
          "/api/generate-questions",
          {
            level: currentSet.level,
            subject: currentSet.subject,
            examBoard: currentSet.examBoard,
            mode: "diagnostic",
            batchPhase: "core",
            questionsPerSubTopic: 3 - existing.length,
            includeModelAnswer: true,
            existingPrompts: existing.map((q) => q.prompt),
            subTopics: [
              {
                id: sub.id,
                title: sub.title,
                topicTitle: sub.topicTitle,
                description: sub.description,
                keyTerms: sub.keyTerms,
              },
            ],
          },
          { maxRetries: 2 }
        );

        const qsA = resA.questions || [];
        addedCount += qsA.length;
        existing = [...existing, ...qsA];

        updateSetFunctional((prev) => ({
          ...prev,
          diagnosticQuestions: [...prev.diagnosticQuestions, ...qsA],
        }));
      }

      if (existing.length < 5) {
        const resB = await safePostJson<{ questions: Question[] }>(
          "/api/generate-questions",
          {
            level: currentSet.level,
            subject: currentSet.subject,
            examBoard: currentSet.examBoard,
            mode: "diagnostic",
            batchPhase: "extended",
            questionsPerSubTopic: 5 - existing.length,
            includeModelAnswer: true,
            existingPrompts: existing.map((q) => q.prompt),
            subTopics: [
              {
                id: sub.id,
                title: sub.title,
                topicTitle: sub.topicTitle,
                description: sub.description,
                keyTerms: sub.keyTerms,
              },
            ],
          },
          { maxRetries: 2 }
        );

        const qsB = resB.questions || [];
        addedCount += qsB.length;

        updateSetFunctional((prev) => ({
          ...prev,
          diagnosticQuestions: [...prev.diagnosticQuestions, ...qsB],
          diagnosticGeneratedSubTopicIds: Array.from(
            new Set([...(prev.diagnosticGeneratedSubTopicIds || []), sub.id])
          ),
        }));
      } else {
        updateSetFunctional((prev) => ({
          ...prev,
          diagnosticGeneratedSubTopicIds: Array.from(
            new Set([...(prev.diagnosticGeneratedSubTopicIds || []), sub.id])
          ),
        }));
      }

      return addedCount;
    },
    [updateSetFunctional]
  );

  /**
   * Polite background prefetcher (only needed if user didn't run "Load All" upfront):
   * Halts completely whenever `hasActiveGradingWork` is true so grading ALWAYS gets 100% focus!
   */
  useEffect(() => {
    if (
      activeTab !== "diagnostic" ||
      !showDiagnosticQuizRunner ||
      generatingDiagnostic ||
      hasActiveGradingWork ||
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
        await generateSingleSubTopicMicroBatches(set, nextSub);
      } catch {
        // Handled cleanly on next cycle or foreground
      } finally {
        prefetchInFlightRef.current = false;
        setBackgroundPrefetchingSub(null);
      }
    }, 350);

    return () => {
      clearTimeout(timer);
    };
  }, [
    activeTab,
    showDiagnosticQuizRunner,
    generatingDiagnostic,
    hasActiveGradingWork,
    set,
    ungeneratedDiagnosticSubs,
    generateSingleSubTopicMicroBatches,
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

    const ungenIds = new Set(ungeneratedDiagnosticSubs.map((u) => u.id));
    const matrix: ActivityMatrixItem[] = allSubTopics.map((s) => ({
      id: s.id,
      label: s.title,
      status: !ungenIds.has(s.id) ? "done" : "pending",
      meta: !ungenIds.has(s.id) ? "Ready" : undefined,
    }));
    setDiagnosticMatrix(matrix);

    for (const sub of targets) {
      if (pauseDiagnosticRef.current) break;

      setDiagnosticMatrix((prev) =>
        prev.map((m) => (m.id === sub.id ? { ...m, status: "active" } : m))
      );

      try {
        const added = await generateSingleSubTopicMicroBatches(set, sub);

        setDiagnosticMatrix((prev) =>
          prev.map((m) =>
            m.id === sub.id
              ? { ...m, status: "done", meta: `+${added} Qs` }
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
            : "Paused on this chunk. All generated questions remain saved!"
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
      diagnosticSkippedIds: [],
      diagnosticCompleted: false,
    }));
    setReviewingDiagnosticSkippedId(null);
    setGradingJobs([]);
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
    setRevisionSkippedIds([]);
    setReviewingRevisionSkippedId(null);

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
            includeModelAnswer: true,
            questionsPerSubTopic: specificSubTopic ? 2 : 1,
            subTopics: [
              {
                id: sub.id,
                title: sub.title,
                topicTitle: sub.topicTitle,
                description: sub.description,
                keyTerms: sub.keyTerms,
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

  function handleDiagnosticSkip() {
    if (!set) return;
    const currentQ = set.diagnosticQuestions[set.diagnosticIndex];
    if (!currentQ) return;

    const nextIdx = set.diagnosticIndex + 1;
    const allSubsGenerated = ungeneratedDiagnosticSubs.length === 0;
    const reachedEndOfGenerated = nextIdx >= set.diagnosticQuestions.length;

    updateSetFunctional((prev) => {
      const nextSkipped = Array.from(
        new Set([...(prev.diagnosticSkippedIds || []), currentQ.id])
      );
      return {
        ...prev,
        diagnosticIndex: nextIdx,
        diagnosticSkippedIds: nextSkipped,
        diagnosticCompleted: false,
      };
    });

    if (reachedEndOfGenerated && !allSubsGenerated) {
      generateDiagnosticChunks(1, true);
    } else if (reachedEndOfGenerated && allSubsGenerated) {
      setReviewingDiagnosticSkippedId(currentQ.id);
    }
  }

  function handleDiagnosticNext() {
    if (!set) return;

    // If answering a previously skipped question, remove it from skippedIds
    if (reviewingDiagnosticSkippedId) {
      const remainingSkipped = (set.diagnosticSkippedIds || []).filter(
        (id) => id !== reviewingDiagnosticSkippedId
      );
      const allSubsGenerated = ungeneratedDiagnosticSubs.length === 0;
      const reachedEnd = set.diagnosticIndex >= set.diagnosticQuestions.length;

      updateSetFunctional((prev) => ({
        ...prev,
        diagnosticSkippedIds: remainingSkipped,
        diagnosticCompleted:
          allSubsGenerated && reachedEnd && remainingSkipped.length === 0,
      }));

      if (!reachedEnd) {
        // Return automatically to the current frontier question
        setReviewingDiagnosticSkippedId(null);
      } else if (remainingSkipped.length > 0) {
        setReviewingDiagnosticSkippedId(remainingSkipped[0]);
      } else {
        setReviewingDiagnosticSkippedId(null);
        setShowDiagnosticQuizRunner(false);
      }
      return;
    }

    const nextIdx = set.diagnosticIndex + 1;
    const allSubsGenerated = ungeneratedDiagnosticSubs.length === 0;
    const reachedEndOfGenerated = nextIdx >= set.diagnosticQuestions.length;
    const remainingSkipped = set.diagnosticSkippedIds || [];

    updateSetFunctional((prev) => ({
      ...prev,
      diagnosticIndex: nextIdx,
      diagnosticCompleted:
        allSubsGenerated &&
        reachedEndOfGenerated &&
        remainingSkipped.length === 0,
    }));

    if (reachedEndOfGenerated) {
      if (!allSubsGenerated) {
        generateDiagnosticChunks(1, true);
      } else if (remainingSkipped.length > 0) {
        setReviewingDiagnosticSkippedId(remainingSkipped[0]);
      } else {
        setShowDiagnosticQuizRunner(false);
      }
    }
  }

  function handleDiagnosticFinishSkippingRemaining() {
    updateSetFunctional((prev) => ({
      ...prev,
      diagnosticSkippedIds: [],
      diagnosticCompleted: true,
    }));
    setReviewingDiagnosticSkippedId(null);
    setShowDiagnosticQuizRunner(false);
  }

  function handleRevisionSkip() {
    const currentQ = revisionQuestions[revisionIndex];
    if (!currentQ) return;
    const nextSkipped = Array.from(new Set([...revisionSkippedIds, currentQ.id]));
    setRevisionSkippedIds(nextSkipped);

    const nextIdx = revisionIndex + 1;
    if (nextIdx >= revisionQuestions.length) {
      setRevisionIndex(revisionQuestions.length);
      setReviewingRevisionSkippedId(nextSkipped[0]);
    } else {
      setRevisionIndex(nextIdx);
    }
  }

  function handleRevisionNext() {
    if (reviewingRevisionSkippedId) {
      const remaining = revisionSkippedIds.filter(
        (id) => id !== reviewingRevisionSkippedId
      );
      setRevisionSkippedIds(remaining);
      if (revisionIndex < revisionQuestions.length) {
        setReviewingRevisionSkippedId(null);
      } else if (remaining.length > 0) {
        setReviewingRevisionSkippedId(remaining[0]);
      } else {
        setReviewingRevisionSkippedId(null);
        setRevisionQuestions([]);
        setRevisionIndex(0);
      }
      return;
    }

    const nextIdx = revisionIndex + 1;
    if (nextIdx >= revisionQuestions.length) {
      if (revisionSkippedIds.length > 0) {
        setRevisionIndex(revisionQuestions.length);
        setReviewingRevisionSkippedId(revisionSkippedIds[0]);
      } else {
        setRevisionQuestions([]);
        setRevisionIndex(0);
      }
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

  if (!set || !progress || !readiness) {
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
  const diagnosticSkippedEntries: SkippedQuestionEntry[] = (
    set.diagnosticSkippedIds || []
  )
    .map((id) => {
      const idx = set.diagnosticQuestions.findIndex((q) => q.id === id);
      if (idx < 0) return null;
      return {
        question: set.diagnosticQuestions[idx],
        questionNumber: idx + 1,
      };
    })
    .filter((x): x is SkippedQuestionEntry => x !== null);

  const activeDiagnosticItem: SkippedQuestionEntry | null =
    reviewingDiagnosticSkippedId
      ? diagnosticSkippedEntries.find(
          (e) => e.question.id === reviewingDiagnosticSkippedId
        ) ?? null
      : set.diagnosticQuestions[set.diagnosticIndex]
      ? {
          question: set.diagnosticQuestions[set.diagnosticIndex],
          questionNumber: set.diagnosticIndex + 1,
        }
      : null;

  const revisionSkippedEntries: SkippedQuestionEntry[] = revisionSkippedIds
    .map((id) => {
      const idx = revisionQuestions.findIndex((q) => q.id === id);
      if (idx < 0) return null;
      return {
        question: revisionQuestions[idx],
        questionNumber: idx + 1,
      };
    })
    .filter((x): x is SkippedQuestionEntry => x !== null);

  const activeRevisionItem: SkippedQuestionEntry | null =
    reviewingRevisionSkippedId
      ? revisionSkippedEntries.find(
          (e) => e.question.id === reviewingRevisionSkippedId
        ) ?? null
      : revisionQuestions[revisionIndex]
      ? {
          question: revisionQuestions[revisionIndex],
          questionNumber: revisionIndex + 1,
        }
      : null;

  const generatedSubCount =
    allSubTopics.length - ungeneratedDiagnosticSubs.length;
  const estimatedTotalQuestions = Math.max(
    set.diagnosticQuestions.length,
    generatedSubCount * 5 + ungeneratedDiagnosticSubs.length * 5
  );

  return (
    <div className="min-h-screen">
      {/* Workspace Header */}
      <header className="border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-4 pt-4 pb-3 sm:px-6 sm:pt-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All Sets
            </Link>
            <div className="flex flex-wrap items-center gap-1.5 text-xs sm:gap-2">
              {!readiness.isFullyLoaded && !showProvisioner && (
                <button
                  type="button"
                  onClick={() => setShowProvisioner(true)}
                  className="inline-flex items-center gap-1 rounded-full border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 font-semibold text-indigo-300 hover:bg-indigo-500/25"
                >
                  <Sparkles className="h-3 w-3" />
                  Load All
                </button>
              )}
              <span className="rounded-full border border-indigo-500/30 bg-indigo-500/15 px-2.5 py-0.5 font-semibold text-indigo-300">
                {set.level}
              </span>
              <span className="rounded-full border border-zinc-700 bg-zinc-800 px-2.5 py-0.5 font-medium text-zinc-200">
                {set.subject}
              </span>
              {set.examBoard && (
                <span className="hidden sm:inline-block rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-zinc-400">
                  {set.examBoard}
                </span>
              )}
              <AccountSyncButton
                onSynced={() => {
                  if (params?.id) {
                    const refreshed = getLearnerSetById(params.id);
                    if (refreshed) setSet(refreshed);
                  }
                }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
                {set.title}
              </h1>
              <p className="mt-1 text-xs text-zinc-400">
                {progress.mastered}/{progress.total} sub-topics mastered •{" "}
                {progress.struggling} weak • {progress.masteredTerms}/
                {progress.totalTerms} terms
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
                    className={`h-2 w-3.5 sm:w-4 rounded-full ${
                      MASTERY_LABELS[s.mastery].dotClass
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Desktop Navigation Bar */}
          <nav className="mt-5 hidden gap-1.5 overflow-x-auto pb-1 md:flex">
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
                  className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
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

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-800/90 bg-zinc-950/95 px-1.5 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] backdrop-blur-lg md:hidden">
        <div className="grid grid-cols-6 gap-1">
          {[
            { id: "checklist", label: "Checklist", icon: ClipboardList },
            { id: "diagnostic", label: "Quiz", icon: Sparkles },
            { id: "terminology", label: "Terms", icon: BookA },
            { id: "revision", label: "Revise", icon: Target },
            { id: "exam", label: "Exam", icon: FileText },
            { id: "history", label: "History", icon: History },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as Tab)}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[10px] font-semibold transition ${
                  active
                    ? "bg-indigo-600/20 text-indigo-300"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${active ? "text-indigo-400" : ""}`}
                />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <main className="mx-auto max-w-6xl px-4 py-6 pb-24 sm:px-6 sm:py-8 md:pb-12 space-y-6">
        {/* Full-Course Sequential Provisioner ("Load All" button / panel) */}
        {showProvisioner && (
          <CourseProvisioner
            set={set}
            autoStart={autoStartProvisioner}
            isBusyGrading={hasActiveGradingWork}
            onUpdateSet={updateSetFunctional}
            onClose={() => {
              setShowProvisioner(false);
              setAutoStartProvisioner(false);
            }}
          />
        )}

        {/* Background Examiner Queue Tray (visible whenever answers are queued/marked in session) */}
        {gradingJobs.length > 0 && (
          <BackgroundMarkingTray
            jobs={gradingJobs}
            onRetryJob={retryGradingJob}
          />
        )}

        {error && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">
            {error}
          </div>
        )}

        {/* TAB 1: CHECKLIST */}
        {activeTab === "checklist" && (
          <div className="space-y-6">
            {!set.diagnosticCompleted && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-zinc-800 bg-zinc-900/80 p-6">
                <div>
                  <span className="rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-0.5 text-xs font-semibold text-indigo-300">
                    Initialisation Diagnostic
                  </span>
                  <h2 className="mt-2 text-lg font-bold text-zinc-100">
                    {set.diagnosticQuestions.length === 0
                      ? "Ready to Map Your Strengths & Weak Spots"
                      : `Initialisation Quiz: ${set.diagnosticIndex} Answered • ${set.diagnosticQuestions.length} Ready`}
                  </h2>
                  <p className="mt-1 max-w-2xl text-xs text-zinc-400">
                    Tip: Use &ldquo;Load All Now&rdquo; above to preload every
                    question, model answer, and glossary term upfront so your
                    whole study session runs with zero loading waits.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("diagnostic");
                    if (
                      readyUnansweredCount === 0 &&
                      ungeneratedDiagnosticSubs.length > 0
                    ) {
                      generateDiagnosticChunks(1, true);
                    } else if (readyUnansweredCount > 0) {
                      setShowDiagnosticQuizRunner(true);
                    }
                  }}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 hover:bg-indigo-500"
                >
                  <Play className="h-4 w-4" />
                  {set.diagnosticIndex === 0 ? "Start Quiz" : "Resume Quiz"}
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

                        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setTermFilterSubTopicId(sub.id);
                              setActiveTab("terminology");
                            }}
                            className="inline-flex items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 sm:py-1.5 text-xs font-medium text-violet-300 hover:border-violet-500/40"
                          >
                            <BookA className="h-3.5 w-3.5" />
                            Terms (
                            {sub.terms?.length || sub.keyTerms?.length || 0})
                          </button>

                          <button
                            type="button"
                            onClick={() => toggleFlagWeak(topic.id, sub.id)}
                            className={`inline-flex items-center justify-center gap-1 rounded-xl border px-3 py-2 sm:py-1.5 text-xs font-medium transition ${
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
                            className={`inline-flex items-center justify-center gap-1 rounded-xl border px-3 py-2 sm:py-1.5 text-xs font-medium transition ${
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
                            className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 px-3.5 py-2 sm:py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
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

        {/* TAB 2: INITIALISATION QUIZ */}
        {activeTab === "diagnostic" && (
          <div className="space-y-6">
            {generatingDiagnostic ? (
              <AiActivityVisualizer
                title="Preparing Initialisation Quiz Micro-Chunks"
                subtitle="Generating 3 core + 2 applied questions (+ model answers) per sub-topic sequentially."
                stages={[
                  "Running tiny sub-4s micro-batches to prevent server timeouts...",
                  "Preloading concise model answers for rapid background marking...",
                  "Saving every micro-chunk immediately to browser storage...",
                ]}
                matrixItems={diagnosticMatrix}
                isPausing={pausingDiagnostic}
                onPause={() => {
                  pauseDiagnosticRef.current = true;
                  setPausingDiagnostic(true);
                }}
              />
            ) : showDiagnosticQuizRunner && activeDiagnosticItem ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/80 px-5 py-3">
                  <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-300">
                    <span className="font-semibold text-indigo-300">
                      Initialisation Quiz
                    </span>
                    <span>•</span>
                    <span>
                      {generatedSubCount}/{allSubTopics.length} sub-topics
                      loaded ({set.diagnosticQuestions.length} Qs)
                    </span>
                    {backgroundPrefetchingSub && !hasActiveGradingWork && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] text-indigo-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-indigo-400 animate-ping" />
                        Prefetching &ldquo;{backgroundPrefetchingSub}&rdquo;...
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

                <SkippedQuestionsHud
                  skippedEntries={diagnosticSkippedEntries}
                  activeSkippedId={
                    reviewingDiagnosticSkippedId &&
                    diagnosticSkippedEntries.some(
                      (e) => e.question.id === reviewingDiagnosticSkippedId
                    )
                      ? reviewingDiagnosticSkippedId
                      : null
                  }
                  currentFrontierNumber={
                    set.diagnosticIndex < set.diagnosticQuestions.length
                      ? set.diagnosticIndex + 1
                      : null
                  }
                  onSelectSkipped={(qId) =>
                    setReviewingDiagnosticSkippedId(qId)
                  }
                  onReturnToCurrent={() =>
                    setReviewingDiagnosticSkippedId(null)
                  }
                  onFinishSkippingRemaining={
                    handleDiagnosticFinishSkippingRemaining
                  }
                />

                <WrittenQuestionCard
                  key={activeDiagnosticItem.question.id}
                  question={activeDiagnosticItem.question}
                  questionNumber={activeDiagnosticItem.questionNumber}
                  totalQuestions={estimatedTotalQuestions}
                  level={set.level}
                  subject={set.subject}
                  examBoard={set.examBoard}
                  mode="diagnostic"
                  onGradingChange={setIsInlineGrading}
                  onQueueBackgroundGrade={(q, ans, qNum) =>
                    enqueueBackgroundGrade(q, ans, qNum, "diagnostic")
                  }
                  onGraded={handleAttemptGraded}
                  onSkip={handleDiagnosticSkip}
                  isReviewingSkipped={Boolean(reviewingDiagnosticSkippedId)}
                  onNext={handleDiagnosticNext}
                  isLast={
                    ungeneratedDiagnosticSubs.length === 0 &&
                    (reviewingDiagnosticSkippedId
                      ? diagnosticSkippedEntries.length <= 1 &&
                        set.diagnosticIndex >= set.diagnosticQuestions.length
                      : set.diagnosticIndex + 1 >=
                          set.diagnosticQuestions.length &&
                        diagnosticSkippedEntries.length === 0)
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
                  {hasActiveGradingWork
                    ? "Your final answers are finishing marking in the Background Examiner Queue above—your checklist mastery updates automatically as each grade lands!"
                    : `All ${set.diagnosticQuestions.length} diagnostic questions across ${allSubTopics.length} sub-topics are complete and marked.`}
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
                      <Layers className="h-3.5 w-3.5" /> Micro-Chunked Diagnostic
                      (~5 Qs + Model Answers / Sub-Topic)
                    </div>
                    <h2 className="mt-2 text-2xl font-bold text-zinc-100">
                      Initialisation Quiz
                    </h2>
                    <p className="mt-1 max-w-2xl text-sm leading-relaxed text-zinc-400">
                      Preload everything upfront via{" "}
                      <span className="text-zinc-200 font-medium">
                        Load All
                      </span>{" "}
                      for instant zero-wait answering, or start right away while
                      answers mark in the background so you never wait between
                      questions.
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
                      Sub-Topic Packs ({generatedSubCount} /{" "}
                      {allSubTopics.length} Loaded)
                    </span>
                    <span className="font-mono">
                      {set.diagnosticQuestions.length} Questions Saved •{" "}
                      {set.diagnosticIndex} Answered
                    </span>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {allSubTopics.map((s) => {
                      const qCount = set.diagnosticQuestions.filter(
                        (q) => q.subTopicId === s.id
                      ).length;
                      const isBuilt =
                        qCount >= 5 ||
                        (set.diagnosticGeneratedSubTopicIds || []).includes(
                          s.id
                        );
                      return (
                        <div
                          key={s.id}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                            isBuilt
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                              : qCount > 0
                              ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                              : "border-zinc-800 bg-zinc-950/60 text-zinc-400"
                          }`}
                        >
                          <span className="truncate font-medium">
                            {s.title}
                          </span>
                          <span className="shrink-0 font-mono text-[11px]">
                            {isBuilt
                              ? `✓ ${qCount} Qs`
                              : qCount > 0
                              ? `${qCount}/5 Qs`
                              : "Pending"}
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
                      {set.diagnosticIndex === 0
                        ? `Start Answering (${readyUnansweredCount} Qs Ready)`
                        : `Resume Answering (${readyUnansweredCount} Ready)`}
                    </button>
                  ) : (
                    ungeneratedDiagnosticSubs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => generateDiagnosticChunks(1, true)}
                        className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 hover:bg-indigo-500"
                      >
                        <Play className="h-4 w-4" />
                        Start Quiz Immediately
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
                      Load All Remaining Quiz Questions (
                      {ungeneratedDiagnosticSubs.length} sub-topics)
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
                  "Preloading examiner mark schemes & model answers...",
                ]}
                matrixItems={revisionMatrix}
              />
            ) : activeRevisionItem ? (
              <div className="space-y-4">
                <SkippedQuestionsHud
                  skippedEntries={revisionSkippedEntries}
                  activeSkippedId={
                    reviewingRevisionSkippedId &&
                    revisionSkippedEntries.some(
                      (e) => e.question.id === reviewingRevisionSkippedId
                    )
                      ? reviewingRevisionSkippedId
                      : null
                  }
                  currentFrontierNumber={
                    revisionIndex < revisionQuestions.length
                      ? revisionIndex + 1
                      : null
                  }
                  onSelectSkipped={(qId) =>
                    setReviewingRevisionSkippedId(qId)
                  }
                  onReturnToCurrent={() => setReviewingRevisionSkippedId(null)}
                  onFinishSkippingRemaining={() => {
                    setRevisionSkippedIds([]);
                    setReviewingRevisionSkippedId(null);
                    setRevisionQuestions([]);
                    setRevisionIndex(0);
                  }}
                />

                <WrittenQuestionCard
                  key={activeRevisionItem.question.id}
                  question={activeRevisionItem.question}
                  questionNumber={activeRevisionItem.questionNumber}
                  totalQuestions={revisionQuestions.length}
                  level={set.level}
                  subject={set.subject}
                  examBoard={set.examBoard}
                  mode="revision"
                  onGradingChange={setIsInlineGrading}
                  onQueueBackgroundGrade={(q, ans, qNum) =>
                    enqueueBackgroundGrade(q, ans, qNum, "revision")
                  }
                  onGraded={handleAttemptGraded}
                  onSkip={handleRevisionSkip}
                  isReviewingSkipped={Boolean(reviewingRevisionSkippedId)}
                  onNext={handleRevisionNext}
                  isLast={
                    reviewingRevisionSkippedId
                      ? revisionSkippedEntries.length <= 1 &&
                        revisionIndex >= revisionQuestions.length
                      : revisionIndex + 1 >= revisionQuestions.length &&
                        revisionSkippedEntries.length === 0
                  }
                />
              </div>
            ) : (
              <div className="rounded-3xl border border-zinc-800 bg-zinc-900/80 p-8 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-2xl font-bold text-zinc-100">
                      Adaptive Revision Queue
                    </h2>
                    <p className="mt-1 max-w-2xl text-sm text-zinc-400">
                      Prioritizes sub-topics you flagged as struggling and areas
                      with lower scores. Answers mark in the background when you
                      click Submit &amp; Next so you stay in flow.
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

        {/* TAB 6: HISTORY & VISUAL ANALYTICS */}
        {activeTab === "history" && (
          <HistoryAnalyticsView
            set={set}
            onPracticeSubTopic={(subId) => {
              const target = allSubTopics.find((s) => s.id === subId);
              if (target) {
                setActiveTab("revision");
                startAdaptiveRevision(target);
              }
            }}
          />
        )}
      </main>
    </div>
  );
}
