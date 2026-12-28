"use client";

import { useState } from "react";
import { Question, QuestionAttempt } from "@/types/revision";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RotateCcw,
} from "lucide-react";

export interface QueuedGradingJob {
  jobId: string;
  questionNumber: number;
  question: Question;
  userAnswer: string;
  mode: "diagnostic" | "revision";
  status: "queued" | "grading" | "done" | "error";
  attempt?: QuestionAttempt;
  error?: string;
}

interface BackgroundMarkingTrayProps {
  jobs: QueuedGradingJob[];
  onRetryJob: (jobId: string) => void;
}

export function BackgroundMarkingTray({
  jobs,
  onRetryJob,
}: BackgroundMarkingTrayProps) {
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  if (jobs.length === 0) return null;

  const pendingCount = jobs.filter(
    (j) => j.status === "queued" || j.status === "grading"
  ).length;
  const selectedJob = jobs.find((j) => j.jobId === selectedJobId) || null;

  return (
    <div className="rounded-3xl border border-zinc-800 bg-zinc-900/85 p-4 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold uppercase tracking-wider text-zinc-400">
            Background Examiner Queue
          </span>
          {pendingCount > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/15 px-2.5 py-0.5 font-medium text-indigo-300">
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-400 animate-ping" />
              Marking {pendingCount} in background...
            </span>
          ) : (
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-medium text-emerald-300">
              All submitted answers marked — click any pill to review
            </span>
          )}
        </div>
      </div>

      {/* Answer Chips */}
      <div className="mt-3 flex flex-wrap gap-2">
        {jobs.map((job) => {
          const isSelected = selectedJobId === job.jobId;
          let style =
            "border-zinc-800 bg-zinc-950 text-zinc-400";

          if (job.status === "grading") {
            style =
              "border-indigo-500/50 bg-indigo-500/15 text-indigo-200 ring-1 ring-indigo-500/25";
          } else if (job.status === "error") {
            style = "border-rose-500/40 bg-rose-500/15 text-rose-200";
          } else if (job.status === "done" && job.attempt) {
            style =
              job.attempt.percentage >= 75
                ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                : job.attempt.percentage >= 50
                ? "border-amber-500/35 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                : "border-rose-500/35 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25";
          }

          return (
            <button
              key={job.jobId}
              type="button"
              onClick={() =>
                setSelectedJobId((prev) =>
                  prev === job.jobId ? null : job.jobId
                )
              }
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${style} ${
                isSelected ? "ring-2 ring-white/30" : ""
              }`}
            >
              <span>Q{job.questionNumber}</span>
              {job.status === "queued" && (
                <span className="font-normal opacity-75">• Queued</span>
              )}
              {job.status === "grading" && (
                <span className="inline-flex items-center gap-1 font-normal">
                  • <span className="h-1.5 w-1.5 rounded-full bg-indigo-300 animate-pulse" />
                  Marking
                </span>
              )}
              {job.status === "error" && <span>• Retry</span>}
              {job.status === "done" && job.attempt && (
                <span className="font-mono">
                  • {job.attempt.awardedMarks}/{job.attempt.maxMarks}m
                </span>
              )}
              {job.status === "done" &&
                (isSelected ? (
                  <ChevronUp className="h-3 w-3 opacity-70" />
                ) : (
                  <ChevronDown className="h-3 w-3 opacity-70" />
                ))}
            </button>
          );
        })}
      </div>

      {/* Expandable Feedback Drawer for Selected Background-Marked Answer */}
      {selectedJob && (
        <div className="mt-4 rounded-2xl border border-zinc-800 bg-zinc-950/85 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-indigo-300">
                Q{selectedJob.questionNumber} • {selectedJob.question.subTopicTitle}
              </span>
              <p className="mt-1 text-sm font-semibold text-zinc-100">
                {selectedJob.question.prompt}
              </p>
            </div>
            {selectedJob.attempt && (
              <span className="shrink-0 rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 font-mono text-xs font-bold text-zinc-100">
                {selectedJob.attempt.awardedMarks} /{" "}
                {selectedJob.attempt.maxMarks} marks (
                {selectedJob.attempt.percentage}%)
              </span>
            )}
          </div>

          <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-3 text-xs text-zinc-300 whitespace-pre-wrap">
            <span className="font-semibold text-zinc-400">Your answer: </span>
            {selectedJob.userAnswer}
          </div>

          {selectedJob.status === "error" && (
            <div className="flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
              <span>{selectedJob.error || "Marking interrupted."}</span>
              <button
                type="button"
                onClick={() => onRetryJob(selectedJob.jobId)}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-500"
              >
                <RotateCcw className="h-3 w-3" /> Retry Marking
              </button>
            </div>
          )}

          {selectedJob.attempt && (
            <>
              <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/10 p-3 text-xs leading-relaxed text-zinc-200">
                <span className="font-semibold text-indigo-300">
                  Examiner Feedback:{" "}
                </span>
                {selectedJob.attempt.feedback}
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] p-3 text-xs text-zinc-200">
                  <p className="mb-1.5 flex items-center gap-1 font-semibold text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Credited Points
                  </p>
                  {selectedJob.attempt.strengths.length > 0 ? (
                    <ul className="space-y-1">
                      {selectedJob.attempt.strengths.map((s, i) => (
                        <li key={i}>• {s}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-zinc-500">None credited.</p>
                  )}
                </div>

                <div className="rounded-xl border border-rose-500/20 bg-rose-500/[0.06] p-3 text-xs text-zinc-200">
                  <p className="mb-1.5 flex items-center gap-1 font-semibold text-rose-300">
                    <AlertCircle className="h-3.5 w-3.5" /> Missed / To Improve
                  </p>
                  {selectedJob.attempt.gaps.length > 0 ? (
                    <ul className="space-y-1">
                      {selectedJob.attempt.gaps.map((g, i) => (
                        <li key={i}>• {g}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-emerald-300">Full marks!</p>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-zinc-900/80 p-3 text-xs text-zinc-300 whitespace-pre-wrap">
                <span className="font-semibold text-zinc-400">
                  Model Answer:{" "}
                </span>
                {selectedJob.attempt.modelAnswer}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
