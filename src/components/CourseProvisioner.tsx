"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ExamScenarioQuestion,
  LearnerSet,
  Question,
  TermItem,
} from "@/types/revision";
import { safePostJson } from "@/lib/api-client";
import {
  ActivityMatrixItem,
  AiActivityVisualizer,
} from "@/components/AiActivityVisualizer";
import { CheckCircle2, Layers, Play, Sparkles, X } from "lucide-react";

interface CourseProvisionerProps {
  set: LearnerSet;
  autoStart?: boolean;
  isBusyGrading?: boolean;
  onUpdateSet: (updater: (prev: LearnerSet) => LearnerSet) => void;
  onClose?: () => void;
}

export function getCourseReadiness(set: LearnerSet) {
  const allSubs = set.topics.flatMap((t) =>
    t.subTopics.map((s) => ({ ...s, topicTitle: t.title }))
  );

  const subsMissingTerms = allSubs.filter((s) => (s.terms || []).length === 0);
  const subsMissingQuiz = allSubs.filter((s) => {
    const count = set.diagnosticQuestions.filter(
      (q) => q.subTopicId === s.id
    ).length;
    return count < 5 && !(set.diagnosticGeneratedSubTopicIds || []).includes(s.id);
  });
  const missingExam =
    (set.preloadedExamScenarios || []).length === 0 &&
    (set.examAttempts || []).length === 0;

  const isFullyLoaded =
    subsMissingTerms.length === 0 &&
    subsMissingQuiz.length === 0 &&
    !missingExam;

  return {
    allSubs,
    subsMissingTerms,
    subsMissingQuiz,
    missingExam,
    isFullyLoaded,
  };
}

export function CourseProvisioner({
  set,
  autoStart = false,
  isBusyGrading = false,
  onUpdateSet,
  onClose,
}: CourseProvisionerProps) {
  const [running, setRunning] = useState(false);
  const [pausing, setPausing] = useState(false);
  const pauseRef = useRef(false);
  const autoStartedRef = useRef(false);

  const [currentAction, setCurrentAction] = useState<string>("");
  const [matrix, setMatrix] = useState<ActivityMatrixItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Keep latest set snapshot in a ref so the sequential loop reads fresh counts
  const setRef = useRef(set);
  useEffect(() => {
    setRef.current = set;
  }, [set]);

  const readiness = useMemo(() => getCourseReadiness(set), [set]);

  const runSequentialLoadAll = useCallback(async () => {
    if (running) return;
    setRunning(true);
    setPausing(false);
    pauseRef.current = false;
    setError(null);

    const snapshot = setRef.current;
    const allSubs = snapshot.topics.flatMap((t) =>
      t.subTopics.map((s) => ({ ...s, topicTitle: t.title }))
    );

    // Build discrete tile matrix: one tile per sub-topic + 1 starter exam tile
    const initialTiles: ActivityMatrixItem[] = [
      ...allSubs.map((s) => {
        const hasTerms = (s.terms || []).length > 0;
        const qCount = snapshot.diagnosticQuestions.filter(
          (q) => q.subTopicId === s.id
        ).length;
        const hasQuiz =
          qCount >= 5 ||
          (snapshot.diagnosticGeneratedSubTopicIds || []).includes(s.id);
        return {
          id: s.id,
          label: s.title,
          status:
            hasTerms && hasQuiz ? ("done" as const) : ("pending" as const),
          meta:
            hasTerms && hasQuiz
              ? `Ready`
              : `${hasTerms ? "Terms✓" : "Terms"} • ${qCount}/5 Qs`,
        };
      }),
      {
        id: "starter-exam",
        label: "Starter Exam Scenario",
        status:
          (snapshot.preloadedExamScenarios || []).length > 0 ||
          (snapshot.examAttempts || []).length > 0
            ? "done"
            : "pending",
        meta:
          (snapshot.preloadedExamScenarios || []).length > 0
            ? "Ready"
            : "Queued",
      },
    ];
    setMatrix(initialTiles);

    try {
      // Strictly sequential per sub-topic: Terminology -> Quiz Batch 1 (3 Qs) -> Quiz Batch 2 (2 Qs)
      for (const sub of allSubs) {
        if (pauseRef.current) break;

        const latestSet = setRef.current;
        const latestSub =
          latestSet.topics
            .flatMap((t) => t.subTopics)
            .find((s) => s.id === sub.id) || sub;

        const hasTerms = (latestSub.terms || []).length > 0;
        let existingSubQs = latestSet.diagnosticQuestions.filter(
          (q) => q.subTopicId === sub.id
        );
        const alreadyMarkedDone = (
          latestSet.diagnosticGeneratedSubTopicIds || []
        ).includes(sub.id);

        if (hasTerms && (existingSubQs.length >= 5 || alreadyMarkedDone)) {
          continue;
        }

        setMatrix((prev) =>
          prev.map((m) => (m.id === sub.id ? { ...m, status: "active" } : m))
        );

        // 1. Terminology for this sub-topic (~2s)
        if (!hasTerms && !pauseRef.current) {
          setCurrentAction(`Compiling terminology glossary for "${sub.title}"...`);
          const termRes = await safePostJson<{ terms: TermItem[] }>(
            "/api/generate-terms",
            {
              level: latestSet.level,
              subject: latestSet.subject,
              examBoard: latestSet.examBoard,
              subTopic: {
                id: sub.id,
                title: sub.title,
                topicTitle: sub.topicTitle,
                description: sub.description,
                keyTerms: sub.keyTerms,
              },
            },
            { maxRetries: 2 }
          );

          onUpdateSet((prev) => ({
            ...prev,
            topics: prev.topics.map((t) => ({
              ...t,
              subTopics: t.subTopics.map((s) =>
                s.id === sub.id ? { ...s, terms: termRes.terms } : s
              ),
            })),
          }));

          setMatrix((prev) =>
            prev.map((m) =>
              m.id === sub.id
                ? { ...m, meta: `Terms✓ • ${existingSubQs.length}/5 Qs` }
                : m
            )
          );
        }

        // 2. Quiz Micro-Chunk A: 3 Core Questions + Model Answers (~3s)
        if (
          existingSubQs.length < 3 &&
          !alreadyMarkedDone &&
          !pauseRef.current
        ) {
          const neededCore = 3 - existingSubQs.length;
          setCurrentAction(
            `Writing core diagnostic questions & model answers for "${sub.title}"...`
          );
          const qResA = await safePostJson<{ questions: Question[] }>(
            "/api/generate-questions",
            {
              level: latestSet.level,
              subject: latestSet.subject,
              examBoard: latestSet.examBoard,
              mode: "diagnostic",
              batchPhase: "core",
              questionsPerSubTopic: neededCore,
              includeModelAnswer: true,
              existingPrompts: existingSubQs.map((q) => q.prompt),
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

          const addedA = qResA.questions || [];
          existingSubQs = [...existingSubQs, ...addedA];

          onUpdateSet((prev) => ({
            ...prev,
            diagnosticQuestions: [...prev.diagnosticQuestions, ...addedA],
          }));

          setMatrix((prev) =>
            prev.map((m) =>
              m.id === sub.id
                ? { ...m, meta: `Terms✓ • ${existingSubQs.length}/5 Qs` }
                : m
            )
          );
        }

        // 3. Quiz Micro-Chunk B: 2 Extended Questions + Model Answers (~2.5s)
        if (
          existingSubQs.length < 5 &&
          !alreadyMarkedDone &&
          !pauseRef.current
        ) {
          const neededExt = 5 - existingSubQs.length;
          setCurrentAction(
            `Writing applied & synthesis questions for "${sub.title}"...`
          );
          const qResB = await safePostJson<{ questions: Question[] }>(
            "/api/generate-questions",
            {
              level: latestSet.level,
              subject: latestSet.subject,
              examBoard: latestSet.examBoard,
              mode: "diagnostic",
              batchPhase: "extended",
              questionsPerSubTopic: neededExt,
              includeModelAnswer: true,
              existingPrompts: existingSubQs.map((q) => q.prompt),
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

          const addedB = qResB.questions || [];
          existingSubQs = [...existingSubQs, ...addedB];

          onUpdateSet((prev) => ({
            ...prev,
            diagnosticQuestions: [...prev.diagnosticQuestions, ...addedB],
            diagnosticGeneratedSubTopicIds: Array.from(
              new Set([...(prev.diagnosticGeneratedSubTopicIds || []), sub.id])
            ),
          }));
        }

        if (!pauseRef.current) {
          setMatrix((prev) =>
            prev.map((m) =>
              m.id === sub.id ? { ...m, status: "done", meta: "Ready" } : m
            )
          );
        }
      }

      // 4. Starter Exam Scenario Paper (~3.5s)
      const afterSubsSet = setRef.current;
      const needsExam =
        (afterSubsSet.preloadedExamScenarios || []).length === 0 &&
        (afterSubsSet.examAttempts || []).length === 0;

      if (needsExam && !pauseRef.current && allSubs.length > 0) {
        setCurrentAction(
          "Pre-building a ready-to-sit overarching Exam Scenario paper..."
        );
        setMatrix((prev) =>
          prev.map((m) =>
            m.id === "starter-exam" ? { ...m, status: "active" } : m
          )
        );

        const sampleSubs = allSubs.slice(0, 3);
        const examRes = await safePostJson<{
          scenarioQuestion: ExamScenarioQuestion;
        }>(
          "/api/generate-exam",
          {
            level: afterSubsSet.level,
            subject: afterSubsSet.subject,
            examBoard: afterSubsSet.examBoard,
            questionNumber: 1,
            subTopics: sampleSubs.map((s) => ({
              id: s.id,
              title: s.title,
              topicTitle: s.topicTitle,
              description: s.description,
              keyTerms: s.keyTerms,
            })),
          },
          { maxRetries: 2 }
        );

        onUpdateSet((prev) => ({
          ...prev,
          preloadedExamScenarios: [
            ...(prev.preloadedExamScenarios || []),
            examRes.scenarioQuestion,
          ],
        }));

        setMatrix((prev) =>
          prev.map((m) =>
            m.id === "starter-exam"
              ? { ...m, status: "done", meta: "Ready" }
              : m
          )
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Paused on a micro-step. Everything generated so far is saved — click Resume anytime."
      );
    } finally {
      setRunning(false);
      setPausing(false);
      setCurrentAction("");
    }
  }, [running, onUpdateSet]);

  useEffect(() => {
    if (autoStart && !autoStartedRef.current && !readiness.isFullyLoaded) {
      autoStartedRef.current = true;
      const id = requestAnimationFrame(() => {
        runSequentialLoadAll();
      });
      return () => cancelAnimationFrame(id);
    }
  }, [autoStart, readiness.isFullyLoaded, runSequentialLoadAll]);

  if (running) {
    return (
      <AiActivityVisualizer
        title="Sequential Full-Course Loader (One Step at a Time)"
        subtitle={
          currentAction ||
          "Preloading terminology, all 5-question sub-topic sets + model answers, and a starter exam scenario."
        }
        stages={[
          "Running strictly one micro-request at a time (no stacked processes)...",
          "Saving every terminology list, question & model answer immediately...",
          "Preparing zero-wait study experience across all tabs...",
        ]}
        matrixItems={matrix}
        isPausing={pausing}
        onPause={() => {
          pauseRef.current = true;
          setPausing(true);
        }}
      />
    );
  }

  if (readiness.isFullyLoaded) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-emerald-500/30 bg-emerald-500/10 px-6 py-4">
        <div className="flex items-center gap-3">
          <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-400" />
          <div>
            <p className="text-sm font-bold text-emerald-200">
              All Course Material Preloaded & Ready
            </p>
            <p className="text-xs text-emerald-300/80">
              Initialisation quiz ({set.diagnosticQuestions.length} questions +
              model answers), terminology glossary, and starter exam scenario
              are stored locally for instant zero-wait use.
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-emerald-500/30 bg-emerald-950/50 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-900/50"
          >
            Dismiss
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-3xl border border-indigo-500/30 bg-gradient-to-r from-indigo-950/60 via-zinc-900/90 to-violet-950/40 p-6 shadow-xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-3 py-0.5 text-xs font-semibold text-indigo-300">
            <Layers className="h-3.5 w-3.5" /> Zero-Wait Preloader
          </div>
          <h3 className="text-lg font-bold text-zinc-100">
            Load All Course Material Upfront
          </h3>
          <p className="max-w-2xl text-xs leading-relaxed text-zinc-300/90">
            Sequentially loads every remaining item one micro-step at a time (no
            overlapping requests, never times out):{" "}
            <span className="font-semibold text-indigo-200">
              {readiness.subsMissingTerms.length} terminology glossaries
            </span>
            ,{" "}
            <span className="font-semibold text-indigo-200">
              {readiness.subsMissingQuiz.length} sub-topic question packs (~5 Qs
              + model answers each)
            </span>
            {readiness.missingExam ? ", and 1 starter exam scenario" : ""}. Once
            done, every tab opens instantaneously.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isBusyGrading}
            onClick={runSequentialLoadAll}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:bg-indigo-500 disabled:opacity-40"
          >
            {set.diagnosticQuestions.length > 0 ? (
              <>
                <Play className="h-4 w-4" />
                Resume Loading Remaining Material
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Load All Now
              </>
            )}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              title="Hide banner"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="mt-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
          {error}
        </div>
      )}
    </div>
  );
}
