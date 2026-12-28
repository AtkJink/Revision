import { NextRequest, NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/gemini";

export const maxDuration = 60;

interface GradeResponse {
  awardedMarks: number;
  feedback: string;
  strengths: string[];
  gaps: string[];
  modelAnswer: string;
}

const GRADE_SCHEMA = {
  type: "object",
  properties: {
    awardedMarks: {
      type: "integer",
      description: "Marks awarded from 0 up to maxMarks.",
    },
    feedback: {
      type: "string",
      description:
        "Clear, constructive examiner feedback explaining why marks were awarded or lost, noting terminology precision.",
    },
    strengths: {
      type: "array",
      items: { type: "string" },
      description: "Specific points and terminology the student got right.",
    },
    gaps: {
      type: "array",
      items: { type: "string" },
      description:
        "Specific mark-scheme points missed, imprecise terminology, or improvements needed.",
    },
    modelAnswer: {
      type: "string",
      description:
        "A concise, full-marks model answer demonstrating ideal exam phrasing.",
    },
  },
  required: ["awardedMarks", "feedback", "strengths", "gaps", "modelAnswer"],
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { level, subject, examBoard, question, userAnswer } = body as {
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

    const prompt = `You are a strict, fair ${level || ""} ${subject || ""} (${examBoard || "General"}) examiner marking a closed-book written response.

Question (${question.maxMarks} marks):
${question.prompt}

Mark Scheme Key Points:
${question.expectedKeyPoints.map((pt, i) => `${i + 1}. ${pt}`).join("\n")}
${question.modelAnswer ? `\nReference Model Answer:\n${question.modelAnswer}` : ""}

Student's Written Answer:
"""
${trimmedAnswer}
"""

Marking Rules:
1. Award marks strictly between 0 and ${question.maxMarks} based on how many mark-scheme concepts the student accurately demonstrated.
2. Require accurate subject-specific terminology for ${level || "this"} level.
3. Provide \`strengths\`, \`gaps\`, and a concise full-marks \`modelAnswer\`.`;

    const result = await generateStructuredJson<GradeResponse>(
      prompt,
      GRADE_SCHEMA,
      "low"
    );

    const clampedMarks = Math.max(
      0,
      Math.min(question.maxMarks, Math.round(result.awardedMarks))
    );
    const percentage = Math.round((clampedMarks / question.maxMarks) * 100);

    return NextResponse.json({
      awardedMarks: clampedMarks,
      percentage,
      feedback: result.feedback,
      strengths: result.strengths || [],
      gaps: result.gaps || [],
      modelAnswer: question.modelAnswer || result.modelAnswer,
    });
  } catch (error) {
    console.error("grade-answer error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to grade answer.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
