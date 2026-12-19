import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const derive = promisify(scrypt);
const lifetime = 7 * 24 * 60 * 60 * 1000;
const digest = value => createHash('sha256').update(value).digest('hex');

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await derive(password, salt, 64);
  return salt + '.' + key.toString('hex');
}
export async function checkPassword(password, stored) {
  const [salt, hex] = stored.split('.');
  const key = await derive(password, salt, 64);
  return timingSafeEqual(key, Buffer.from(hex, 'hex'));
}
export function sessionHash(req) {
  const token = /(?:^|;\s*)video_session=([a-f0-9]{64})(?:;|$)/.exec(req.get('Cookie') || '')?.[1];
  return token ? digest(token) : '';
}
export function startSession(db, req, res, userId) {
  const token = randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expiresAt <= ? OR tokenHash = ?').run(Date.now(), sessionHash(req));
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(token), userId, Date.now() + lifetime);
  res.cookie('video_session', token, { httpOnly: true, sameSite: 'lax', secure: (process.env.COOKIE_SECURE ?? process.env.RENDER) === 'true',
    path: '/', maxAge: lifetime });
}
