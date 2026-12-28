import { GoogleGenAI } from "@google/genai";

const MODEL = "gemini-helium";

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Add it to .env.local for local dev or in Vercel Environment Variables."
    );
  }
  return new GoogleGenAI({ apiKey });
}

export async function generateStructuredJson<T>(
  prompt: string,
  schema: Record<string, unknown>
): Promise<T> {
  const ai = getGeminiClient();

  const response = await ai.interactions.create({
    model: MODEL,
    input: prompt,
    store: false,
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

  return JSON.parse(text) as T;
}
