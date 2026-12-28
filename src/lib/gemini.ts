import { GoogleGenAI } from "@google/genai";

export type GeminiModel = "gemini-helium" | "gemini-3.5-flash-lite";
export type ThinkingDepth = "minimal" | "low" | "medium" | "high";

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Add it to .env.local for local dev or in Vercel Environment Variables."
    );
  }
  return new GoogleGenAI({ apiKey });
}

function cleanJsonString(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
  }
  return trimmed;
}

export async function generateStructuredJson<T>(
  prompt: string,
  schema: Record<string, unknown>,
  thinkingLevel: ThinkingDepth = "low",
  model: GeminiModel = "gemini-helium"
): Promise<T> {
  const ai = getGeminiClient();

  const response = await ai.interactions.create({
    model,
    input: prompt,
    store: false,
    generation_config: {
      thinking_level: thinkingLevel,
    },
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema,
    },
  });

  const text = response.output_text;
  if (!text) {
    throw new Error("Gemini returned an empty response.");
  }

  const cleaned = cleanJsonString(text);
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw new Error(
      "AI response returned malformed JSON on this chunk. Retrying automatically..."
    );
  }
}
