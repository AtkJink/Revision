import { NextRequest, NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/gemini";

interface GeneratedChecklist {
  title: string;
  topics: Array<{
    title: string;
    description: string;
    subTopics: Array<{
      title: string;
      description: string;
    }>;
  }>;
}

const CHECKLIST_SCHEMA = {
  type: "object",
  properties: {
    title: {
      type: "string",
      description: "A concise, clear title for this learner set.",
    },
    topics: {
      type: "array",
      description: "Main syllabus topics.",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          description: { type: "string" },
          subTopics: {
            type: "array",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                description: {
                  type: "string",
                  description:
                    "1-2 sentence scope of what the learner must understand and be able to explain.",
                },
              },
              required: ["title", "description"],
            },
          },
        },
        required: ["title", "description", "subTopics"],
      },
    },
  },
  required: ["title", "topics"],
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { level, subject, examBoard, topicsInput, sourceNotes } = body as {
      level?: string;
      subject?: string;
      examBoard?: string;
      topicsInput?: string;
      sourceNotes?: string;
    };

    if (!level?.trim() || !subject?.trim() || !topicsInput?.trim()) {
      return NextResponse.json(
        { error: "Level, subject, and topics are required." },
        { status: 400 }
      );
    }

    const prompt = `You are an expert curriculum designer creating a structured revision checklist.

Student Context:
- Level / Qualification: ${level.trim()}
- Subject: ${subject.trim()}
- Exam Board / Curriculum: ${examBoard?.trim() || "General / Not specified"}
- Topics Requested: ${topicsInput.trim()}
${
  sourceNotes?.trim()
    ? `\nProvided Syllabus / Source Material (PRIORITIZE THIS — stay faithful to these concepts and do not invent off-syllabus material):\n"""\n${sourceNotes.trim().slice(0, 12000)}\n"""`
    : ""
}

Instructions:
1. Break down the requested topics into a comprehensive, accurate revision checklist of main topics and specific sub-topics appropriate for the exact level (${level.trim()}).
2. Avoid hallucinating obscure or out-of-scope material. Keep sub-topics concrete, testable, and distinct (aim for 3 to 6 sub-topics per main topic, and 2 to 6 main topics depending on breadth).
3. Each sub-topic description should clearly state what the student needs to know or be able to explain in a written exam answer.`;

    const result = await generateStructuredJson<GeneratedChecklist>(
      prompt,
      CHECKLIST_SCHEMA
    );

    return NextResponse.json(result);
  } catch (error) {
    console.error("generate-checklist error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to generate checklist.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
