import { NextRequest, NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/gemini";

interface SubTopicInput {
  id: string;
  title: string;
  topicTitle: string;
  description: string;
  mastery?: string;
}

interface GeneratedQuestionsResponse {
  questions: Array<{
    subTopicId: string;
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
          prompt: {
            type: "string",
            description:
              "A clear written-answer exam question. NEVER multiple choice.",
          },
          maxMarks: {
            type: "integer",
            description: "Total marks available for this question (between 2 and 8).",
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
            description: "A full-marks model written answer.",
          },
        },
        required: [
          "subTopicId",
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
    const { level, subject, examBoard, sourceNotes, mode, subTopics } = body as {
      level?: string;
      subject?: string;
      examBoard?: string;
      sourceNotes?: string;
      mode?: "diagnostic" | "revision";
      subTopics?: SubTopicInput[];
    };

    if (!subTopics || subTopics.length === 0) {
      return NextResponse.json(
        { error: "At least one sub-topic is required." },
        { status: 400 }
      );
    }

    const isDiagnostic = mode === "diagnostic";
    const subTopicList = subTopics
      .map(
        (s) =>
          `- id: "${s.id}" | Topic: "${s.topicTitle}" | Sub-topic: "${s.title}" | Scope: "${s.description}"${s.mastery ? ` | Current mastery: ${s.mastery}` : ""}`
      )
      .join("\n");

    const prompt = `You are an expert examiner writing closed-book written-answer exam questions.

Context:
- Level: ${level || "Not specified"}
- Subject: ${subject || "Not specified"}
- Exam Board: ${examBoard || "General"}
- Mode: ${
      isDiagnostic
        ? "Initialisation Quiz (diagnostic: 1 broad, probing written question per sub-topic worth 3 to 4 marks to accurately test understanding)"
        : "Targeted Revision (focus on weak areas: generate 1 deeper, higher-mark written question per sub-topic worth 4 to 6 marks, pushing explanation, application, or analysis)"
    }
${
  sourceNotes?.trim()
    ? `\nReference Material (stay aligned with this):\n"""\n${sourceNotes.trim().slice(0, 8000)}\n"""`
    : ""
}

Sub-topics to generate questions for (generate exactly 1 question per sub-topic, using its exact subTopicId):
${subTopicList}

CRITICAL RULES:
1. NEVER write multiple-choice questions, true/false questions, or give options (A/B/C/D).
2. Every question must require the student to write their own explanation, derivation, comparison, or worked answer in their own words.
3. Do NOT include hints in the question prompt.
4. Make sure \`expectedKeyPoints\` has clear, specific mark-scheme points matching \`maxMarks\`.`;

    const result = await generateStructuredJson<GeneratedQuestionsResponse>(
      prompt,
      QUESTIONS_SCHEMA
    );

    const subTopicMap = new Map(subTopics.map((s) => [s.id, s]));
    const enriched = result.questions.map((q, index) => {
      const matched = subTopicMap.get(q.subTopicId) ?? subTopics[index] ?? subTopics[0];
      return {
        id: crypto.randomUUID(),
        subTopicId: matched.id,
        subTopicTitle: matched.title,
        topicTitle: matched.topicTitle,
        prompt: q.prompt,
        maxMarks: Math.max(1, Math.min(10, q.maxMarks || 3)),
        difficulty: q.difficulty || (isDiagnostic ? "intermediate" : "extended"),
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
