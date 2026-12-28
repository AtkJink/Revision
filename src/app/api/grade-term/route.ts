import { NextRequest, NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/gemini";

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
      description: "0 (incorrect), 1 (partially accurate), or 2 (exam-accurate).",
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
    const { level, subject, examBoard, subTopicTitle, drillType, termItem, userAnswer } =
      body as {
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

    const prompt = `You are a ${level || ""} ${subject || ""} (${examBoard || "General"}) examiner grading a closed-book terminology drill for "${subTopicTitle || ""}".

Target Term: ${termItem.term}
Official Definition: ${termItem.definition}
${termItem.examTip ? `Examiner Note: ${termItem.examTip}` : ""}

Drill Mode: ${
      isIdentify
        ? "Reverse Recall — Student was shown the definition/mechanism without the term name and asked to write the exact technical term (plus any brief clarifying context)."
        : "Written Definition — Student was given the technical term and asked to write an accurate exam-standard definition in their own words."
    }

Student's Response:
"""
${trimmed}
"""

Grading (out of 2 marks):
- 2 marks: ${
      isIdentify
        ? "Accurately names the exact technical term (minor spelling slips allowed only if unambiguous and not confusing with another scientific/technical term)."
        : "Captures the core meaning accurately with appropriate technical precision for this level."
    }
- 1 mark: ${
      isIdentify
        ? "Closely related/synonymous concept or partially named multi-word term."
        : "Shows partial understanding of the concept but omits a critical condition/detail or uses overly vague phrasing."
    }
- 0 marks: Incorrect or too vague to earn credit.`;

    const result = await generateStructuredJson<TermGradeResponse>(
      prompt,
      TERM_GRADE_SCHEMA
    );

    const marks = Math.max(0, Math.min(2, Math.round(result.awardedMarks)));

    return NextResponse.json({
      awardedMarks: marks,
      maxMarks: 2,
      percentage: Math.round((marks / 2) * 100),
      feedback: result.feedback,
      missingNuance: result.missingNuance,
    });
  } catch (error) {
    console.error("grade-term error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to grade terminology.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
