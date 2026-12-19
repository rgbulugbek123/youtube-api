import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';

export function tokenService(db) {
  db.exec('CREATE TABLE IF NOT EXISTS signing_keys (id INTEGER PRIMARY KEY, secret TEXT NOT NULL)');
  db.prepare('INSERT OR IGNORE INTO signing_keys VALUES (1, ?)').run(randomBytes(48).toString('hex'));
  const { secret } = db.prepare('SELECT secret FROM signing_keys WHERE id = 1').get();
  return {
    issue(id) { return jwt.sign({}, secret, { subject: String(id), expiresIn: '7d', algorithm: 'HS256' }); },
    verify(req, res, next) {
      const token = /^Bearer (\S+)$/i.exec(req.get('Authorization') || '')?.[1];
      try {
        req.userId = Number(jwt.verify(token, secret, { algorithms: ['HS256'] }).sub);
      } catch {
        return res.status(403).json({ status: 403, message: 'A valid bearer token is required.', data: null, token: null });
      }
      next();
    }
  };
}
export function asUser(row, base) {
  return { userId: row.id, username: row.username, profileImg: row.avatarUrl ? base + row.avatarUrl : null };
}
export function asFile(row, base) {
  const date = new Date(row.uploadedAt);
  const ext = { 'video/webm': 'webm', 'video/mp4': 'mp4', 'video/quicktime': 'mov' }[row.mime];
  return { fileId: row.id, videoInput: row.title, viewFile: base + row.videoUrl,
    downloadLink: base + '/download/' + row.id + '.' + ext, size: Math.ceil(row.size / 1048576),
    time: date.toISOString().slice(11, 16), data: date.toLocaleDateString('en-US', { timeZone: 'UTC' }),
    user: asUser({ ...row, id: row.ownerId }, base) };
}
