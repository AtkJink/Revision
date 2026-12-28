import { NextRequest, NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/gemini";

export const maxDuration = 60;

interface SubTopicInput {
  id: string;
  title: string;
  topicTitle: string;
  description: string;
  keyTerms?: string[];
  mastery?: string;
}

interface GeneratedQuestionsResponse {
  questions: Array<{
    subTopicId: string;
    aspect: string;
    prompt: string;
    maxMarks: number;
    difficulty: "foundation" | "intermediate" | "extended";
    expectedKeyPoints: string[];
    modelAnswer: string;
  }>;
}

const QUESTIONS_SCHEMA = {
  type: "object",
  properties: {
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          subTopicId: { type: "string" },
          aspect: {
            type: "string",
            description:
              "Short 2-4 word label for the angle tested (e.g. 'Core Mechanism', 'Applied Analysis', 'Process Comparison').",
          },
          prompt: {
            type: "string",
            description:
              "A clear written-answer exam question. NEVER multiple choice.",
          },
          maxMarks: {
            type: "integer",
            description:
              "Total marks available for this question (varied between 2 and 6).",
          },
          difficulty: {
            type: "string",
            enum: ["foundation", "intermediate", "extended"],
          },
          expectedKeyPoints: {
            type: "array",
            items: { type: "string" },
            description:
              "Exact mark-scheme points required to earn full marks (length should match maxMarks).",
          },
          modelAnswer: {
            type: "string",
            description: "A concise, full-marks model written answer.",
          },
        },
        required: [
          "subTopicId",
          "aspect",
          "prompt",
          "maxMarks",
          "difficulty",
          "expectedKeyPoints",
          "modelAnswer",
        ],
      },
    },
  },
  required: ["questions"],
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      level,
      subject,
      examBoard,
      sourceNotes,
      mode,
      subTopics,
      questionsPerSubTopic,
    } = body as {
      level?: string;
      subject?: string;
      examBoard?: string;
      sourceNotes?: string;
      mode?: "diagnostic" | "revision";
      subTopics?: SubTopicInput[];
      questionsPerSubTopic?: number;
    };

    if (!subTopics || subTopics.length === 0) {
      return NextResponse.json(
        { error: "At least one sub-topic is required." },
        { status: 400 }
      );
    }

    const isDiagnostic = mode === "diagnostic";
    const countPerSub = isDiagnostic
      ? Math.max(3, Math.min(6, questionsPerSubTopic ?? 5))
      : Math.max(1, Math.min(3, questionsPerSubTopic ?? 1));

    const subTopicList = subTopics
      .map(
        (s) =>
          `- id: "${s.id}" | Topic: "${s.topicTitle}" | Sub-topic: "${s.title}" | Scope: "${s.description}"${
            s.keyTerms?.length
              ? ` | Key terminology to apply: [${s.keyTerms.join(", ")}]`
              : ""
          }${s.mastery ? ` | Current mastery: ${s.mastery}` : ""}`
      )
      .join("\n");

    const prompt = `You are a senior examiner writing closed-book written-answer exam questions.

Context:
- Level: ${level || "Not specified"}
- Subject: ${subject || "Not specified"}
- Exam Board: ${examBoard || "General"}
- Mode: ${
      isDiagnostic
        ? `Initialisation Quiz Chunk — generate EXACTLY ${countPerSub} distinct written questions per sub-topic below. Together, the ${countPerSub} questions MUST cover all major angles/aspects of that sub-topic (foundational understanding, mechanisms/processes, application of key terminology in context, comparison/cause-effect, and deeper synthesis) with VARYING total marks across the ${countPerSub} questions (for example: 2, 3, 4, 5, and 6 marks).`
        : `Targeted Adaptive Revision — generate ${countPerSub} rigorous written question(s) per sub-topic worth 4 to 6 marks requiring active application of specific terminology, explanation, or analysis.`
    }
${
  sourceNotes?.trim()
    ? `\nReference Material (stay strictly aligned with this):\n"""\n${sourceNotes.trim().slice(0, 6000)}\n"""`
    : ""
}

Target Sub-topic(s):
${subTopicList}

CRITICAL RULES:
1. NEVER write multiple-choice questions, true/false questions, or give options (A/B/C/D).
2. Questions should require applying concepts and subject terminology in full written explanations/workings (not mere 1-word definitions, since terminology definitions are practiced separately).
3. Do NOT include hints in the question prompt.
4. Ensure \`expectedKeyPoints\` contains exactly \`maxMarks\` concise, distinct mark-scheme points.`;

    const result = await generateStructuredJson<GeneratedQuestionsResponse>(
      prompt,
      QUESTIONS_SCHEMA
    );

    const subTopicMap = new Map(subTopics.map((s) => [s.id, s]));
    const enriched = result.questions.map((q) => {
      const matched = subTopicMap.get(q.subTopicId) ?? subTopics[0];
      return {
        id: crypto.randomUUID(),
        subTopicId: matched.id,
        subTopicTitle: matched.title,
        topicTitle: matched.topicTitle,
        aspect: q.aspect || "Core Concept",
        prompt: q.prompt,
        maxMarks: Math.max(1, Math.min(10, q.maxMarks || 3)),
        difficulty:
          q.difficulty || (isDiagnostic ? "intermediate" : "extended"),
        expectedKeyPoints: q.expectedKeyPoints || [],
        modelAnswer: q.modelAnswer || "",
      };
    });

    return NextResponse.json({ questions: enriched });
  } catch (error) {
    console.error("generate-questions error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to generate questions.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
