"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { LearnerSet } from "@/types/revision";
import { deleteLearnerSet, loadLearnerSets } from "@/lib/storage";
import { getSetProgress, MASTERY_LABELS } from "@/lib/mastery";
import { AccountSyncButton } from "@/components/AccountSyncModal";
import {
  BookOpen,
  Plus,
  Trash2,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  BookA,
  FileText,
  Target,
} from "lucide-react";

export default function HomePage() {
  const [sets, setSets] = useState<LearnerSet[]>([]);
  const [mounted, setMounted] = useState(false);

  const refreshSets = useCallback(() => {
    setSets(loadLearnerSets());
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setSets(loadLearnerSets());
      setMounted(true);
    });

    window.addEventListener("revision:sets-updated", refreshSets);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("revision:sets-updated", refreshSets);
    };
  }, [refreshSets]);

  const globalStats = useMemo(() => {
    let totalSubs = 0;
    let masteredSubs = 0;
    let weakSubs = 0;
    let totalExams = 0;

    for (const s of sets) {
      const p = getSetProgress(s);
      totalSubs += p.total;
      masteredSubs += p.mastered;
      weakSubs += p.struggling;
      totalExams += s.examAttempts?.length || 0;
    }

    return { totalSubs, masteredSubs, weakSubs, totalExams };
  }, [sets]);

  function handleDelete(id: string, title: string) {
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
    setSets(deleteLearnerSet(id));
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/20 sm:h-10 sm:w-10">
              <BookOpen className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-tight text-zinc-100 sm:text-lg">
                Revision
              </h1>
              <p className="hidden truncate text-xs text-zinc-400 sm:block">
                Written mastery • Terminology • Exam scenarios
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <AccountSyncButton onSynced={refreshSets} />
            <Link
              href="/new"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-500 sm:px-4 sm:py-2.5 sm:text-sm"
            >
              <Plus className="h-4 w-4" />
              <span className="sm:hidden">New Set</span>
              <span className="hidden sm:inline">New Learner Set</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
        {!mounted ? (
          <div className="grid gap-5 md:grid-cols-2">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-52 animate-pulse rounded-3xl border border-zinc-800 bg-zinc-900/60"
              />
            ))}
          </div>
        ) : sets.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-zinc-800 bg-zinc-900/60 p-7 text-center shadow-2xl sm:p-12">
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-400">
              <Sparkles className="h-7 w-7" />
            </div>
            <h2 className="text-xl font-bold text-zinc-100 sm:text-2xl">
              Create your first Learner Set
            </h2>
            <p className="mx-auto mt-2.5 max-w-xl text-sm leading-relaxed text-zinc-400">
              Input your qualification, subject, topics, and optional syllabus
              notes—or tap{" "}
              <strong className="text-zinc-200">Sync / Account</strong> above to
              pull sets you created on another device.
            </p>
            <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
              <Link
                href="/new"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:bg-indigo-500"
              >
                <Plus className="h-4 w-4" />
                Create Learner Set
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-6 sm:space-y-8">
            {/* Overview Stats Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5 sm:p-4">
                <p className="text-xs font-medium text-zinc-400">
                  Learner Sets
                </p>
                <p className="mt-1 text-xl font-bold text-zinc-100 sm:text-2xl">
                  {sets.length}
                </p>
              </div>
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5 sm:p-4">
                <p className="text-xs font-medium text-zinc-400">
                  Sub-Topics Mastered
                </p>
                <p className="mt-1 text-xl font-bold text-emerald-400 sm:text-2xl">
                  {globalStats.masteredSubs}
                  <span className="text-xs font-normal text-zinc-500 sm:text-sm">
                    {" "}
                    / {globalStats.totalSubs}
                  </span>
                </p>
              </div>
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5 sm:p-4">
                <p className="text-xs font-medium text-zinc-400">
                  Active Weak Areas
                </p>
                <p className="mt-1 text-xl font-bold text-rose-400 sm:text-2xl">
                  {globalStats.weakSubs}
                </p>
              </div>
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5 sm:p-4">
                <p className="text-xs font-medium text-zinc-400">
                  Exam Papers Sat
                </p>
                <p className="mt-1 text-xl font-bold text-indigo-400 sm:text-2xl">
                  {globalStats.totalExams}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-zinc-100 sm:text-lg">
                Your Courses ({sets.length})
              </h2>
              <p className="text-xs text-zinc-500">
                Desktop &amp; mobile ready
              </p>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              {sets.map((set) => {
                const progress = getSetProgress(set);
                const allSubs = set.topics.flatMap((t) => t.subTopics);

                return (
                  <div
                    key={set.id}
                    className="group flex flex-col justify-between rounded-3xl border border-zinc-800 bg-zinc-900/80 p-5 shadow-xl ring-1 ring-white/[0.03] transition hover:border-indigo-500/40 sm:p-6"
                  >
                    <div>
                      <div className="mb-3 flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full border border-indigo-500/30 bg-indigo-500/15 px-2.5 py-0.5 text-xs font-semibold text-indigo-300">
                            {set.level}
                          </span>
                          <span className="rounded-full border border-zinc-700 bg-zinc-800 px-2.5 py-0.5 text-xs font-medium text-zinc-200">
                            {set.subject}
                          </span>
                          {set.examBoard && (
                            <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2.5 py-0.5 text-xs text-zinc-400">
                              {set.examBoard}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDelete(set.id, set.title)}
                          className="rounded-xl p-2 text-zinc-500 transition hover:bg-rose-500/15 hover:text-rose-400"
                          title="Delete learner set"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <Link href={`/sets/${set.id}`} className="block">
                        <h3 className="text-lg font-bold text-zinc-100 transition group-hover:text-indigo-300 sm:text-xl">
                          {set.title}
                        </h3>
                      </Link>

                      {/* Discrete Sub-topic Mastery Dot Matrix */}
                      <div className="mt-4">
                        <div className="mb-2 flex items-center justify-between text-xs">
                          <span className="text-zinc-400">
                            Sub-Topic Mastery Map
                          </span>
                          <span className="font-mono font-semibold text-zinc-200">
                            {progress.completionPercent}%
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {allSubs.map((sub) => (
                            <span
                              key={sub.id}
                              title={`${sub.title}: ${
                                MASTERY_LABELS[sub.mastery].label
                              }`}
                              className={`h-2.5 w-4 rounded-full transition sm:w-5 ${
                                MASTERY_LABELS[sub.mastery].dotClass
                              }`}
                            />
                          ))}
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap gap-3 text-xs text-zinc-400">
                        <span className="inline-flex items-center gap-1 text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {progress.mastered}/{progress.total} mastered
                        </span>
                        {progress.struggling > 0 && (
                          <span className="inline-flex items-center gap-1 text-rose-300">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            {progress.struggling} weak
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-violet-300">
                          <BookA className="h-3.5 w-3.5" />
                          {progress.masteredTerms}/{progress.totalTerms} terms
                        </span>
                      </div>
                    </div>

                    {/* Quick Jump Action Pills */}
                    <div className="mt-5 flex flex-col gap-3 border-t border-zinc-800/80 pt-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap">
                        <Link
                          href={`/sets/${set.id}?tab=terminology`}
                          className="inline-flex items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs font-medium text-zinc-300 hover:border-violet-500/40 hover:text-violet-300 sm:py-1.5"
                        >
                          <BookA className="h-3.5 w-3.5" /> Terms
                        </Link>
                        <Link
                          href={`/sets/${set.id}?tab=revision`}
                          className="inline-flex items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs font-medium text-zinc-300 hover:border-indigo-500/40 hover:text-indigo-300 sm:py-1.5"
                        >
                          <Target className="h-3.5 w-3.5" /> Revise
                        </Link>
                        <Link
                          href={`/sets/${set.id}?tab=exam`}
                          className="inline-flex items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs font-medium text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-300 sm:py-1.5"
                        >
                          <FileText className="h-3.5 w-3.5" /> Exam
                        </Link>
                      </div>

                      <Link
                        href={`/sets/${set.id}`}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600/15 px-4 py-2 text-sm font-semibold text-indigo-300 hover:bg-indigo-600/25 sm:bg-transparent sm:p-0 sm:text-indigo-400 sm:hover:bg-transparent sm:hover:text-indigo-300"
                      >
                        Open Course
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
