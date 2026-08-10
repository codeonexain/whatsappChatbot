import { policy } from "../config.js";
import {
  hasProcessedMessage,
  insertEvent,
  setLastProject,
  updateEvent,
} from "../db/log.js";
import type { InboundMessage } from "../whatsapp/client.js";
import {
  clearPresence,
  randomDelay,
  sendComposing,
  sendReaction,
  sendText,
  sleep,
} from "../whatsapp/send.js";
import { askCursor } from "./askCursor.js";
import { classifyMessage } from "./classify.js";
import { formatReply } from "./formatReply.js";
import { routeProject } from "./routeProject.js";

type BatchedItem = {
  msg: InboundMessage;
  eventId: number;
};

type ChatBatch = {
  items: BatchedItem[];
  firstReceivedAt: number;
  timer: ReturnType<typeof setTimeout> | null;
};

const inFlightByChat = new Set<string>();
const batches = new Map<string, ChatBatch>();

export async function handleMessage(msg: InboundMessage): Promise<void> {
  if (await hasProcessedMessage(msg.messageId)) {
    return;
  }

  const eventId = await insertEvent({
    userId: msg.user.id,
    waMessageId: msg.messageId,
    chatJid: msg.chatJid,
    inboundText: msg.text,
    status: "batched",
  });

  let batch = batches.get(msg.chatJid);
  if (!batch) {
    batch = {
      items: [],
      firstReceivedAt: msg.receivedAt,
      timer: null,
    };
    batches.set(msg.chatJid, batch);
  }

  batch.items.push({ msg, eventId });
  console.log(
    `[pipeline] batched user=${msg.user.name} count=${batch.items.length} waitMs=${policy.style.batchWaitMs ?? 120_000}`,
  );

  if (!batch.timer) {
    const waitMs = policy.style.batchWaitMs ?? 120_000;
    batch.timer = setTimeout(() => {
      void flushBatch(msg.chatJid);
    }, waitMs);
  }
}

async function flushBatch(chatJid: string): Promise<void> {
  const batch = batches.get(chatJid);
  if (!batch || batch.items.length === 0) {
    batches.delete(chatJid);
    return;
  }

  if (inFlightByChat.has(chatJid)) {
    console.log(`[pipeline] batch flush deferred — Cursor still running for ${chatJid}`);
    batch.timer = setTimeout(() => {
      void flushBatch(chatJid);
    }, 10_000);
    return;
  }

  batch.timer = null;
  const items = batch.items.splice(0, batch.items.length);
  const firstReceivedAt = batch.firstReceivedAt;
  batches.delete(chatJid);

  const combinedText = items
    .map((i) => i.msg.text.trim())
    .filter(Boolean)
    .join("\n");
  const last = items[items.length - 1]!;
  const primaryEventId = last.eventId;

  for (const item of items.slice(0, -1)) {
    await updateEvent(item.eventId, { status: "batched_merged" });
  }

  console.log(
    `[pipeline] flushing ${items.length} message(s) for ${last.msg.user.name}:\n${combinedText.slice(0, 200)}`,
  );

  const synthetic: InboundMessage = {
    ...last.msg,
    text: combinedText,
    receivedAt: firstReceivedAt,
  };

  await processCombined(synthetic, primaryEventId, items.length);
}

async function processCombined(
  msg: InboundMessage,
  eventId: number,
  messageCount: number,
): Promise<void> {
  if (inFlightByChat.has(msg.chatJid)) {
    await updateEvent(eventId, {
      status: "skipped_inflight",
      error: "Another Cursor job is already running for this chat",
    });
    return;
  }

  try {
    const classification = await classifyMessage(msg.text);
    await updateEvent(eventId, {
      userId: msg.user.id,
      action: classification.action,
      projectHint: classification.projectHint,
      reaction: classification.reaction,
      classifierSource: classification.source,
      inboundText: msg.text,
      status: "classified",
    });

    console.log(
      `[pipeline] classify user=${msg.user.name} action=${classification.action} source=${classification.source} msgs=${messageCount}`,
    );

    if (classification.action === "ignore") {
      await updateEvent(eventId, { status: "ignored" });
      return;
    }

    if (classification.action === "react") {
      await waitForDelay(msg.receivedAt, "react");
      await sendReaction(
        msg.socket,
        msg.message,
        classification.reaction ?? policy.style.defaultReaction,
      );
      await updateEvent(eventId, { outboundText: null, status: "reacted" });
      return;
    }

    if (classification.action === "reply") {
      const outbound = classification.replyText?.trim() || "Got it";
      await waitForDelay(msg.receivedAt, "reply");
      await sendComposing(msg.socket, msg.chatJid);
      await sleep(1500 + Math.floor(Math.random() * 2500));
      await sendText(msg.socket, msg.chatJid, outbound, msg.message);
      await clearPresence(msg.socket, msg.chatJid);
      await updateEvent(eventId, { outboundText: outbound, status: "replied_short" });
      console.log(`[pipeline] short reply chars=${outbound.length}`);
      return;
    }

    inFlightByChat.add(msg.chatJid);
    const routed = routeProject({
      text: msg.text,
      chatJid: msg.chatJid,
      projectHint: classification.projectHint,
    });
    await updateEvent(eventId, {
      projectKey: routed.key,
      status: "asking_cursor",
    });
    console.log(
      `[pipeline] asking Cursor project=${routed.key} cwd=${routed.cwd} multi=${routed.multiRepo}`,
    );

    try {
      const cursor = await askCursor({
        question: msg.text,
        cwd: routed.cwd,
        projectKey: routed.key,
        multiRepo: routed.multiRepo,
        user: msg.user,
      });
      const outbound = formatReply(cursor.text, msg.user.maxReplyChars);
      await waitForDelay(msg.receivedAt, "answer");
      await sendComposing(msg.socket, msg.chatJid);
      await sleep(3000 + Math.floor(Math.random() * 4000));
      await sendText(msg.socket, msg.chatJid, outbound, msg.message);
      await clearPresence(msg.socket, msg.chatJid);
      await setLastProject(msg.chatJid, routed.key, msg.user.id);
      await updateEvent(eventId, {
        outboundText: outbound,
        cursorLatencyMs: cursor.latencyMs,
        status: "replied",
      });
      console.log(`[pipeline] replied (${cursor.latencyMs}ms) chars=${outbound.length}`);
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      console.error("[pipeline] Cursor ask failed:", error);
      await waitForDelay(msg.receivedAt, "reply");
      const outbound = "Give me a bit, still checking this.";
      try {
        await sendText(msg.socket, msg.chatJid, outbound, msg.message);
      } catch (sendErr) {
        console.error("[pipeline] failed to send error reply:", sendErr);
      }
      await updateEvent(eventId, {
        outboundText: outbound,
        error,
        status: "cursor_error",
      });
    } finally {
      inFlightByChat.delete(msg.chatJid);
    }
  } catch (err) {
    inFlightByChat.delete(msg.chatJid);
    const error = err instanceof Error ? err.message : String(err);
    console.error("[pipeline] handleMessage failed:", error);
    await updateEvent(eventId, { error, status: "error" });
  }
}

type DelayKind = "react" | "reply" | "answer";

async function waitForDelay(receivedAt: number, kind: DelayKind): Promise<void> {
  const s = policy.style;
  let min: number;
  let max: number;

  switch (kind) {
    case "react":
      min = s.reactDelayMsMin ?? 2000;
      max = s.reactDelayMsMax ?? 8000;
      break;
    case "reply":
      min = s.shortReplyDelayMsMin ?? 5000;
      max = s.shortReplyDelayMsMax ?? 15000;
      break;
    case "answer":
      min = s.humanDelayMsMin;
      max = s.humanDelayMsMax;
      break;
  }

  const batchMs = s.batchWaitMs ?? 120_000;
  const targetMs = batchMs + randomDelay(min, max);
  const elapsed = Date.now() - receivedAt;
  const remaining = targetMs - elapsed;
  if (remaining > 0) {
    await sleep(remaining);
  }
}
