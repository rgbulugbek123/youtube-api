import { api, element } from './api.js';
const list = document.querySelector('#list1');
const menu = document.querySelector('.navbar-list');
const search = document.querySelector('#inputSearch');
const message = document.querySelector('#message');
let selected = '';
let revision = 0;
function avatar(url) {
  const img = element('img'); img.src = url; img.alt = ''; img.className = 'avatar-img'; return img;
}
async function refresh() {
  const current = ++revision;
  const query = new URLSearchParams();
  if (selected) query.set('userId', selected);
  if (search.value.trim()) query.set('q', search.value.trim());
  try {
    const videos = await api('/videos?' + query);
    if (current !== revision) return;
    list.replaceChildren();
    const suggestions = document.querySelector('#datalist');
    suggestions.replaceChildren();
    message.textContent = videos.length ? '' : 'No videos found.';
    for (const video of videos) {
      const option = element('option'); option.value = video.title; suggestions.append(option);
      const card = element('li'); card.className = 'iframe';
      const player = element('video'); player.controls = true; player.preload = 'metadata'; player.src = video.videoUrl;
      const footer = element('div'); footer.className = 'iframe-footer';
      if (video.avatarUrl) footer.append(avatar(video.avatarUrl));
      const detail = element('div'); detail.className = 'iframe-footer-text';
      const name = element('h2', video.username); name.className = 'channel-name';
      const title = element('h3', video.title); title.className = 'iframe-title';
      const date = element('time', new Date(video.uploadedAt).toLocaleString()); date.dateTime = video.uploadedAt;
      const download = element('a', 'Download (' + (video.size / 1024 / 1024).toFixed(2) + ' MiB)');
      download.href = video.downloadUrl; download.download = ''; download.className = 'download';
      detail.append(name, title, date, download); footer.append(detail); card.append(player, footer); list.append(card);
    }
  } catch (error) { if (current === revision) message.textContent = error.message; }
}
function selectMember(value, item) {
  selected = value;
  menu.querySelector('.active')?.classList.remove('active');
  item.classList.add('active'); refresh();
}
const home = document.querySelector('#homeButton');
home.querySelector('a').onclick = event => { event.preventDefault(); selectMember('', home); };
document.querySelector('.toggle-menu').onclick = () => {
  const sidebar = document.querySelector('.left-menu-wrapper'); sidebar.hidden = !sidebar.hidden;
};
document.querySelector('.search-box').onsubmit = event => { event.preventDefault(); refresh(); };
try {
  const users = await api('/users');
  for (const user of users) {
    const item = element('li'); item.className = 'channel';
    const button = element('button');
    if (user.avatarUrl) button.append(avatar(user.avatarUrl));
    button.append(document.createTextNode(user.username));
    button.onclick = () => selectMember(String(user.id), item);
    item.append(button); menu.append(item);
  }
  await refresh();
  try {
    const user = await api('/auth/me');
    const account = document.querySelector('#list'); account.href = '/html/admin.html'; account.textContent = user.username;
  } catch (error) { if (error.status !== 401) throw error; }
} catch (error) { message.textContent = error.message; }
