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
}

interface GeneratedExamScenario {
  title: string;
  topicFocus: string;
  scenario: string;
  dataOrContext: string;
  parts: Array<{
    label: string;
    subTopicId: string;
    prompt: string;
    maxMarks: number;
    expectedKeyPoints: string[];
  }>;
}

const EXAM_SCENARIO_SCHEMA = {
  type: "object",
  properties: {
    title: {
      type: "string",
      description: "Concise title of this overarching exam question.",
    },
    topicFocus: {
      type: "string",
      description: "Topics synthesized in this exam question.",
    },
    scenario: {
      type: "string",
      description:
        "Realistic exam-paper stimulus/overarching scenario (2 paragraphs): e.g. experimental investigation, case study, clinical/engineering context, or analytical source.",
    },
    dataOrContext: {
      type: "string",
      description:
        "Optional supporting table, experimental observations, or figures in plain text for parts (a)-(c) to reference. Empty string if not applicable.",
    },
    parts: {
      type: "array",
      description: "3 to 4 linked exam sub-questions: (a), (b), (c), etc.",
      items: {
        type: "object",
        properties: {
          label: {
            type: "string",
            description: "Sub-question label such as '(a)', '(b)', '(c)'.",
          },
          subTopicId: {
            type: "string",
            description: "Exact id of the primary sub-topic tested in this part.",
          },
          prompt: {
            type: "string",
            description:
              "Exam command-word prompt referencing the overarching scenario/data (NEVER multiple choice).",
          },
          maxMarks: {
            type: "integer",
            description: "Marks for this part (between 2 and 8).",
          },
          expectedKeyPoints: {
            type: "array",
            items: { type: "string" },
            description: "Concise mark-scheme bullet points matching maxMarks.",
          },
        },
        required: [
          "label",
          "subTopicId",
          "prompt",
          "maxMarks",
          "expectedKeyPoints",
        ],
      },
    },
  },
  required: ["title", "topicFocus", "scenario", "dataOrContext", "parts"],
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      level,
      subject,
      examBoard,
      questionNumber,
      subTopics,
      previousTitles,
    } = body as {
      level?: string;
      subject?: string;
      examBoard?: string;
      questionNumber?: number;
      subTopics?: SubTopicInput[];
      previousTitles?: string[];
    };

    if (!subTopics || subTopics.length === 0) {
      return NextResponse.json(
        { error: "At least one sub-topic is required to build an exam question." },
        { status: 400 }
      );
    }

    const subTopicList = subTopics
      .map(
        (s) =>
          `- id: "${s.id}" | Topic: "${s.topicTitle}" | Sub-topic: "${s.title}" | Scope: "${s.description}"${
            s.keyTerms?.length ? ` | Terms: [${s.keyTerms.join(", ")}]` : ""
          }`
      )
      .join("\n");

    const prompt = `You are a lead exam paper writer for ${examBoard || "official"} ${level || ""} ${subject || ""}.

Write ONE authentic, multi-part exam-style question (Question ${questionNumber || 1}) featuring an overarching scenario/stimulus and 3 to 4 linked written sub-questions: (a), (b), (c)${subTopics.length > 2 ? ", (d)" : ""}.

Sub-topics to weave into this scenario:
${subTopicList}
${
  previousTitles?.length
    ? `\nDo NOT repeat scenarios similar to: ${previousTitles.join("; ")}`
    : ""
}

Guidelines:
1. Mimic real ${examBoard || ""} ${level || ""} ${subject || ""} exam papers with an applied scenario + optional compact plain-text \`dataOrContext\`.
2. Escalate parts naturally: (a) 2–3m direct application, (b) 3–5m data/mechanism analysis, (c) 5–8m extended synthesis/evaluation.
3. NEVER use multiple choice. Assign each part its primary \`subTopicId\` from above.`;

    return streamJsonResponse(async () => {
      const result = await generateStructuredJson<GeneratedExamScenario>(
        prompt,
        EXAM_SCENARIO_SCHEMA,
        "low",
        "gemini-helium"
      );

      const subMap = new Map(subTopics.map((s) => [s.id, s]));
      const parts = (result.parts || []).map((p, idx) => {
        const matched = subMap.get(p.subTopicId) ?? subTopics[idx % subTopics.length];
        const marks = Math.max(1, Math.min(10, p.maxMarks || 4));
        return {
          id: crypto.randomUUID(),
          label: p.label || `(${String.fromCharCode(97 + idx)})`,
          subTopicId: matched.id,
          subTopicTitle: matched.title,
          prompt: p.prompt,
          maxMarks: marks,
          expectedKeyPoints: p.expectedKeyPoints || [],
        };
      });

      const totalMarks = parts.reduce((sum, p) => sum + p.maxMarks, 0);

      return {
        scenarioQuestion: {
          id: crypto.randomUUID(),
          questionNumber: questionNumber || 1,
          title: result.title,
          topicFocus: result.topicFocus,
          scenario: result.scenario,
          dataOrContext: result.dataOrContext || undefined,
          totalMarks,
          parts,
        },
      };
    });
  } catch (error) {
    console.error("generate-exam error:", error);
    const message =
      error instanceof Error
        ? error.message
        : "Failed to generate exam scenario.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
