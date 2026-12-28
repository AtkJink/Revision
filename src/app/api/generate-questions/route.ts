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
    modelAnswer?: string;
  }>;
}

function buildQuestionsSchema(includeModelAnswer: boolean) {
  const itemProperties: Record<string, unknown> = {
    subTopicId: { type: "string" },
    aspect: {
      type: "string",
      description:
        "Short 2-3 word angle tested (e.g. 'Core Mechanism', 'Applied Context', 'Synthesis').",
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
  };

  const required = [
    "subTopicId",
    "aspect",
    "prompt",
    "maxMarks",
    "difficulty",
    "expectedKeyPoints",
  ];

  if (includeModelAnswer) {
    itemProperties.modelAnswer = {
      type: "string",
      description: "Concise full-marks model answer (2-4 sentences).",
    };
    required.push("modelAnswer");
  }

  return {
    type: "object",
    properties: {
      questions: {
        type: "array",
        items: {
          type: "object",
          properties: itemProperties,
          required,
        },
      },
    },
    required: ["questions"],
  };
}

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
      batchPhase,
      existingPrompts,
      includeModelAnswer = true,
      preferFastModel = false,
    } = body as {
      level?: string;
      subject?: string;
      examBoard?: string;
      mode?: "diagnostic" | "revision";
      subTopics?: SubTopicInput[];
      questionsPerSubTopic?: number;
      batchPhase?: "core" | "extended";
      existingPrompts?: string[];
      includeModelAnswer?: boolean;
      preferFastModel?: boolean;
    };

    if (!subTopics || subTopics.length === 0) {
      return NextResponse.json(
        { error: "At least one sub-topic is required." },
        { status: 400 }
      );
    }

    const isDiagnostic = mode === "diagnostic";
    // Micro-cap at max 3 questions per request so every request finishes in ~2-4s
    const countPerSub = Math.max(
      1,
      Math.min(3, questionsPerSubTopic ?? (isDiagnostic ? 3 : 1))
    );

    const subTopicList = subTopics
      .map(
        (s) =>
          `- id: "${s.id}" | Topic: "${s.topicTitle}" | Sub-topic: "${s.title}" | Scope: "${s.description}"${
            s.keyTerms?.length ? ` | Terms: [${s.keyTerms.join(", ")}]` : ""
          }`
      )
      .join("\n");

    const phaseGuide =
      batchPhase === "core"
        ? "Focus these questions on foundational concepts, core mechanisms/processes, and accurate use of terminology (marks varied across 2, 3, and 4 marks)."
        : batchPhase === "extended"
        ? "Focus these questions on applied scenarios, cause-effect comparison, and deeper multi-point synthesis (marks varied across 4, 5, and 6 marks)."
        : "Vary the aspects tested and total marks (2 to 6 marks).";

    const prompt = `Write closed-book written-answer exam questions for ${examBoard || ""} ${level || ""} ${subject || ""}.

Task: Write EXACTLY ${countPerSub} distinct written question(s) per sub-topic below. ${
      isDiagnostic ? phaseGuide : "Target 4 to 6 marks requiring active application of terminology."
    }
${
  existingPrompts?.length
    ? `\nDo NOT repeat or overlap with these already-created questions:\n${existingPrompts
        .map((p) => `- ${p}`)
        .join("\n")}`
    : ""
}

Sub-topic(s):
${subTopicList}

Rules:
1. NEVER use multiple choice or true/false.
2. Require written explanations applying concepts and terminology.
3. Keep \`expectedKeyPoints\` concise (1 short bullet per mark).`;

    const modelToUse = preferFastModel
      ? "gemini-3.5-flash-lite"
      : "gemini-helium";

    return streamJsonResponse(async () => {
      const result = await generateStructuredJson<GeneratedQuestionsResponse>(
        prompt,
        buildQuestionsSchema(includeModelAnswer),
        "minimal",
        modelToUse
      );

      const subTopicMap = new Map(subTopics.map((s) => [s.id, s]));
      const enriched = (result.questions || []).map((q) => {
        const matched = subTopicMap.get(q.subTopicId) ?? subTopics[0];
        return {
          id: crypto.randomUUID(),
          subTopicId: matched.id,
          subTopicTitle: matched.title,
          topicTitle: matched.topicTitle,
          aspect: q.aspect || (batchPhase === "extended" ? "Applied Synthesis" : "Core Mechanism"),
          prompt: q.prompt,
          maxMarks: Math.max(1, Math.min(10, q.maxMarks || 3)),
          difficulty:
            q.difficulty ||
            (batchPhase === "extended" ? "extended" : "intermediate"),
          expectedKeyPoints: q.expectedKeyPoints || [],
          modelAnswer: q.modelAnswer,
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
