// Telegram capture accepts flight logs and OziExplorer waypoints from one chat.
// CI defers acknowledgment until the files have been pushed to the repository.

import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { parseWaypoints, updateWaypointCatalog, WaypointFormatError } from './waypoints';

dotenv.config();

interface TgDocument {
  file_id: string;
  file_unique_id: string;
  file_name?: string;
}
interface TgMessage {
  chat?: { id: number };
  date?: number;
  document?: TgDocument;
}
interface TgUpdate {
  update_id: number;
  message?: TgMessage;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

async function tgApi<T>(
  token: string,
  method: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
  });
  const json = (await res.json()) as { ok: boolean; result?: T; description?: string };
  if (!json.ok) {
    throw new Error(`Telegram ${method} failed: ${json.description ?? res.status}`);
  }
  return json.result as T;
}

function safeDocumentName(raw: string | undefined, fallback: string, suffix: string): string {
  const base = path.basename((raw ?? '').trim());
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
  const name = cleaned || fallback;
  return name.toLowerCase().endsWith(suffix) ? name : name + suffix;
}

async function downloadDocument(token: string, doc: TgDocument): Promise<string> {
  const file = await tgApi<{ file_path: string }>(token, 'getFile', {
    file_id: doc.file_id,
  });
  const res = await fetch(
    `https://api.telegram.org/file/bot${token}/${file.file_path}`,
  );
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${doc.file_name}`);
  return await res.text();
}

export interface WeFlyUploadResult {
  hash: string;
  fileName: string;
  isNew: boolean;
}

/** Mirror a flight to we-fly.cloud. Throws on failure; caller decides how to handle. */
export async function uploadToWeFly(apiKey: string, name: string, content: string): Promise<WeFlyUploadResult> {
  const form = new FormData();
  form.append('file', new Blob([content], { type: 'application/octet-stream' }), name);

  const res = await fetch('https://we-fly.cloud/api/v1/flights/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'User-Agent': 'pglogstats-telegram-capture (github.com actions)',
    },
    body: form,
  });

  const json = (await res.json()) as
    | { data: WeFlyUploadResult }
    | { error: string; error_description?: string };

  if (!res.ok || !('data' in json)) {
    const err = json as { error?: string; error_description?: string };
    throw new Error(
      `${res.status} ${err.error ?? 'unknown_error'}${err.error_description ? `: ${err.error_description}` : ''}`,
    );
  }
  return json.data;
}

interface Receipt {
  offset: number | null;
  reply: string;
}

export async function captureTelegram(token: string, allowedChatId: string, weFlyKey?: string,
  root = process.cwd()): Promise<Receipt> {
  if (!weFlyKey) {
    console.log('[we-fly] WE_FLY_CLOUD not set; skipping we-fly.cloud mirror.');
  }

  const updates = await tgApi<TgUpdate[]>(token, 'getUpdates', {
    timeout: 0,
    allowed_updates: ['message'],
  });
  updates.sort((a, b) => a.update_id - b.update_id);
  console.log(`[telegram] Fetched ${updates.length} pending update(s).`);

  const igcDir = path.join(root, 'igc');
  fs.mkdirSync(igcDir, { recursive: true });

  const saved: string[] = [];
  const replies: string[] = [];
  // Advance the confirmation offset only past updates we fully handled, so a
  // transient download failure retries on the next poll instead of being lost.
  let confirmUpToId: number | null = null;

  for (const update of updates) {
    const msg = update.message;
    // Auth: only accept files from the configured chat. Anything else is
    // acknowledged (confirmed) and ignored.
    const fromAllowed = msg?.chat && String(msg.chat.id) === allowedChatId;
    const doc = msg?.document;
    const extension = path.extname(doc?.file_name?.trim() ?? '').toLowerCase();

    if (!fromAllowed || !doc || (extension !== '.igc' && extension !== '.wpt')) {
      if (msg && !fromAllowed) {
        console.warn(`[telegram] Ignoring message from unauthorized chat ${msg.chat?.id}.`);
      }
      confirmUpToId = update.update_id;
      continue;
    }

    try {
      const name = safeDocumentName(doc.file_name, `upload-${msg?.date ?? doc.file_unique_id}`, extension);
      const content = await downloadDocument(token, doc);
      if (extension === '.wpt') {
        // Parse the entire document before changing the catalog. An invalid
        // upload must not block subsequent documents in the same poll.
        try {
          const points = parseWaypoints(content, name);
          const stats = updateWaypointCatalog(path.join(root, 'waypoints'), points);
          const summary = `${name} — ${stats.added} added, ${stats.merged} merged, ${stats.duplicates} duplicates. ${stats.total} waypoints saved.`;
          replies.push(`📍 ${summary}`);
          console.log(`[telegram] ${summary}`);
        } catch (err) {
          if (!(err instanceof WaypointFormatError)) throw err;
          console.warn(`[telegram] Skipped waypoint file. ${err.message}`);
          replies.push(`⚠️ Skipped waypoint file. ${err.message}`);
        }
        confirmUpToId = update.update_id;
        continue;
      }
      fs.writeFileSync(path.join(igcDir, name), content);
      saved.push(name);
      console.log(`[telegram] Saved igc/${name}`);
      confirmUpToId = update.update_id;

      if (weFlyKey) {
        try {
          const result = await uploadToWeFly(weFlyKey, name, content);
          console.log(
            `[we-fly] ${result.isNew ? 'Uploaded' : 'Already present'}: ${name} (hash=${result.hash})`,
          );
        } catch (err) {
          console.warn(`[we-fly] Mirror failed for ${name}: ${(err as Error).message}`);
        }
      }
    } catch (err) {
      console.error(
        `[telegram] Failed to capture update ${update.update_id}: ${(err as Error).message}. Will retry next poll.`,
      );
      break;
    }
  }

  if (saved.length) replies.unshift(`📥 Received ${saved.length} flight log(s) — ${saved.join(', ')}`);
  return { offset: confirmUpToId == null ? null : confirmUpToId + 1, reply: replies.join('\n').slice(0, 4000) };
}

export async function confirmTelegram(token: string, allowedChatId: string, { offset, reply }: Receipt) {
  if (offset == null) return;
  await tgApi(token, 'getUpdates', { offset, timeout: 0 });
  console.log(`[telegram] Confirmed updates up to ${offset - 1}.`);
  if (reply) await tgApi(token, 'sendMessage', { chat_id: allowedChatId, text: reply });
}

async function main(): Promise<void> {
  const token = requireEnv('TELEGRAM_BOT_TOKEN');
  const chat = requireEnv('TELEGRAM_CHAT_ID');
  const [mode, file] = process.argv.slice(2);
  if (mode === '--confirm' && file) {
    await confirmTelegram(token, chat, JSON.parse(fs.readFileSync(file, 'utf8')));
    return;
  }
  if (mode && (mode !== '--defer-confirm' || !file)) throw new Error('Expected --defer-confirm FILE or --confirm FILE');
  const receipt = await captureTelegram(token, chat, process.env.WE_FLY_CLOUD);
  if (mode === '--defer-confirm') fs.writeFileSync(file, JSON.stringify(receipt));
  else await confirmTelegram(token, chat, receipt);
}

// Only run when invoked directly (`tsx cli/telegram.ts`), not when other
// scripts (e.g. the we-fly dry-run) import uploadToWeFly from this module.
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('Fatal:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
