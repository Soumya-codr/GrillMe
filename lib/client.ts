"use client";

// Browser -> API helpers. Errors always come back as readable messages.

export async function api<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Network error. Check your connection.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

/** POST with server-sent events: onDelta gets partial data, resolves with the final payload. */
export async function apiStream<T>(path: string, body: unknown, onDelta: (d: Record<string, string>) => void): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Network error. Check your connection.");
  }
  if (!res.ok || !res.body || !(res.headers.get("content-type") || "").includes("event-stream")) {
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error(data.error || `Request failed (${res.status})`);
    return data as T;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const parts = buf.split("\n\n");
    buf = parts.pop() ?? "";
    for (const part of parts) {
      const ev = part.match(/^event: (\w+)/m)?.[1];
      const raw = part.match(/^data: (.*)$/m)?.[1];
      if (!ev || !raw) continue;
      const data = JSON.parse(raw);
      if (ev === "delta") onDelta(data);
      else if (ev === "final") return data as T;
      else if (ev === "error") throw new Error(data.error || "Something went wrong.");
    }
  }
  throw new Error("The connection dropped. Please try again.");
}

