// Server-sent events helper: stream partial text, then one final JSON payload.
// Client side: lib/client.ts -> apiStream().

import { UserError } from "./llm";

export type Send = (event: "delta" | "final" | "error", data: unknown) => void;

export function wantsStream(req: Request) {
  return (req.headers.get("accept") || "").includes("text/event-stream");
}

export function sse(run: (send: Send) => Promise<void>): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const send: Send = (event, data) => ctrl.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      try {
        await run(send);
      } catch (e) {
        const safe = e instanceof UserError;
        if (!safe) console.error("[grillme]", e);
        const msg = safe ? e.message : "The AI interviewer tripped. Please try again.";
        send("error", { error: msg });
      } finally {
        ctrl.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" } });
}
