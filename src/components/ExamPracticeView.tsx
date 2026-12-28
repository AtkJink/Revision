"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ExamPartGrade,
  ExamScenarioQuestion,
  ExamSessionAttempt,
  LearnerSet,
  QuestionAttempt,
} from "@/types/revision";
import { safePostJson } from "@/lib/api-client";
import {
  computeMasteryAfterAttempt,
  getSubTopicPriority,
} from "@/lib/mastery";
import {
  ActivityMatrixItem,
  AiActivityVisualizer,
} from "@/components/AiActivityVisualizer";
import {
  FileText,
  Sparkles,
  Clock,
  Send,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Lock,
} from "lucide-react";

interface ExamPracticeViewProps {
  set: LearnerSet;
  onUpdateSet: (updater: (prev: LearnerSet) => LearnerSet) => void;
}

export function ExamPracticeView({ set, onUpdateSet }: ExamPracticeViewProps) {
  const [focusMode, setFocusMode] = useState<"weak" | "all" | string>("weak");
  const [scenarioCount, setScenarioCount] = useState<1 | 2 | 3>(1);
  const [showTimer, setShowTimer] = useState(true);

  const [generating, setGenerating] = useState(false);
  const [matrixItems, setMatrixItems] = useState<ActivityMatrixItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Active exam paper state
  const [scenarios, setScenarios] = useState<ExamScenarioQuestion[]>([]);
  const [activeScenarioIdx, setActiveScenarioIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Grading & results state
  const [grading, setGrading] = useState(false);
  const [gradingMatrix, setGradingMatrix] = useState<ActivityMatrixItem[]>([]);
  const [completedSession, setCompletedSession] =
    useState<ExamSessionAttempt | null>(null);
  const [usingPreloadedId, setUsingPreloadedId] = useState<string | null>(null);
  const [mobileScenarioOpen, setMobileScenarioOpen] = useState(true);

  useEffect(() => {
    if (scenarios.length === 0 || completedSession || grading) return;
    const id = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [scenarios.length, completedSession, grading]);

  const allSubTopics = useMemo(
    () =>
      set.topics.flatMap((t) =>
        t.subTopics.map((s) => ({
          ...s,
          topicId: t.id,
          topicTitle: t.title,
        }))
      ),
    [set.topics]
  );

  async function handleGenerateExam() {
    setGenerating(true);
    setError(null);
    setCompletedSession(null);
    setAnswers({});
    setActiveScenarioIdx(0);
    setElapsedSeconds(0);

    let pool = [...allSubTopics];
    if (focusMode === "weak") {
      const sorted = [...allSubTopics].sort(
        (a, b) => getSubTopicPriority(a) - getSubTopicPriority(b)
      );
      pool = sorted.slice(0, Math.max(3, scenarioCount * 3));
    } else if (focusMode !== "all") {
      pool = allSubTopics.filter((s) => s.topicId === focusMode);
    }

    if (pool.length === 0) pool = allSubTopics;

    const tiles: ActivityMatrixItem[] = Array.from(
      { length: scenarioCount },
      (_, idx) => ({
        id: `q-${idx + 1}`,
        label: `Exam Scenario Question ${idx + 1}`,
        status: "pending",
      })
    );
    setMatrixItems(tiles);

    const builtScenarios: ExamScenarioQuestion[] = [];
    const previousTitles: string[] = [];

    for (let i = 0; i < scenarioCount; i++) {
      const tileId = `q-${i + 1}`;
      setMatrixItems((prev) =>
        prev.map((m) => (m.id === tileId ? { ...m, status: "active" } : m))
      );

      // Pick 2-3 sub-topics to weave together for this overarching scenario
      const startOffset = (i * 2) % pool.length;
      const slice = [
        pool[startOffset % pool.length],
        pool[(startOffset + 1) % pool.length],
        pool[(startOffset + 2) % pool.length],
      ].filter(
        (item, index, arr) =>
          item && arr.findIndex((x) => x.id === item.id) === index
      );

      try {
        const res = await safePostJson<{
          scenarioQuestion: ExamScenarioQuestion;
        }>("/api/generate-exam", {
          level: set.level,
          subject: set.subject,
          examBoard: set.examBoard,
          sourceNotes: set.sourceNotes,
          questionNumber: i + 1,
          subTopics: slice.map((s) => ({
            id: s.id,
            title: s.title,
            topicTitle: s.topicTitle,
            description: s.description,
            keyTerms: s.keyTerms,
          })),
          previousTitles,
        });

        builtScenarios.push(res.scenarioQuestion);
        previousTitles.push(res.scenarioQuestion.title);
        setScenarios([...builtScenarios]);

        setMatrixItems((prev) =>
          prev.map((m) =>
            m.id === tileId
              ? {
                  ...m,
                  status: "done",
                  meta: `${res.scenarioQuestion.totalMarks}m`,
                }
              : m
          )
        );
      } catch (err) {
        setMatrixItems((prev) =>
          prev.map((m) => (m.id === tileId ? { ...m, status: "error" } : m))
        );
        setError(
          err instanceof Error
            ? err.message
            : "Failed to build remaining exam scenarios."
        );
        break;
      }
    }

    setGenerating(false);
  }

  async function handleSubmitPaper() {
    if (scenarios.length === 0 || grading) return;
    setGrading(true);
    setError(null);

    const tiles: ActivityMatrixItem[] = scenarios.map((sc) => ({
      id: sc.id,
      label: `Marking Q${sc.questionNumber}: ${sc.title}`,
      status: "pending",
    }));
    setGradingMatrix(tiles);

    const gradedScenarios: ExamSessionAttempt["scenarios"] = [];
    const commentaries: string[] = [];
    const individualAttempts: QuestionAttempt[] = [];

    for (const sc of scenarios) {
      setGradingMatrix((prev) =>
        prev.map((m) => (m.id === sc.id ? { ...m, status: "active" } : m))
      );

      try {
        const res = await safePostJson<{
          scenarioCommentary: string;
          partGrades: ExamPartGrade[];
        }>("/api/grade-exam", {
          level: set.level,
          subject: set.subject,
          examBoard: set.examBoard,
          scenarioQuestion: sc,
          answers,
        });

        commentaries.push(
          `Q${sc.questionNumber}: ${res.scenarioCommentary}`
        );
        gradedScenarios.push({
          scenarioId: sc.id,
          title: sc.title,
          scenario: sc.scenario,
          dataOrContext: sc.dataOrContext,
          partGrades: res.partGrades,
        });

        const scAwarded = res.partGrades.reduce(
          (sum, p) => sum + p.awardedMarks,
          0
        );
        setGradingMatrix((prev) =>
          prev.map((m) =>
            m.id === sc.id
              ? {
                  ...m,
                  status: "done",
                  meta: `${scAwarded}/${sc.totalMarks}m`,
                }
              : m
          )
        );

        for (const pg of res.partGrades) {
          const partObj = sc.parts.find((p) => p.id === pg.partId);
          individualAttempts.push({
            id: crypto.randomUUID(),
            questionId: pg.partId,
            subTopicId: pg.subTopicId,
            subTopicTitle: pg.subTopicTitle,
            mode: "exam",
            prompt: `[Exam Q${sc.questionNumber}${pg.label}] ${
              partObj?.prompt || ""
            }`,
            maxMarks: pg.maxMarks,
            userAnswer: pg.userAnswer || "[Blank]",
            awardedMarks: pg.awardedMarks,
            percentage: pg.percentage,
            feedback: pg.feedback,
            strengths: pg.strengths,
            gaps: pg.gaps,
            modelAnswer: pg.modelAnswer,
            createdAt: new Date().toISOString(),
          });
        }
      } catch (err) {
        setGradingMatrix((prev) =>
          prev.map((m) => (m.id === sc.id ? { ...m, status: "error" } : m))
        );
        setError(
          err instanceof Error ? err.message : "Failed while marking exam."
        );
        setGrading(false);
        return;
      }
    }

    const totalMarks = gradedScenarios.reduce(
      (sum, sc) =>
        sum + sc.partGrades.reduce((pSum, p) => pSum + p.maxMarks, 0),
      0
    );
    const awardedMarks = gradedScenarios.reduce(
      (sum, sc) =>
        sum + sc.partGrades.reduce((pSum, p) => pSum + p.awardedMarks, 0),
      0
    );
    const percentage =
      totalMarks > 0 ? Math.round((awardedMarks / totalMarks) * 100) : 0;

    const sessionResult: ExamSessionAttempt = {
      id: crypto.randomUUID(),
      title:
        scenarios.length === 1
          ? scenarios[0].title
          : `${set.subject} Exam Practice (${scenarios.length} Scenarios)`,
      totalMarks,
      awardedMarks,
      percentage,
      overallFeedback: commentaries.join(" "),
      scenarios: gradedScenarios,
      createdAt: new Date().toISOString(),
    };

    onUpdateSet((prevSet) => ({
      ...prevSet,
      preloadedExamScenarios: usingPreloadedId
        ? (prevSet.preloadedExamScenarios || []).filter(
            (p) => p.id !== usingPreloadedId
          )
        : prevSet.preloadedExamScenarios,
      attempts: [...individualAttempts, ...prevSet.attempts],
      examAttempts: [sessionResult, ...(prevSet.examAttempts || [])],
      topics: prevSet.topics.map((t) => ({
        ...t,
        subTopics: t.subTopics.map((s) => {
          const matchingGrades = individualAttempts.filter(
            (a) => a.subTopicId === s.id
          );
          if (matchingGrades.length === 0) return s;
          let updatedSub = { ...s };
          for (const att of matchingGrades) {
            const nextMastery = computeMasteryAfterAttempt(
              updatedSub,
              att.percentage,
              att.maxMarks,
              "exam"
            );
            updatedSub = {
              ...updatedSub,
              mastery: nextMastery,
              userFlaggedWeak:
                nextMastery === "mastered" ? false : updatedSub.userFlaggedWeak,
              scoreHistory: [...updatedSub.scoreHistory, att.percentage],
              lastPracticedAt: att.createdAt,
            };
          }
          return updatedSub;
        }),
      })),
    }));

    setCompletedSession(sessionResult);
    setGrading(false);
  }

  function formatTime(sec: number) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  if (generating) {
    return (
      <AiActivityVisualizer
        title="Constructing Exam-Style Scenario Paper"
        subtitle={`Designing authentic ${
          set.examBoard || ""
        } ${set.level} overarching stimulus & linked multi-part questions.`}
        stages={[
          "Synthesizing realistic applied scenario & stimulus context...",
          "Building supporting experimental/contextual data...",
          "Drafting escalating multi-part questions (a), (b), (c)...",
          "Calibrating official mark scheme & command words...",
        ]}
        matrixItems={matrixItems}
      />
    );
  }

  if (grading) {
    return (
      <AiActivityVisualizer
        title="Examiner Marking Your Exam Script"
        subtitle="Evaluating scenario linkage, technical terminology, and multi-part mark schemes."
        stages={[
          "Cross-referencing answers with overarching scenario...",
          "Awarding part-by-part marks against rubric...",
          "Writing examiner report & model responses...",
        ]}
        matrixItems={gradingMatrix}
      />
    );
  }

  // Post-Exam Marked Report View
  if (completedSession) {
    return (
      <div className="space-y-6">
        <div className="rounded-3xl border border-zinc-800 bg-zinc-900/85 p-6 sm:p-8 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="rounded-full border border-indigo-500/30 bg-indigo-500/15 px-3 py-0.5 text-xs font-semibold text-indigo-300">
                Marked Exam Script
              </span>
              <h2 className="mt-2 text-2xl font-bold text-zinc-100">
                {completedSession.awardedMarks} / {completedSession.totalMarks}{" "}
                marks{" "}
                <span className="text-lg font-medium text-zinc-400">
                  ({completedSession.percentage}%)
                </span>
              </h2>
            </div>

            <button
              type="button"
              onClick={() => {
                setScenarios([]);
                setCompletedSession(null);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <RotateCcw className="h-4 w-4" />
              New Exam Practice
            </button>
          </div>

          <p className="mt-4 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4 text-sm leading-relaxed text-zinc-300">
            {completedSession.overallFeedback}
          </p>
        </div>

        {completedSession.scenarios.map((sc, idx) => (
          <div
            key={sc.scenarioId}
            className="space-y-5 rounded-3xl border border-zinc-800 bg-zinc-900/75 p-6 sm:p-8"
          >
            <div>
              <span className="font-mono text-xs uppercase text-indigo-400">
                Question {idx + 1}
              </span>
              <h3 className="text-lg font-bold text-zinc-100">{sc.title}</h3>
              <div className="mt-3 rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4 text-sm leading-relaxed text-zinc-300 whitespace-pre-wrap">
                {sc.scenario}
                {sc.dataOrContext && (
                  <pre className="mt-3 overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900 p-3 font-mono text-xs text-zinc-200">
                    {sc.dataOrContext}
                  </pre>
                )}
              </div>
            </div>

            <div className="space-y-4">
              {sc.partGrades.map((pg) => (
                <div
                  key={pg.partId}
                  className="rounded-2xl border border-zinc-800 bg-zinc-950/50 p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-indigo-300">
                        Part {pg.label}
                      </span>
                      <span className="text-xs text-zinc-400">
                        • {pg.subTopicTitle}
                      </span>
                    </div>
                    <span
                      className={`rounded-full border px-3 py-0.5 text-xs font-semibold ${
                        pg.percentage >= 75
                          ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                          : pg.percentage >= 50
                          ? "border-amber-500/30 bg-amber-500/15 text-amber-300"
                          : "border-rose-500/30 bg-rose-500/15 text-rose-300"
                      }`}
                    >
                      {pg.awardedMarks} / {pg.maxMarks} marks
                    </span>
                  </div>

                  <div className="rounded-xl bg-zinc-900/80 p-3 text-xs text-zinc-300 whitespace-pre-wrap">
                    <span className="font-semibold text-zinc-400">
                      Your answer:{" "}
                    </span>
                    {pg.userAnswer || "[No answer written]"}
                  </div>

                  <p className="text-xs leading-relaxed text-zinc-200">
                    <span className="font-semibold text-indigo-300">
                      Examiner:{" "}
                    </span>
                    {pg.feedback}
                  </p>

                  <div className="grid gap-3 md:grid-cols-2">
                    {pg.strengths.length > 0 && (
                      <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] p-3 text-xs text-zinc-200">
                        <p className="mb-1 flex items-center gap-1 font-semibold text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Credited
                        </p>
                        <ul className="space-y-1">
                          {pg.strengths.map((s, i) => (
                            <li key={i}>• {s}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {pg.gaps.length > 0 && (
                      <div className="rounded-xl border border-rose-500/20 bg-rose-500/[0.06] p-3 text-xs text-zinc-200">
                        <p className="mb-1 flex items-center gap-1 font-semibold text-rose-300">
                          <AlertCircle className="h-3.5 w-3.5" /> Missed Points
                        </p>
                        <ul className="space-y-1">
                          {pg.gaps.map((g, i) => (
                            <li key={i}>• {g}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/90 p-3 text-xs text-zinc-300">
                    <span className="font-semibold text-zinc-400">
                      Model Answer:{" "}
                    </span>
                    {pg.modelAnswer}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  // Active Exam Paper Sitting View
  if (scenarios.length > 0) {
    const currentScenario = scenarios[activeScenarioIdx];
    const paperMarks = scenarios.reduce((sum, s) => sum + s.totalMarks, 0);
    const recommendedMinutes = Math.ceil(paperMarks * 1.2);

    return (
      <div className="space-y-5">
        {/* Top Exam Bar */}
        <div className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/90 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5 sm:py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            {scenarios.map((sc, idx) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setActiveScenarioIdx(idx)}
                className={`rounded-xl px-3.5 py-2 sm:py-1.5 text-xs font-semibold transition ${
                  idx === activeScenarioIdx
                    ? "bg-indigo-600 text-white"
                    : "border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Q{sc.questionNumber} ({sc.totalMarks}m)
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            {showTimer && (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5 font-mono text-xs text-zinc-300">
                <Clock className="h-3.5 w-3.5 text-indigo-400" />
                {formatTime(elapsedSeconds)} / ~{recommendedMinutes}m
              </span>
            )}
            <span className="hidden sm:inline-flex items-center gap-1 text-xs text-zinc-400">
              <Lock className="h-3.5 w-3.5" /> Closed-book
            </span>
            <button
              type="button"
              onClick={handleSubmitPaper}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-emerald-500/20 hover:bg-emerald-500"
            >
              <Send className="h-3.5 w-3.5" />
              Submit Exam
            </button>
          </div>
        </div>

        {/* Mobile Quick-Toggle Stimulus Drawer */}
        <div className="sticky top-2 z-10 lg:hidden">
          <div className="rounded-2xl border border-indigo-500/30 bg-zinc-900/95 p-3 shadow-xl backdrop-blur-md">
            <button
              type="button"
              onClick={() => setMobileScenarioOpen((prev) => !prev)}
              className="flex w-full items-center justify-between text-left text-xs font-semibold text-indigo-200"
            >
              <span className="truncate pr-2">
                Q{currentScenario.questionNumber} Scenario:{" "}
                {currentScenario.title}
              </span>
              <span className="shrink-0 rounded-lg border border-indigo-500/30 bg-indigo-500/15 px-2.5 py-1 text-[11px]">
                {mobileScenarioOpen ? "Hide Stimulus" : "View Stimulus"}
              </span>
            </button>
            {mobileScenarioOpen && (
              <div className="mt-3 max-h-60 overflow-y-auto border-t border-zinc-800 pt-3 text-xs leading-relaxed text-zinc-200 whitespace-pre-wrap">
                {currentScenario.scenario}
                {currentScenario.dataOrContext && (
                  <pre className="mt-2.5 overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px] text-indigo-100">
                    {currentScenario.dataOrContext}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">
            {error}
          </div>
        )}

        {/* Split Exam Layout: Sticky Overarching Scenario (Desktop) + Linked Multi-part Questions */}
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="hidden lg:block lg:col-span-5">
            <div className="sticky top-6 rounded-3xl border border-zinc-800 bg-zinc-900/85 p-6 shadow-xl">
              <div className="mb-3 flex items-center justify-between">
                <span className="font-mono text-xs font-bold uppercase tracking-wider text-indigo-400">
                  Question {currentScenario.questionNumber} Stimulus
                </span>
                <span className="rounded-full border border-zinc-700 bg-zinc-800 px-2.5 py-0.5 text-xs font-medium text-zinc-300">
                  Total: {currentScenario.totalMarks} marks
                </span>
              </div>
              <h3 className="text-lg font-bold text-zinc-100">
                {currentScenario.title}
              </h3>
              <p className="mt-1 text-xs text-zinc-400">
                {currentScenario.topicFocus}
              </p>

              <div className="mt-4 space-y-3 border-t border-zinc-800/90 pt-4 text-sm leading-relaxed text-zinc-200 whitespace-pre-wrap">
                {currentScenario.scenario}
              </div>

              {currentScenario.dataOrContext && (
                <div className="mt-4">
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Figure / Supporting Data
                  </p>
                  <pre className="overflow-x-auto rounded-2xl border border-zinc-800 bg-zinc-950 p-3.5 font-mono text-xs leading-relaxed text-indigo-100">
                    {currentScenario.dataOrContext}
                  </pre>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-4 lg:col-span-7">
            {currentScenario.parts.map((part) => (
              <div
                key={part.id}
                className="rounded-3xl border border-zinc-800 bg-zinc-900/80 p-6 shadow-lg"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-indigo-500/15 px-2.5 py-1 font-mono text-xs font-bold text-indigo-300 border border-indigo-500/30">
                      {currentScenario.questionNumber}
                      {part.label}
                    </span>
                    <span className="text-xs text-zinc-400">
                      {part.subTopicTitle}
                    </span>
                  </div>
                  <span className="font-mono text-xs font-semibold text-zinc-300">
                    [{part.maxMarks} {part.maxMarks === 1 ? "mark" : "marks"}]
                  </span>
                </div>

                <p className="mb-4 text-sm font-medium leading-relaxed text-zinc-100 sm:text-base">
                  {part.prompt}
                </p>

                <textarea
                  rows={Math.max(3, Math.min(8, part.maxMarks + 1))}
                  value={answers[part.id] || ""}
                  onChange={(e) =>
                    setAnswers((prev) => ({
                      ...prev,
                      [part.id]: e.target.value,
                    }))
                  }
                  placeholder={`Write your ${part.maxMarks}-mark exam answer for ${part.label}...`}
                  className="w-full rounded-2xl border border-zinc-800 bg-zinc-950/80 p-3.5 sm:p-4 text-base sm:text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            ))}

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => {
                  if (
                    window.confirm(
                      "Discard this exam session without marking?"
                    )
                  ) {
                    setScenarios([]);
                  }
                }}
                className="text-xs text-zinc-500 hover:text-zinc-300"
              >
                Discard Paper
              </button>

              {activeScenarioIdx + 1 < scenarios.length ? (
                <button
                  type="button"
                  onClick={() => setActiveScenarioIdx((i) => i + 1)}
                  className="rounded-xl bg-zinc-100 px-5 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-white"
                >
                  Continue to Question {activeScenarioIdx + 2} →
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSubmitPaper}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-emerald-500/20 hover:bg-emerald-500"
                >
                  <Send className="h-3.5 w-3.5" />
                  Submit Exam for Marking
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Seamless Exam Configurator Landing
  const preloadedList = set.preloadedExamScenarios || [];

  return (
    <div className="space-y-6">
      {preloadedList.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-emerald-500/30 bg-emerald-500/10 p-6 shadow-lg">
          <div>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3 py-0.5 text-xs font-semibold text-emerald-300">
              Instant Zero-Wait Ready
            </span>
            <h3 className="mt-2 text-lg font-bold text-zinc-100">
              {preloadedList[0].title} ({preloadedList[0].totalMarks} marks)
            </h3>
            <p className="mt-0.5 text-xs text-zinc-300">
              Preloaded overarching scenario covering {preloadedList[0].topicFocus} — open immediately with zero loading.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setUsingPreloadedId(preloadedList[0].id);
              setScenarios([preloadedList[0]]);
              setAnswers({});
              setActiveScenarioIdx(0);
              setElapsedSeconds(0);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-emerald-500/20 hover:bg-emerald-500"
          >
            <Sparkles className="h-4 w-4" />
            Sit Preloaded Exam Now
          </button>
        </div>
      )}

      <div className="rounded-3xl border border-zinc-800 bg-zinc-900/80 p-6 sm:p-8 shadow-xl">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-0.5 text-xs font-semibold text-indigo-300">
          <FileText className="h-3.5 w-3.5" /> Exam-Style Scenario Simulator
        </div>
        <h2 className="mt-2 text-2xl font-bold text-zinc-100">
          Realistic Multi-Part Exam Practice
        </h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-zinc-400">
          Generates authentic {set.examBoard ? `${set.examBoard} ` : ""}
          {set.level} {set.subject} overarching scenarios, experimental/context
          stimuli, and linked parts (a), (b), (c) that test how well you apply
          concepts and terminology under real exam conditions.
        </p>

        {error && (
          <div className="mt-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">
            {error}
          </div>
        )}

        <div className="mt-6 grid gap-5 md:grid-cols-2">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5">
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
              1. Syllabus Focus
            </label>
            <select
              value={focusMode}
              onChange={(e) => setFocusMode(e.target.value)}
              className="mt-2.5 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-base sm:text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="weak">
                Target Weak & Flagged Areas (Recommended)
              </option>
              <option value="all">Full Course Synoptic Mix</option>
              {set.topics.map((t) => (
                <option key={t.id} value={t.id}>
                  Topic Focus: {t.title}
                </option>
              ))}
            </select>
            <p className="mt-2 text-xs text-zinc-500">
              Weaves 2–3 sub-topics into each overarching scenario just like
              synoptic exam questions.
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5">
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
              2. Paper Length
            </label>
            <div className="mt-2.5 grid grid-cols-3 gap-2">
              {(
                [
                  { count: 1, label: "1 Scenario", sub: "~12-15 marks" },
                  { count: 2, label: "2 Scenarios", sub: "~25-30 marks" },
                  { count: 3, label: "3 Scenarios", sub: "~38-45 marks" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.count}
                  type="button"
                  onClick={() => setScenarioCount(opt.count)}
                  className={`rounded-xl border p-2.5 text-left transition ${
                    scenarioCount === opt.count
                      ? "border-indigo-500 bg-indigo-500/15 text-zinc-100"
                      : "border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700"
                  }`}
                >
                  <p className="text-xs font-bold">{opt.label}</p>
                  <p className="mt-0.5 text-[11px] opacity-75">{opt.sub}</p>
                </button>
              ))}
            </div>

            <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
              <input
                type="checkbox"
                checked={showTimer}
                onChange={(e) => setShowTimer(e.target.checked)}
                className="rounded border-zinc-700 bg-zinc-900 text-indigo-600"
              />
              Show pace guide timer (~1.2 min / mark)
            </label>
          </div>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={handleGenerateExam}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:bg-indigo-500"
          >
            <Sparkles className="h-4 w-4" />
            Generate & Sit Exam Paper
          </button>
        </div>
      </div>

      {/* Previous Exam Scripts */}
      {set.examAttempts && set.examAttempts.length > 0 && (
        <div className="rounded-3xl border border-zinc-800 bg-zinc-900/60 p-6">
          <h3 className="text-sm font-bold uppercase tracking-wider text-zinc-400">
            Recent Exam Papers ({set.examAttempts.length})
          </h3>
          <div className="mt-4 space-y-3">
            {set.examAttempts.map((attempt) => (
              <div
                key={attempt.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4"
              >
                <div>
                  <p className="text-sm font-semibold text-zinc-100">
                    {attempt.title}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-400 line-clamp-1">
                    {attempt.overallFeedback}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-sm font-bold text-zinc-100">
                    {attempt.awardedMarks}/{attempt.totalMarks}m (
                    {attempt.percentage}%)
                  </span>
                  <button
                    type="button"
                    onClick={() => setCompletedSession(attempt)}
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
                  >
                    Review Script
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
