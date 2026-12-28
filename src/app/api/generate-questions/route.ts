import { NextRequest, NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/gemini";
import { streamJsonResponse } from "@/lib/stream-response";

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
              "Short 2-3 word angle tested (e.g. 'Core Mechanism', 'Applied Context', 'Comparison').",
          },
          prompt: {
            type: "string",
            description:
              "Clear written-answer exam question. NEVER multiple choice.",
          },
          maxMarks: {
            type: "integer",
            description: "Total marks available (varied between 2 and 6).",
          },
          difficulty: {
            type: "string",
            enum: ["foundation", "intermediate", "extended"],
          },
          expectedKeyPoints: {
            type: "array",
            items: { type: "string" },
            description:
              "Concise mark-scheme bullet points required for full marks (length matches maxMarks).",
          },
        },
        required: [
          "subTopicId",
          "aspect",
          "prompt",
          "maxMarks",
          "difficulty",
          "expectedKeyPoints",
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
      mode,
      subTopics,
      questionsPerSubTopic,
    } = body as {
      level?: string;
      subject?: string;
      examBoard?: string;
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
            s.keyTerms?.length ? ` | Terms: [${s.keyTerms.join(", ")}]` : ""
          }`
      )
      .join("\n");

    const prompt = `Write closed-book written-answer exam questions for ${examBoard || ""} ${level || ""} ${subject || ""}.

Mode: ${
      isDiagnostic
        ? `Initialisation Diagnostic — write EXACTLY ${countPerSub} distinct written questions per sub-topic below covering different aspects (mechanism, explanation, terminology in context, comparison, synthesis) with VARYING marks (e.g. 2, 3, 4, 5, 6 marks).`
        : `Targeted Revision — write ${countPerSub} deeper written question(s) per sub-topic worth 4 to 6 marks requiring active application of terminology and reasoning.`
    }

Sub-topic(s):
${subTopicList}

Rules:
1. NEVER use multiple choice or true/false.
2. Require full written explanations applying concepts and terminology (not bare 1-word definitions).
3. Keep each \`expectedKeyPoints\` item concise (1 short sentence per mark).`;

    return streamJsonResponse(async () => {
      const result = await generateStructuredJson<GeneratedQuestionsResponse>(
        prompt,
        QUESTIONS_SCHEMA,
        "low",
        "gemini-helium"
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
        };
      });

      return { questions: enriched };
    });
  } catch (error) {
    console.error("generate-questions error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to generate questions.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
