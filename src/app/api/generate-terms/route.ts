import { NextRequest, NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/gemini";

export const maxDuration = 60;

interface GeneratedTermsResponse {
  terms: Array<{
    term: string;
    definition: string;
    examTip: string;
  }>;
}

const TERMS_SCHEMA = {
  type: "object",
  properties: {
    terms: {
      type: "array",
      items: {
        type: "object",
        properties: {
          term: {
            type: "string",
            description: "Exact technical term or phrase.",
          },
          definition: {
            type: "string",
            description:
              "Precise, full-marks exam-standard definition (1-2 sentences).",
          },
          examTip: {
            type: "string",
            description:
              "1 short sentence explaining how examiners expect this term to be used or a common misconception to avoid.",
          },
        },
        required: ["term", "definition", "examTip"],
      },
    },
  },
  required: ["terms"],
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { level, subject, examBoard, sourceNotes, subTopic } = body as {
      level?: string;
      subject?: string;
      examBoard?: string;
      sourceNotes?: string;
      subTopic?: {
        id: string;
        title: string;
        topicTitle: string;
        description: string;
        keyTerms?: string[];
      };
    };

    if (!subTopic?.title) {
      return NextResponse.json(
        { error: "Sub-topic details are required." },
        { status: 400 }
      );
    }

    const prompt = `You are a ${level || ""} ${subject || ""} (${examBoard || "General"}) subject specialist compiling essential exam terminology.

Target Sub-topic:
- Topic: ${subTopic.topicTitle}
- Sub-topic: ${subTopic.title}
- Scope: ${subTopic.description}
${
  subTopic.keyTerms?.length
    ? `- Seed terms to include/expand: ${subTopic.keyTerms.join(", ")}`
    : ""
}
${
  sourceNotes?.trim()
    ? `\nReference Notes:\n"""\n${sourceNotes.trim().slice(0, 4000)}\n"""`
    : ""
}

Instructions:
1. Generate 5 to 7 essential technical terms for this specific sub-topic.
2. Each \`definition\` must be concise, accurate, and phrased to earn full marks on a ${level || ""} mark scheme.
3. Each \`examTip\` should highlight critical wording examiners look for or common traps students fall into.`;

    const result = await generateStructuredJson<GeneratedTermsResponse>(
      prompt,
      TERMS_SCHEMA
    );

    const enriched = (result.terms || []).map((t) => ({
      id: crypto.randomUUID(),
      term: t.term,
      definition: t.definition,
      examTip: t.examTip,
      mastery: "untested" as const,
      attemptsCount: 0,
      correctCount: 0,
    }));

    return NextResponse.json({ terms: enriched });
  } catch (error) {
    console.error("generate-terms error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to generate terminology.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
