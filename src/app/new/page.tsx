"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LearnerSet, Topic } from "@/types/revision";
import { upsertLearnerSet } from "@/lib/storage";
import {
  ArrowLeft,
  Sparkles,
  Loader2,
  Plus,
  Trash2,
  Flag,
  Check,
} from "lucide-react";

export default function NewLearnerSetPage() {
  const router = useRouter();

  const [level, setLevel] = useState("");
  const [subject, setSubject] = useState("");
  const [examBoard, setExamBoard] = useState("");
  const [topicsInput, setTopicsInput] = useState("");
  const [sourceNotes, setSourceNotes] = useState("");

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [draftTitle, setDraftTitle] = useState("");
  const [draftTopics, setDraftTopics] = useState<Topic[] | null>(null);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!level.trim() || !subject.trim() || !topicsInput.trim()) return;

    setGenerating(true);
    setError(null);

    try {
      const res = await fetch("/api/generate-checklist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          level,
          subject,
          examBoard,
          topicsInput,
          sourceNotes,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate checklist.");
      }

      const mappedTopics: Topic[] = (data.topics || []).map(
        (t: {
          title: string;
          description?: string;
          subTopics?: Array<{ title: string; description: string }>;
        }) => ({
          id: crypto.randomUUID(),
          title: t.title,
          description: t.description || "",
          subTopics: (t.subTopics || []).map((st) => ({
            id: crypto.randomUUID(),
            title: st.title,
            description: st.description,
            mastery: "untested",
            userFlaggedWeak: false,
            scoreHistory: [],
          })),
        })
      );

      setDraftTitle(data.title || `${level.trim()} ${subject.trim()}`);
      setDraftTopics(mappedTopics);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setGenerating(false);
    }
  }

  function toggleFlagWeak(topicId: string, subTopicId: string) {
    if (!draftTopics) return;
    setDraftTopics(
      draftTopics.map((t) =>
        t.id !== topicId
          ? t
          : {
              ...t,
              subTopics: t.subTopics.map((s) =>
                s.id !== subTopicId
                  ? s
                  : { ...s, userFlaggedWeak: !s.userFlaggedWeak }
              ),
            }
      )
    );
  }

  function updateSubTopicTitle(
    topicId: string,
    subTopicId: string,
    title: string
  ) {
    if (!draftTopics) return;
    setDraftTopics(
      draftTopics.map((t) =>
        t.id !== topicId
          ? t
          : {
              ...t,
              subTopics: t.subTopics.map((s) =>
                s.id !== subTopicId ? s : { ...s, title }
              ),
            }
      )
    );
  }

  function removeSubTopic(topicId: string, subTopicId: string) {
    if (!draftTopics) return;
    setDraftTopics(
      draftTopics
        .map((t) =>
          t.id !== topicId
            ? t
            : {
                ...t,
                subTopics: t.subTopics.filter((s) => s.id !== subTopicId),
              }
        )
        .filter((t) => t.subTopics.length > 0)
    );
  }

  function addSubTopic(topicId: string) {
    if (!draftTopics) return;
    setDraftTopics(
      draftTopics.map((t) =>
        t.id !== topicId
          ? t
          : {
              ...t,
              subTopics: [
                ...t.subTopics,
                {
                  id: crypto.randomUUID(),
                  title: "New sub-topic",
                  description: "Describe what you need to know for this area.",
                  mastery: "untested",
                  userFlaggedWeak: false,
                  scoreHistory: [],
                },
              ],
            }
      )
    );
  }

  function handleSaveSet() {
    if (!draftTopics || draftTopics.length === 0) return;

    const now = new Date().toISOString();
    const newSet: LearnerSet = {
      id: crypto.randomUUID(),
      title: draftTitle.trim() || `${level} ${subject}`,
      level: level.trim(),
      subject: subject.trim(),
      examBoard: examBoard.trim() || undefined,
      topicsInput: topicsInput.trim(),
      sourceNotes: sourceNotes.trim() || undefined,
      topics: draftTopics,
      diagnosticCompleted: false,
      diagnosticQuestions: [],
      diagnosticIndex: 0,
      attempts: [],
      createdAt: now,
      updatedAt: now,
    };

    upsertLearnerSet(newSet);
    router.push(`/sets/${newSet.id}`);
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Dashboard
          </Link>
          <span className="text-sm font-semibold text-slate-900">
            New Learner Set
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-10">
        {!draftTopics ? (
          <form
            onSubmit={handleGenerate}
            className="space-y-6 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm"
          >
            <div>
              <h1 className="text-2xl font-bold text-slate-900">
                Build your revision checklist
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Tell Gemini what you are studying. You can review and edit every
                sub-topic before starting your initialisation quiz.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Level *
                </label>
                <input
                  type="text"
                  required
                  value={level}
                  onChange={(e) => setLevel(e.target.value)}
                  placeholder="e.g. A-Level, GCSE, AP, Year 2"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Subject *
                </label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Biology, Computer Science"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Exam Board (Optional)
                </label>
                <input
                  type="text"
                  value={examBoard}
                  onChange={(e) => setExamBoard(e.target.value)}
                  placeholder="e.g. AQA, Edexcel, IB"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Topics to Cover *
              </label>
              <textarea
                required
                rows={3}
                value={topicsInput}
                onChange={(e) => setTopicsInput(e.target.value)}
                placeholder="e.g. Photosynthesis, Cellular Respiration, Genetics and Inheritance, Natural Selection"
                className="w-full rounded-xl border border-slate-300 p-3.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Syllabus / Specification / Notes (Recommended)
              </label>
              <textarea
                rows={5}
                value={sourceNotes}
                onChange={(e) => setSourceNotes(e.target.value)}
                placeholder="Paste your official syllabus bullet points or class notes here. This keeps the AI grounded and prevents off-syllabus material."
                className="w-full rounded-xl border border-slate-300 p-3.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
                {error}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={generating}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
              >
                {generating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generating Checklist...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Generate Checklist
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex-1">
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Learner Set Title
                  </label>
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-lg font-bold text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setDraftTopics(null)}
                    className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveSet}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
                  >
                    <Check className="h-4 w-4" />
                    Save Learner Set
                  </button>
                </div>
              </div>
              <p className="mt-3 text-xs text-slate-500">
                Review the checklist below: rename or remove anything off-scope,
                add missing sub-topics, or pre-flag areas you already know you
                struggle with.
              </p>
            </div>

            {draftTopics.map((topic) => (
              <div
                key={topic.id}
                className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
              >
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {topic.title}
                    </h2>
                    {topic.description && (
                      <p className="text-xs text-slate-500">
                        {topic.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => addSubTopic(topic.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Sub-topic
                  </button>
                </div>

                <div className="space-y-3">
                  {topic.subTopics.map((sub) => (
                    <div
                      key={sub.id}
                      className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex-1 space-y-1">
                        <input
                          type="text"
                          value={sub.title}
                          onChange={(e) =>
                            updateSubTopicTitle(
                              topic.id,
                              sub.id,
                              e.target.value
                            )
                          }
                          className="w-full rounded-lg border border-transparent bg-transparent px-1.5 py-0.5 text-sm font-semibold text-slate-900 focus:border-slate-300 focus:bg-white focus:outline-none"
                        />
                        <p className="px-1.5 text-xs text-slate-600">
                          {sub.description}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleFlagWeak(topic.id, sub.id)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                            sub.userFlaggedWeak
                              ? "border-rose-300 bg-rose-50 text-rose-700"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                          title="Flag as an area you struggle with"
                        >
                          <Flag className="h-3.5 w-3.5" />
                          {sub.userFlaggedWeak ? "Struggling" : "Flag Weak"}
                        </button>

                        <button
                          type="button"
                          onClick={() => removeSubTopic(topic.id, sub.id)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Remove sub-topic"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
