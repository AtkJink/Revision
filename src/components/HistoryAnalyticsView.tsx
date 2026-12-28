"use client";

import { useMemo, useState } from "react";
import { LearnerSet, QuestionAttempt } from "@/types/revision";
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Filter,
  Search,
  TrendingDown,
  TrendingUp,
  RotateCcw,
} from "lucide-react";

interface HistoryAnalyticsViewProps {
  set: LearnerSet;
  onPracticeSubTopic?: (subTopicId: string) => void;
}

type ModeFilter = "all" | "diagnostic" | "revision" | "terminology" | "exam";
type ScoreFilter = "all" | "weak" | "developing" | "strong";
type SortOrder = "newest" | "oldest" | "lowest" | "highest";
type ChartTab = "trajectory" | "subtopics";

export function HistoryAnalyticsView({
  set,
  onPracticeSubTopic,
}: HistoryAnalyticsViewProps) {
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState<ModeFilter>("all");
  const [subTopicFilter, setSubTopicFilter] = useState<string>("all");
  const [scoreFilter, setScoreFilter] = useState<ScoreFilter>("all");
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");
  const [chartTab, setChartTab] = useState<ChartTab>("trajectory");

  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // Filtered attempts (unsorted base for analytics & charts)
  const filteredBase = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (set.attempts || []).filter((att) => {
      if (modeFilter !== "all" && att.mode !== modeFilter) return false;
      if (subTopicFilter !== "all" && att.subTopicId !== subTopicFilter)
        return false;
      if (scoreFilter === "weak" && att.percentage >= 50) return false;
      if (
        scoreFilter === "developing" &&
        (att.percentage < 50 || att.percentage >= 75)
      )
        return false;
      if (scoreFilter === "strong" && att.percentage < 75) return false;

      if (q) {
        const haystack = [
          att.prompt,
          att.userAnswer,
          att.feedback,
          att.subTopicTitle,
          ...(att.gaps || []),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [set.attempts, modeFilter, subTopicFilter, scoreFilter, search]);

  // Chronological order (oldest -> newest) for trajectory graph & improvement calc
  const chronological = useMemo(() => {
    return [...filteredBase].sort((a, b) =>
      (a.createdAt || "").localeCompare(b.createdAt || "")
    );
  }, [filteredBase]);

  // Sorted list for display cards
  const displayedAttempts = useMemo(() => {
    const copy = [...filteredBase];
    switch (sortOrder) {
      case "newest":
        return copy.sort((a, b) =>
          (b.createdAt || "").localeCompare(a.createdAt || "")
        );
      case "oldest":
        return copy.sort((a, b) =>
          (a.createdAt || "").localeCompare(b.createdAt || "")
        );
      case "lowest":
        return copy.sort((a, b) => a.percentage - b.percentage);
      case "highest":
        return copy.sort((a, b) => b.percentage - a.percentage);
    }
  }, [filteredBase, sortOrder]);

  // Analytics KPIs
  const analytics = useMemo(() => {
    const count = chronological.length;
    if (count === 0) {
      return {
        count: 0,
        earnedMarks: 0,
        possibleMarks: 0,
        avgPercent: 0,
        earlyAvg: 0,
        recentAvg: 0,
        delta: 0,
        movingAvgPoints: [] as Array<{
          attempt: QuestionAttempt;
          index: number;
          rollingAvg: number;
        }>,
      };
    }

    const earnedMarks = chronological.reduce(
      (s, a) => s + (a.awardedMarks || 0),
      0
    );
    const possibleMarks = chronological.reduce(
      (s, a) => s + (a.maxMarks || 0),
      0
    );
    const avgPercent = Math.round(
      chronological.reduce((s, a) => s + a.percentage, 0) / count
    );

    const windowSize = Math.max(1, Math.min(8, Math.floor(count / 2)));
    const earlySlice = chronological.slice(0, windowSize);
    const recentSlice = chronological.slice(-windowSize);

    const earlyAvg = Math.round(
      earlySlice.reduce((s, a) => s + a.percentage, 0) / earlySlice.length
    );
    const recentAvg = Math.round(
      recentSlice.reduce((s, a) => s + a.percentage, 0) / recentSlice.length
    );
    const delta = count >= 2 ? recentAvg - earlyAvg : 0;

    // Cap plotted points to most recent 60 for crisp readability on mobile & desktop
    const chartSource =
      chronological.length > 60 ? chronological.slice(-60) : chronological;

    const movingAvgPoints = chartSource.map((attempt, idx) => {
      const start = Math.max(0, idx - 4);
      const slice = chartSource.slice(start, idx + 1);
      const rollingAvg = Math.round(
        slice.reduce((s, x) => s + x.percentage, 0) / slice.length
      );
      return { attempt, index: idx + 1, rollingAvg };
    });

    return {
      count,
      earnedMarks,
      possibleMarks,
      avgPercent,
      earlyAvg,
      recentAvg,
      delta,
      movingAvgPoints,
    };
  }, [chronological]);

  // Sub-topic baseline vs current comparison data
  const subTopicComparisons = useMemo(() => {
    const allSubs = set.topics.flatMap((t) =>
      t.subTopics.map((s) => ({ ...s, topicTitle: t.title }))
    );

    return allSubs
      .map((sub) => {
        const subAttempts = (set.attempts || [])
          .filter(
            (a) =>
              a.subTopicId === sub.id &&
              (modeFilter === "all" || a.mode === modeFilter)
          )
          .sort((a, b) =>
            (a.createdAt || "").localeCompare(b.createdAt || "")
          );

        if (subAttempts.length === 0) return null;

        const half = Math.max(1, Math.min(3, Math.ceil(subAttempts.length / 2)));
        const firstAvg = Math.round(
          subAttempts
            .slice(0, half)
            .reduce((sum, x) => sum + x.percentage, 0) / half
        );
        const latestAvg = Math.round(
          subAttempts
            .slice(-half)
            .reduce((sum, x) => sum + x.percentage, 0) / half
        );

        return {
          id: sub.id,
          title: sub.title,
          topicTitle: sub.topicTitle,
          attemptsCount: subAttempts.length,
          firstAvg,
          latestAvg,
          delta: subAttempts.length >= 2 ? latestAvg - firstAvg : 0,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => a.latestAvg - b.latestAvg);
  }, [set.topics, set.attempts, modeFilter]);

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function resetFilters() {
    setSearch("");
    setModeFilter("all");
    setSubTopicFilter("all");
    setScoreFilter("all");
    setSortOrder("newest");
  }

  const hasActiveFilters =
    search.trim() !== "" ||
    modeFilter !== "all" ||
    subTopicFilter !== "all" ||
    scoreFilter !== "all";

  if ((set.attempts || []).length === 0) {
    return (
      <div className="rounded-3xl border border-zinc-800 bg-zinc-900/70 p-10 text-center">
        <BarChart3 className="mx-auto mb-3 h-10 w-10 text-indigo-400" />
        <h3 className="text-lg font-bold text-zinc-100">
          No Progress Data Recorded Yet
        </h3>
        <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400">
          Answer questions in your Initialisation Quiz, Terminology Lab,
          Adaptive Revision, or Exam Practice to unlock visual improvement
          graphs and mistake filtering here.
        </p>
      </div>
    );
  }

  // SVG Chart Geometry
  const svgW = 760;
  const svgH = 230;
  const padL = 42;
  const padR = 20;
  const padT = 18;
  const padB = 28;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const pts = analytics.movingAvgPoints;
  function getX(i: number) {
    if (pts.length <= 1) return padL + plotW / 2;
    return padL + (i / (pts.length - 1)) * plotW;
  }
  function getY(pct: number) {
    const clamped = Math.max(0, Math.min(100, pct));
    return padT + plotH - (clamped / 100) * plotH;
  }

  const trendPath =
    pts.length > 1
      ? pts
          .map(
            (p, idx) =>
              `${idx === 0 ? "M" : "L"} ${getX(idx).toFixed(1)} ${getY(
                p.rollingAvg
              ).toFixed(1)}`
          )
          .join(" ")
      : "";

  const areaPath =
    pts.length > 1
      ? `${trendPath} L ${getX(pts.length - 1).toFixed(1)} ${(
          padT + plotH
        ).toFixed(1)} L ${getX(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : "";

  const activePoint =
    pts.find((p) => p.attempt.id === selectedPointId) ||
    (pts.length > 0 ? pts[pts.length - 1] : null);

  return (
    <div className="space-y-6">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
          <p className="text-xs font-medium text-zinc-400">Filtered Attempts</p>
          <p className="mt-1 text-2xl font-bold text-zinc-100">
            {analytics.count}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-zinc-500">
            {analytics.earnedMarks}/{analytics.possibleMarks} marks earned
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
          <p className="text-xs font-medium text-zinc-400">Average Accuracy</p>
          <p
            className={`mt-1 text-2xl font-bold ${
              analytics.avgPercent >= 75
                ? "text-emerald-400"
                : analytics.avgPercent >= 50
                ? "text-amber-400"
                : "text-rose-400"
            }`}
          >
            {analytics.avgPercent}%
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            Across matching answers
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
          <p className="text-xs font-medium text-zinc-400">Recent Avg</p>
          <p className="mt-1 text-2xl font-bold text-indigo-300">
            {analytics.recentAvg}%
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            Baseline start: {analytics.earlyAvg}%
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
          <p className="text-xs font-medium text-zinc-400">Improvement Trend</p>
          <div className="mt-1 flex items-center gap-1.5">
            {analytics.delta >= 0 ? (
              <TrendingUp className="h-5 w-5 text-emerald-400" />
            ) : (
              <TrendingDown className="h-5 w-5 text-rose-400" />
            )}
            <p
              className={`text-2xl font-bold ${
                analytics.delta > 0
                  ? "text-emerald-400"
                  : analytics.delta < 0
                  ? "text-rose-400"
                  : "text-zinc-200"
              }`}
            >
              {analytics.delta > 0 ? `+${analytics.delta}%` : `${analytics.delta}%`}
            </p>
          </div>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            Recent vs. initial attempts
          </p>
        </div>
      </div>

      {/* Visual Analytics Graph Card */}
      <div className="rounded-3xl border border-zinc-800 bg-zinc-900/85 p-5 sm:p-6 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-zinc-100 sm:text-lg">
              {chartTab === "trajectory"
                ? "Score Trajectory & Rolling Improvement"
                : "Sub-Topic Baseline vs. Current Accuracy"}
            </h3>
            <p className="text-xs text-zinc-400">
              {chartTab === "trajectory"
                ? "Dots show individual answers; glowing line shows your 5-question rolling average."
                : "Compares your earliest baseline score in each sub-topic against your latest scores."}
            </p>
          </div>

          <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-950 p-1">
            <button
              type="button"
              onClick={() => setChartTab("trajectory")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                chartTab === "trajectory"
                  ? "bg-indigo-600 text-white"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Score Graph
            </button>
            <button
              type="button"
              onClick={() => setChartTab("subtopics")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                chartTab === "subtopics"
                  ? "bg-indigo-600 text-white"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              By Sub-Topic
            </button>
          </div>
        </div>

        {chartTab === "trajectory" ? (
          pts.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-8 text-center text-xs text-zinc-500">
              No attempts match your current filters.
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <div className="overflow-x-auto rounded-2xl border border-zinc-800/90 bg-zinc-950/70 p-3">
                <svg
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  className="h-52 w-full min-w-[460px]"
                >
                  <defs>
                    <linearGradient
                      id="trendAreaGrad"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="0%"
                        stopColor="#6366f1"
                        stopOpacity="0.32"
                      />
                      <stop
                        offset="100%"
                        stopColor="#6366f1"
                        stopOpacity="0.0"
                      />
                    </linearGradient>
                    <linearGradient
                      id="trendStrokeGrad"
                      x1="0"
                      y1="0"
                      x2="1"
                      y2="0"
                    >
                      <stop offset="0%" stopColor="#818cf8" />
                      <stop offset="100%" stopColor="#34d399" />
                    </linearGradient>
                  </defs>

                  {/* Grid & Threshold Lines: 0%, 50%, 75%, 100% */}
                  {[
                    { pct: 100, label: "100%", stroke: "#27272a" },
                    { pct: 75, label: "75%", stroke: "rgba(52, 211, 153, 0.28)" },
                    { pct: 50, label: "50%", stroke: "rgba(251, 191, 36, 0.22)" },
                    { pct: 0, label: "0%", stroke: "#27272a" },
                  ].map((g) => {
                    const y = getY(g.pct);
                    return (
                      <g key={g.pct}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={svgW - padR}
                          y2={y}
                          stroke={g.stroke}
                          strokeWidth="1"
                          strokeDasharray={
                            g.pct === 50 || g.pct === 75 ? "4 4" : undefined
                          }
                        />
                        <text
                          x={padL - 8}
                          y={y + 4}
                          textAnchor="end"
                          fill="#71717a"
                          fontSize="11"
                          fontFamily="monospace"
                        >
                          {g.label}
                        </text>
                      </g>
                    );
                  })}

                  {/* Rolling Average Shaded Area & Line */}
                  {pts.length > 1 && (
                    <>
                      <path d={areaPath} fill="url(#trendAreaGrad)" />
                      <path
                        d={trendPath}
                        fill="none"
                        stroke="url(#trendStrokeGrad)"
                        strokeWidth="2.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </>
                  )}

                  {/* Individual Attempt Dots */}
                  {pts.map((p, idx) => {
                    const cx = getX(idx);
                    const cy = getY(p.attempt.percentage);
                    const isSelected = activePoint?.attempt.id === p.attempt.id;
                    const dotColor =
                      p.attempt.percentage >= 75
                        ? "#34d399"
                        : p.attempt.percentage >= 50
                        ? "#fbbf24"
                        : "#fb7185";

                    return (
                      <g
                        key={p.attempt.id}
                        className="cursor-pointer"
                        onClick={() => setSelectedPointId(p.attempt.id)}
                        onMouseEnter={() => setSelectedPointId(p.attempt.id)}
                      >
                        <circle
                          cx={cx}
                          cy={cy}
                          r={12}
                          fill="transparent"
                        />
                        {isSelected && (
                          <circle
                            cx={cx}
                            cy={cy}
                            r={8}
                            fill={dotColor}
                            opacity={0.25}
                          />
                        )}
                        <circle
                          cx={cx}
                          cy={cy}
                          r={isSelected ? 5.5 : 4}
                          fill={dotColor}
                          stroke="#09090b"
                          strokeWidth="1.5"
                        />
                      </g>
                    );
                  })}

                  {/* X-axis endpoints */}
                  <text
                    x={padL}
                    y={svgH - 6}
                    fill="#71717a"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    Earliest
                  </text>
                  <text
                    x={svgW - padR}
                    y={svgH - 6}
                    textAnchor="end"
                    fill="#71717a"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    Latest (#{pts.length})
                  </text>
                </svg>
              </div>

              {/* Selected Point Inspector Bar */}
              {activePoint && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-950/75 px-4 py-3 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-zinc-400">
                        Attempt #{activePoint.index}
                      </span>
                      <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 capitalize text-zinc-300">
                        {activePoint.attempt.mode}
                      </span>
                      <span className="font-semibold text-indigo-300 truncate">
                        {activePoint.attempt.subTopicTitle}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-zinc-300">
                      {activePoint.attempt.prompt}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <p className="font-mono font-bold text-zinc-100">
                        {activePoint.attempt.awardedMarks}/
                        {activePoint.attempt.maxMarks}m (
                        {activePoint.attempt.percentage}%)
                      </p>
                      <p className="font-mono text-[11px] text-indigo-300">
                        Rolling avg: {activePoint.rollingAvg}%
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )
        ) : (
          /* Sub-topic Baseline vs Current Comparison Chart */
          <div className="mt-5 space-y-3">
            {subTopicComparisons.length === 0 ? (
              <p className="text-xs text-zinc-500">
                No sub-topic data available for this mode filter.
              </p>
            ) : (
              subTopicComparisons.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-zinc-800/90 bg-zinc-950/60 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] text-zinc-500">
                        {item.topicTitle}
                      </span>
                      <p className="text-sm font-bold text-zinc-100">
                        {item.title}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono text-zinc-400">
                        Start {item.firstAvg}% → Now{" "}
                        <strong className="text-zinc-100">
                          {item.latestAvg}%
                        </strong>
                      </span>
                      {item.attemptsCount >= 2 && (
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                            item.delta > 0
                              ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                              : item.delta < 0
                              ? "border-rose-500/30 bg-rose-500/15 text-rose-300"
                              : "border-zinc-700 bg-zinc-800 text-zinc-300"
                          }`}
                        >
                          {item.delta > 0 ? `+${item.delta}%` : `${item.delta}%`}
                        </span>
                      )}
                      {onPracticeSubTopic && (
                        <button
                          type="button"
                          onClick={() => onPracticeSubTopic(item.id)}
                          className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold text-indigo-300 hover:bg-zinc-800"
                        >
                          Focus
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Visual Scale Track (0 to 100%) */}
                  <div className="relative mt-3 h-2.5 w-full rounded-full bg-zinc-900 border border-zinc-800">
                    {/* Baseline marker */}
                    <div
                      title={`Baseline: ${item.firstAvg}%`}
                      style={{ left: `calc(${item.firstAvg}% - 4px)` }}
                      className="absolute top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-zinc-500 ring-2 ring-zinc-950"
                    />
                    {/* Latest fill / marker */}
                    <div
                      style={{ width: `${item.latestAvg}%` }}
                      className={`h-full rounded-full opacity-80 ${
                        item.latestAvg >= 75
                          ? "bg-emerald-500"
                          : item.latestAvg >= 50
                          ? "bg-amber-500"
                          : "bg-rose-500"
                      }`}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Multi-Dimensional Filter & Search Bar */}
      <div className="rounded-3xl border border-zinc-800 bg-zinc-900/80 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <Filter className="h-3.5 w-3.5 text-indigo-400" />
            Filter &amp; Inspect Attempts ({displayedAttempts.length})
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-400 hover:text-indigo-300"
            >
              <RotateCcw className="h-3 w-3" /> Reset Filters
            </button>
          )}
        </div>

        {/* Mode Filter Pills */}
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "all", label: "All Modes" },
              { id: "diagnostic", label: "Initialisation Quiz" },
              { id: "revision", label: "Adaptive Revision" },
              { id: "terminology", label: "Terminology" },
              { id: "exam", label: "Exam Parts" },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setModeFilter(m.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                modeFilter === m.id
                  ? "bg-indigo-600 text-white"
                  : "border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search questions, answers, gaps..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2 pl-9 pr-3 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none sm:text-xs"
            />
          </div>

          <select
            value={subTopicFilter}
            onChange={(e) => setSubTopicFilter(e.target.value)}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-base text-zinc-200 focus:border-indigo-500 focus:outline-none sm:text-xs"
          >
            <option value="all">All Sub-Topics</option>
            {set.topics.map((t) => (
              <optgroup key={t.id} label={t.title}>
                {t.subTopics.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          <select
            value={scoreFilter}
            onChange={(e) => setScoreFilter(e.target.value as ScoreFilter)}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-base text-zinc-200 focus:border-indigo-500 focus:outline-none sm:text-xs"
          >
            <option value="all">All Score Bands</option>
            <option value="weak">Mistakes / Needs Work (&lt;50%)</option>
            <option value="developing">Developing (50% – 74%)</option>
            <option value="strong">Strong / Mastered (75%+)</option>
          </select>

          <select
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as SortOrder)}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-base text-zinc-200 focus:border-indigo-500 focus:outline-none sm:text-xs"
          >
            <option value="newest">Sort: Newest First</option>
            <option value="oldest">Sort: Oldest First</option>
            <option value="lowest">Sort: Lowest Score First (Mistakes)</option>
            <option value="highest">Sort: Highest Score First</option>
          </select>
        </div>
      </div>

      {/* Filtered Attempt Feed */}
      {displayedAttempts.length === 0 ? (
        <div className="rounded-3xl border border-zinc-800 bg-zinc-900/60 p-10 text-center text-xs text-zinc-500">
          No attempts match these filters.
        </div>
      ) : (
        <div className="space-y-3">
          {displayedAttempts.map((attempt) => {
            const isOpen = Boolean(expandedIds[attempt.id]);
            const scoreStyle =
              attempt.percentage >= 75
                ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                : attempt.percentage >= 50
                ? "border-amber-500/30 bg-amber-500/15 text-amber-300"
                : "border-rose-500/30 bg-rose-500/15 text-rose-300";

            return (
              <div
                key={attempt.id}
                className="rounded-3xl border border-zinc-800 bg-zinc-900/75 p-5 shadow-md transition hover:border-zinc-700"
              >
                <div
                  onClick={() => toggleExpanded(attempt.id)}
                  className="cursor-pointer space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-full border border-zinc-700 bg-zinc-800 px-2.5 py-0.5 font-medium capitalize text-zinc-300">
                        {attempt.mode}
                      </span>
                      <span className="font-semibold text-indigo-300">
                        {attempt.subTopicTitle}
                      </span>
                      {attempt.createdAt && (
                        <span className="text-[11px] text-zinc-500">
                          {new Date(attempt.createdAt).toLocaleDateString()}{" "}
                          {new Date(attempt.createdAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full border px-3 py-0.5 font-mono text-xs font-bold ${scoreStyle}`}
                      >
                        {attempt.awardedMarks}/{attempt.maxMarks}m (
                        {attempt.percentage}%)
                      </span>
                      {isOpen ? (
                        <ChevronUp className="h-4 w-4 text-zinc-400" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-zinc-400" />
                      )}
                    </div>
                  </div>

                  <p className="text-sm font-semibold leading-snug text-zinc-100">
                    {attempt.prompt}
                  </p>

                  {!isOpen && (
                    <p className="line-clamp-2 text-xs text-zinc-400">
                      <span className="font-semibold text-zinc-300">
                        Feedback:{" "}
                      </span>
                      {attempt.feedback}
                    </p>
                  )}
                </div>

                {isOpen && (
                  <div className="mt-4 space-y-3 border-t border-zinc-800/80 pt-4 text-xs">
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-3.5 text-zinc-200 whitespace-pre-wrap">
                      <span className="font-semibold text-zinc-400">
                        Your Answer:{" "}
                      </span>
                      {attempt.userAnswer}
                    </div>

                    <div className="rounded-2xl border border-indigo-500/20 bg-indigo-500/10 p-3.5 leading-relaxed text-zinc-200">
                      <span className="font-semibold text-indigo-300">
                        Examiner Feedback:{" "}
                      </span>
                      {attempt.feedback}
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.06] p-3.5 text-zinc-200">
                        <p className="mb-1.5 flex items-center gap-1 font-semibold text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Credited
                          Points
                        </p>
                        {attempt.strengths?.length > 0 ? (
                          <ul className="space-y-1">
                            {attempt.strengths.map((s, i) => (
                              <li key={i}>• {s}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-zinc-500">None credited.</p>
                        )}
                      </div>

                      <div className="rounded-2xl border border-rose-500/20 bg-rose-500/[0.06] p-3.5 text-zinc-200">
                        <p className="mb-1.5 flex items-center gap-1 font-semibold text-rose-300">
                          <AlertCircle className="h-3.5 w-3.5" /> Missed / To
                          Improve
                        </p>
                        {attempt.gaps?.length > 0 ? (
                          <ul className="space-y-1">
                            {attempt.gaps.map((g, i) => (
                              <li key={i}>• {g}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-emerald-300">Full marks!</p>
                        )}
                      </div>
                    </div>

                    {attempt.modelAnswer && (
                      <div className="rounded-2xl border border-zinc-800 bg-zinc-950/80 p-3.5 text-zinc-300 whitespace-pre-wrap">
                        <span className="font-semibold text-zinc-400">
                          Model Full-Marks Answer:{" "}
                        </span>
                        {attempt.modelAnswer}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
