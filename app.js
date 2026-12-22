import { tokenService, asUser, asFile } from './reference.js';
import express from 'express';
import multer from 'multer';
import swagger from 'swagger-ui-dist';
import { fileTypeFromBuffer } from 'file-type';
import { fileURLToPath } from 'node:url';
import { hashPassword, checkPassword, startSession, sessionHash } from './auth.js';
import { spec } from './openapi.js';

const root = fileURLToPath(new URL('./public/', import.meta.url));

const publicUser = `
  SELECT id, username,
    CASE WHEN avatar IS NOT NULL
      THEN '/api/users/' || id || '/avatar'
    END AS avatarUrl
  FROM users
`;

const videoInfo = `
  SELECT v.id, v.title, v.ownerId, u.username,
    CASE WHEN u.avatar IS NOT NULL
      THEN '/api/users/' || u.id || '/avatar'
    END AS avatarUrl,
    v.size, v.mime, v.uploadedAt,
    '/api/videos/' || v.id || '/file' AS videoUrl,
    '/api/videos/' || v.id || '/download' AS downloadUrl
  FROM videos v
  JOIN users u ON u.id = v.ownerId
`;

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function upload(field, megabytes) {
  return multer({
    limits: {
      fileSize: megabytes * 1024 * 1024,
      files: 1,
      fields: 3,
      fieldSize: 2048,
      parts: 5
    }
  }).single(field);
}

function field(value, label, max, min = 1) {
  if (typeof value !== 'string') {
    fail(400, label + ' is required.');
  }

  const result = label === 'password' ? value : value.trim();

  if (result.length < min || result.length > max) {
    fail(400, label + ' must contain ' + min + ' to ' + max + ' characters.');
  }

  return result;
}

function id(value) {
  if (
    typeof value !== 'string' ||
    !/^[1-9]\d*$/.test(value) ||
    !Number.isSafeInteger(Number(value))
  ) {
    fail(400, 'Invalid ID.');
  }

  return Number(value);
}

async function mediaType(file, supported) {
  if (!file) fail(400, 'Choose a file to upload.');

  let type;
  try {
    type = await fileTypeFromBuffer(file.buffer);
  } catch {
    // An incomplete file may have no recognizable media type.
  }

  if (!type || !supported.includes(type.mime)) {
    fail(415, 'Choose a supported file: ' + supported.join(', '));
  }

  return type.mime;
}

export function createApp(db) {
  const app = express();

  const localFrontends = new Set([
    'http://127.0.0.1:5500',
    'http://localhost:5500'
  ]);

  app.disable('x-powered-by');

  // Handle Live Server requests before authentication and file uploads.
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.vary('Origin');

    const origin = req.get('Origin');

    if (localFrontends.has(origin)) {
      res.set('Access-Control-Allow-Origin', origin);

      if (req.method === 'OPTIONS') {
        res.set(
          'Access-Control-Allow-Methods',
          'GET, HEAD, POST, PUT, PATCH, DELETE'
        );
        res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        return res.sendStatus(204);
      }
    } else if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      origin &&
      (!URL.canParse(origin) || new URL(origin).host !== req.get('Host'))
    ) {
      return res.status(403).json({
        error: 'Use an allowed frontend origin.'
      });
    }

    next();
  });

  const tokens = tokenService(db);

  const reference = (req, res, next) => {
    req.reference = true;
    req.baseAddress =
      process.env.RENDER_EXTERNAL_URL || req.protocol + '://' + req.get('host');

    res.set('Cache-Control', 'no-store');
    next();
  };

  app.use(['/register', '/login', '/files', '/users', '/download'], reference);

  app.use('/files', (req, res, next) => {
    if (req.path === '/my' || req.method !== 'GET') {
      return tokens.verify(req, res, next);
    }

    next();
  });

  app.use(express.json({ limit: '16kb' }));

  app.get('/health', (_req, res) => {
    db.prepare('SELECT 1 FROM users LIMIT 1').get();
    res.json({ status: 'ok' });
  });

  app.get('/', (_req, res) => res.redirect('/html/index.html'));
  app.get('/openapi.json', (_req, res) => res.json(spec));

  app.use(
    '/api-docs/assets',
    express.static(swagger.getAbsoluteFSPath(), { index: false })
  );
  app.use('/api-docs', express.static(root + 'docs'));
  app.use(express.static(root, { index: false }));

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  function requireUser(req, _res, next) {
    if (req.reference && req.userId) return next();

    const session = db.prepare(
      'SELECT userId FROM sessions WHERE tokenHash = ? AND expiresAt > ?'
    ).get(sessionHash(req), Date.now());

    if (!session) fail(401, 'Sign in to continue.');

    req.userId = session.userId;
    next();
  }

  function chooseUpload(normalField, limit) {
    const standard = upload(normalField, limit);
    const compatible = upload('file', limit);

    return (req, res, next) => {
      const handler = req.reference ? compatible : standard;
      return handler(req, res, next);
    };
  }

  function accountResponse(req, res, userId, status) {
    const user = db.prepare(publicUser + ' WHERE id = ?').get(userId);

    if (req.reference) {
      return res.json({
        status: 200,
        message: 'Success',
        token: tokens.issue(user.id),
        data: asUser(user, req.baseAddress)
      });
    }

    res.status(status).json(user);
  }

  app.post(
    ['/register', '/api/auth/register'],
    chooseUpload('avatar', 2),
    async (req, res) => {
      const username = field(req.body?.username, 'username', 50);
      const password = field(req.body?.password, 'password', 128, 8);

      if (req.reference && !/^[a-z0-9]{2,30}$/i.test(username)) {
        fail(400, 'Use 2 to 30 letters or digits for username.');
      }

      if (req.reference && !req.file) {
        fail(400, 'A profile image is required.');
      }

      const mime = req.file
        ? await mediaType(req.file, ['image/png', 'image/jpeg', 'image/webp'])
        : null;

      const hash = await hashPassword(password);
      const result = db.prepare(`
        INSERT INTO users(username, passwordHash, avatar, avatarType)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(username) DO NOTHING
      `).run(username, hash, req.file?.buffer ?? null, mime);

      if (!result.changes) {
        fail(req.reference ? 400 : 409, 'This username is already taken.');
      }

      startSession(db, req, res, result.lastInsertRowid);
      accountResponse(req, res, result.lastInsertRowid, 201);
    }
  );

  app.post(['/login', '/api/auth/login'], async (req, res) => {
    const username = field(req.body?.username, 'username', 50);
    const password = field(req.body?.password, 'password', 128);

    const user = db.prepare(
      'SELECT id, passwordHash FROM users WHERE username = ?'
    ).get(username);

    if (!user || !await checkPassword(password, user.passwordHash)) {
      fail(req.reference ? 400 : 401, 'Incorrect username or password.');
    }

    startSession(db, req, res, user.id);
    accountResponse(req, res, user.id, 200);
  });

  app.post('/api/auth/logout', (req, res) => {
    db.prepare('DELETE FROM sessions WHERE tokenHash = ?').run(sessionHash(req));
    res.clearCookie('video_session', { path: '/' }).sendStatus(204);
  });

  app.get('/api/auth/me', requireUser, (req, res) => {
    res.json(db.prepare(publicUser + ' WHERE id = ?').get(req.userId));
  });

  app.get('/users', (req, res) => {
    const users = db.prepare(publicUser + ' ORDER BY username').all();

    res.json({
      status: 200,
      message: 'Success',
      data: users.map(row => asUser(row, req.baseAddress))
    });
  });

  app.get('/api/users', (_req, res) => {
    res.json(db.prepare(publicUser + ' ORDER BY username').all());
  });

  app.get('/api/users/:id/avatar', (req, res) => {
    const row = db.prepare(
      'SELECT avatar, avatarType FROM users WHERE id = ?'
    ).get(id(req.params.id));

    if (!row?.avatar) fail(404, 'Avatar not found.');

    res.type(row.avatarType).send(Buffer.from(row.avatar));
  });

  app.get(['/files', '/files/my'], (req, res) => {
    const mine = req.path === '/files/my';

    const rows = mine
      ? db.prepare(videoInfo + ' WHERE v.ownerId = ? ORDER BY v.id DESC').all(req.userId)
      : db.prepare(videoInfo + ' ORDER BY v.id DESC').all();

    res.json({
      status: 200,
      message: 'Success',
      data: rows.map(row => asFile(row, req.baseAddress))
    });
  });

  app.get('/api/videos', (req, res) => {
    const filters = [];
    const params = [];

    if (req.query.q) {
      filters.push('instr(lower(v.title), lower(?)) > 0');
      params.push(field(req.query.q, 'q', 200));
    }

    if (req.query.userId !== undefined) {
      filters.push('v.ownerId = ?');
      params.push(id(req.query.userId));
    }

    const where = filters.length ? ' WHERE ' + filters.join(' AND ') : '';
    res.json(db.prepare(videoInfo + where + ' ORDER BY v.id DESC').all(...params));
  });

  app.post(
    ['/files', '/api/videos'],
    requireUser,
    chooseUpload('video', 32),
    async (req, res) => {
      const title = req.reference
        ? field(req.body?.videoInput, 'videoInput', 100, 2)
        : field(req.body?.title, 'title', 200);

      const mime = await mediaType(req.file, [
        'video/mp4',
        'video/webm',
        'video/quicktime'
      ]);

      const result = db.prepare(`
        INSERT INTO videos(ownerId, title, mime, size, uploadedAt, file)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        req.userId,
        title,
        mime,
        req.file.size,
        new Date().toISOString(),
        req.file.buffer
      );

      const row = db.prepare(videoInfo + ' WHERE v.id = ?').get(result.lastInsertRowid);

      if (req.reference) {
        return res.json({
          status: 200,
          message: 'Uploaded',
          data: asFile(row, req.baseAddress)
        });
      }

      res.location('/api/videos/' + result.lastInsertRowid).status(201).json(row);
    }
  );

  function requireOwner(req, _res, next) {
    const row = db.prepare(
      'SELECT ownerId FROM videos WHERE id = ?'
    ).get(id(req.params.id));

    if (!row) fail(404, 'Video not found.');
    if (row.ownerId !== req.userId) fail(403, 'Only the owner can change this video.');

    next();
  }

  app.get('/api/videos/:id', (req, res) => {
    const video = db.prepare(videoInfo + ' WHERE v.id = ?').get(id(req.params.id));
    if (!video) fail(404, 'Video not found.');
    res.json(video);
  });

  function fileId(req, _res, next) {
    req.params.id = String(req.body?.fileId);
    next();
  }

  app.put('/files', fileId, requireOwner, (req, res) => {
    const title = field(req.body?.value, 'value', 100, 2);

    db.prepare('UPDATE videos SET title = ? WHERE id = ?').run(title, req.params.id);
    const row = db.prepare(videoInfo + ' WHERE v.id = ?').get(req.params.id);

    res.json({
      status: 200,
      message: 'Updated',
      data: asFile(row, req.baseAddress)
    });
  });

  app.delete('/files', fileId, requireOwner, (req, res) => {
    db.prepare('DELETE FROM videos WHERE id = ?').run(req.params.id);
    res.json({ status: 200, message: 'Deleted', data: null });
  });

  app.get('/download/:fileName', (req, res) => {
    const match = /^(\d+)\.(mp4|webm|mov)$/.exec(req.params.fileName);

    if (!match || !db.prepare('SELECT id FROM videos WHERE id = ?').get(id(match[1]))) {
      fail(404, 'File not found.');
    }

    res.redirect('/api/videos/' + match[1] + '/download');
  });

  app.patch('/api/videos/:id', requireUser, requireOwner, (req, res) => {
    const title = field(req.body?.title, 'title', 200);
    db.prepare('UPDATE videos SET title = ? WHERE id = ?').run(title, req.params.id);
    res.json(db.prepare(videoInfo + ' WHERE v.id = ?').get(req.params.id));
  });

  app.delete('/api/videos/:id', requireUser, requireOwner, (req, res) => {
    db.prepare('DELETE FROM videos WHERE id = ?').run(req.params.id);
    res.sendStatus(204);
  });

  app.get(['/api/videos/:id/file', '/api/videos/:id/download'], (req, res) => {
    const videoId = id(req.params.id);
    const video = db.prepare('SELECT mime, size FROM videos WHERE id = ?').get(videoId);

    if (!video) fail(404, 'Video not found.');

    res.type(video.mime).set('Accept-Ranges', 'bytes');

    if (req.path.endsWith('/download')) {
      const extensions = {
        'video/mp4': 'mp4',
        'video/webm': 'webm',
        'video/quicktime': 'mov'
      };
      const ext = extensions[video.mime];
      res.set('Content-Disposition', 'attachment; filename="video-' + videoId + '.' + ext + '"');
    }

    let start = 0;
    let end = video.size - 1;

    if (req.headers.range) {
      const ranges = req.range(video.size, { combine: true });

      if (Array.isArray(ranges) && ranges.type === 'bytes' && ranges.length === 1) {
        ({ start, end } = ranges[0]);
        res.status(206).set('Content-Range', `bytes ${start}-${end}/${video.size}`);
      } else if (ranges === -1) {
        return res.status(416).set('Content-Range', 'bytes */' + video.size).end();
      }
    }

    const length = end - start + 1;
    res.set('Content-Length', String(length));

    if (req.method === 'HEAD') return res.end();

    const row = db.prepare(
      'SELECT substr(file, ?, ?) AS chunk FROM videos WHERE id = ?'
    ).get(start + 1, length, videoId);

    res.end(row.chunk);
  });

  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found.' });
  });

  app.use((error, req, res, _next) => {
    if (req.reference) {
      const status = error instanceof multer.MulterError
        ? (error.code === 'LIMIT_FILE_SIZE' ? 413 : 400)
        : error.status || 500;

      return res.status(status).json({
        status,
        message: status >= 500 ? 'Internal server error.' : error.message,
        data: null,
        token: null
      });
    }

    if (error instanceof multer.MulterError) {
      return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
        error: error.message
      });
    }

    const status = error.status ?? 500;
    if (status >= 500) console.error(error);

    res.status(status).json({
      error: status >= 500 ? 'Internal server error.' : error.message
    });
  });

  return app;
}
