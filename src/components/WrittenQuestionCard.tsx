"use client";

import { useState } from "react";
import { Question, QuestionAttempt } from "@/types/revision";
import { safePostJson } from "@/lib/api-client";
import { AiActivityVisualizer } from "@/components/AiActivityVisualizer";
import {
  CheckCircle2,
  AlertCircle,
  Send,
  ArrowRight,
  Lock,
  Layers,
  FastForward,
  SkipForward,
} from "lucide-react";

interface GradeAnswerResult {
  awardedMarks: number;
  percentage: number;
  feedback: string;
  strengths: string[];
  gaps: string[];
  modelAnswer: string;
}

interface WrittenQuestionCardProps {
  question: Question;
  questionNumber: number;
  totalQuestions: number;
  level: string;
  subject: string;
  examBoard?: string;
  mode: "diagnostic" | "revision";
  onGraded: (attempt: QuestionAttempt) => void;
  onNext: () => void;
  onQueueBackgroundGrade?: (
    question: Question,
    userAnswer: string,
    questionNumber: number
  ) => void;
  onGradingChange?: (isGrading: boolean) => void;
  onSkip?: () => void;
  isReviewingSkipped?: boolean;
  isLast: boolean;
}

export function WrittenQuestionCard({
  question,
  questionNumber,
  totalQuestions,
  level,
  subject,
  examBoard,
  mode,
  onGraded,
  onNext,
  onQueueBackgroundGrade,
  onGradingChange,
  onSkip,
  isReviewingSkipped = false,
  isLast,
}: WrittenQuestionCardProps) {
  const [answer, setAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<QuestionAttempt | null>(null);

  function handleBackgroundSubmitAndAdvance() {
    if (!answer.trim() || submitting || !onQueueBackgroundGrade) return;
    onQueueBackgroundGrade(question, answer.trim(), questionNumber);
    onNext();
  }

  async function handleInlineSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!answer.trim() || submitting) return;

    setSubmitting(true);
    onGradingChange?.(true);
    setError(null);

    try {
      const data = await safePostJson<GradeAnswerResult>("/api/grade-answer", {
        level,
        subject,
        examBoard,
        question: {
          prompt: question.prompt,
          maxMarks: question.maxMarks,
          expectedKeyPoints: question.expectedKeyPoints,
          modelAnswer: question.modelAnswer,
        },
        userAnswer: answer,
      });

      const attempt: QuestionAttempt = {
        id: crypto.randomUUID(),
        questionId: question.id,
        subTopicId: question.subTopicId,
        subTopicTitle: question.subTopicTitle,
        mode,
        prompt: question.prompt,
        maxMarks: question.maxMarks,
        userAnswer: answer.trim(),
        awardedMarks: data.awardedMarks,
        percentage: data.percentage,
        feedback: data.feedback,
        strengths: data.strengths || [],
        gaps: data.gaps || [],
        modelAnswer: data.modelAnswer || question.modelAnswer || "",
        createdAt: new Date().toISOString(),
      };

      setResult(attempt);
      onGraded(attempt);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSubmitting(false);
      onGradingChange?.(false);
    }
  }

  return (
    <div className="rounded-3xl border border-zinc-800 bg-zinc-900/80 p-4 sm:p-8 shadow-xl ring-1 ring-white/[0.03]">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-zinc-400">
          <span className="rounded-full border border-zinc-700 bg-zinc-800 px-3 py-1 font-mono text-zinc-200">
            Q{questionNumber} / {totalQuestions}
          </span>
          <span className="text-zinc-600">•</span>
          <span className="text-zinc-300">{question.topicTitle}</span>
          <span className="text-zinc-600">/</span>
          <span className="font-semibold text-indigo-300">
            {question.subTopicTitle}
          </span>
          {question.aspect && (
            <span className="inline-flex items-center gap-1 rounded-full border border-zinc-700/80 bg-zinc-950/60 px-2.5 py-0.5 text-[11px] text-zinc-400">
              <Layers className="h-3 w-3 text-indigo-400" />
              {question.aspect}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full border border-indigo-500/30 bg-indigo-500/15 px-3 py-1 text-xs font-semibold text-indigo-300">
            {question.maxMarks} {question.maxMarks === 1 ? "mark" : "marks"}
          </span>
          {isReviewingSkipped && (
            <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-300">
              Skipped
            </span>
          )}
          {!result && (
            <span className="inline-flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-950/80 px-2.5 py-1 text-xs text-zinc-400">
              <Lock className="h-3 w-3 text-zinc-500" /> Closed-book
            </span>
          )}
        </div>
      </div>

      <h3 className="mb-6 text-lg font-semibold leading-relaxed text-zinc-100 sm:text-xl">
        {question.prompt}
      </h3>

      {!result ? (
        <form onSubmit={handleInlineSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="written-answer"
              className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400"
            >
              Your Written Response
            </label>
            <textarea
              id="written-answer"
              rows={7}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  if (onQueueBackgroundGrade) {
                    handleBackgroundSubmitAndAdvance();
                  }
                }
              }}
              placeholder={`Write a complete ${question.maxMarks}-mark response using accurate terminology...`}
              className="w-full rounded-2xl border border-zinc-800 bg-zinc-950/80 p-3.5 sm:p-4 text-base sm:text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60"
              disabled={submitting}
            />
          </div>

          {submitting && (
            <AiActivityVisualizer
              compact
              title="Examiner Marking Your Answer"
              stages={[
                "Checking against mark scheme & terminology...",
                "Compiling strengths & missed points...",
              ]}
            />
          )}

          {error && (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-sm text-rose-300">
              {error}
            </div>
          )}

          <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-zinc-500">
              {onQueueBackgroundGrade
                ? "Tip: Submit & Next marks in the background so you never wait."
                : "Mark scheme & feedback unlock after submission."}
            </p>

            <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:items-center sm:gap-2.5">
              {onSkip && !isReviewingSkipped && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onSkip}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-40 sm:w-auto sm:py-2.5"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  Skip for Later
                </button>
              )}

              <button
                type="submit"
                disabled={!answer.trim() || submitting}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto sm:py-2.5 ${
                  onQueueBackgroundGrade
                    ? "border border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                    : "bg-indigo-600 text-white shadow-lg shadow-indigo-500/20 hover:bg-indigo-500 text-sm px-5"
                }`}
              >
                <Send className="h-3.5 w-3.5" />
                {submitting
                  ? "Marking..."
                  : onQueueBackgroundGrade
                  ? "Submit & Wait for Feedback"
                  : "Submit Answer"}
              </button>

              {onQueueBackgroundGrade && (
                <button
                  type="button"
                  disabled={!answer.trim() || submitting}
                  onClick={handleBackgroundSubmitAndAdvance}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto sm:py-2.5"
                >
                  <FastForward className="h-4 w-4" />
                  {isLast
                    ? "Submit & Finish"
                    : "Submit & Next Question"}
                </button>
              )}
            </div>
          </div>
        </form>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Examiner Score
              </p>
              <p className="mt-0.5 text-2xl font-bold text-zinc-100">
                {result.awardedMarks} / {result.maxMarks} marks{" "}
                <span className="text-base font-medium text-zinc-400">
                  ({result.percentage}%)
                </span>
              </p>
            </div>
            <span
              className={`rounded-full border px-3.5 py-1 text-xs font-semibold ${
                result.percentage >= 75
                  ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                  : result.percentage >= 50
                  ? "border-amber-500/30 bg-amber-500/15 text-amber-300"
                  : "border-rose-500/30 bg-rose-500/15 text-rose-300"
              }`}
            >
              {result.percentage >= 75
                ? "Strong Response"
                : result.percentage >= 50
                ? "Developing"
                : "Needs Work"}
            </span>
          </div>

          <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/50 p-4">
            <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Your Submitted Answer
            </h4>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-300">
              {result.userAnswer}
            </p>
          </div>

          <div className="rounded-2xl border border-indigo-500/25 bg-indigo-500/10 p-4">
            <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-indigo-300">
              Examiner Feedback
            </h4>
            <p className="text-sm leading-relaxed text-zinc-200">
              {result.feedback}
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.07] p-4">
              <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                <CheckCircle2 className="h-4 w-4" /> Credited Points
              </h4>
              {result.strengths.length > 0 ? (
                <ul className="space-y-1.5 text-sm text-zinc-200">
                  {result.strengths.map((s, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="text-emerald-400">•</span>
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-zinc-500">
                  No mark-scheme points credited on this attempt.
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-rose-500/25 bg-rose-500/[0.07] p-4">
              <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-rose-300">
                <AlertCircle className="h-4 w-4" /> Missed / To Improve
              </h4>
              {result.gaps.length > 0 ? (
                <ul className="space-y-1.5 text-sm text-zinc-200">
                  {result.gaps.map((g, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="text-rose-400">•</span>
                      <span>{g}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-emerald-300">
                  Full marks! Every required point was covered.
                </p>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4">
            <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Model Full-Marks Answer
            </h4>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-200">
              {result.modelAnswer}
            </p>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onNext}
              className="inline-flex items-center gap-2 rounded-xl bg-zinc-100 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-white"
            >
              {isLast ? "Finish Session" : "Next Question"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
