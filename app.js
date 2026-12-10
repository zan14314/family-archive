import {$, element, uncertain} from './ui.js';
import {FamilyGraph} from './graph.js?v=3';

const themeKey = 'family-archive-theme';
const themeButton = $('theme');

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeButton.setAttribute('aria-pressed', String(theme === 'dark'));
}

try {
  setTheme(localStorage.getItem(themeKey) === 'dark' ? 'dark' : 'light');
} catch {
  setTheme('light');
}
themeButton.onclick = () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  setTheme(theme);
  try { localStorage.setItem(themeKey, theme); } catch {}
};

const labels = {
  document: 'Семейный документ', verified: 'Проверенный источник', family: 'Семейное свидетельство',
  inferred: 'Косвенный вывод', hypothesis: 'Гипотеза', lead: 'Поисковая зацепка',
};
const normalize = value => value.toLocaleLowerCase('ru').replaceAll('ё', 'е');
const search = $('search');
const results = $('searchResults');
const panel = $('profile');
const content = $('profileContent');
let archive, people, matches = [], active = -1, pending, selected;

const graph = new FamilyGraph({choose});

function closeProfile() {
  pending?.abort();
  selected = null;
  panel.hidden = true;
  graph.select();
}

function section(title) {
  const block = element('section', '', content);
  element('h3', title, block);
  return block;
}

function sourceLink(parent, text, url) {
  const link = element('a', text, parent);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function localPath(path) {
  return './' + path.split('/').map(encodeURIComponent).join('/');
}

function localMedia(parent, path, caption) {
  const link = sourceLink(parent, '', localPath(path));
  link.className = 'media-item';
  const image = element('img', '', link);
  image.src = localPath(path);
  image.alt = caption;
  image.loading = 'lazy';
  element('span', caption, link);
}

function citations(parent, record, sources) {
  for (const note of record.citations || []) {
    const source = sources[note.source];
    const title = [source.title, note.page].filter(Boolean).join(' · ');
    const line = element('small', '', parent);
    if (source.url) sourceLink(line, title, source.url);
    else line.textContent = title;
  }
}

function claims(title, records, sources) {
  if (!records?.length) return;
  const list = element('ul', '', section(title));
  for (const record of records) {
    const row = element('li', '', list);
    if (typeof record === 'string') {
      row.textContent = record;
      continue;
    }
    element('p', [record.date, record.text].filter(Boolean).join(' · '), row);
    if (record.status) element('small', labels[record.status], row);
    citations(row, record, sources);
    if (record.path) localMedia(row, record.path, 'Оригинал документа');
    if (record.url) sourceLink(row, 'Открыть документ', record.url);
  }
}

function renderFamily(person, relationships, unions, sources) {
  const family = relationships.map(edge => edge.parent === person.id
    ? [edge.child, 'Ребёнок', edge] : [edge.parent, 'Родитель', edge]);
  for (const union of unions) family.push([union.a === person.id ? union.b : union.a, 'Брак или союз', union]);
  if (!family.length) return;
  const list = element('ul', '', section('Семья'));
  list.className = 'family-list';
  for (const [id, role, record] of family) {
    const row = element('li', '', list);
    const control = element('button', '', row);
    control.type = 'button';
    element('span', people.get(id).name, control);
    element('small', [role, labels[record.status]].filter(Boolean).join(' · '), control);
    if (record.note) element('p', record.note, row).className = 'relation-note';
    citations(row, record, sources);
    control.onclick = () => choose(id, {reveal: true, focus: true});
  }
}

function renderProfile({person, relationships, unions, sources}) {
  content.replaceChildren();
  if (person.role) element('p', person.role, content).className = 'profile-role';
  if (person.status) element('p', labels[person.status], content).className = 'profile-status';

  if (person.media?.length) {
    const block = section('Фотографии');
    for (const item of person.media) {
      if (item.path) localMedia(block, item.path, item.caption);
      else if (item.data) {
        const image = element('img', '', block);
        image.src = item.data;
        image.alt = item.caption;
        image.loading = 'lazy';
        element('small', item.caption, block);
      } else if (item.url) sourceLink(block, item.caption, item.url);
      const details = [item.date, item.origin, item.rights, item.identityNote].filter(Boolean).join(' · ');
      if (details) element('small', details, block);
    }
  }
  if (person.biography) element('p', person.biography, section('Биография'));
  claims(person.biography ? 'Биографические сведения' : 'Биография', person.facts, sources);
  claims('Хронология', person.events, sources);
  claims('Награды и достижения', person.awards, sources);
  renderFamily(person, relationships, unions, sources);
  claims('Варианты имени', person.aliases, sources);
  claims('Документы', person.documents, sources);

  const originals = new Map();
  for (const source of Object.values(sources)) {
    for (const file of source.files || []) originals.set(file, source.title);
  }
  if (originals.size) {
    const gallery = element('div', '', section('Семейные оригиналы'));
    gallery.className = 'media-grid';
    for (const [file, title] of originals) localMedia(gallery, file, title);
  }
  if (Object.keys(sources).length) {
    const list = element('ul', '', section('Источники'));
    for (const source of Object.values(sources)) {
      const row = element('li', '', list);
      if (source.url) sourceLink(row, source.title, source.url);
      else element('span', source.title, row);
      const detail = [labels[source.kind], source.note].filter(Boolean).join(' · ');
      if (detail) element('small', detail, row);
    }
  }
  claims('Что нужно уточнить', person.todo, sources);
}

async function choose(id, {reveal = false, focus = false} = {}) {
  const person = people.get(id);
  if (!person) return;
  selected = id;
  search.value = '';
  closeSearch();
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  graph.select(id);
  $('profileBranch').textContent = archive.branches[person.branch];
  $('profileTitle').textContent = person.name;
  $('profileDates').textContent = [person.birth, person.death].filter(Boolean).join(' — ');
  $('profileDates').hidden = !$('profileDates').textContent;
  content.replaceChildren(element('p', 'Загружаем сведения…'));
  panel.hidden = false;
  panel.scrollTop = 0;
  if (reveal) graph.reveal(id, panel);
  if (focus) $('closeProfile').focus({preventScroll: true});

  try {
    const response = await fetch('./api/people/' + encodeURIComponent(id) + '.json', {signal: controller.signal, cache: 'no-store'});
    if (!response.ok) throw new Error('Карточка недоступна.');
    const data = await response.json();
    if (pending === controller && !controller.signal.aborted) renderProfile(data);
  } catch (error) {
    if (controller.signal.aborted) return;
    content.replaceChildren(element('p', 'Не удалось загрузить сведения о человеке.'));
  }
}

function closeSearch() {
  matches = [];
  active = -1;
  results.replaceChildren();
  results.hidden = true;
  search.setAttribute('aria-expanded', 'false');
  search.removeAttribute('aria-activedescendant');
  $('searchStatus').textContent = '';
}

function renderSearch() {
  const words = normalize(search.value.trim()).split(/\s+/).filter(Boolean);
  closeSearch();
  if (!words.length) return;
  matches = [...people.values()].filter(person => {
    const text = normalize([person.name, ...(person.aliases || [])].join(' '));
    return words.every(word => text.includes(word));
  }).sort((a, b) => Number(uncertain(a)) - Number(uncertain(b))
    || a.name.localeCompare(b.name, 'ru')).slice(0, 8);
  results.hidden = false;
  search.setAttribute('aria-expanded', 'true');
  if (!matches.length) {
    const empty = element('li', 'Совпадений нет', results);
    empty.setAttribute('role', 'presentation');
    $('searchStatus').textContent = empty.textContent;
    return;
  }
  $('searchStatus').textContent = `Результатов: ${matches.length}`;
  for (const [index, person] of matches.entries()) {
    const item = element('li', '', results);
    item.id = 'search-option-' + index;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', 'false');
    element('span', person.name, item);
    element('small', archive.branches[person.branch], item);
    item.addEventListener('pointerdown', event => event.preventDefault());
    item.addEventListener('click', () => choose(person.id, {reveal: true, focus: true}));
  }
}

search.addEventListener('input', renderSearch);
search.addEventListener('focus', () => {
  if (search.value) renderSearch();
});
search.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeSearch();
  } else if (event.key === 'Enter' && matches.length) {
    event.preventDefault();
    choose(matches[Math.max(0, active)].id, {reveal: true, focus: true});
  } else if (['ArrowDown', 'ArrowUp'].includes(event.key) && matches.length) {
    event.preventDefault();
    active = Math.max(0, Math.min(matches.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1)));
    for (const [index, option] of [...results.children].entries()) {
      option.setAttribute('aria-selected', String(index === active));
    }
    search.setAttribute('aria-activedescendant', results.children[active].id);
    results.children[active].scrollIntoView({block: 'nearest'});
  } else if (event.key === 'Tab') closeSearch();
});
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('.search')) closeSearch();
});
$('fit').onclick = () => graph.fit();
$('plus').onclick = () => graph.stepZoom(true);
$('minus').onclick = () => graph.stepZoom(false);
$('closeProfile').onclick = () => {
  const id = selected;
  closeProfile();
  if (id) graph.focusNode(id);
};
panel.addEventListener('keydown', event => {
  if (event.key === 'Escape') $('closeProfile').click();
});

async function start() {
  try {
    const response = await fetch('./api/tree.json', {cache: 'no-store'});
    if (!response.ok) throw new Error('Сервер вернул ошибку.');
    archive = await response.json();
    people = new Map(archive.people.map(person => [person.id, person]));
    document.title = archive.title;
    $('tree').hidden = false;
    graph.render(archive);
    graph.fit();
    $('loading').hidden = true;
    search.disabled = false;
  } catch {
    $('tree').hidden = true;
    $('loading').textContent = 'Не удалось открыть древо. Проверьте, запущен ли локальный сервер.';
  }
}
start();
