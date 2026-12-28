export async function safePostJson<TResponse>(
  url: string,
  payload: unknown,
  signal?: AbortSignal
): Promise<TResponse> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });

  const rawText = await res.text();
  let parsed: unknown = null;

  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    const preview = rawText.slice(0, 140).replace(/\s+/g, " ").trim();
    if (res.status === 504 || preview.toLowerCase().includes("timeout")) {
      throw new Error(
        "The request timed out on the server. Because generation is chunked, your existing progress is safe — click Resume to continue."
      );
    }
    throw new Error(
      `Server returned a non-JSON response (HTTP ${res.status})${
        preview ? `: "${preview}"` : "."
      }`
    );
  }

  if (!res.ok) {
    const errObj = parsed as { error?: string } | null;
    throw new Error(
      errObj?.error || `Request failed with HTTP status ${res.status}.`
    );
  }

  return parsed as TResponse;
}
