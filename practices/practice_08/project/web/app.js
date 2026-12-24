'use strict';
const byId = id => document.getElementById(id);
const titleInput = byId('title');
const add = byId('add');
const message = byId('message');
const notice = byId('notice');
const filters = [...document.querySelectorAll('[data-filter]')];
const search = byId('search');
let tasks = [];
let filter = 'all';
let ready = false;
let busy = false;

byId('today').textContent = new Date().toLocaleDateString('ru-RU', {
  day: 'numeric', month: 'long', year: 'numeric'
});

function error(text = '', invalid = false) {
  message.hidden = !text;
  message.className = 'alert alert-danger';
  message.textContent = text;
  titleInput.setAttribute('aria-invalid', String(invalid));
  if (invalid) titleInput.focus();
}

function lock(value) {
  busy = value;
  add.disabled = value || !ready;
  titleInput.readOnly = value;
  for (const button of byId('list').querySelectorAll('button')) button.disabled = value;
}

function render() {
  const count = tasks.filter(task => task.status === 'done').length;
  byId('stats').textContent = ready ? 'Выполнено ' + count + ' из ' + tasks.length : 'Список недоступен';
  byId('bar').style.width = (tasks.length ? count / tasks.length * 100 : 0) + '%';
  filters.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === filter)));
  const query = search.value.trim().toLowerCase();
  const visible = tasks.filter(task => (filter === 'all' || filter === task.status)
    && task.title.toLowerCase().includes(query));
  const empty = byId('empty');
  empty.replaceChildren();
  if (ready && !visible.length) {
    const heading = document.createElement('strong');
    heading.textContent = tasks.length ? 'Ничего не найдено' : 'Задач пока нет';
    empty.append(heading, tasks.length ? 'Измените запрос или выберите другой статус.' : 'Добавьте первую задачу выше.');
  }
  byId('list').replaceChildren(...visible.slice().reverse().map(task => {
    const done = task.status === 'done';
    const item = document.createElement('li');
    item.className = 'list-group-item ' + task.status;
    const toggle = document.createElement('button');
    toggle.className = 'btn';
    toggle.disabled = busy;
    toggle.id = 'task-' + task.id;
    toggle.setAttribute('aria-label', (done ? 'Вернуть в работу ' : 'Завершить ') + task.title);
    toggle.textContent = done ? '✓' : '';
    toggle.onclick = () => update(task.id, done);
    const name = document.createElement('span');
    name.textContent = task.title;
    const badge = document.createElement('b');
    badge.className = 'label';
    badge.textContent = done ? 'Готово' : 'В работе';
    item.append(toggle, name, badge);
    return item;
  }));
}

async function request(path = '', data) {
  const options = data === undefined ? {} : {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(data)
  };
  const response = await fetch('/api/tasks' + path, options);
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

async function load() {
  byId('retry').hidden = true;
  error();
  lock(true);
  byId('stats').textContent = 'Загружаем список…';
  try {
    tasks = await request();
    ready = true;
  } catch {
    error('Не удалось загрузить список. Проверьте соединение.');
    byId('retry').hidden = false;
  } finally {
    lock(false);
    render();
  }
}

async function update(id, done) {
  if (busy) return;
  lock(true);
  error();
  notice.textContent = 'Обновляем статус…';
  try {
    tasks = await request('/' + id + (done ? '/reopen' : '/done'), {});
    notice.textContent = done ? 'Задача снова в работе.' : 'Задача выполнена.';
  } catch {
    notice.textContent = '';
    error('Не удалось изменить статус. Нажмите на кружок ещё раз.');
  } finally {
    lock(false);
    render();
    (byId('task-' + id) || document.querySelector('[aria-pressed=true]')).focus();
  }
}

document.querySelector('form').onsubmit = async event => {
  event.preventDefault();
  if (busy || !ready) return;
  const title = titleInput.value.trim();
  notice.textContent = '';
  if (!title) return error('Введите название задачи.', true);
  if ([...title].length > 120) return error('Сократите название до 120 символов.', true);
  error();
  lock(true);
  add.classList.add('wait');
  add.textContent = 'Сохраняем…';
  try {
    const created = await request('', {title});
    tasks.push(created);
    titleInput.value = search.value = '';
    filter = 'all';
    notice.textContent = 'Задача добавлена.';
    render();
  } catch {
    error('Не удалось сохранить задачу. Проверьте соединение и нажмите «Добавить» ещё раз.');
  } finally {
    add.classList.remove('wait');
    add.textContent = 'Добавить';
    lock(false);
    titleInput.focus();
  }
};
titleInput.oninput = () => { error(); notice.textContent = ''; };
filters.forEach(button => button.onclick = () => { filter = button.dataset.filter; render(); });
search.oninput = render;
byId('retry').onclick = load;
load();
