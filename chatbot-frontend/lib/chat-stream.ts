import axios from "@config/axios";

let streamRefreshPromise: Promise<boolean> | null = null;

async function refreshSession(): Promise<boolean> {
  if (!streamRefreshPromise) {
    streamRefreshPromise = axios
      .post("/api/auth/refresh")
      .then(() => true)
      .catch(() => false)
      .finally(() => {
        streamRefreshPromise = null;
      });
  }
  return streamRefreshPromise;
}

async function openStreamResponse(
  payload: StreamChatPayload,
  signal?: AbortSignal,
): Promise<Response> {
  return fetch("/api/chat/stream", {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify(payload),
    signal,
  });
}

async function extractFetchErrorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as ErrorData;
    if (typeof data.message === "string" && data.message.trim()) {
      return data.message;
    }
    if (typeof data.detail === "string" && data.detail.trim()) {
      return data.detail;
    }
    if (Array.isArray(data.detail) && data.detail[0]?.msg) {
      return data.detail[0].msg;
    }
  } catch {
    // ignore JSON parse failure on non-JSON error responses
  }
  return `Request failed (${res.status})`;
}

function processSseBlock(
  block: string,
  callbacks: StreamChatCallbacks,
  markDone: () => void,
): void {
  const lines = block.split(/\r?\n/);
  let eventName = "message";
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("event:")) {
      eventName = line.slice("event:".length).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice("data:".length).trimStart());
    }
  }

  if (dataLines.length === 0) return;
  const rawData = dataLines.join("\n");

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawData) as Record<string, unknown>;
  } catch {
    return;
  }

  if (eventName === "status") {
    callbacks.onStatus?.({
      stage: String(parsed.stage ?? ""),
      label: String(parsed.label ?? ""),
    });
  } else if (eventName === "meta") {
    callbacks.onMeta?.({
      conversation_id:
        typeof parsed.conversation_id === "string" ? parsed.conversation_id : undefined,
      agent: typeof parsed.agent === "string" ? parsed.agent : undefined,
    });
  } else if (eventName === "delta") {
    if (typeof parsed.text === "string" && parsed.text.length > 0) {
      callbacks.onDelta?.(parsed.text);
    }
  } else if (eventName === "done") {
    markDone();
    callbacks.onDone?.(parsed as unknown as ChatResponse);
  } else if (eventName === "error") {
    const msg =
      typeof parsed.message === "string" && parsed.message.trim()
        ? parsed.message
        : "Streaming failed. Please retry.";
    throw new Error(msg);
  }
}

export async function streamChat(
  payload: StreamChatPayload,
  callbacks: StreamChatCallbacks,
  signal?: AbortSignal,
): Promise<void> {
  let res = await openStreamResponse(payload, signal);

  if (res.status === 401) {
    const refreshed = await refreshSession();
    if (refreshed) {
      res = await openStreamResponse(payload, signal);
    } else {
      if (
        typeof window !== "undefined" &&
        !window.location.pathname.startsWith("/login") &&
        !window.location.pathname.startsWith("/register")
      ) {
        window.location.replace("/login");
      }
      throw new Error("Session expired. Please log in again.");
    }
  }

  if (!res.ok) {
    throw new Error(await extractFetchErrorMessage(res));
  }

  if (!res.body) {
    throw new Error("Streaming is unavailable in this browser.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let receivedDone = false;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        if (block.trim()) {
          processSseBlock(block, callbacks, () => {
            receivedDone = true;
          });
        }
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      for (const block of buffer.split(/\r?\n\r?\n/)) {
        if (block.trim()) {
          processSseBlock(block, callbacks, () => {
            receivedDone = true;
          });
        }
      }
    }

    if (!receivedDone && !signal?.aborted) {
      throw new Error("Connection closed before the response finished.");
    }
  } finally {
    reader.releaseLock();
  }
}
