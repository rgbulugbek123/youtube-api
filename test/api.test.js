import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { openDatabase } from '../database.js';
import { createApp } from '../app.js';

test('account, avatar, session, video ownership, range requests and persistence', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'video-api-'));
  const filename = join(dir, 'api.sqlite');
  let db, server, base;
  async function start() {
    db = openDatabase(filename);
    server = createApp(db).listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port;
  }
  async function stop() {
    await new Promise(resolve => server.close(resolve)); db.close();
  }
  await start();
  t.after(async () => { await stop(); await rm(dir, { recursive: true, force: true }); });
  const req = (path, options) => fetch(base + path, options);
  const json = (method, body, cookie = '') => ({ method, headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) });
  const clip = await readFile(new URL('./fixtures/clip.webm', import.meta.url));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
  const register = async name => {
    const data = new FormData();
    data.set('username', name); data.set('password', 'practice-pass'); data.set('avatar', new Blob([png]), 'avatar.png');
    return req('/api/auth/register', { method: 'POST', body: data });
  };
  const first = await register('Alice');
  assert.equal(first.status, 201);
  const alice = await first.json();
  const cookie = first.headers.get('set-cookie').split(';')[0];
  assert.deepEqual(Buffer.from(await (await req(alice.avatarUrl)).arrayBuffer()), png);
  assert.equal((await register('alice')).status, 409);
  assert.equal((await req('/api/auth/login', json('POST', { username: 'Alice', password: 'wrong' }))).status, 401);
  assert.equal((await req('/api/videos', { method: 'POST' })).status, 401);
  const upload = new FormData(); upload.set('title', 'File test'); upload.set('video', new Blob([clip]), 'example.webm');
  const added = await req('/api/videos', { method: 'POST', body: upload, headers: { cookie } });
  assert.equal(added.status, 201);
  const video = await added.json();
  assert.equal(video.ownerId, alice.id);
  assert.equal(video.size, clip.length);
  const path = '/api/videos/' + video.id;
  const bob = await register('Bob');
  const bobCookie = bob.headers.get('set-cookie').split(';')[0];
  assert.equal((await req(path, json('PATCH', { title: 'Wrong owner' }, bobCookie))).status, 403);
  assert.equal((await req(path, { method: 'DELETE', headers: { cookie: bobCookie } })).status, 403);
  assert.deepEqual(await (await req('/api/videos?userId=' + (await bob.json()).id)).json(), []);
  assert.equal((await req(path, json('PATCH', { title: 'Renamed video' }, cookie))).status, 200);
  assert.equal((await (await req('/api/videos?q=NAMED&userId=' + alice.id)).json())[0].title, 'Renamed video');
  await stop(); await start();
  assert.equal((await (await req('/api/auth/me', { headers: { cookie } })).json()).id, alice.id);
  const range = await req(video.videoUrl, { headers: { Range: 'bytes=1-8' } });
  assert.equal(range.status, 206);
  assert.deepEqual(Buffer.from(await range.arrayBuffer()), clip.subarray(1, 9));
  assert.equal((await req(video.videoUrl, { headers: { Range: 'bytes=99999999-' } })).status, 416);
  const full = await req(video.downloadUrl);
  assert.match(full.headers.get('content-disposition'), /attachment/);
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), clip);
  await req('/api/auth/logout', { method: 'POST', headers: { cookie } });
  assert.equal((await req(path, { method: 'DELETE', headers: { cookie } })).status, 401);
  const login = await req('/api/auth/login', json('POST', { username: 'Alice', password: 'practice-pass' }));
  assert.equal(login.status, 200);
  assert.equal((await req(path, { method: 'DELETE', headers: { cookie: login.headers.get('set-cookie').split(';')[0] } })).status, 204);
  assert.equal((await req(video.videoUrl)).status, 404);
  assert.deepEqual(await (await req('/api/videos')).json(), []);
});
