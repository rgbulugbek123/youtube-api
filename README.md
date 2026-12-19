# Video API

A JavaScript backend and four connected pages for registering, signing in, browsing members and managing your uploaded videos. Built with Express, SQLite and Swagger UI.

## Deploy from the Render screen

1. Extract the ZIP. Put the contents of the video-api folder in a GitHub repository. You should see package.json, server.js and render.yaml at the top of the repository. A private repository works.
2. In Render choose **New → Web Service → Git Provider → GitHub**. Connect the repository and select its branch.
3. Choose **Node**, leave **Root Directory** empty, set **Build Command** to `npm ci` and **Start Command** to `npm start`. Set **Health Check Path** to `/health`.
4. For persistent accounts and videos, choose a paid web service and add a 1 GB disk under **Advanced** at `/var/data`. Only proceed with deployment if the displayed cost works for you. Render supplies the port and the app automatically uses the disk, binds on all interfaces and sets secure session cookies.
5. Click **Deploy Web Service**. When it is live, append `/api-docs/` to the assigned HTTPS URL. The home page with the video feed is at `/`.

**Free practice option.** For temporary Swagger practice, select Free, omit the disk, and add the environment variable `DATABASE_PATH=./data/video-api.sqlite`. Accounts, sessions and files can disappear on restart or redeploy.

**Blueprint option.** The included render.yaml configures the paid persistent setup when you choose New → Blueprint. The Web Service screen above uses the values you enter manually.

**Try it in Swagger.** Execute POST /register with a 2–30 character alphanumeric username, a password of at least 8 characters and a profile image in the file field. Copy the token from the response. Click Authorize, paste the token alone and confirm. Under Files, try POST /files with a title in videoInput and a video in file. GET /files/my returns your uploads. Use fileId from the response for PUT /files or DELETE /files. The bundled HTML pages use separate cookie-based /api routes backed by the same users and videos.

## Run locally

Install Node.js 24 or newer. From the extracted video-api directory run:

```sh
npm ci
npm start
```

Open http://127.0.0.1:3000 for the site, or http://127.0.0.1:3000/api-docs/ for interactive requests. Use the same hostname throughout so the browser can reuse your sign-in cookie. The OpenAPI definition is at /openapi.json. Run `npm test` for the API checks.

## First upload

1. Choose **Account**, enter a username and a password of at least eight characters, and optionally choose a PNG, JPEG or WebP avatar of up to 2 MiB.
2. Register to open the upload page. Choose a title and an MP4, WebM or MOV file up to 32 MiB. The browser must support the video's codec for inline playback.
3. Return home to see the upload. Search by title, select a member, play a video, or use its download link.
4. Choose **Upload** to rename or delete your own videos. Logging out also invalidates the session on the server.

The database starts empty. Accounts, uploaded bytes, titles and sessions are saved in data/video-api.sqlite. Stop the server before copying the data directory for a backup. DATABASE_PATH sets a different database file, PORT selects the port, and HOST selects the listening interface (default 127.0.0.1). For a hosted HTTPS service use a persistent disk for the database, HOST=0.0.0.0 and COOKIE_SECURE=true. The project is intended for local practice.

## Calling the server from JavaScript

The supplied pages and API share one origin. Open the site through the running server. The browser sends the session cookie automatically after registration or login.

```js
const response = await fetch('/api/videos?q=football');
const videos = await response.json();
console.log(videos);
```

For the admin upload form, send the actual File from the file input. The browser adds the multipart boundary when it builds the request.

```js
const data = new FormData();
data.append('title', document.querySelector('#videoInput').value);
data.append('video', document.querySelector('#uploadInput').files[0]);

const response = await fetch('/api/videos', { method: 'POST', body: data });
const result = await response.json();
if (!response.ok) throw new Error(result.error);
console.log(result.videoUrl);
```

## Main files

- server.js starts the listener. app.js handles requests and authorization.
- database.js defines the SQLite tables. auth.js hashes passwords and manages sessions.
- openapi.js describes the API used by Swagger.
- public/html contains the four integrated pages. public/js contains their fetch calls. public/css/app.css supplies standalone styling because the original styles and image assets were not included.
