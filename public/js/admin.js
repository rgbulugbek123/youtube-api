import { api, json, element } from './api.js';
const message = document.querySelector('#message');
const form = document.querySelector('#videoForm');
const list = document.querySelector('#videosList');
let user;
function report(error) {
  if (error.status === 401) return location.replace('/html/login.html');
  message.textContent = error.message;
}
async function refresh() {
  const videos = await api('/videos?userId=' + user.id);
  list.replaceChildren();
  if (!videos.length) list.append(element('li', 'Your uploaded videos will appear here.'));
  for (const video of videos) {
    const row = element('li');
    const player = element('video');
    player.controls = true; player.preload = 'metadata'; player.src = video.videoUrl;
    const title = element('input');
    title.value = video.title; title.maxLength = 200; title.setAttribute('aria-label', 'Video title');
    const save = element('button', 'Save title');
    save.onclick = async () => {
      try {
        const updated = await api('/videos/' + video.id, json('PATCH', { title: title.value }));
        title.value = updated.title;
        message.textContent = 'Title saved.';
      } catch (error) { report(error); }
    };
    const remove = element('button', 'Delete');
    remove.onclick = async () => {
      if (!confirm('Delete this video?')) return;
      try { await api('/videos/' + video.id, { method: 'DELETE' }); await refresh(); message.textContent = 'Video deleted.'; }
      catch (error) { report(error); }
    };
    row.append(player, title, save, remove); list.append(row);
  }
}
form.onsubmit = async event => {
  event.preventDefault();
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  const data = new FormData();
  data.append('title', document.querySelector('#videoInput').value);
  data.append('video', document.querySelector('#uploadInput').files[0]);
  message.textContent = 'Uploading…';
  try { await api('/videos', { method: 'POST', body: data }); form.reset(); await refresh(); message.textContent = 'Video uploaded.'; }
  catch (error) { report(error); }
  finally { submit.disabled = false; }
};
document.querySelector('#logoutBtn').onclick = async () => {
  try { await api('/auth/logout', { method: 'POST' }); location.replace('/html/login.html'); }
  catch (error) { report(error); }
};
try { user = await api('/auth/me'); await refresh(); } catch (error) { report(error); }
