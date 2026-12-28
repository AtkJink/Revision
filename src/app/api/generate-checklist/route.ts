import { NextRequest, NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/gemini";
import { streamJsonResponse } from "@/lib/stream-response";

export const maxDuration = 60;

interface OutlineResponse {
  title: string;
  topics: Array<{
    title: string;
    description: string;
  }>;
}

interface TopicDetailResponse {
  subTopics: Array<{
    title: string;
    description: string;
    keyTerms: string[];
  }>;
}

const OUTLINE_SCHEMA = {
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
          description: {
            type: "string",
            description: "1-sentence summary of this main topic.",
          },
        },
        required: ["title", "description"],
      },
    },
  },
  required: ["title", "topics"],
};

const TOPIC_DETAIL_SCHEMA = {
  type: "object",
  properties: {
    subTopics: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          description: {
            type: "string",
            description:
              "1-2 sentence scope of what the learner must understand and explain in written answers.",
          },
          keyTerms: {
            type: "array",
            items: { type: "string" },
            description:
              "4 to 6 essential subject-specific technical terms belonging to this sub-topic.",
          },
        },
        required: ["title", "description", "keyTerms"],
      },
    },
  },
  required: ["subTopics"],
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      mode,
      level,
      subject,
      examBoard,
      topicsInput,
      sourceNotes,
      topic,
      allTopicTitles,
    } = body as {
      mode?: "outline" | "topic-detail";
      level?: string;
      subject?: string;
      examBoard?: string;
      topicsInput?: string;
      sourceNotes?: string;
      topic?: { title: string; description?: string };
      allTopicTitles?: string[];
    };

    if (!level?.trim() || !subject?.trim()) {
      return NextResponse.json(
        { error: "Level and subject are required." },
        { status: 400 }
      );
    }

    if (mode === "topic-detail") {
      if (!topic?.title) {
        return NextResponse.json(
          { error: "Topic title is required for topic-detail mode." },
          { status: 400 }
        );
      }

      const prompt = `You are a curriculum designer breaking ONE main topic into specific testable sub-topics.

Course Context:
- Level: ${level.trim()}
- Subject: ${subject.trim()}
- Exam Board: ${examBoard?.trim() || "General"}
- Main Topic to Expand: "${topic.title}" (${topic.description || ""})
${
  allTopicTitles?.length
    ? `- Other main topics in course (do NOT duplicate their scope): ${allTopicTitles
        .filter((t) => t !== topic.title)
        .join(", ")}`
    : ""
}
${
  sourceNotes?.trim()
    ? `\nSyllabus / Notes Reference (prioritize concepts relevant to "${topic.title}"):\n"""\n${sourceNotes
        .trim()
        .slice(0, 6000)}\n"""`
    : ""
}

Instructions:
1. Break "${topic.title}" into 3 to 5 concrete, distinct, testable sub-topics appropriate for ${level.trim()} ${subject.trim()}.
2. Stay strictly within syllabus boundaries — do not invent obscure off-syllabus items.
3. For each sub-topic, list 4 to 6 essential technical terms (\`keyTerms\`).`;

      return streamJsonResponse(() =>
        generateStructuredJson<TopicDetailResponse>(
          prompt,
          TOPIC_DETAIL_SCHEMA,
          "minimal",
          "gemini-3.5-flash-lite"
        )
      );
    }

    // Default / "outline" mode: fast extraction of main topics
    if (!topicsInput?.trim()) {
      return NextResponse.json(
        { error: "Topics input is required." },
        { status: 400 }
      );
    }

    const outlinePrompt = `You are a curriculum designer creating the top-level topic outline for a revision course.

Student Context:
- Level: ${level.trim()}
- Subject: ${subject.trim()}
- Exam Board: ${examBoard?.trim() || "General"}
- Requested Topics: ${topicsInput.trim()}
${
  sourceNotes?.trim()
    ? `\nProvided Syllabus / Source Material (stay strictly faithful to this):\n"""\n${sourceNotes
        .trim()
        .slice(0, 8000)}\n"""`
    : ""
}

Instructions:
1. Organize the requested material into clear, non-overlapping main syllabus topics (typically 2 to 8 main topics depending on the breadth of input).
2. Give each main topic a concise title and a 1-sentence description of its scope.`;

    return streamJsonResponse(() =>
      generateStructuredJson<OutlineResponse>(
        outlinePrompt,
        OUTLINE_SCHEMA,
        "minimal",
        "gemini-3.5-flash-lite"
      )
    );
  } catch (error) {
    console.error("generate-checklist error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to generate checklist.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
