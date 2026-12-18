// comm-log.js — the live A ↔ B communication log shown on the page.
//
// The same file is copied into site-a and site-b. It has three parts:
//   * CommLogModel: a small, testable list of log entries (no DOM).
//   * mapTraceEvent(): turns one runtime TraceBus event into a log entry, with the
//     direction the visitor cares about (A→B request, B→A response, or a local tool).
//   * mountCommLog(): draws the list in the page and follows the model live.
//
// The Demo mode writes to the same model, so a scripted run and a real conversation
// share one timeline.

/** The direction labels the panel shows. */
export const DIRECTIONS = Object.freeze({
  A_TO_B: "A→B",
  B_TO_A: "B→A",
  A_LOCAL: "A local",
  B_LOCAL: "B local",
});

/**
 * Format a wall-clock time as HH:MM:SS.mmm, in the visitor's own time zone.
 *
 * :param ms: Milliseconds since the epoch.
 * :return: The text, such as "21:12:33.123".
 */
export function formatClock(ms) {
  const date = new Date(Number.isFinite(ms) ? ms : Date.now());
  const pad = (value, width = 2) => String(value).padStart(width, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

/**
 * One line of text from any JSON value, short enough for a log row.
 *
 * :param value: The value.
 * :param limit: Most characters to keep.
 * :return: The shortened text.
 */
export function summarize(value, limit = 140) {
  if (value === null || value === undefined) {
    return "";
  }
  let text;
  if (typeof value === "string") {
    text = value;
  } else {
    try {
      text = JSON.stringify(value);
    } catch {
      text = String(value);
    }
  }
  text = String(text).replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, Math.max(0, limit - 1))}…` : text;
}

/**
 * The CSS class for a direction badge.
 *
 * :param direction: One of DIRECTIONS.
 * :return: The class name.
 */
export function directionClass(direction) {
  switch (direction) {
    case DIRECTIONS.A_TO_B:
      return "dir-a2b";
    case DIRECTIONS.B_TO_A:
      return "dir-b2a";
    case DIRECTIONS.A_LOCAL:
      return "dir-a-local";
    case DIRECTIONS.B_LOCAL:
      return "dir-b-local";
    default:
      return "dir-other";
  }
}

/**
 * A bounded, observable list of communication-log entries.
 */
export class CommLogModel {
  /**
   * @param {{maxEntries?: number}} options
   */
  constructor({ maxEntries = 250 } = {}) {
    this.maxEntries = maxEntries;
    this.entries = [];
    this.seq = 0;
    this.listeners = new Set();
  }

  /**
   * Add one entry and tell every listener.
   *
   * :param entry: {direction, channel, title, summary, payload, status, at, durationMs}.
   * :return: The stored entry.
   */
  add(entry = {}) {
    const record = Object.freeze({
      seq: ++this.seq,
      at: Number.isFinite(entry.at) ? entry.at : Date.now(),
      direction: entry.direction || "",
      channel: entry.channel || "event",
      title: entry.title || "",
      summary: entry.summary || "",
      payload: entry.payload ?? null,
      status: entry.status || "ok",
      durationMs: Number.isFinite(entry.durationMs) ? entry.durationMs : null,
    });
    this.entries.push(record);
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries);
    }
    for (const listener of this.listeners) {
      listener(record);
    }
    return record;
  }

  /** Remove every entry. */
  clear() {
    this.entries = [];
    for (const listener of this.listeners) {
      listener(null);
    }
  }

  /**
   * Listen for new entries.
   *
   * :param listener: Called with the new entry, or null after clear().
   * :return: A function that stops listening.
   */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** :return: A copy of the entries, oldest first. */
  snapshot() {
    return [...this.entries];
  }
}

/** One model shared by the trace bridge, the Demo mode and the panel on this page. */
export const commLog = new CommLogModel();

/**
 * The BroadcastChannel name used on each origin. An origin's channel reaches only its
 * own tabs, so the hidden action-bridge frame on site B can tell an open site B tab
 * about a request that site A just sent.
 */
export const COMM_CHANNEL = "open-agentic-web-comm-log";

/**
 * Broadcast one entry to the other tabs of this origin. Does nothing where
 * BroadcastChannel is unavailable.
 *
 * :param entry: The entry for CommLogModel.add().
 */
export function announceCommEntry(entry) {
  try {
    if (typeof BroadcastChannel === "undefined") {
      return;
    }
    const channel = new BroadcastChannel(COMM_CHANNEL);
    channel.postMessage({ ...entry, at: entry?.at ?? Date.now() });
    channel.close();
  } catch {
    // The log is a viewing aid; a browser without BroadcastChannel still runs the site.
  }
}

/**
 * Follow this origin's communication BroadcastChannel and add entries to a model.
 *
 * :param model: The CommLogModel to write to.
 * :return: A function that stops listening.
 */
export function attachBroadcastToCommLog(model = commLog) {
  if (typeof BroadcastChannel === "undefined") {
    return () => {};
  }
  const channel = new BroadcastChannel(COMM_CHANNEL);
  channel.onmessage = (event) => {
    const data = event?.data;
    if (data && typeof data === "object" && typeof data.title === "string") {
      model.add(data);
    }
  };
  return () => channel.close();
}

/**
 * Turn one runtime TraceBus event into a communication-log entry.
 *
 * The runtime emits spans for tool calls, partner hand-offs and the partner's own
 * tool calls. On site A a tool whose origin is the partner's host went through the
 * action bridge, so its start is an A→B request and its end is a B→A response.
 *
 * :param ev: One TraceBus event (event.detail).
 * :param context: {role: "A"|"B", ownHost: string, partnerLabel?: string}.
 * :return: An entry for CommLogModel.add(), or null when the event is not shown.
 */
export function mapTraceEvent(ev, { role = "A", ownHost = "" } = {}) {
  if (!ev || typeof ev !== "object") {
    return null;
  }
  const isRoleA = role === "A";
  const local = isRoleA ? DIRECTIONS.A_LOCAL : DIRECTIONS.B_LOCAL;
  const outward = isRoleA ? DIRECTIONS.A_TO_B : DIRECTIONS.B_TO_A;
  const inward = isRoleA ? DIRECTIONS.B_TO_A : DIRECTIONS.A_TO_B;
  const sameOrigin = !ev.origin || !ownHost || ev.origin === ownHost;
  const failed = ev.status === "error";

  if (ev.kind === "tool") {
    if (ev.phase !== "start" && ev.phase !== "end") {
      return null;
    }
    const isWebsite = ev.toolKind === "website";
    const isRemote = ev.toolKind === "remote network" || ev.toolKind === "linked network";
    if (!isWebsite && !isRemote) {
      return null;
    }
    const tool = String(ev.tool || "tool");
    // A website_* tool owned by the partner's origin ran through the action bridge.
    const throughBridge = isWebsite && isRoleA && !sameOrigin;

    if (isRemote) {
      if (ev.phase === "start") {
        return {
          direction: outward,
          channel: "partner network",
          title: tool,
          summary: `hand-off request → ${summarize(ev.args, 120)}`,
          payload: ev.args ?? null,
          status: "pending",
        };
      }
      return {
        direction: inward,
        channel: "partner network",
        title: tool,
        summary: `${failed ? "error" : "reply"} ← ${summarize(ev.resultPreview || ev.error || "", 130)}`,
        payload: { tool, status: ev.status || "ok", resultPreview: ev.resultPreview ?? null, error: ev.error ?? null },
        status: failed ? "error" : "ok",
        durationMs: ev.durationMs,
      };
    }

    if (throughBridge) {
      if (ev.phase === "start") {
        return {
          direction: outward,
          channel: "action bridge",
          title: tool,
          summary: `bridge request → ${summarize(ev.args, 110)}`,
          payload: ev.args ?? null,
          status: "pending",
        };
      }
      return {
        direction: inward,
        channel: "action bridge",
        title: tool,
        summary: `${failed ? "error" : "response"} ← ${summarize(ev.resultPreview || ev.error || "", 130)}`,
        payload: { tool, status: ev.status || "ok", resultPreview: ev.resultPreview ?? null, error: ev.error ?? null },
        status: failed ? "error" : "ok",
        durationMs: ev.durationMs,
      };
    }

    if (ev.phase === "start") {
      return {
        direction: local,
        channel: "website tool",
        title: tool,
        summary: `call ${summarize(ev.args, 120)}`,
        payload: ev.args ?? null,
        status: "pending",
      };
    }
    return {
      direction: local,
      channel: "website tool",
      title: tool,
      summary: `${failed ? "error" : "result"} ← ${summarize(ev.resultPreview || ev.error || "", 130)}`,
      payload: { tool, status: ev.status || "ok", resultPreview: ev.resultPreview ?? null, error: ev.error ?? null },
      status: failed ? "error" : "ok",
      durationMs: ev.durationMs,
    };
  }

  if (ev.kind === "remote_fetch") {
    if (ev.phase === "start") {
      return {
        direction: outward,
        channel: "bridge",
        title: "Fetch published network",
        summary: `GET ${ev.url || ""}`.trim(),
        payload: { url: ev.url ?? null, peerOrigin: ev.peerOrigin ?? null },
        status: "pending",
      };
    }
    if (ev.phase === "end") {
      return {
        direction: inward,
        channel: "bridge",
        title: "Published network loaded",
        summary: `${ev.brand || ""} · ${ev.network || ""} · ${summarize(ev.fetchedUrls || {}, 90)}`.trim(),
        payload: {
          brand: ev.brand ?? null,
          network: ev.network ?? null,
          fetchedUrls: ev.fetchedUrls ?? null,
          status: ev.status || "ok",
        },
        status: failed ? "error" : "ok",
        durationMs: ev.durationMs,
      };
    }
    return null;
  }

  if (ev.kind === "remote_call") {
    if (ev.phase === "start") {
      const text = ev.requestPayload?.user_message?.text ?? ev.requestPayload ?? "";
      return {
        direction: outward,
        channel: "partner run",
        title: `${ev.network || "partner"} request`,
        summary: `ask ${ev.peerOrigin || "partner"}: ${summarize(text, 130)}`,
        payload: ev.requestPayload ?? null,
        status: "pending",
      };
    }
    if (ev.phase === "end") {
      return {
        direction: inward,
        channel: "partner run",
        title: `${ev.network || "partner"} reply`,
        summary: `answer: ${summarize(ev.responsePreview || ev.error || "", 130)}`,
        payload: {
          peerOrigin: ev.peerOrigin ?? null,
          network: ev.network ?? null,
          responsePreview: ev.responsePreview ?? null,
          error: ev.error ?? null,
          status: ev.status || "ok",
        },
        status: failed ? "error" : "ok",
        durationMs: ev.durationMs,
      };
    }
    return null;
  }

  // The runtime notes a declined consent with phase "discover" or "call" in the fields,
  // so the test is on the decision, not on ev.phase.
  if (ev.kind === "consent" && ev.decision) {
    return {
      direction: outward,
      channel: "consent",
      title: "Visitor consent",
      summary: `decision: ${ev.decision} · ${ev.peerOrigin || "partner"}`,
      payload: { peerOrigin: ev.peerOrigin ?? null, decision: ev.decision, phase: ev.phase ?? null },
      status: ev.decision === "declined" ? "declined" : "ok",
    };
  }

  if (ev.kind === "composition_limit" && ev.phase === "note") {
    return {
      direction: local,
      channel: "runtime",
      title: "Composition limit",
      summary: String(ev.reason || "limit reached"),
      payload: ev,
      status: "limited",
    };
  }

  return null;
}

/**
 * Follow a runtime trace and add its mapped entries to a CommLogModel.
 *
 * :param trace: The runtime's TraceBus.
 * :param model: The CommLogModel to write to.
 * :param context: {role, ownHost}.
 * :return: A function that stops following the trace.
 */
export function attachTraceToCommLog(trace, model = commLog, context = {}) {
  const handler = (message) => {
    const entry = mapTraceEvent(message?.detail, context);
    if (entry) {
      model.add(entry);
    }
  };
  trace.addEventListener("event", handler);
  return () => trace.removeEventListener("event", handler);
}

/**
 * Draw one entry as a list item.
 *
 * :param doc: The document.
 * :param record: A stored CommLogModel entry.
 * :return: The <li> element.
 */
function renderEntry(doc, record) {
  const li = doc.createElement("li");
  li.className = `comm-entry comm-status-${record.status}`;
  li.dataset.direction = record.direction;
  li.dataset.seq = String(record.seq);

  const time = doc.createElement("time");
  time.className = "comm-time";
  time.dateTime = new Date(record.at).toISOString();
  time.textContent = formatClock(record.at);

  const dir = doc.createElement("span");
  dir.className = `comm-dir ${directionClass(record.direction)}`;
  dir.textContent = record.direction || "·";

  const channel = doc.createElement("span");
  channel.className = "comm-channel";
  channel.textContent = record.channel;

  const title = doc.createElement("strong");
  title.className = "comm-title";
  title.textContent = record.title;

  const summary = doc.createElement("span");
  summary.className = "comm-summary";
  summary.textContent = record.summary;

  li.append(time, dir, channel, title, summary);

  if (record.durationMs !== null) {
    const duration = doc.createElement("span");
    duration.className = "comm-duration";
    duration.textContent = `${Math.round(record.durationMs)} ms`;
    li.append(duration);
  }

  const details = doc.createElement("details");
  details.className = "comm-json";
  const toggle = doc.createElement("summary");
  toggle.textContent = "JSON";
  const pre = doc.createElement("pre");
  pre.textContent = JSON.stringify({
    seq: record.seq,
    at: new Date(record.at).toISOString(),
    direction: record.direction,
    channel: record.channel,
    title: record.title,
    status: record.status,
    durationMs: record.durationMs,
    payload: record.payload,
  }, null, 2);
  details.append(toggle, pre);
  li.append(details);
  return li;
}

/**
 * Fill the page's communication-log panel and keep it live.
 *
 * :param options: {model?: CommLogModel, doc?: Document}.
 * :return: A function that stops listening.
 */
export function mountCommLog({ model = commLog, doc = document } = {}) {
  const list = doc.querySelector("#comm-log-list");
  const count = doc.querySelector("#comm-log-count");
  const clearButton = doc.querySelector("#comm-log-clear");
  if (!list) {
    return () => {};
  }
  const updateCount = () => {
    if (count) {
      const total = model.snapshot().length;
      count.textContent = `${total} ${total === 1 ? "entry" : "entries"}`;
    }
  };
  const renderAll = () => {
    list.replaceChildren(...model.snapshot().map((record) => renderEntry(doc, record)));
    updateCount();
  };
  const onChange = (record) => {
    if (record === null) {
      renderAll();
      return;
    }
    list.append(renderEntry(doc, record));
    while (list.children.length > model.maxEntries) {
      list.firstElementChild.remove();
    }
    updateCount();
    list.scrollTop = list.scrollHeight;
  };
  const unsubscribe = model.subscribe(onChange);
  if (clearButton) {
    clearButton.addEventListener("click", () => model.clear());
  }
  renderAll();
  return unsubscribe;
}
