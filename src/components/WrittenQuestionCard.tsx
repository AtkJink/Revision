"use client";

import { useState } from "react";
import { Question, QuestionAttempt } from "@/types/revision";
import {
  CheckCircle2,
  AlertCircle,
  Send,
  ArrowRight,
  Loader2,
  Lock,
} from "lucide-react";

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
  isLast,
}: WrittenQuestionCardProps) {
  const [answer, setAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<QuestionAttempt | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!answer.trim() || submitting) return;

    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/grade-answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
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
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to grade your answer.");
      }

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
        modelAnswer: data.modelAnswer || question.modelAnswer,
        createdAt: new Date().toISOString(),
      };

      setResult(attempt);
      onGraded(attempt);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700">
            Question {questionNumber} of {totalQuestions}
          </span>
          <span>•</span>
          <span className="text-slate-700">{question.topicTitle}</span>
          <span>/</span>
          <span className="font-semibold text-indigo-700">
            {question.subTopicTitle}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 border border-indigo-200">
            {question.maxMarks} {question.maxMarks === 1 ? "mark" : "marks"}
          </span>
          {!result && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">
              <Lock className="h-3 w-3" /> Closed-book
            </span>
          )}
        </div>
      </div>

      <h3 className="mb-5 text-lg font-semibold leading-relaxed text-slate-900">
        {question.prompt}
      </h3>

      {!result ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="written-answer"
              className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-500"
            >
              Your Written Answer
            </label>
            <textarea
              id="written-answer"
              rows={7}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Write your full answer in your own words. Aim to cover all key points for full marks..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50/50 p-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              disabled={submitting}
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500">
              Mark scheme & feedback are revealed only after submission.
            </p>
            <button
              type="submit"
              disabled={!answer.trim() || submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Marking Answer...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  Submit Answer
                </>
              )}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Examiner Score
              </p>
              <p className="text-2xl font-bold text-slate-900">
                {result.awardedMarks} / {result.maxMarks} marks{" "}
                <span className="text-base font-medium text-slate-500">
                  ({result.percentage}%)
                </span>
              </p>
            </div>
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold border ${
                result.percentage >= 75
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : result.percentage >= 50
                  ? "bg-amber-50 text-amber-700 border-amber-200"
                  : "bg-rose-50 text-rose-700 border-rose-200"
              }`}
            >
              {result.percentage >= 75
                ? "Strong Response"
                : result.percentage >= 50
                ? "Developing"
                : "Needs Work"}
            </span>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Your Answer
            </h4>
            <p className="whitespace-pre-wrap text-sm text-slate-700">
              {result.userAnswer}
            </p>
          </div>

          <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-indigo-700">
              Examiner Feedback
            </h4>
            <p className="text-sm leading-relaxed text-slate-800">
              {result.feedback}
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
              <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-emerald-800">
                <CheckCircle2 className="h-4 w-4" /> What You Got Right
              </h4>
              {result.strengths.length > 0 ? (
                <ul className="space-y-1.5 text-sm text-slate-700">
                  {result.strengths.map((s, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="text-emerald-600">•</span>
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">
                  No mark-scheme points credited on this attempt.
                </p>
              )}
            </div>

            <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-4">
              <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-rose-800">
                <AlertCircle className="h-4 w-4" /> Missed / To Improve
              </h4>
              {result.gaps.length > 0 ? (
                <ul className="space-y-1.5 text-sm text-slate-700">
                  {result.gaps.map((g, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="text-rose-600">•</span>
                      <span>{g}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-emerald-700">
                  Full marks! No gaps identified.
                </p>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
              Model Full-Marks Answer
            </h4>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
              {result.modelAnswer}
            </p>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={onNext}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              {isLast ? "Finish & View Results" : "Next Question"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
