"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LearnerSet } from "@/types/revision";
import { deleteLearnerSet, loadLearnerSets } from "@/lib/storage";
import { getSetProgress } from "@/lib/mastery";
import {
  BookOpen,
  Plus,
  Trash2,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
} from "lucide-react";

export default function HomePage() {
  const [sets, setSets] = useState<LearnerSet[]>([]);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setSets(loadLearnerSets());
      setMounted(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  function handleDelete(id: string, title: string) {
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
    setSets(deleteLearnerSet(id));
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900">
                Revision
              </h1>
              <p className="text-xs text-slate-500">
                Adaptive written-answer mastery
              </p>
            </div>
          </div>

          <Link
            href="/new"
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            New Learner Set
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-10">
        {!mounted ? (
          <div className="grid gap-4 md:grid-cols-2">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-white"
              />
            ))}
          </div>
        ) : sets.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <Sparkles className="h-6 w-6" />
            </div>
            <h2 className="text-xl font-bold text-slate-900">
              Create your first Learner Set
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-slate-600">
              Enter your level, subject, topics, and optional syllabus notes. AI
              will build an editable sub-topic checklist, run a closed-book
              initialisation quiz, and target your weak areas until mastery.
            </p>
            <Link
              href="/new"
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Create Learner Set
            </Link>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Your Learner Sets ({sets.length})
              </h2>
              <p className="text-xs text-slate-500">
                Saved locally in your browser
              </p>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              {sets.map((set) => {
                const progress = getSetProgress(set);
                return (
                  <div
                    key={set.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-indigo-200 hover:shadow-md"
                  >
                    <div>
                      <div className="mb-3 flex items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                            {set.level}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                            {set.subject}
                          </span>
                          {set.examBoard && (
                            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600">
                              {set.examBoard}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDelete(set.id, set.title)}
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                          title="Delete learner set"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <h3 className="text-lg font-bold text-slate-900">
                        {set.title}
                      </h3>

                      <div className="mt-4 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-600">
                            Overall Mastery
                          </span>
                          <span className="font-semibold text-slate-900">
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

                      <div className="mt-4 flex flex-wrap gap-3 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          {progress.mastered}/{progress.total} mastered
                        </span>
                        {progress.struggling > 0 && (
                          <span className="inline-flex items-center gap-1 text-rose-700">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            {progress.struggling} weak areas
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4">
                      <span className="text-xs font-medium text-slate-500">
                        {set.diagnosticCompleted
                          ? "Initialisation quiz complete"
                          : "Initialisation quiz pending"}
                      </span>
                      <Link
                        href={`/sets/${set.id}`}
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 hover:text-indigo-700"
                      >
                        Open Set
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
