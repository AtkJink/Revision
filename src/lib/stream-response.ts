/**
 * Streams an NDJSON response with periodic keepalive pings while async AI work runs.
 * Sending the first bytes immediately prevents Vercel's 10s non-streaming 504 timeout.
 */
export function streamJsonResponse<T>(work: () => Promise<T>): Response {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(encoder.encode('{"type":"ping"}\n'));

      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode('{"type":"ping"}\n'));
        } catch {
          // Stream already closed
        }
      }, 2000);

      try {
        const data = await work();
        clearInterval(heartbeat);
        controller.enqueue(
          encoder.encode(`${JSON.stringify({ type: "result", data })}\n`)
        );
      } catch (error) {
        clearInterval(heartbeat);
        const message =
          error instanceof Error ? error.message : "Request failed.";
        controller.enqueue(
          encoder.encode(
            `${JSON.stringify({ type: "error", error: message })}\n`
          )
        );
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
