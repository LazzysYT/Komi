'use strict';

(() => {
  const byId = (id) => document.getElementById(id);
  const control = {
    query: byId('query'), kind: byId('kind'), year: byId('year'),
    summary: byId('summary'), cards: byId('cards'), page: byId('page'),
    pagination: byId('pagination'), prev: byId('prev'), next: byId('next'),
    detail: byId('detail'), title: byId('detail-title'), original: byId('detail-original'),
    meta: byId('detail-meta'), close: byId('close')
  };
  const types = new Map([
    ['tv','Сериал'],['tv series','Сериал'],['tv_series','Сериал'],['movie','Фильм'],['film','Фильм'],
    ['ova','OVA'],['ona','ONA'],['special','Спецвыпуск'],['tv_special','Спецвыпуск'],
    ['music','Клип'],['clip','Клип'],['cm','Реклама'],['pv','Проморолик'],['сериал','Сериал'],['фильм','Фильм'],['спешл','Спецвыпуск'],
    ['спецвыпуск','Спецвыпуск'],['клип','Клип']
  ]);
  const hosts = ['shikimori.one','shikimori.io','shikimori.me'];
  const text = (value, length) => typeof value === 'string' ? value.trim().slice(0, length) : '';
  const normalize = (value) => value.normalize('NFKC').toLowerCase().replaceAll('ё','е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const poster = (input) => {
    const raw = text(input, 1024);
    try {
      const url = new URL(raw.startsWith('//') ? 'https:' + raw : raw);
      if (url.protocol === 'https:' && !url.port && !url.username && !url.password &&
          hosts.some((host) => url.hostname === host || url.hostname.endsWith('.' + host))) return url.href;
    } catch {}
    return '';
  };
  const block = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  };
  const data = window.KOMI_CATALOG;
  if (!data || !Array.isArray(data.rows)) {
    control.summary.textContent = 'Сохранённый каталог не загрузился. Обнови страницу позже.';
    return;
  }
  const ids = new Set();
  const rows = [];
  for (const row of data.rows) {
    if (!Array.isArray(row)) continue;
    const [id,titleValue,originalValue,yearValue,kindValue,ratingValue,posterValue] = row;
    const n = Number(id);
    const original = text(originalValue, 200);
    const title = text(titleValue, 200) || original;
    if (!Number.isSafeInteger(n) || n < 1 || !title || ids.has(n)) continue;
    ids.add(n);
    const year = /^(19\d{2}|20\d{2}|2100)$/.test(String(yearValue)) ? String(yearValue) : '';
    const kind = types.get(text(kindValue, 40).toLowerCase()) || '';
    const rating = Number(ratingValue);
    const score = Number.isFinite(rating) && rating > 0 && rating <= 10 ? rating : null;
    rows.push({ id:n, title, original, year, kind, score, image:poster(posterValue),
      search:normalize(title + ' ' + original) });
  }
  if (!rows.length) {
    control.summary.textContent = 'В сохранённом каталоге пока нет доступных карточек.';
    return;
  }
  const collator = new Intl.Collator('ru', {numeric:true, sensitivity:'base'});
  const countFormat = new Intl.NumberFormat('ru');
  const scoreFormat = new Intl.NumberFormat('ru',{maximumFractionDigits:2});
  rows.sort((a,b) => (b.score ?? -1) - (a.score ?? -1) || collator.compare(a.title,b.title) || a.id - b.id);
  if (typeof data.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
    const date = new Date(data.date + 'T00:00:00Z');
    if (Number.isFinite(date.valueOf())) {
      byId('snapshot').textContent += ' · Снимок за ' + new Intl.DateTimeFormat('ru', {dateStyle:'long',timeZone:'UTC'}).format(date);
    }
  }
  for (const kind of [...new Set(rows.map((r) => r.kind).filter(Boolean))].sort(collator.compare)) {
    control.kind.add(new Option(kind,kind));
  }
  for (const year of [...new Set(rows.map((r) => r.year).filter(Boolean))].sort((a,b) => Number(b) - Number(a))) {
    control.year.add(new Option(year,year));
  }
  byId('filters').hidden = false;
  const size = 24;
  let page = 0, selected = rows, opener;
  const meta = (row) => [row.year, row.kind, row.score != null ? '★ ' + scoreFormat.format(row.score) : ''].filter(Boolean).join(' · ');
  function showDetail(row, button) {
    opener = button;
    control.title.textContent = row.title;
    control.original.textContent = row.original;
    control.original.hidden = !row.original || row.original === row.title;
    control.meta.textContent = meta(row);
    control.meta.hidden = !meta(row);
    if (typeof control.detail.showModal === 'function') control.detail.showModal();
    else control.detail.setAttribute('open','');
  }
  function closeDetail() {
    if (typeof control.detail.close === 'function') control.detail.close();
    else { control.detail.removeAttribute('open'); opener?.focus(); }
  }
  control.close.addEventListener('click',closeDetail);
  control.detail.addEventListener('close',() => opener?.focus());
  function card(row) {
    const item = block('li');
    const button = block('button','card');
    button.type = 'button';
    button.setAttribute('aria-label','Карточка: ' + row.title);
    const cover = block('span',row.image ? 'cover' : 'cover compact');
    cover.setAttribute('aria-hidden','true');
    cover.append(block('span','monogram','K'));
    if (row.image) {
      const image = block('img');
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('error',()=>image.remove(),{once:true});
      image.src = row.image;
      cover.append(image);
    }
    const body = block('span','card-text');
    body.append(block('span','card-name',row.title),block('span','card-meta',meta(row)));
    button.append(cover,body);
    button.addEventListener('click',()=>showDetail(row,button));
    item.append(button);
    return item;
  }
  function render() {
    const pages = Math.max(1,Math.ceil(selected.length / size));
    page = Math.min(page,pages - 1);
    control.summary.textContent = selected.length
      ? 'Найдено: ' + countFormat.format(selected.length) + ' из ' + countFormat.format(rows.length)
      : 'Ничего не найдено. Попробуй изменить название или сбросить фильтры.';
    control.cards.replaceChildren(...selected.slice(page * size,(page + 1) * size).map(card));
    control.pagination.hidden = pages === 1;
    control.page.textContent = (page + 1) + ' из ' + pages;
    control.prev.disabled = page === 0;
    control.next.disabled = page >= pages - 1;
  }
  function filter() {
    const words = normalize(control.query.value).split(' ').filter(Boolean);
    selected = rows.filter((row) => (!control.year.value || row.year === control.year.value) &&
      (!control.kind.value || row.kind === control.kind.value) && words.every((word) => row.search.includes(word)));
    page = 0;
    render();
  }
  control.query.addEventListener('input',filter);
  control.kind.addEventListener('change',filter);
  control.year.addEventListener('change',filter);
  control.prev.addEventListener('click',() => { if (page) { page--; render(); control.summary.focus(); } });
  control.next.addEventListener('click',() => { if ((page + 1) * size < selected.length) { page++; render(); control.summary.focus(); } });
  render();
})();
