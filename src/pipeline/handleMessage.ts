import { env, policy } from "../config.js";
import {
  hasProcessedMessage,
  insertEvent,
  setLastProject,
  updateEvent,
} from "../db/log.js";
import type { InboundMessage } from "../whatsapp/client.js";
import { randomDelay, sendReaction, sendText, sleep } from "../whatsapp/send.js";
import { askCursor } from "./askCursor.js";
import { classifyMessage } from "./classify.js";
import { formatReply } from "./formatReply.js";
import { routeProject } from "./routeProject.js";

const inFlightByChat = new Set<string>();

export async function handleMessage(msg: InboundMessage): Promise<void> {
  if (hasProcessedMessage(msg.messageId)) {
    return;
  }

  const eventId = insertEvent({
    waMessageId: msg.messageId,
    chatJid: msg.chatJid,
    inboundText: msg.text,
    status: "received",
  });

  if (inFlightByChat.has(msg.chatJid)) {
    updateEvent(eventId, {
      status: "skipped_inflight",
      error: "Another Cursor job is already running for this chat",
    });
    await humanDelay();
    await sendText(
      msg.socket,
      msg.chatJid,
      "Still working on your previous question — I'll reply when that's done.",
      msg.message,
    );
    return;
  }

  try {
    const classification = await classifyMessage(msg.text);
    updateEvent(eventId, {
      action: classification.action,
      projectHint: classification.projectHint,
      reaction: classification.reaction,
      classifierSource: classification.source,
      status: "classified",
    });

    if (classification.action === "ignore") {
      updateEvent(eventId, { status: "ignored" });
      return;
    }

    if (classification.action === "react") {
      await humanDelay();
      await sendReaction(
        msg.socket,
        msg.message,
        classification.reaction ?? policy.style.defaultReaction,
      );
      updateEvent(eventId, {
        outboundText: null,
        status: "reacted",
      });
      return;
    }

    // answer
    inFlightByChat.add(msg.chatJid);
    const routed = routeProject({
      text: msg.text,
      chatJid: msg.chatJid,
      projectHint: classification.projectHint,
    });
    updateEvent(eventId, {
      projectKey: routed.key,
      status: "asking_cursor",
    });

    try {
      await sendReaction(msg.socket, msg.message, policy.style.ackReaction);
    } catch (err) {
      console.warn("[pipeline] ack reaction failed:", err);
    }

    try {
      const cursor = await askCursor({
        question: msg.text,
        cwd: routed.cwd,
      });
      const outbound = formatReply(cursor.text);
      await humanDelay();
      await sendText(msg.socket, msg.chatJid, outbound, msg.message);
      setLastProject(msg.chatJid, routed.key);
      updateEvent(eventId, {
        outboundText: outbound,
        cursorLatencyMs: cursor.latencyMs,
        status: "replied",
      });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      console.error("[pipeline] Cursor ask failed:", error);
      await humanDelay();
      const outbound =
        "Couldn't finish scanning the codebase in time. Please retry in a minute.";
      await sendText(msg.socket, msg.chatJid, outbound, msg.message);
      updateEvent(eventId, {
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
    updateEvent(eventId, { error, status: "error" });
  }
}

async function humanDelay(): Promise<void> {
  const ms = randomDelay(env.replyDelayMsMin, env.replyDelayMsMax);
  await sleep(ms);
}
