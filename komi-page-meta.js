/* Keep SPA navigation consistent with the public HTML served for each route. */
(function (root) {
  'use strict';
  const origin = 'https://komianime.online';
  const defaultImage = origin + '/assets/hero/komi-promo-first-frame.webp';
  const pages = {
    home: {
      path: '/',
      title: 'KomiAnime — смотреть аниме онлайн',
      description: 'KomiAnime (Коми Аниме) — аниме онлайн, каталог сериалов и фильмов, новые серии, поиск по жанрам и личные списки просмотра.'
    },
    catalog: {
      path: '/catalog',
      title: 'Каталог аниме — сериалы и фильмы | KomiAnime',
      description: 'Каталог KomiAnime: аниме-сериалы, фильмы, OVA и ONA. Ищите по названию, выбирайте жанр и год, смотрите информацию о сериях и сохраняйте тайтлы в свой список.'
    },
    schedule: {path: '/schedule', title: 'Календарь выхода серий аниме | KomiAnime', description: 'Расписание ближайших эфиров аниме по местному времени и новые серии, уже доступные на KomiAnime.'},
    shop: {path: '/shop', title: 'Магазин оформления — KomiAnime', description: 'Оформление профиля, аватары, рамки и другие предметы за AniCoin в KomiAnime.'},
    collection: {path: '/collection', title: 'Коллекции и паки — KomiAnime', description: 'Собирай персонажей любимых аниме: паки за 50 AniCoin без повторов.'},
    partners: {path: '/partners', title: 'Партнёры — KomiAnime', description: 'Партнёры и авторы сообщества KomiAnime.'},
    profile: {path: '/profile', title: 'Профиль — KomiAnime', description: 'Профиль, личные списки просмотра и достижения в KomiAnime.'}
  };
  function metadata(view, pathname, search) {
    // Title detail and player URLs own their server-rendered anime metadata.
    if (/^\/anime\//.test(pathname || '')) return null;
    const page = view === 'collection' && pathname === '/packs' ? {...pages.collection,path:'/packs',title:'Паки — KomiAnime'} : pages[view];
    if (!page) return null;
    const indexable = view === 'home' || (view === 'catalog' && !search);
    return Object.assign({}, page, {
      canonical: origin + page.path,
      robots: indexable ? 'index, follow, max-image-preview:large' : 'noindex, follow'
    });
  }
  function sync(view) {
    const doc = root.document;
    if (!doc || !root.location) return;
    const page = metadata(view, root.location.pathname, root.location.search);
    if (!page) return;
    apply(doc, page);
    if (view !== 'catalog' || root.location.search) doc.getElementById('komi-catalog-schema')?.remove();
  }
  function watchMetadata({id, title, description, poster, season, episode}) {
    const canonical = origin + '/anime/' + encodeURIComponent(String(id));
    const episodeTitle = episode ? ' — серия ' + episode : '';
    const copy = String(description || '').replace(/\s+/gu, ' ').trim();
    const excerpt = copy.length <= 155 ? copy : (copy.slice(0, 154).replace(/\s+\S*$/u, '') + '…');
    return {
      title: title + episodeTitle + ' — KomiAnime',
      description: excerpt || 'Серии и описание аниме «' + title + '» на KomiAnime.',
      canonical,
      shareUrl: episode ? canonical + '?' + new URLSearchParams({season, episode}) + '#player' : canonical,
      image: poster ? new URL(poster, origin).href : defaultImage,
      imageAlt: 'Постер аниме «' + title + '»',
      robots: 'index, follow, max-image-preview:large'
    };
  }
  function apply(doc, page) {
    doc.title = page.title;
    const set = (selector, attribute, value) => {
      const element = doc.querySelector(selector);
      if (element && element.getAttribute(attribute) !== value) element.setAttribute(attribute, value);
    };
    set('link[rel="canonical"]', 'href', page.canonical);
    set('meta[name="description"]', 'content', page.description);
    set('meta[name="robots"]', 'content', page.robots);
    set('meta[property="og:title"]', 'content', page.title);
    set('meta[property="og:description"]', 'content', page.description);
    set('meta[property="og:url"]', 'content', page.shareUrl || page.canonical);
    set('meta[name="twitter:title"]', 'content', page.title);
    set('meta[name="twitter:description"]', 'content', page.description);
    const image = page.image || defaultImage;
    const imageAlt = page.imageAlt || 'KomiAnime';
    set('meta[property="og:image"]', 'content', image);
    set('meta[property="og:image:secure_url"]', 'content', image);
    set('meta[property="og:image:alt"]', 'content', imageAlt);
    set('meta[name="twitter:image"]', 'content', image);
    set('meta[name="twitter:image:alt"]', 'content', imageAlt);
    for (const [name, size] of [['width','1280'],['height','720']]) {
      const field = doc.querySelector('meta[property="og:image:' + name + '"]');
      if (page.image) field?.removeAttribute('content');
      else field?.setAttribute('content', size);
    }
  }
  function syncWatch(data) {
    if (root.document) apply(root.document, watchMetadata(data));
  }
  const api = {metadata, sync, syncWatch, watchMetadata};
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KomiPageMeta = api;
})(typeof window === 'object' ? window : {});
