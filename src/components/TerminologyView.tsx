"use client";

import { useMemo, useRef, useState } from "react";
import {
  LearnerSet,
  QuestionAttempt,
  TermItem,
  TermMasteryStatus,
} from "@/types/revision";
import { safePostJson } from "@/lib/api-client";
import {
  ActivityMatrixItem,
  AiActivityVisualizer,
} from "@/components/AiActivityVisualizer";
import {
  BookA,
  CheckCircle2,
  Lock,
  Play,
  Plus,
  Send,
  Sparkles,
  ArrowRight,
  RotateCcw,
  Lightbulb,
} from "lucide-react";

interface TerminologyViewProps {
  set: LearnerSet;
  initialSubTopicId?: string | null;
  onUpdateSet: (updater: (prev: LearnerSet) => LearnerSet) => void;
}

interface DrillCardItem {
  subTopicId: string;
  subTopicTitle: string;
  topicTitle: string;
  termItem: TermItem;
}

export function TerminologyView({
  set,
  initialSubTopicId,
  onUpdateSet,
}: TerminologyViewProps) {
  const [selectedSubTopicId, setSelectedSubTopicId] = useState<string>(
    initialSubTopicId || "all"
  );
  const [drillType, setDrillType] = useState<"define" | "identify">("define");

  // Chunked term generation state
  const [generatingTerms, setGeneratingTerms] = useState(false);
  const [pausing, setPausing] = useState(false);
  const pauseRef = useRef(false);
  const [matrixItems, setMatrixItems] = useState<ActivityMatrixItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Add custom term modal/inline state
  const [addingCustom, setAddingCustom] = useState(false);
  const [customSubId, setCustomSubId] = useState("");
  const [customTerm, setCustomTerm] = useState("");
  const [customDef, setCustomDef] = useState("");

  // Active drill state
  const [drillQueue, setDrillQueue] = useState<DrillCardItem[]>([]);
  const [drillIndex, setDrillIndex] = useState(0);
  const [userAnswer, setUserAnswer] = useState("");
  const [grading, setGrading] = useState(false);
  const [drillResult, setDrillResult] = useState<{
    awardedMarks: number;
    maxMarks: number;
    percentage: number;
    feedback: string;
    missingNuance: string;
  } | null>(null);

  const allSubTopics = useMemo(
    () =>
      set.topics.flatMap((t) =>
        t.subTopics.map((s) => ({ ...s, topicTitle: t.title }))
      ),
    [set.topics]
  );

  const filteredSubTopics = useMemo(() => {
    if (selectedSubTopicId === "all") return allSubTopics;
    return allSubTopics.filter((s) => s.id === selectedSubTopicId);
  }, [allSubTopics, selectedSubTopicId]);

  const missingTermsSubTopics = useMemo(
    () => filteredSubTopics.filter((s) => (s.terms || []).length === 0),
    [filteredSubTopics]
  );

  const visibleTerms = useMemo(
    () =>
      filteredSubTopics.flatMap((s) =>
        (s.terms || []).map((t) => ({
          subTopicId: s.id,
          subTopicTitle: s.title,
          topicTitle: s.topicTitle,
          termItem: t,
        }))
      ),
    [filteredSubTopics]
  );

  async function generateTermsForTargets(
    targets: typeof allSubTopics
  ) {
    if (targets.length === 0) return;
    setGeneratingTerms(true);
    setPausing(false);
    pauseRef.current = false;
    setError(null);

    const initialMatrix: ActivityMatrixItem[] = targets.map((s) => ({
      id: s.id,
      label: s.title,
      status: "pending",
    }));
    setMatrixItems(initialMatrix);

    for (let i = 0; i < targets.length; i++) {
      if (pauseRef.current) break;
      const target = targets[i];

      setMatrixItems((prev) =>
        prev.map((m) => (m.id === target.id ? { ...m, status: "active" } : m))
      );

      try {
        const res = await safePostJson<{ terms: TermItem[] }>(
          "/api/generate-terms",
          {
            level: set.level,
            subject: set.subject,
            examBoard: set.examBoard,
            sourceNotes: set.sourceNotes,
            subTopic: {
              id: target.id,
              title: target.title,
              topicTitle: target.topicTitle,
              description: target.description,
              keyTerms: target.keyTerms,
            },
          }
        );

        // Immediately save this sub-topic's terms to localStorage
        onUpdateSet((prevSet) => ({
          ...prevSet,
          topics: prevSet.topics.map((t) => ({
            ...t,
            subTopics: t.subTopics.map((s) =>
              s.id === target.id ? { ...s, terms: res.terms } : s
            ),
          })),
        }));

        setMatrixItems((prev) =>
          prev.map((m) =>
            m.id === target.id
              ? { ...m, status: "done", meta: `${res.terms.length} terms` }
              : m
          )
        );
      } catch (err) {
        setMatrixItems((prev) =>
          prev.map((m) => (m.id === target.id ? { ...m, status: "error" } : m))
        );
        setError(
          err instanceof Error
            ? err.message
            : "Stopped generating remaining terms. Completed sub-topics are saved."
        );
        break;
      }
    }

    setGeneratingTerms(false);
    setPausing(false);
  }

  function startDrill(onlyUnmastered = true) {
    const pool = visibleTerms.filter((item) =>
      onlyUnmastered ? item.termItem.mastery !== "mastered" : true
    );
    const chosen = (pool.length > 0 ? pool : visibleTerms).slice(0, 12);
    if (chosen.length === 0) return;

    setDrillQueue(chosen);
    setDrillIndex(0);
    setUserAnswer("");
    setDrillResult(null);
    setError(null);
  }

  async function handleGradeTerm(e: React.FormEvent) {
    e.preventDefault();
    const current = drillQueue[drillIndex];
    if (!current || !userAnswer.trim() || grading) return;

    setGrading(true);
    setError(null);

    try {
      const res = await safePostJson<{
        awardedMarks: number;
        maxMarks: number;
        percentage: number;
        feedback: string;
        missingNuance: string;
      }>("/api/grade-term", {
        level: set.level,
        subject: set.subject,
        examBoard: set.examBoard,
        subTopicTitle: current.subTopicTitle,
        drillType,
        termItem: current.termItem,
        userAnswer,
      });

      setDrillResult(res);

      const attemptRecord: QuestionAttempt = {
        id: crypto.randomUUID(),
        questionId: current.termItem.id,
        subTopicId: current.subTopicId,
        subTopicTitle: current.subTopicTitle,
        mode: "terminology",
        prompt:
          drillType === "define"
            ? `Define term: "${current.termItem.term}"`
            : `Identify term from definition: "${current.termItem.definition}"`,
        maxMarks: 2,
        userAnswer: userAnswer.trim(),
        awardedMarks: res.awardedMarks,
        percentage: res.percentage,
        feedback: res.feedback,
        strengths: res.awardedMarks === 2 ? ["Accurate technical precision"] : [],
        gaps: res.missingNuance ? [res.missingNuance] : [],
        modelAnswer: `${current.termItem.term}: ${current.termItem.definition}`,
        createdAt: new Date().toISOString(),
      };

      onUpdateSet((prevSet) => ({
        ...prevSet,
        attempts: [attemptRecord, ...prevSet.attempts],
        topics: prevSet.topics.map((t) => ({
          ...t,
          subTopics: t.subTopics.map((s) => {
            if (s.id !== current.subTopicId) return s;
            return {
              ...s,
              terms: (s.terms || []).map((term) => {
                if (term.id !== current.termItem.id) return term;
                const nextCorrect =
                  term.correctCount + (res.awardedMarks === 2 ? 1 : 0);
                const nextMastery: TermMasteryStatus =
                  nextCorrect >= 2
                    ? "mastered"
                    : res.awardedMarks >= 1
                    ? "learning"
                    : term.mastery === "mastered"
                    ? "learning"
                    : "untested";
                return {
                  ...term,
                  attemptsCount: term.attemptsCount + 1,
                  correctCount: nextCorrect,
                  mastery: nextMastery,
                };
              }),
            };
          }),
        })),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to grade response.");
    } finally {
      setGrading(false);
    }
  }

  function handleNextDrillCard() {
    if (drillIndex + 1 >= drillQueue.length) {
      setDrillQueue([]);
      setDrillIndex(0);
      setDrillResult(null);
      setUserAnswer("");
    } else {
      setDrillIndex((prev) => prev + 1);
      setDrillResult(null);
      setUserAnswer("");
    }
  }

  function handleAddCustomTerm(e: React.FormEvent) {
    e.preventDefault();
    const targetSub =
      customSubId ||
      (selectedSubTopicId !== "all" ? selectedSubTopicId : allSubTopics[0]?.id);
    if (!targetSub || !customTerm.trim() || !customDef.trim()) return;

    const newTerm: TermItem = {
      id: crypto.randomUUID(),
      term: customTerm.trim(),
      definition: customDef.trim(),
      mastery: "untested",
      attemptsCount: 0,
      correctCount: 0,
    };

    onUpdateSet((prevSet) => ({
      ...prevSet,
      topics: prevSet.topics.map((t) => ({
        ...t,
        subTopics: t.subTopics.map((s) =>
          s.id === targetSub
            ? { ...s, terms: [...(s.terms || []), newTerm] }
            : s
        ),
      })),
    }));

    setCustomTerm("");
    setCustomDef("");
    setAddingCustom(false);
  }

  // Active closed-book terminology drill view
  if (drillQueue.length > 0) {
    const current = drillQueue[drillIndex];
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setDrillQueue([])}
            className="text-xs font-semibold text-zinc-400 hover:text-zinc-100"
          >
            ← Exit Terminology Drill
          </button>
          <span className="font-mono text-xs text-zinc-400">
            Term {drillIndex + 1} of {drillQueue.length}
          </span>
        </div>

        <div className="rounded-3xl border border-zinc-800 bg-zinc-900/85 p-6 sm:p-8 shadow-xl">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span className="rounded-full border border-violet-500/30 bg-violet-500/15 px-3 py-0.5 font-semibold text-violet-300">
                {drillType === "define"
                  ? "Write Exam Definition"
                  : "Identify Technical Term"}
              </span>
              <span>•</span>
              <span className="text-zinc-300">{current.subTopicTitle}</span>
            </div>
            {!drillResult && (
              <span className="inline-flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-400">
                <Lock className="h-3 w-3" /> Closed-book • 2 marks
              </span>
            )}
          </div>

          {drillType === "define" ? (
            <div className="mb-6">
              <p className="text-xs uppercase tracking-wider text-zinc-500">
                Define this term precisely in the context of {current.subTopicTitle}:
              </p>
              <h3 className="mt-1.5 text-2xl font-bold text-zinc-100">
                {current.termItem.term}
              </h3>
            </div>
          ) : (
            <div className="mb-6">
              <p className="text-xs uppercase tracking-wider text-zinc-500">
                Name the exact technical term described below:
              </p>
              <blockquote className="mt-2 rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4 text-base leading-relaxed text-zinc-200">
                {current.termItem.definition}
              </blockquote>
            </div>
          )}

          {!drillResult ? (
            <form onSubmit={handleGradeTerm} className="space-y-4">
              <textarea
                rows={drillType === "define" ? 4 : 2}
                value={userAnswer}
                onChange={(e) => setUserAnswer(e.target.value)}
                placeholder={
                  drillType === "define"
                    ? "Write a clear, exam-standard definition in your own words..."
                    : "Type the exact technical term..."
                }
                disabled={grading}
                className="w-full rounded-2xl border border-zinc-800 bg-zinc-950/80 p-3.5 sm:p-4 text-base sm:text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
              />

              {grading && (
                <AiActivityVisualizer
                  compact
                  title="Checking Terminology Precision"
                  stages={[
                    "Comparing against exam-board phrasing...",
                    "Checking for required technical conditions...",
                  ]}
                />
              )}

              {error && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-300">
                  {error}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!userAnswer.trim() || grading}
                  className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                  Submit Response
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4">
                <div>
                  <span className="text-xs uppercase tracking-wider text-zinc-500">
                    Precision Score
                  </span>
                  <p className="text-xl font-bold text-zinc-100">
                    {drillResult.awardedMarks} / 2 marks
                  </p>
                </div>
                <span
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                    drillResult.awardedMarks === 2
                      ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                      : drillResult.awardedMarks === 1
                      ? "border-amber-500/30 bg-amber-500/15 text-amber-300"
                      : "border-rose-500/30 bg-rose-500/15 text-rose-300"
                  }`}
                >
                  {drillResult.awardedMarks === 2
                    ? "Exam-Accurate"
                    : drillResult.awardedMarks === 1
                    ? "Partial Precision"
                    : "Review Needed"}
                </span>
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-zinc-950/50 p-4 text-sm text-zinc-300">
                <span className="font-semibold text-zinc-400">Your answer: </span>
                {userAnswer}
              </div>

              <div className="rounded-2xl border border-violet-500/25 bg-violet-500/10 p-4 text-sm text-zinc-200">
                <p>{drillResult.feedback}</p>
                {drillResult.missingNuance && (
                  <p className="mt-2 text-xs text-rose-300">
                    <span className="font-semibold">Missing nuance: </span>
                    {drillResult.missingNuance}
                  </p>
                )}
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-zinc-950/80 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Official Term & Exam Definition
                </p>
                <p className="mt-1 text-base font-bold text-zinc-100">
                  {current.termItem.term}
                </p>
                <p className="mt-1 text-sm leading-relaxed text-zinc-300">
                  {current.termItem.definition}
                </p>
                {current.termItem.examTip && (
                  <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-300/90">
                    <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{current.termItem.examTip}</span>
                  </p>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleNextDrillCard}
                  className="inline-flex items-center gap-2 rounded-xl bg-zinc-100 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-white"
                >
                  {drillIndex + 1 >= drillQueue.length
                    ? "Finish Drill"
                    : "Next Term"}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="rounded-3xl border border-zinc-800 bg-zinc-900/80 p-6 shadow-lg">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-0.5 text-xs font-semibold text-violet-300">
              <BookA className="h-3.5 w-3.5" /> Separate Terminology Lab
            </div>
            <h2 className="mt-2 text-xl font-bold text-zinc-100">
              Sub-Topic Terminology Practice
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-zinc-400">
              Master technical definitions and exact vocabulary separately here,
              so you can deploy them fluently in higher-mark written and exam
              questions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAddingCustom((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800/80 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Term
            </button>

            {missingTermsSubTopics.length > 0 && !generatingTerms && (
              <button
                type="button"
                onClick={() => generateTermsForTargets(missingTermsSubTopics)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-violet-500/20 hover:bg-violet-500"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Generate Glossary ({missingTermsSubTopics.length} sub-topic
                {missingTermsSubTopics.length === 1 ? "" : "s"})
              </button>
            )}
          </div>
        </div>

        {/* Sub-Topic Filter & Drill Launcher */}
        <div className="mt-6 flex flex-col gap-4 border-t border-zinc-800/80 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Scope:
            </label>
            <select
              value={selectedSubTopicId}
              onChange={(e) => setSelectedSubTopicId(e.target.value)}
              className="w-full sm:w-auto rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-base sm:text-xs font-medium text-zinc-200 focus:border-violet-500 focus:outline-none"
            >
              <option value="all">
                All Sub-Topics ({allSubTopics.reduce((acc, s) => acc + (s.terms?.length || 0), 0)} terms)
              </option>
              {set.topics.map((topic) => (
                <optgroup key={topic.id} label={topic.title}>
                  {topic.subTopics.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.title} ({sub.terms?.length || 0} terms)
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {visibleTerms.length > 0 && (
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
              <div className="grid grid-cols-2 rounded-xl border border-zinc-800 bg-zinc-950 p-1 sm:inline-flex">
                <button
                  type="button"
                  onClick={() => setDrillType("define")}
                  className={`rounded-lg px-3 py-2 sm:py-1.5 text-xs font-semibold transition ${
                    drillType === "define"
                      ? "bg-violet-600 text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  Write Definition
                </button>
                <button
                  type="button"
                  onClick={() => setDrillType("identify")}
                  className={`rounded-lg px-3 py-2 sm:py-1.5 text-xs font-semibold transition ${
                    drillType === "identify"
                      ? "bg-violet-600 text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  Identify Term
                </button>
              </div>

              <button
                type="button"
                onClick={() => startDrill(true)}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-100 px-4 py-2.5 sm:w-auto sm:py-2 text-xs font-semibold text-zinc-950 hover:bg-white"
              >
                <Play className="h-3.5 w-3.5" />
                Practice Terms
              </button>
            </div>
          )}
        </div>

        {addingCustom && (
          <form
            onSubmit={handleAddCustomTerm}
            className="mt-5 space-y-3 rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4"
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Add Custom Terminology
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <select
                value={
                  customSubId ||
                  (selectedSubTopicId !== "all"
                    ? selectedSubTopicId
                    : allSubTopics[0]?.id || "")
                }
                onChange={(e) => setCustomSubId(e.target.value)}
                className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-200"
              >
                {allSubTopics.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.topicTitle} — {s.title}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder="Technical term (e.g. Chemiosmosis)"
                value={customTerm}
                onChange={(e) => setCustomTerm(e.target.value)}
                className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100"
              />
            </div>
            <textarea
              rows={2}
              required
              placeholder="Exam-standard definition..."
              value={customDef}
              onChange={(e) => setCustomDef(e.target.value)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900 p-3 text-xs text-zinc-100"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddingCustom(false)}
                className="rounded-lg px-3 py-1.5 text-xs text-zinc-400 hover:text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-violet-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
              >
                Save Term
              </button>
            </div>
          </form>
        )}
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">
          {error}
        </div>
      )}

      {generatingTerms && (
        <AiActivityVisualizer
          title="Compiling Sub-Topic Terminology"
          subtitle="Generating exam-grade definitions one sub-topic at a time and saving each chunk immediately."
          stages={[
            "Extracting essential syllabus vocabulary...",
            "Drafting mark-scheme accurate definitions...",
            "Adding examiner usage notes & pitfalls...",
          ]}
          matrixItems={matrixItems}
          isPausing={pausing}
          onPause={() => {
            pauseRef.current = true;
            setPausing(true);
          }}
        />
      )}

      {/* Sub-topic Terminology Cards */}
      {!generatingTerms && visibleTerms.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-zinc-800 bg-zinc-900/50 p-10 text-center">
          <BookA className="mx-auto mb-3 h-9 w-9 text-violet-400" />
          <h3 className="text-base font-bold text-zinc-100">
            No terminology definitions generated for this view yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-zinc-400">
            Click below to generate exam-grade definitions and usage tips for{" "}
            {missingTermsSubTopics.length} sub-topic
            {missingTermsSubTopics.length === 1 ? "" : "s"} in bite-sized
            chunks.
          </p>
          <button
            type="button"
            onClick={() => generateTermsForTargets(missingTermsSubTopics)}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <Sparkles className="h-4 w-4" />
            Generate Terminology Now
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {filteredSubTopics.map((sub) => (
            <div
              key={sub.id}
              className="rounded-3xl border border-zinc-800 bg-zinc-900/70 p-6"
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs text-zinc-500">{sub.topicTitle}</span>
                  <h3 className="text-base font-bold text-zinc-100">
                    {sub.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => generateTermsForTargets([sub])}
                  disabled={generatingTerms}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-white disabled:opacity-40"
                >
                  <RotateCcw className="h-3 w-3" />
                  {sub.terms?.length ? "Refresh Terms" : "Generate Terms"}
                </button>
              </div>

              {!sub.terms || sub.terms.length === 0 ? (
                <div className="rounded-2xl border border-zinc-800/80 bg-zinc-950/40 p-4 text-xs text-zinc-500">
                  {sub.keyTerms?.length ? (
                    <span>
                      Seed terms queued:{" "}
                      <span className="text-zinc-300">
                        {sub.keyTerms.join(", ")}
                      </span>{" "}
                      — click &ldquo;Generate Terms&rdquo; to build full
                      definitions.
                    </span>
                  ) : (
                    "Click 'Generate Terms' to populate terminology for this sub-topic."
                  )}
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {sub.terms.map((t) => (
                    <div
                      key={t.id}
                      className="flex flex-col justify-between rounded-2xl border border-zinc-800/90 bg-zinc-950/60 p-4"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-sm font-bold text-zinc-100">
                            {t.term}
                          </h4>
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                              t.mastery === "mastered"
                                ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                                : t.mastery === "learning"
                                ? "border-amber-500/30 bg-amber-500/15 text-amber-300"
                                : "border-zinc-800 bg-zinc-900 text-zinc-400"
                            }`}
                          >
                            {t.mastery === "mastered" ? (
                              <span className="inline-flex items-center gap-1">
                                <CheckCircle2 className="h-3 w-3" /> Mastered
                              </span>
                            ) : t.mastery === "learning" ? (
                              "Learning"
                            ) : (
                              "Untested"
                            )}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                          {t.definition}
                        </p>
                      </div>
                      {t.examTip && (
                        <p className="mt-3 flex items-start gap-1.5 border-t border-zinc-800/80 pt-2.5 text-[11px] text-amber-300/80">
                          <Lightbulb className="mt-0.5 h-3 w-3 shrink-0" />
                          <span>{t.examTip}</span>
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
