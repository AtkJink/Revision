import { NextRequest, NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/gemini";
import { streamJsonResponse } from "@/lib/stream-response";

export const maxDuration = 60;

interface GradeResponse {
  awardedMarks: number;
  feedback: string;
  strengths: string[];
  gaps: string[];
  modelAnswer?: string;
}

function buildGradeSchema(needsModelAnswer: boolean) {
  const properties: Record<string, unknown> = {
    awardedMarks: {
      type: "integer",
      description: "Marks awarded from 0 up to maxMarks.",
    },
    feedback: {
      type: "string",
      description:
        "Concise, constructive examiner feedback (1-2 sentences) noting terminology precision.",
    },
    strengths: {
      type: "array",
      items: { type: "string" },
      description: "Specific points the student got right.",
    },
    gaps: {
      type: "array",
      items: { type: "string" },
      description: "Specific mark-scheme points missed or needing improvement.",
    },
  };

  const required = ["awardedMarks", "feedback", "strengths", "gaps"];
  if (needsModelAnswer) {
    properties.modelAnswer = {
      type: "string",
      description: "Concise full-marks model answer.",
    };
    required.push("modelAnswer");
  }

  return {
    type: "object",
    properties,
    required,
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      level,
      subject,
      examBoard,
      question,
      userAnswer,
      preferFastModel = false,
    } = body as {
      level?: string;
      subject?: string;
      examBoard?: string;
      question?: {
        prompt: string;
        maxMarks: number;
        expectedKeyPoints: string[];
        modelAnswer?: string;
      };
      userAnswer?: string;
      preferFastModel?: boolean;
    };

    if (!question?.prompt || typeof userAnswer !== "string") {
      return NextResponse.json(
        { error: "Question and userAnswer are required." },
        { status: 400 }
      );
    }

    const trimmedAnswer = userAnswer.trim();
    if (!trimmedAnswer) {
      return NextResponse.json({
        awardedMarks: 0,
        percentage: 0,
        feedback: "No answer was submitted.",
        strengths: [],
        gaps: question.expectedKeyPoints,
        modelAnswer:
          question.modelAnswer || question.expectedKeyPoints.join(" "),
      });
    }

    const hasPreloadedModel = Boolean(question.modelAnswer?.trim());

    const prompt = `Mark this ${level || ""} ${subject || ""} (${examBoard || "General"}) written response.

Question (${question.maxMarks} marks):
${question.prompt}

Mark Scheme:
${question.expectedKeyPoints.map((pt, i) => `${i + 1}. ${pt}`).join("\n")}
${hasPreloadedModel ? `\nModel Answer:\n${question.modelAnswer}` : ""}

Student Answer:
"""
${trimmedAnswer}
"""

Rules:
1. Award 0 to ${question.maxMarks} marks strictly against the mark scheme and technical terminology precision.
2. Keep feedback, strengths, and gaps concise and actionable.`;

    const modelToUse = preferFastModel
      ? "gemini-3.5-flash-lite"
      : "gemini-helium";

    return streamJsonResponse(async () => {
      const result = await generateStructuredJson<GradeResponse>(
        prompt,
        buildGradeSchema(!hasPreloadedModel),
        "minimal",
        modelToUse
      );

      const clampedMarks = Math.max(
        0,
        Math.min(question.maxMarks, Math.round(result.awardedMarks))
      );
      const percentage = Math.round((clampedMarks / question.maxMarks) * 100);

      return {
        awardedMarks: clampedMarks,
        percentage,
        feedback: result.feedback,
        strengths: result.strengths || [],
        gaps: result.gaps || [],
        modelAnswer:
          question.modelAnswer ||
          result.modelAnswer ||
          question.expectedKeyPoints.join(" "),
      };
    });
  } catch (error) {
    console.error("grade-answer error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to grade answer.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
