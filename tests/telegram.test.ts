import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { captureTelegram, confirmTelegram } from '../cli/telegram';
import { readWaypoints } from '../cli/waypoints';

const header = 'OziExplorer Waypoint File Version 1.1\nWGS 84\nReserved 2\nReserved 3\n';

function bot(t: TestContext, documents: { name: string; content: string; chat?: number }[]) {
  const root = mkdtempSync(path.join(tmpdir(), 'pglog-telegram-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const downloads: number[] = [], confirmations: number[] = [], replies: string[] = [], mirrors: string[] = [];
  const updates = documents.map(({ name, chat }, i) => ({
    update_id: 100 + i,
    message: { chat: { id: chat ?? 7 }, document: { file_id: String(i), file_unique_id: String(i), file_name: name } },
  }));
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://we-fly.cloud/')) {
      const file = (init?.body as FormData).get('file') as File;
      mirrors.push(file.name);
      return Response.json({ data: { isNew: true, hash: 'mock' } });
    }
    const body = JSON.parse(String(init?.body ?? '{}'));
    if (url.endsWith('/getUpdates')) {
      if (body.offset != null) confirmations.push(body.offset);
      return Response.json({ ok: true, result: updates.filter(u => u.update_id >= (body.offset ?? 0)) });
    }
    if (url.endsWith('/getFile')) return Response.json({ ok: true, result: { file_path: body.file_id } });
    if (url.endsWith('/sendMessage')) {
      assert.equal(body.chat_id, '7');
      replies.push(body.text);
      return Response.json({ ok: true, result: {} });
    }
    if (!url.startsWith('https://api.telegram.org/file/')) throw new Error('Unexpected request');
    const index = Number(url.split('/').at(-1));
    downloads.push(index);
    const content = documents[index].content;
    return content === 'offline' ? new Response(null, { status: 503 }) : new Response(content);
  });
  return {
    root, downloads, confirmations, replies, mirrors,
    capture: () => captureTelegram('mock', '7', 'mock-key', root),
    catalog: () => readWaypoints(path.join(root, 'waypoints')),
  };
}

test('Telegram merges matching WPT files, isolates rejected files and only mirrors IGC logs', async t => {
  const files = bot(t, [
    { name: 'private.wpt', content: header + '1,PRIVATE,0,0', chat: 9 },
    { name: 'notes.txt', content: 'ignored' },
    { name: 'bad.wpt', content: header + '1,PARTIAL,2,2\n2,OOPS,92,1' },
    { name: 'region.WPT', content: header + '1,RIDGE,34,-119' },
    { name: 'region.WPT', content: header + '1,PEAK,34.0001,-119,,0,1,3,0,65535,The Peak\n2,LAND,34.2,-119' },
    { name: '../test.igc', content: 'flight log' },
  ]);
  const receipt = await files.capture();
  assert.deepEqual(files.downloads, [2, 3, 4, 5]);
  assert.deepEqual(files.mirrors, ['test.igc']);
  assert.deepEqual(readdirSync(path.join(files.root, 'igc')), ['test.igc']);
  assert.equal(readFileSync(path.join(files.root, 'igc/test.igc'), 'utf8'), 'flight log');
  assert.deepEqual(files.catalog(), [
    { code: 'RIDGE', name: 'The Peak', lat: 34, lon: -119 },
    { code: 'LAND', name: 'LAND', lat: 34.2, lon: -119 },
  ]);
  assert.deepEqual(files.confirmations, []);
  assert.deepEqual(files.replies, []);
  await confirmTelegram('mock', '7', receipt);
  assert.deepEqual(files.confirmations, [106]);
  assert.match(files.replies[0], /bad.wpt at line 6/);
  assert.match(files.replies[0], /1 added, 1 merged, 0 duplicates/);
  assert.match(files.replies[0], /test.igc/);
});

test('Telegram imports Bir-style files with two identical unnamed waypoints at the end', async t => {
  const content = header + '1,B02,32.065170,76.726830\n' +
    '20,,32.036270,76.712330,,0,1,3,0,65535,,0,0,400,4622,6,0,17\n' +
    '21,,32.036270,76.712330,,0,1,3,0,65535,,0,0,400,4622,6,0,17\n';
  const files = bot(t, [{ name: 'Bir.wpt', content }]);
  assert.match((await files.capture()).reply, /2 added, 0 merged, 1 duplicates/);
  assert.match((await files.capture()).reply, /0 added, 0 merged, 3 duplicates/);
  assert.equal(files.catalog().length, 2);
});

test('a failed push can replay the same upload, and a failed download stays pending', async t => {
  const files = bot(t, [
    { name: 'first.wpt', content: header + '1,START,34,-119' },
    { name: 'later.wpt', content: 'offline' },
    { name: 'last.wpt', content: header + '1,LAST,35,-119' },
  ]);
  const first = await files.capture();
  assert.equal(first.offset, 101);
  const retry = await files.capture();
  assert.match(retry.reply, /0 added, 0 merged, 1 duplicates/);
  assert.deepEqual(files.downloads, [0, 1, 0, 1]);
  assert.equal(files.catalog().length, 1);
  assert.deepEqual(files.mirrors, []);
  await confirmTelegram('mock', '7', retry);
  assert.deepEqual(files.confirmations, [101]);
});
