import { NextRequest, NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/gemini";
import { streamJsonResponse } from "@/lib/stream-response";
import { ExamScenarioQuestion } from "@/types/revision";

export const maxDuration = 60;

interface GradedExamResponse {
  scenarioCommentary: string;
  partGrades: Array<{
    partId: string;
    awardedMarks: number;
    feedback: string;
    strengths: string[];
    gaps: string[];
    modelAnswer: string;
  }>;
}

const GRADE_EXAM_SCHEMA = {
  type: "object",
  properties: {
    scenarioCommentary: {
      type: "string",
      description:
        "2-sentence examiner overview of scenario linkage and terminology.",
    },
    partGrades: {
      type: "array",
      items: {
        type: "object",
        properties: {
          partId: { type: "string" },
          awardedMarks: { type: "integer" },
          feedback: { type: "string" },
          strengths: {
            type: "array",
            items: { type: "string" },
          },
          gaps: {
            type: "array",
            items: { type: "string" },
          },
          modelAnswer: {
            type: "string",
            description: "Concise full-marks model answer.",
          },
        },
        required: [
          "partId",
          "awardedMarks",
          "feedback",
          "strengths",
          "gaps",
          "modelAnswer",
        ],
      },
    },
  },
  required: ["scenarioCommentary", "partGrades"],
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      level,
      subject,
      examBoard,
      scenarioQuestion,
      answers,
      preferFastModel = false,
    } = body as {
      level?: string;
      subject?: string;
      examBoard?: string;
      scenarioQuestion?: ExamScenarioQuestion;
      answers?: Record<string, string>;
      preferFastModel?: boolean;
    };

    if (!scenarioQuestion || !answers) {
      return NextResponse.json(
        { error: "scenarioQuestion and answers are required." },
        { status: 400 }
      );
    }

    const partsBlock = scenarioQuestion.parts
      .map((part) => {
        const studentAns = (answers[part.id] || "").trim();
        return `---
Part ${part.label} (partId: "${part.id}", Max Marks: ${part.maxMarks}, Sub-topic: ${part.subTopicTitle})
Prompt: ${part.prompt}
Mark Scheme:
${part.expectedKeyPoints.map((kp, i) => `  ${i + 1}. ${kp}`).join("\n")}
Student Response:
"""
${studentAns || "[No answer written]"}
"""`;
      })
      .join("\n\n");

    const prompt = `Mark this ${examBoard || ""} ${level || ""} ${subject || ""} multi-part scenario exam question.

Scenario:
"""
${scenarioQuestion.scenario}
${scenarioQuestion.dataOrContext ? `\nData:\n${scenarioQuestion.dataOrContext}` : ""}
"""

${partsBlock}

Rules:
1. Mark strictly against each part's mark scheme, scenario linkage, and terminology.
2. Award 0 marks for blank answers, providing a concise \`modelAnswer\` for every part.`;

    const modelToUse = preferFastModel
      ? "gemini-3.5-flash-lite"
      : "gemini-helium";

    return streamJsonResponse(async () => {
      const result = await generateStructuredJson<GradedExamResponse>(
        prompt,
        GRADE_EXAM_SCHEMA,
        "minimal",
        modelToUse
      );

      const gradeMap = new Map(
        (result.partGrades || []).map((g) => [g.partId, g])
      );

      const normalizedGrades = scenarioQuestion.parts.map((part) => {
        const g = gradeMap.get(part.id);
        const userAnswer = (answers[part.id] || "").trim();
        const awarded = !userAnswer
          ? 0
          : Math.max(
              0,
              Math.min(part.maxMarks, Math.round(g?.awardedMarks ?? 0))
            );
        return {
          partId: part.id,
          label: part.label,
          subTopicId: part.subTopicId,
          subTopicTitle: part.subTopicTitle,
          maxMarks: part.maxMarks,
          awardedMarks: awarded,
          percentage: Math.round((awarded / part.maxMarks) * 100),
          userAnswer,
          feedback:
            g?.feedback || (userAnswer ? "Marked." : "No answer submitted."),
          strengths: userAnswer ? g?.strengths || [] : [],
          gaps: userAnswer ? g?.gaps || [] : part.expectedKeyPoints,
          modelAnswer:
            part.modelAnswer ||
            g?.modelAnswer ||
            part.expectedKeyPoints.join(" "),
        };
      });

      return {
        scenarioCommentary: result.scenarioCommentary,
        partGrades: normalizedGrades,
      };
    });
  } catch (error) {
    console.error("grade-exam error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to grade exam question.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
