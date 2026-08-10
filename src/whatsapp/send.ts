import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

export function extractText(message: WAMessage): string {
  const m = message.message;
  if (!m) return "";

  if (m.conversation) return m.conversation.trim();
  if (m.extendedTextMessage?.text) return m.extendedTextMessage.text.trim();
  if (m.imageMessage?.caption) return m.imageMessage.caption.trim();
  if (m.videoMessage?.caption) return m.videoMessage.caption.trim();
  if (m.documentMessage?.caption) return m.documentMessage.caption.trim();
  if (m.buttonsResponseMessage?.selectedDisplayText) {
    return m.buttonsResponseMessage.selectedDisplayText.trim();
  }
  if (m.listResponseMessage?.title) {
    return m.listResponseMessage.title.trim();
  }
  if (m.templateButtonReplyMessage?.selectedDisplayText) {
    return m.templateButtonReplyMessage.selectedDisplayText.trim();
  }

  return "";
}

export async function sendText(
  socket: WASocket,
  jid: string,
  text: string,
  quoted?: WAMessage,
): Promise<void> {
  await socket.sendMessage(jid, { text }, quoted ? { quoted } : undefined);
}

export async function sendComposing(socket: WASocket, jid: string): Promise<void> {
  try {
    await socket.sendPresenceUpdate("composing", jid);
  } catch {
    // non-fatal
  }
}

export async function clearPresence(socket: WASocket, jid: string): Promise<void> {
  try {
    await socket.sendPresenceUpdate("paused", jid);
  } catch {
    // non-fatal
  }
}

export async function sendReaction(
  socket: WASocket,
  message: WAMessage,
  emoji: string,
): Promise<void> {
  const jid = message.key.remoteJid;
  if (!jid || !message.key.id) return;

  await socket.sendMessage(jid, {
    react: {
      text: emoji,
      key: message.key,
    },
  });
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function randomDelay(minMs: number, maxMs: number): number {
  if (maxMs <= minMs) return minMs;
  return minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
}
