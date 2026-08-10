import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type WAMessage,
  type WAMessageKey,
  type WASocket,
} from "@whiskeysockets/baileys";
import { Boom } from "@hapi/boom";
import { mkdirSync } from "node:fs";
import pino from "pino";
import qrcode from "qrcode-terminal";
import { env, policy } from "../config.js";
import { isPaused, setPaused } from "../db/pause.js";
import { findUserByPhone, listActiveUsers, type BotUser } from "../db/users.js";
import { extractText, sendReaction, sendText } from "./send.js";

export type InboundMessage = {
  socket: WASocket;
  message: WAMessage;
  chatJid: string;
  messageId: string;
  text: string;
  fromMe: boolean;
  isGroup: boolean;
  receivedAt: number;
  user: BotUser;
};

type MessageHandler = (msg: InboundMessage) => Promise<void>;

const logger = pino({ level: "silent" });

let activeSocket: WASocket | null = null;
let reconnecting = false;
let cachedPhones: string[] = [];

export async function startWhatsApp(onMessage: MessageHandler): Promise<WASocket> {
  mkdirSync(env.authDir, { recursive: true });

  const start = async (): Promise<WASocket> => {
    if (reconnecting) {
      await sleep(3000);
    }
    reconnecting = false;

    if (activeSocket) {
      try {
        activeSocket.ev.removeAllListeners("connection.update");
        activeSocket.ev.removeAllListeners("messages.upsert");
        activeSocket.end(undefined);
      } catch {
        // ignore cleanup errors
      }
      activeSocket = null;
    }

    const { state, saveCreds } = await useMultiFileAuthState(env.authDir);
    const { version } = await fetchLatestBaileysVersion();

    const socket = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      logger,
      printQRInTerminal: false,
      syncFullHistory: false,
      markOnlineOnConnect: false,
    });

    activeSocket = socket;

    socket.ev.on("creds.update", saveCreds);

    socket.ev.on("connection.update", (update) => {
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        console.log("\n[whatsapp] Scan this QR with WhatsApp > Linked Devices:\n");
        qrcode.generate(qr, { small: true });
      }
      if (connection === "open") {
        void listActiveUsers().then((users) => {
          cachedPhones = users.map((u) => u.phoneDigits);
          console.log("[whatsapp] connected");
          console.log(
            `[whatsapp] auto-reply users: ${users.map((u) => `${u.name}:${u.phoneDigits}`).join(", ") || "(none)"}`,
          );
        });
      }
      if (connection === "close") {
        const statusCode = (lastDisconnect?.error as Boom | undefined)?.output
          ?.statusCode;
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
        console.warn(
          `[whatsapp] disconnected (code=${statusCode ?? "unknown"}). reconnect=${shouldReconnect}`,
        );
        if (statusCode === DisconnectReason.loggedOut) {
          console.error(
            "[whatsapp] logged out — delete data/auth and restart to scan a new QR.",
          );
          return;
        }
        if (shouldReconnect && !reconnecting) {
          reconnecting = true;
          setTimeout(() => {
            void start().catch((err) => {
              console.error("[whatsapp] reconnect failed:", err);
              reconnecting = false;
            });
          }, 5000);
        }
      }
    });

    socket.ev.on("messages.upsert", ({ messages, type }) => {
      if (type !== "notify" && type !== "append") return;
      for (const message of messages) {
        void handleUpsert(socket, message, onMessage);
      }
    });

    return socket;
  };

  return start();
}

async function resolveUser(
  chatJid: string,
  isGroup: boolean,
  message: WAMessage,
): Promise<BotUser | null> {
  const key = message.key as WAMessageKey;
  const candidates = isGroup
    ? [key.participant, key.participantPn, key.senderPn]
    : [chatJid, key.senderPn, key.participantPn];

  for (const c of candidates) {
    if (!c) continue;
    const user = await findUserByPhone(c);
    if (user) return user;
  }

  // Fallback: policy phones (seeded into DB, but keep offline safety)
  for (const c of candidates) {
    if (!c) continue;
    const phone = digitsOnly(c);
    for (const allowed of [...cachedPhones, ...policyPhones()]) {
      if (phone.endsWith(allowed) || (allowed.endsWith(phone) && phone.length >= 10)) {
        return findUserByPhone(allowed);
      }
    }
  }
  return null;
}

function policyPhones(): string[] {
  const list = [policy.managerJid, ...(policy.managerJids ?? [])];
  return [...new Set(list.map(digitsOnly).filter((p) => p.length >= 10))];
}

async function handleUpsert(
  socket: WASocket,
  message: WAMessage,
  onMessage: MessageHandler,
): Promise<void> {
  try {
    const chatJid = message.key.remoteJid;
    if (!chatJid) return;
    if (chatJid === "status@broadcast") return;

    const fromMe = Boolean(message.key.fromMe);
    const text = extractText(message);

    if (fromMe && text) {
      const cmd = text.trim().toLowerCase();
      if (cmd === "/pause" || cmd === "pause bot") {
        await setPaused(true, "owner /pause");
        console.log("[whatsapp] PAUSED by owner");
        try {
          await sendText(socket, chatJid, "Bot paused. Send /resume when you want it back.");
        } catch {
          // ignore
        }
        return;
      }
      if (cmd === "/resume" || cmd === "resume bot") {
        await setPaused(false, "owner /resume");
        console.log("[whatsapp] RESUMED by owner");
        try {
          await sendText(socket, chatJid, "Bot resumed.");
        } catch {
          // ignore
        }
        return;
      }
      if (cmd === "/status" || cmd === "bot status") {
        try {
          await sendText(
            socket,
            chatJid,
            (await isPaused()) ? "Bot is PAUSED" : "Bot is RUNNING",
          );
        } catch {
          // ignore
        }
        return;
      }
      return;
    }

    if (fromMe) return;

    const isGroup = chatJid.endsWith("@g.us");
    if (isGroup && !policy.allowGroups) return;

    const user = await resolveUser(chatJid, isGroup, message);
    if (!user) {
      if (!isGroup && text) {
        console.log(
          `[whatsapp] ignored (unknown user) from=${chatJid} senderPn=${message.key.senderPn ?? "-"} text="${text.slice(0, 80)}"`,
        );
      }
      return;
    }

    if (await isPaused()) {
      console.log(`[whatsapp] global pause — skipping: "${text.slice(0, 80)}"`);
      return;
    }
    if (user.paused) {
      console.log(`[whatsapp] user ${user.name} paused — skipping`);
      return;
    }

    if (!text) {
      console.log(`[whatsapp] user chat but empty/non-text from=${chatJid}`);
      return;
    }

    const messageId = message.key.id;
    if (!messageId) return;

    console.log(
      `[whatsapp] accepted user=${user.name} from=${chatJid} id=${messageId} text="${text.slice(0, 120)}"`,
    );

    await onMessage({
      socket,
      message,
      chatJid,
      messageId,
      text,
      fromMe,
      isGroup,
      receivedAt: Date.now(),
      user,
    });
  } catch (err) {
    console.error("[whatsapp] message handler error:", err);
  }
}

function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

export function normalizeJid(jid: string): string {
  const [userPart, domain = "s.whatsapp.net"] = jid.split("@");
  const user = userPart.split(":")[0];
  return `${user}@${domain}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export { sendReaction, sendText, extractText };
