# WhatsApp Manager Bot (Baileys + Cursor SDK)

Personal WhatsApp bot that answers your manager's codebase questions via Cursor SDK, and only reacts to thanks/acks.

## Prerequisites

- Node.js 20+
- Cursor API key (`CURSOR_API_KEY`)
- Optional OpenAI-compatible key for the classifier (`CLASSIFIER_API_KEY`)
- Local project folders checked out on this machine
- WhatsApp account you can link as a device (ban risk — personal automation)

## Setup

```bash
npm install
cp .env.example .env
```

Edit `.env` with your keys, then edit [`config/policy.json`](config/policy.json):

1. Set `managerJid` to your manager's WhatsApp JID  
   Format: `{countryCode}{number}@s.whatsapp.net` (no `+`, no spaces)  
   Example: `923001234567@s.whatsapp.net`
2. Map `projects` → absolute `cwd` paths and aliases
3. Tune `reactPatterns`, `ignorePatterns`, `examples`, and `style`

## Run

```bash
npm start
```

Scan the QR printed in the terminal: WhatsApp → Linked Devices → Link a device.

Auth is stored in `data/auth` so restarts should not need a new QR unless you log out.

## Neon (multi-user)

State lives in Neon Postgres (`DATABASE_URL`):

- `users` — each contact + their tone / pause
- `style_examples` — per-user reply style samples
- `events` / `chat_state` / `bot_control`

Add another person:

```bash
npm run db -- --name "Someone" --phone 92300XXXXXXX --tone "short and formal"
```

Seed/migrate (also runs on bot start):

```bash
npm run db
```

## Pause / resume

From **your** WhatsApp (the linked account), send in Alfred's chat:

- `/pause` — bot stops auto-replies (you chat normally)
- `/resume` — bot starts again
- `/status` — paused or running

## Your style

Short replies use Faizan's tone (`Alright`, `ohk`, `On it`, `My pleasure`). Per-user samples live in Neon `style_examples`.

## Train / correct

Every turn is logged in `data/bot-store.json` (simple JSON event store — avoids native SQLite builds on Windows). Correct a misclassification:

```bash
npm run teach -- --id 42 --action react
npm run teach -- --id 43 --action answer --project whatsappChatbot
npm run teach -- --id 44 --action ignore
```

This appends/updates an example in `config/policy.json`.

## Keep running on Windows

Install pm2 globally, then:

```bash
npm install -g pm2
pm2 start ecosystem.config.cjs
pm2 save
```

Or use Task Scheduler to run `npm start` at logon from this folder.

## Safety notes

- Prefer low traffic and human-like delays (configured in policy/style).
- Cursor prompts are read-only and instructed not to leak `.env` / secrets.
- Do not commit `.env`, `data/auth`, or `data/bot-store.json`.
