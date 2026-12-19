import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createApp } from '../app.js';
import { openDatabase } from '../database.js';

test('Swagger registration, login, bearer upload, download, rename and delete', async t => {
  const db = openDatabase(':memory:');
  const server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const send = (path, options) => fetch(base + path, options);
  const form = new FormData();
  form.set('username', 'DemoMember');
  form.set('password', 'practice-test');
  form.set('file', new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')]), 'avatar.png');
  const registered = await (await send('/register', { method: 'POST', body: form })).json();
  assert.equal(registered.status, 200);
  assert.ok(registered.token);
  const login = await (await send('/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'DemoMember', password: 'practice-test' }) })).json();
  const headers = { Authorization: 'Bearer ' + login.token };
  assert.equal((await send('/files/my')).status, 403);
  assert.equal((await (await send('/users')).json()).data[0].userId, registered.data.userId);
  const bytes = await readFile(new URL('./fixtures/clip.webm', import.meta.url));
  const video = new FormData();
  video.set('videoInput', 'First upload'); video.set('file', new Blob([bytes]), 'clip.webm');
  const added = await (await send('/files', { method: 'POST', headers, body: video })).json();
  assert.equal(added.status, 200);
  assert.equal(added.data.videoInput, 'First upload');
  const fileId = added.data.fileId;
  for (const path of ['/files', '/files/my']) {
    assert.equal((await (await send(path, { headers })).json()).data[0].fileId, fileId);
  }
  // Read the returned pathname against this test listener even when Render supplies its public origin.
  const download = await send(new URL(added.data.downloadLink).pathname);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);
  const change = method => send('/files', { method, headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileId, value: 'Edited' }) });
  assert.equal((await (await change('PUT')).json()).data.videoInput, 'Edited');
  assert.equal((await (await change('DELETE')).json()).status, 200);
  assert.deepEqual((await (await send('/files')).json()).data, []);
});
