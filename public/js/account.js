import { api, json } from './api.js';
const form = document.querySelector('.site-form');
const username = document.querySelector('#usernameInput');
const password = document.querySelector('#passwordInput');
const avatar = document.querySelector('#uploadInput');
const show = document.querySelector('#showButton');
const message = document.querySelector('#message');
show.onclick = () => {
  password.type = password.type === 'password' ? 'text' : 'password';
  show.textContent = password.type === 'password' ? 'Show' : 'Hide';
  show.setAttribute('aria-label', show.textContent + ' password');
};
form.onsubmit = async event => {
  event.preventDefault();
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  message.textContent = '';
  try {
    if (avatar) {
      const data = new FormData();
      data.append('username', username.value);
      data.append('password', password.value);
      if (avatar.files[0]) data.append('avatar', avatar.files[0]);
      await api('/auth/register', { method: 'POST', body: data });
    } else {
      await api('/auth/login', json('POST', { username: username.value, password: password.value }));
    }
    location.assign('/html/admin.html');
  } catch (error) { message.textContent = error.message; }
  finally { submit.disabled = false; }
};
