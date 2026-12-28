function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status: number): boolean {
  return (
    status === 408 ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504
  );
}

export async function safePostJson<TResponse>(
  url: string,
  payload: unknown,
  options?: {
    signal?: AbortSignal;
    maxRetries?: number;
    onRetry?: (attempt: number, reason: string) => void;
  }
): Promise<TResponse> {
  const maxRetries = options?.maxRetries ?? 2;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (options?.signal?.aborted) {
      throw new Error("Request cancelled.");
    }

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: options?.signal,
      });

      const rawText = await res.text();
      let parsed: unknown = null;
      let isJson = false;

      try {
        parsed = rawText ? JSON.parse(rawText) : null;
        isJson = true;
      } catch {
        isJson = false;
      }

      if (!isJson) {
        const preview = rawText.slice(0, 120).replace(/\s+/g, " ").trim();
        const errMsg =
          res.status === 504 || preview.toLowerCase().includes("timeout")
            ? "Server chunk timed out."
            : `Server returned a non-JSON response (HTTP ${res.status}).`;

        if (attempt < maxRetries && isRetryableStatus(res.status || 504)) {
          options?.onRetry?.(attempt + 1, errMsg);
          await sleep(1400 * (attempt + 1));
          continue;
        }
        throw new Error(errMsg);
      }

      if (!res.ok) {
        const errObj = parsed as { error?: string } | null;
        const message =
          errObj?.error || `Request failed with HTTP status ${res.status}.`;

        // Do not retry missing API key or 400 validation errors
        const isConfigError =
          res.status === 400 || message.includes("GEMINI_API_KEY");
        if (!isConfigError && attempt < maxRetries && isRetryableStatus(res.status)) {
          options?.onRetry?.(attempt + 1, message);
          await sleep(1400 * (attempt + 1));
          continue;
        }
        throw new Error(message);
      }

      return parsed as TResponse;
    } catch (err) {
      if (options?.signal?.aborted) throw err;
      lastError =
        err instanceof Error ? err : new Error("Network request failed.");

      const isPermanent = lastError.message.includes("GEMINI_API_KEY");
      if (!isPermanent && attempt < maxRetries) {
        options?.onRetry?.(attempt + 1, lastError.message);
        await sleep(1400 * (attempt + 1));
        continue;
      }
      throw lastError;
    }
  }

  throw lastError || new Error("Request failed.");
}
