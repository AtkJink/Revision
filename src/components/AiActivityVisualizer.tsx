"use client";

import { useEffect, useState } from "react";
import { Check, Sparkles, Pause, AlertCircle } from "lucide-react";

export interface ActivityMatrixItem {
  id: string;
  label: string;
  status: "pending" | "active" | "done" | "error";
  meta?: string;
}

interface AiActivityVisualizerProps {
  title: string;
  subtitle?: string;
  stages?: string[];
  matrixItems?: ActivityMatrixItem[];
  compact?: boolean;
  onPause?: () => void;
  isPausing?: boolean;
}

export function AiActivityVisualizer({
  title,
  subtitle,
  stages = [],
  matrixItems,
  compact = false,
  onPause,
  isPausing = false,
}: AiActivityVisualizerProps) {
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (stages.length <= 1) return;
    const stageInterval = setInterval(() => {
      setActiveStageIdx((prev) =>
        prev < stages.length - 1 ? prev + 1 : prev
      );
    }, 2600);
    return () => clearInterval(stageInterval);
  }, [stages]);

  if (compact) {
    return (
      <div className="rounded-2xl border border-indigo-500/25 bg-indigo-950/20 p-4">
        <div className="flex items-center gap-4">
          <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
            <svg viewBox="0 0 64 64" className="h-12 w-12">
              <circle
                cx="32"
                cy="32"
                r="26"
                fill="none"
                stroke="rgba(99, 102, 241, 0.25)"
                strokeWidth="1.5"
                strokeDasharray="4 4"
                className="animate-orbit-cw"
              />
              <g className="animate-orbit-cw">
                <circle cx="32" cy="6" r="3" fill="#818cf8" />
              </g>
              <g className="animate-orbit-ccw">
                <circle
                  cx="32"
                  cy="32"
                  r="18"
                  fill="none"
                  stroke="rgba(167, 139, 250, 0.3)"
                  strokeWidth="1.5"
                  strokeDasharray="3 5"
                />
                <circle cx="50" cy="32" r="2.5" fill="#c084fc" />
              </g>
            </svg>
            <Sparkles className="absolute h-4 w-4 text-indigo-300 animate-node-breathe" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-zinc-100">{title}</p>
              <span className="font-mono text-xs text-indigo-300/80">
                {elapsedSeconds}s
              </span>
            </div>
            {stages.length > 0 ? (
              <p className="mt-0.5 truncate text-xs text-indigo-200/80">
                {stages[activeStageIdx]}
              </p>
            ) : (
              subtitle && (
                <p className="mt-0.5 truncate text-xs text-zinc-400">
                  {subtitle}
                </p>
              )
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-3xl border border-zinc-800 bg-zinc-900/80 p-7 shadow-2xl ring-1 ring-white/[0.04]">
      <div className="flex flex-col items-center gap-6 md:flex-row md:items-start">
        {/* Orbital Synthesis Core (No loading bar!) */}
        <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
          <div className="absolute inset-3 rounded-full bg-indigo-500/10 blur-xl animate-node-breathe" />
          <svg viewBox="0 0 120 120" className="h-28 w-28">
            <circle
              cx="60"
              cy="60"
              r="52"
              fill="none"
              stroke="rgba(99, 102, 241, 0.2)"
              strokeWidth="1.5"
              strokeDasharray="5 6"
              className="animate-orbit-cw"
            />
            <g className="animate-orbit-cw">
              <circle cx="60" cy="8" r="4" fill="#818cf8" />
              <circle cx="60" cy="112" r="3" fill="#6366f1" opacity="0.6" />
            </g>

            <circle
              cx="60"
              cy="60"
              r="37"
              fill="none"
              stroke="rgba(168, 85, 247, 0.28)"
              strokeWidth="1.5"
              strokeDasharray="3 5"
              className="animate-orbit-ccw"
            />
            <g className="animate-orbit-ccw">
              <circle cx="97" cy="60" r="3.5" fill="#c084fc" />
              <circle cx="23" cy="60" r="2.5" fill="#a855f7" opacity="0.7" />
            </g>

            <circle
              cx="60"
              cy="60"
              r="22"
              fill="rgba(99, 102, 241, 0.12)"
              stroke="rgba(129, 140, 248, 0.4)"
              strokeWidth="1.5"
            />
          </svg>
          <Sparkles className="absolute h-6 w-6 text-indigo-300 animate-node-breathe" />
        </div>

        <div className="w-full flex-1 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-0.5 text-xs font-medium text-indigo-300">
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-400 animate-ping" />
                Gemini Active Synthesis • {elapsedSeconds}s
              </div>
              <h3 className="mt-2 text-lg font-bold text-zinc-100">{title}</h3>
              {subtitle && (
                <p className="mt-0.5 text-sm text-zinc-400">{subtitle}</p>
              )}
            </div>

            {onPause && (
              <button
                type="button"
                onClick={onPause}
                disabled={isPausing}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800/80 px-3.5 py-2 text-xs font-semibold text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800 disabled:opacity-50"
              >
                <Pause className="h-3.5 w-3.5" />
                {isPausing ? "Pausing after current chunk..." : "Pause & Keep Saved"}
              </button>
            )}
          </div>

          {/* Live Stage Console */}
          {stages.length > 0 && (
            <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/70 p-4 font-mono text-xs">
              <div className="space-y-2">
                {stages.map((stage, idx) => {
                  const isDone = idx < activeStageIdx;
                  const isCurrent = idx === activeStageIdx;
                  return (
                    <div
                      key={stage}
                      className={`flex items-center gap-2.5 transition-opacity ${
                        isDone
                          ? "text-emerald-400/90"
                          : isCurrent
                          ? "text-indigo-200 font-semibold"
                          : "text-zinc-600"
                      }`}
                    >
                      {isDone ? (
                        <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : isCurrent ? (
                        <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                          <span className="h-2 w-2 rounded-full bg-indigo-400 animate-pulse" />
                        </span>
                      ) : (
                        <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                          <span className="h-1.5 w-1.5 rounded-full bg-zinc-700" />
                        </span>
                      )}
                      <span>{stage}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Chunk Tile Matrix (No progress bar — discrete live node tiles!) */}
          {matrixItems && matrixItems.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-zinc-500">
                Chunk Blueprint Matrix (Auto-saved per tile)
              </p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {matrixItems.map((item) => {
                  const tileStyles =
                    item.status === "done"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                      : item.status === "active"
                      ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-100 ring-1 ring-indigo-400/30"
                      : item.status === "error"
                      ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
                      : "border-zinc-800/80 bg-zinc-950/50 text-zinc-500";

                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition ${tileStyles}`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        {item.status === "done" ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        ) : item.status === "active" ? (
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-indigo-400 animate-ping" />
                        ) : item.status === "error" ? (
                          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                        ) : (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-zinc-700" />
                        )}
                        <span className="truncate font-medium">
                          {item.label}
                        </span>
                      </div>
                      {item.meta && (
                        <span className="shrink-0 font-mono text-[11px] opacity-80">
                          {item.meta}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
