import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type WAMessage,
  type WASocket,
} from "@whiskeysockets/baileys";
import { Boom } from "@hapi/boom";
import { mkdirSync } from "node:fs";
import pino from "pino";
import qrcode from "qrcode-terminal";
import { env, policy } from "../config.js";
import { extractText, sendReaction, sendText } from "./send.js";

export type InboundMessage = {
  socket: WASocket;
  message: WAMessage;
  chatJid: string;
  messageId: string;
  text: string;
  fromMe: boolean;
  isGroup: boolean;
};

type MessageHandler = (msg: InboundMessage) => Promise<void>;

const logger = pino({ level: "silent" });

export async function startWhatsApp(onMessage: MessageHandler): Promise<WASocket> {
  mkdirSync(env.authDir, { recursive: true });

  const start = async (): Promise<WASocket> => {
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

    socket.ev.on("creds.update", saveCreds);

    socket.ev.on("connection.update", (update) => {
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        console.log("\n[whatsapp] Scan this QR with WhatsApp > Linked Devices:\n");
        qrcode.generate(qr, { small: true });
      }
      if (connection === "open") {
        console.log("[whatsapp] connected");
      }
      if (connection === "close") {
        const statusCode = (lastDisconnect?.error as Boom | undefined)?.output
          ?.statusCode;
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
        console.warn(
          `[whatsapp] disconnected (code=${statusCode ?? "unknown"}). reconnect=${shouldReconnect}`,
        );
        if (shouldReconnect) {
          void start();
        } else {
          console.error(
            "[whatsapp] logged out — delete data/auth and restart to scan a new QR.",
          );
        }
      }
    });

    socket.ev.on("messages.upsert", ({ messages, type }) => {
      if (type !== "notify") return;
      for (const message of messages) {
        void handleUpsert(socket, message, onMessage);
      }
    });

    return socket;
  };

  return start();
}

async function handleUpsert(
  socket: WASocket,
  message: WAMessage,
  onMessage: MessageHandler,
): Promise<void> {
  try {
    const chatJid = message.key.remoteJid;
    if (!chatJid) return;

    const fromMe = Boolean(message.key.fromMe);
    if (fromMe) return;

    const isGroup = chatJid.endsWith("@g.us");
    if (isGroup && !policy.allowGroups) return;

    if (!isAllowed(chatJid, isGroup, message)) return;

    const text = extractText(message);
    if (!text) return;

    const messageId = message.key.id;
    if (!messageId) return;

    await onMessage({
      socket,
      message,
      chatJid,
      messageId,
      text,
      fromMe,
      isGroup,
    });
  } catch (err) {
    console.error("[whatsapp] message handler error:", err);
  }
}

function isAllowed(chatJid: string, isGroup: boolean, message: WAMessage): boolean {
  const manager = normalizeJid(policy.managerJid);
  if (!isGroup) {
    return normalizeJid(chatJid) === manager;
  }
  const participant = message.key.participant;
  if (!participant) return false;
  return normalizeJid(participant) === manager;
}

export function normalizeJid(jid: string): string {
  const [userPart, domain = "s.whatsapp.net"] = jid.split("@");
  const user = userPart.split(":")[0];
  return `${user}@${domain}`;
}

export { sendReaction, sendText, extractText };
