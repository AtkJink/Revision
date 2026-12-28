import { NextRequest, NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/gemini";
import { streamJsonResponse } from "@/lib/stream-response";

export const maxDuration = 60;

interface TermGradeResponse {
  awardedMarks: number;
  feedback: string;
  missingNuance: string;
}

const TERM_GRADE_SCHEMA = {
  type: "object",
  properties: {
    awardedMarks: {
      type: "integer",
      description:
        "0 (incorrect), 1 (partially accurate), or 2 (exam-accurate).",
    },
    feedback: {
      type: "string",
      description: "Concise examiner feedback on their written response.",
    },
    missingNuance: {
      type: "string",
      description:
        "Empty string if full marks, otherwise the specific wording/concept missed.",
    },
  },
  required: ["awardedMarks", "feedback", "missingNuance"],
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      level,
      subject,
      examBoard,
      subTopicTitle,
      drillType,
      termItem,
      userAnswer,
    } = body as {
      level?: string;
      subject?: string;
      examBoard?: string;
      subTopicTitle?: string;
      drillType?: "define" | "identify";
      termItem?: {
        term: string;
        definition: string;
        examTip?: string;
      };
      userAnswer?: string;
    };

    if (!termItem?.term || typeof userAnswer !== "string") {
      return NextResponse.json(
        { error: "termItem and userAnswer are required." },
        { status: 400 }
      );
    }

    const trimmed = userAnswer.trim();
    if (!trimmed) {
      return NextResponse.json({
        awardedMarks: 0,
        maxMarks: 2,
        percentage: 0,
        feedback: "No response entered.",
        missingNuance: termItem.definition,
      });
    }

    const isIdentify = drillType === "identify";

    const prompt = `Grade this ${level || ""} ${subject || ""} (${examBoard || "General"}) terminology response for "${subTopicTitle || ""}".

Term: ${termItem.term}
Definition: ${termItem.definition}
Mode: ${
      isIdentify
        ? "Student saw the definition and had to write the exact technical term."
        : "Student saw the term and had to write an exam-accurate definition."
    }

Student Response: "${trimmed}"

Award 2 (accurate), 1 (partial), or 0 (incorrect).`;

    return streamJsonResponse(async () => {
      const result = await generateStructuredJson<TermGradeResponse>(
        prompt,
        TERM_GRADE_SCHEMA,
        "minimal",
        "gemini-3.5-flash-lite"
      );

      const marks = Math.max(0, Math.min(2, Math.round(result.awardedMarks)));

      return {
        awardedMarks: marks,
        maxMarks: 2,
        percentage: Math.round((marks / 2) * 100),
        feedback: result.feedback,
        missingNuance: result.missingNuance,
      };
    });
  } catch (error) {
    console.error("grade-term error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to grade terminology.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
