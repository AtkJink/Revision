"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  LearnerSet,
  Question,
  QuestionAttempt,
  SubTopic,
} from "@/types/revision";
import { getLearnerSetById, upsertLearnerSet } from "@/lib/storage";
import {
  computeMasteryAfterAttempt,
  getSetProgress,
  getSubTopicPriority,
  MASTERY_LABELS,
} from "@/lib/mastery";
import { WrittenQuestionCard } from "@/components/WrittenQuestionCard";
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Flag,
  History,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Target,
} from "lucide-react";

type Tab = "checklist" | "diagnostic" | "revision" | "history";

export default function LearnerSetPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 p-10 text-center text-sm text-slate-500">
          Loading learner set...
        </div>
      }
    >
      <LearnerSetContent />
    </Suspense>
  );
}

function LearnerSetContent() {
  const params = useParams<{ id: string }>();
  const [set, setSet] = useState<LearnerSet | null>(null);
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("checklist");

  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Adaptive revision session state
  const [revisionQuestions, setRevisionQuestions] = useState<Question[]>([]);
  const [revisionIndex, setRevisionIndex] = useState(0);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (params?.id) {
        setSet(getLearnerSetById(params.id));
      }
      setMounted(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [params?.id]);

  const progress = useMemo(() => (set ? getSetProgress(set) : null), [set]);

  const weakSubTopics = useMemo(() => {
    if (!set) return [];
    return set.topics
      .flatMap((t) =>
        t.subTopics.map((s) => ({ ...s, topicTitle: t.title }))
      )
      .filter((s) => s.mastery !== "mastered")
      .sort((a, b) => getSubTopicPriority(a) - getSubTopicPriority(b));
  }, [set]);

  function persist(updated: LearnerSet) {
    setSet(updated);
    upsertLearnerSet(updated);
  }

  function toggleFlagWeak(topicId: string, subTopicId: string) {
    if (!set) return;
    const updated: LearnerSet = {
      ...set,
      topics: set.topics.map((t) =>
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
    };
    persist(updated);
  }

  function toggleManualMastered(topicId: string, subTopicId: string) {
    if (!set) return;
    const updated: LearnerSet = {
      ...set,
      topics: set.topics.map((t) =>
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
    };
    persist(updated);
  }

  async function generateBatchQuestions(
    subTopicsInput: Array<{
      id: string;
      title: string;
      topicTitle: string;
      description: string;
      mastery: string;
    }>,
    mode: "diagnostic" | "revision"
  ): Promise<Question[]> {
    if (!set) return [];
    const batchSize = 8;
    const all: Question[] = [];

    for (let i = 0; i < subTopicsInput.length; i += batchSize) {
      const chunk = subTopicsInput.slice(i, i + batchSize);
      const res = await fetch("/api/generate-questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          level: set.level,
          subject: set.subject,
          examBoard: set.examBoard,
          sourceNotes: set.sourceNotes,
          mode,
          subTopics: chunk,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate questions.");
      }
      all.push(...(data.questions || []));
    }

    return all;
  }

  async function startDiagnosticQuiz() {
    if (!set) return;
    setLoadingQuestions(true);
    setError(null);
    try {
      const allSubs = set.topics.flatMap((t) =>
        t.subTopics.map((s) => ({
          id: s.id,
          title: s.title,
          topicTitle: t.title,
          description: s.description,
          mastery: s.mastery,
        }))
      );
      const questions = await generateBatchQuestions(allSubs, "diagnostic");
      persist({
        ...set,
        diagnosticQuestions: questions,
        diagnosticIndex: 0,
        diagnosticCompleted: false,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start quiz.");
    } finally {
      setLoadingQuestions(false);
    }
  }

  async function startAdaptiveRevision(specificSubTopic?: SubTopic & { topicTitle: string }) {
    if (!set) return;
    setLoadingQuestions(true);
    setError(null);
    try {
      const targets = specificSubTopic
        ? [specificSubTopic]
        : weakSubTopics.slice(0, 4);

      if (targets.length === 0) {
        setError("All sub-topics are already mastered!");
        setLoadingQuestions(false);
        return;
      }

      const questions = await generateBatchQuestions(
        targets.map((s) => ({
          id: s.id,
          title: s.title,
          topicTitle: s.topicTitle,
          description: s.description,
          mastery: s.mastery,
        })),
        "revision"
      );

      setRevisionQuestions(questions);
      setRevisionIndex(0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to generate revision."
      );
    } finally {
      setLoadingQuestions(false);
    }
  }

  function handleAttemptGraded(attempt: QuestionAttempt) {
    if (!set) return;
    const updatedTopics = set.topics.map((t) => ({
      ...t,
      subTopics: t.subTopics.map((s) => {
        if (s.id !== attempt.subTopicId) return s;
        const nextMastery = computeMasteryAfterAttempt(
          s,
          attempt.percentage,
          attempt.maxMarks,
          attempt.mode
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
    }));

    persist({
      ...set,
      topics: updatedTopics,
      attempts: [attempt, ...set.attempts],
    });
  }

  function handleDiagnosticNext() {
    if (!set) return;
    const nextIdx = set.diagnosticIndex + 1;
    if (nextIdx >= set.diagnosticQuestions.length) {
      persist({
        ...set,
        diagnosticCompleted: true,
        diagnosticIndex: set.diagnosticQuestions.length,
      });
      setActiveTab("checklist");
    } else {
      persist({
        ...set,
        diagnosticIndex: nextIdx,
      });
    }
  }

  function handleRevisionNext() {
    const nextIdx = revisionIndex + 1;
    if (nextIdx >= revisionQuestions.length) {
      setRevisionQuestions([]);
      setRevisionIndex(0);
      setActiveTab("checklist");
    } else {
      setRevisionIndex(nextIdx);
    }
  }

  if (!mounted) {
    return (
      <div className="min-h-screen bg-slate-50 p-10 text-center text-sm text-slate-500">
        Loading learner set...
      </div>
    );
  }

  if (!set || !progress) {
    return (
      <div className="min-h-screen bg-slate-50 p-10 text-center">
        <p className="text-lg font-semibold text-slate-900">
          Learner set not found
        </p>
        <Link
          href="/"
          className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-indigo-600"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-5xl px-6 py-5">
          <div className="mb-3 flex items-center justify-between">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All Learner Sets
            </Link>
            <div className="flex items-center gap-2 text-xs">
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-semibold text-indigo-700">
                {set.level}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700">
                {set.subject}
              </span>
              {set.examBoard && (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600">
                  {set.examBoard}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">{set.title}</h1>
              <p className="mt-1 text-xs text-slate-500">
                {progress.mastered} of {progress.total} sub-topics mastered •{" "}
                {progress.struggling} weak areas
              </p>
            </div>

            <div className="w-full sm:w-56">
              <div className="mb-1 flex justify-between text-xs font-medium">
                <span className="text-slate-600">Course Mastery</span>
                <span className="text-slate-900">
                  {progress.completionPercent}%
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-indigo-600 transition-all"
                  style={{ width: `${progress.completionPercent}%` }}
                />
              </div>
            </div>
          </div>

          <nav className="mt-6 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            {[
              { id: "checklist", label: "Checklist", icon: ClipboardList },
              {
                id: "diagnostic",
                label: set.diagnosticCompleted
                  ? "Initialisation Quiz (Done)"
                  : "Initialisation Quiz",
                icon: Sparkles,
              },
              { id: "revision", label: "Adaptive Revision", icon: Target },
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
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                    active
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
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

      <main className="mx-auto max-w-5xl px-6 py-8">
        {error && (
          <div className="mb-6 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            {error}
          </div>
        )}

        {activeTab === "checklist" && (
          <div className="space-y-6">
            {!set.diagnosticCompleted && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-indigo-200 bg-indigo-50 p-5">
                <div>
                  <h2 className="text-base font-bold text-indigo-950">
                    Step 1: Run your Initialisation Quiz
                  </h2>
                  <p className="text-sm text-indigo-800">
                    Answer closed-book written questions across each sub-topic
                    so we can pinpoint your exact strengths and weak spots.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("diagnostic")}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
                >
                  <Play className="h-4 w-4" />
                  Go to Initialisation Quiz
                </button>
              </div>
            )}

            {set.topics.map((topic) => (
              <div
                key={topic.id}
                className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
              >
                <div className="mb-4">
                  <h3 className="text-lg font-bold text-slate-900">
                    {topic.title}
                  </h3>
                  {topic.description && (
                    <p className="text-xs text-slate-500">
                      {topic.description}
                    </p>
                  )}
                </div>

                <div className="space-y-3">
                  {topic.subTopics.map((sub) => {
                    const badge = MASTERY_LABELS[sub.mastery];
                    const lastScore =
                      sub.scoreHistory.length > 0
                        ? sub.scoreHistory[sub.scoreHistory.length - 1]
                        : null;

                    return (
                      <div
                        key={sub.id}
                        className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:flex-row sm:items-center"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {sub.title}
                            </span>
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.badgeClass}`}
                            >
                              {badge.label}
                            </span>
                            {sub.userFlaggedWeak && (
                              <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700">
                                Flagged Weak
                              </span>
                            )}
                            {lastScore !== null && (
                              <span className="text-xs text-slate-500">
                                Last score: {lastScore}%
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-600">
                            {sub.description}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleFlagWeak(topic.id, sub.id)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                              sub.userFlaggedWeak
                                ? "border-rose-300 bg-rose-50 text-rose-700"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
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
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                              sub.mastery === "mastered"
                                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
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
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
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

        {activeTab === "diagnostic" && (
          <div className="space-y-6">
            {loadingQuestions ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 text-center">
                <Loader2 className="mb-3 h-8 w-8 animate-spin text-indigo-600" />
                <p className="text-sm font-semibold text-slate-900">
                  Generating your closed-book Initialisation Quiz...
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Writing probing questions across all {progress.total}{" "}
                  sub-topics.
                </p>
              </div>
            ) : set.diagnosticQuestions.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
                <h2 className="text-xl font-bold text-slate-900">
                  Initialisation Quiz
                </h2>
                <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600">
                  You will be asked {progress.total} written-answer questions
                  (one per sub-topic). No outside help or hints are shown while
                  answering—after each submission, Gemini marks your response
                  and shows what you missed.
                </p>
                <button
                  type="button"
                  onClick={startDiagnosticQuiz}
                  className="mt-6 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
                >
                  <Play className="h-4 w-4" />
                  Generate & Start Quiz
                </button>
              </div>
            ) : set.diagnosticCompleted ? (
              <div className="rounded-2xl border border-emerald-200 bg-white p-8 text-center">
                <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-emerald-600" />
                <h2 className="text-xl font-bold text-slate-900">
                  Initialisation Quiz Complete
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
                  Your checklist has been updated with your strengths and weak
                  areas. Head to Adaptive Revision to target the areas that need
                  work.
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab("revision")}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
                  >
                    <Target className="h-4 w-4" />
                    Start Adaptive Revision
                  </button>
                  <button
                    type="button"
                    onClick={startDiagnosticQuiz}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Retake Quiz
                  </button>
                </div>
              </div>
            ) : (
              <WrittenQuestionCard
                key={set.diagnosticQuestions[set.diagnosticIndex].id}
                question={set.diagnosticQuestions[set.diagnosticIndex]}
                questionNumber={set.diagnosticIndex + 1}
                totalQuestions={set.diagnosticQuestions.length}
                level={set.level}
                subject={set.subject}
                examBoard={set.examBoard}
                mode="diagnostic"
                onGraded={handleAttemptGraded}
                onNext={handleDiagnosticNext}
                isLast={
                  set.diagnosticIndex + 1 >= set.diagnosticQuestions.length
                }
              />
            )}
          </div>
        )}

        {activeTab === "revision" && (
          <div className="space-y-6">
            {loadingQuestions ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 text-center">
                <Loader2 className="mb-3 h-8 w-8 animate-spin text-indigo-600" />
                <p className="text-sm font-semibold text-slate-900">
                  Building targeted higher-mark questions...
                </p>
              </div>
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
              <div className="rounded-2xl border border-slate-200 bg-white p-8">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900">
                      Adaptive Revision Queue
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">
                      Prioritizes flagged weak areas and sub-topics where you
                      scored lower. Score 80%+ twice in a row (or 85%+ on a
                      5+ mark question) to tick off a sub-topic as Mastered.
                    </p>
                  </div>

                  {weakSubTopics.length > 0 && (
                    <button
                      type="button"
                      onClick={() => startAdaptiveRevision()}
                      className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
                    >
                      <Play className="h-4 w-4" />
                      Practice Top {Math.min(4, weakSubTopics.length)} Weak
                      Areas
                    </button>
                  )}
                </div>

                {weakSubTopics.length === 0 ? (
                  <div className="mt-8 rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center">
                    <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-emerald-600" />
                    <p className="font-semibold text-emerald-900">
                      All sub-topics are mastered!
                    </p>
                    <p className="mt-1 text-xs text-emerald-700">
                      You can still flag any sub-topic in the Checklist tab if
                      you want to revisit it.
                    </p>
                  </div>
                ) : (
                  <div className="mt-6 space-y-3">
                    {weakSubTopics.map((sub) => {
                      const badge = MASTERY_LABELS[sub.mastery];
                      return (
                        <div
                          key={sub.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-medium text-slate-500">
                                {sub.topicTitle}
                              </span>
                              <span
                                className={`rounded-full border px-2 py-0.5 text-xs font-medium ${badge.badgeClass}`}
                              >
                                {badge.label}
                              </span>
                              {sub.userFlaggedWeak && (
                                <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700">
                                  Flagged Weak
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-sm font-semibold text-slate-900">
                              {sub.title}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => startAdaptiveRevision(sub)}
                            className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            Practice This
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === "history" && (
          <div className="space-y-4">
            {set.attempts.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
                No graded answers yet. Complete questions in the Initialisation
                Quiz or Adaptive Revision to see your history here.
              </div>
            ) : (
              set.attempts.map((attempt) => (
                <div
                  key={attempt.id}
                  className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700 capitalize">
                        {attempt.mode}
                      </span>
                      <span className="font-semibold text-indigo-700">
                        {attempt.subTopicTitle}
                      </span>
                    </div>
                    <span className="text-sm font-bold text-slate-900">
                      {attempt.awardedMarks} / {attempt.maxMarks} marks (
                      {attempt.percentage}%)
                    </span>
                  </div>
                  <p className="mb-3 text-sm font-semibold text-slate-900">
                    {attempt.prompt}
                  </p>
                  <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
                    <span className="font-semibold">Your answer: </span>
                    {attempt.userAnswer}
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-slate-600">
                    <span className="font-semibold text-slate-800">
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
