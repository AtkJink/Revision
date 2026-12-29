"use client";

import { Question } from "@/types/revision";
import { ArrowLeft, SkipForward } from "lucide-react";

export interface SkippedQuestionEntry {
  question: Question;
  questionNumber: number;
}

interface SkippedQuestionsHudProps {
  skippedEntries: SkippedQuestionEntry[];
  activeSkippedId: string | null;
  currentFrontierNumber: number | null;
  onSelectSkipped: (questionId: string) => void;
  onReturnToCurrent: () => void;
  onFinishSkippingRemaining?: () => void;
}

export function SkippedQuestionsHud({
  skippedEntries,
  activeSkippedId,
  currentFrontierNumber,
  onSelectSkipped,
  onReturnToCurrent,
  onFinishSkippingRemaining,
}: SkippedQuestionsHudProps) {
  if (skippedEntries.length === 0 && !activeSkippedId) return null;

  const isReviewingSkipped = Boolean(activeSkippedId);

  return (
    <div
      className={`rounded-2xl border p-3.5 sm:p-4 transition ${
        isReviewingSkipped
          ? "border-amber-500/40 bg-amber-950/20"
          : "border-zinc-800 bg-zinc-900/80"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 font-semibold text-amber-300">
            <SkipForward className="h-3 w-3" />
            Skipped ({skippedEntries.length})
          </span>
          <span className="text-zinc-400">
            {isReviewingSkipped
              ? "Reviewing a skipped question"
              : "Tap any skipped question to return to it"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isReviewingSkipped && currentFrontierNumber !== null && (
            <button
              type="button"
              onClick={onReturnToCurrent}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Current (Q{currentFrontierNumber})
            </button>
          )}

          {!currentFrontierNumber &&
            skippedEntries.length > 0 &&
            onFinishSkippingRemaining && (
              <button
                type="button"
                onClick={onFinishSkippingRemaining}
                className="rounded-xl border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-700"
              >
                Finish Without Answering Skipped
              </button>
            )}
        </div>
      </div>

      {skippedEntries.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {skippedEntries.map(({ question, questionNumber }) => {
            const isSelected = activeSkippedId === question.id;
            return (
              <button
                key={question.id}
                type="button"
                onClick={() => onSelectSkipped(question.id)}
                title={`${question.subTopicTitle} (${question.maxMarks}m)`}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                  isSelected
                    ? "border-amber-400 bg-amber-500/25 text-amber-100 ring-1 ring-amber-400/40"
                    : "border-zinc-800 bg-zinc-950/80 text-zinc-300 hover:border-amber-500/40 hover:text-amber-200"
                }`}
              >
                <span className="font-mono">Q{questionNumber}</span>
                <span className="max-w-[120px] truncate font-normal text-zinc-400 sm:max-w-[160px]">
                  {question.subTopicTitle}
                </span>
                <span className="font-mono text-[11px] text-amber-300/80">
                  {question.maxMarks}m
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
