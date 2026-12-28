"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LearnerSet, Topic } from "@/types/revision";
import { upsertLearnerSet } from "@/lib/storage";
import { safePostJson } from "@/lib/api-client";
import {
  ActivityMatrixItem,
  AiActivityVisualizer,
} from "@/components/AiActivityVisualizer";
import {
  ArrowLeft,
  Sparkles,
  Plus,
  Trash2,
  Flag,
  Check,
  BookA,
} from "lucide-react";

interface OutlineResponse {
  title: string;
  topics: Array<{
    title: string;
    description: string;
  }>;
}

interface TopicDetailResponse {
  subTopics: Array<{
    title: string;
    description: string;
    keyTerms?: string[];
  }>;
}

export default function NewLearnerSetPage() {
  const router = useRouter();

  const [level, setLevel] = useState("");
  const [subject, setSubject] = useState("");
  const [examBoard, setExamBoard] = useState("");
  const [topicsInput, setTopicsInput] = useState("");
  const [sourceNotes, setSourceNotes] = useState("");

  const [generating, setGenerating] = useState(false);
  const [statusNote, setStatusNote] = useState<string | undefined>(undefined);
  const [matrixItems, setMatrixItems] = useState<ActivityMatrixItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [draftTitle, setDraftTitle] = useState("");
  const [draftTopics, setDraftTopics] = useState<Topic[] | null>(null);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!level.trim() || !subject.trim() || !topicsInput.trim()) return;

    setGenerating(true);
    setError(null);
    setMatrixItems([]);
    setStatusNote("Extracting top-level course outline...");

    try {
      // Phase 1: Fast top-level topic outline (~2s)
      const outline = await safePostJson<OutlineResponse>(
        "/api/generate-checklist",
        {
          mode: "outline",
          level,
          subject,
          examBoard,
          topicsInput,
          sourceNotes,
        },
        {
          maxRetries: 2,
          onRetry: (attempt) =>
            setStatusNote(
              `Auto-resuming outline extraction (retry ${attempt}/2)...`
            ),
        }
      );

      const mainTopics = outline.topics || [];
      if (mainTopics.length === 0) {
        throw new Error("No topics were returned. Try adding more detail.");
      }

      const tiles: ActivityMatrixItem[] = mainTopics.map((t, idx) => ({
        id: `topic-${idx}`,
        label: t.title,
        status: "pending",
      }));
      setMatrixItems(tiles);

      const allTitles = mainTopics.map((t) => t.title);
      const builtTopics: Topic[] = [];

      // Phase 2: Expand each main topic into sub-topics & terminology (~2-3s per topic)
      for (let i = 0; i < mainTopics.length; i++) {
        const current = mainTopics[i];
        const tileId = `topic-${i}`;
        setStatusNote(
          `Mapping sub-topics & terminology for "${current.title}" (${
            i + 1
          }/${mainTopics.length})...`
        );

        setMatrixItems((prev) =>
          prev.map((m) => (m.id === tileId ? { ...m, status: "active" } : m))
        );

        const detail = await safePostJson<TopicDetailResponse>(
          "/api/generate-checklist",
          {
            mode: "topic-detail",
            level,
            subject,
            examBoard,
            sourceNotes,
            topic: current,
            allTopicTitles: allTitles,
          },
          {
            maxRetries: 2,
            onRetry: (attempt) =>
              setStatusNote(
                `Auto-resuming "${current.title}" (retry ${attempt}/2)...`
              ),
          }
        );

        const subTopics = (detail.subTopics || []).map((st) => ({
          id: crypto.randomUUID(),
          title: st.title,
          description: st.description,
          mastery: "untested" as const,
          userFlaggedWeak: false,
          scoreHistory: [],
          keyTerms: st.keyTerms || [],
          terms: [],
        }));

        builtTopics.push({
          id: crypto.randomUUID(),
          title: current.title,
          description: current.description || "",
          subTopics,
        });

        setMatrixItems((prev) =>
          prev.map((m) =>
            m.id === tileId
              ? { ...m, status: "done", meta: `${subTopics.length} subs` }
              : m
          )
        );
      }

      setDraftTitle(outline.title || `${level.trim()} ${subject.trim()}`);
      setDraftTopics(builtTopics);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setGenerating(false);
      setStatusNote(undefined);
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
                  keyTerms: [],
                  terms: [],
                },
              ],
            }
      )
    );
  }

  function handleSaveSet(autoLoadAll = false) {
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
      diagnosticGeneratedSubTopicIds: [],
      diagnosticIndex: 0,
      attempts: [],
      examAttempts: [],
      preloadedExamScenarios: [],
      createdAt: now,
      updatedAt: now,
    };

    upsertLearnerSet(newSet);
    router.push(
      autoLoadAll ? `/sets/${newSet.id}?provision=1` : `/sets/${newSet.id}`
    );
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3.5 sm:px-6 sm:py-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-zinc-400 hover:text-zinc-100"
          >
            <ArrowLeft className="h-4 w-4" />
            Dashboard
          </Link>
          <span className="text-sm font-semibold text-zinc-200">
            Create Learner Set
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-10">
        {generating ? (
          <AiActivityVisualizer
            title={`Mapping ${level} ${subject} Curriculum`}
            subtitle={
              statusNote ||
              "Building your course topic-by-topic with automatic retry resilience."
            }
            stages={[
              "Extracting main syllabus topic outline...",
              sourceNotes.trim()
                ? "Anchoring sub-topics to your pasted syllabus material..."
                : "Validating topic boundaries for your qualification...",
              "Expanding each main topic into testable sub-topics & terminology...",
            ]}
            matrixItems={matrixItems}
          />
        ) : !draftTopics ? (
          <form
            onSubmit={handleGenerate}
            className="space-y-5 rounded-3xl border border-zinc-800 bg-zinc-900/80 p-5 shadow-2xl ring-1 ring-white/[0.03] sm:space-y-6 sm:p-8"
          >
            <div>
              <h1 className="text-xl font-bold text-zinc-100 sm:text-2xl">
                Build your revision checklist
              </h1>
              <p className="mt-1 text-sm text-zinc-400">
                Provide your study details below. Gemini builds your course
                topic-by-topic in fast chunks so even full-year syllabuses
                never time out.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Level *
                </label>
                <input
                  type="text"
                  required
                  value={level}
                  onChange={(e) => setLevel(e.target.value)}
                  placeholder="e.g. A-Level, GCSE, AP, Year 2"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 sm:text-sm"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Subject *
                </label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Biology, Computer Science"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 sm:text-sm"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Exam Board (Optional)
                </label>
                <input
                  type="text"
                  value={examBoard}
                  onChange={(e) => setExamBoard(e.target.value)}
                  placeholder="e.g. AQA, Edexcel, OCR, IB"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 sm:text-sm"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Topics to Cover *
              </label>
              <textarea
                required
                rows={3}
                value={topicsInput}
                onChange={(e) => setTopicsInput(e.target.value)}
                placeholder="e.g. Photosynthesis, Cellular Respiration, Genetics and Inheritance, Natural Selection"
                className="w-full rounded-2xl border border-zinc-800 bg-zinc-950 p-3.5 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 sm:text-sm"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Syllabus / Specification / Notes (Recommended)
              </label>
              <textarea
                rows={5}
                value={sourceNotes}
                onChange={(e) => setSourceNotes(e.target.value)}
                placeholder="Paste your official syllabus bullet points or class notes here to anchor sub-topics, terminology, and questions strictly to your course."
                className="w-full rounded-2xl border border-zinc-800 bg-zinc-950 p-3.5 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 sm:text-sm"
              />
            </div>

            {error && (
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">
                {error}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:bg-indigo-500 sm:w-auto"
              >
                <Sparkles className="h-4 w-4" />
                Generate Checklist
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-6">
            <div className="rounded-3xl border border-zinc-800 bg-zinc-900/85 p-6 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex-1">
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    Learner Set Title
                  </label>
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-lg font-bold text-zinc-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setDraftTopics(null)}
                    className="rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                  >
                    Edit Inputs
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveSet(false)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
                  >
                    <Check className="h-4 w-4" />
                    Save Only
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveSet(true)}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 hover:bg-indigo-500"
                  >
                    <Sparkles className="h-4 w-4" />
                    Save & Load All Material
                  </button>
                </div>
              </div>
              <p className="mt-3 text-xs text-zinc-400">
                Review your blueprint: edit titles, prune off-scope items, add
                custom sub-topics, or pre-flag areas you already find difficult.
              </p>
            </div>

            {draftTopics.map((topic) => (
              <div
                key={topic.id}
                className="rounded-3xl border border-zinc-800 bg-zinc-900/75 p-6 shadow-lg"
              >
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-zinc-100">
                      {topic.title}
                    </h2>
                    {topic.description && (
                      <p className="text-xs text-zinc-400">
                        {topic.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => addSubTopic(topic.id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-800/80 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Sub-topic
                  </button>
                </div>

                <div className="space-y-3">
                  {topic.subTopics.map((sub) => (
                    <div
                      key={sub.id}
                      className="flex flex-col gap-3 rounded-2xl border border-zinc-800/90 bg-zinc-950/60 p-4 sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="flex-1 space-y-1.5">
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
                          className="w-full rounded-lg border border-transparent bg-transparent px-1.5 py-0.5 text-sm font-semibold text-zinc-100 focus:border-zinc-700 focus:bg-zinc-900 focus:outline-none"
                        />
                        <p className="px-1.5 text-xs leading-relaxed text-zinc-400">
                          {sub.description}
                        </p>
                        {sub.keyTerms.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 px-1.5 pt-1">
                            <BookA className="h-3.5 w-3.5 text-violet-400" />
                            {sub.keyTerms.map((term, idx) => (
                              <span
                                key={idx}
                                className="rounded-md border border-violet-500/20 bg-violet-500/10 px-2 py-0.5 text-[11px] text-violet-300"
                              >
                                {term}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleFlagWeak(topic.id, sub.id)}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                            sub.userFlaggedWeak
                              ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                              : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          <Flag className="h-3.5 w-3.5" />
                          {sub.userFlaggedWeak ? "Struggling" : "Flag Weak"}
                        </button>

                        <button
                          type="button"
                          onClick={() => removeSubTopic(topic.id, sub.id)}
                          className="rounded-xl p-1.5 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400"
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
