(function (root) {
    'use strict';
    const key = 'komi.ui.language';
    const translations = {
        'Главная':'Головна','Каталог':'Каталог','Списки':'Списки','Мои списки':'Мої списки',
        'Моё':'Моє','Профиль':'Профіль','Аккаунт':'Обліковий запис','Магазин':'Крамниця',
        'Настройки':'Налаштування','Календарь серий':'Календар серій','Расписание':'Розклад',
        'Быстрый поиск':'Швидкий пошук','Уведомления':'Сповіщення','Люди и друзья':'Люди й друзі',
        'Случайное аниме':'Випадкове аніме','Партнёры':'Партнери','Коллекции и паки':'Колекції та набори',
        'Основная навигация':'Основна навігація','Навигация по сайту':'Навігація сайтом',
        'Поиск':'Пошук','Смотреть':'Дивитися','Начать просмотр':'Почати перегляд','Войти':'Увійти',
        'Продолжить просмотр':'Продовжити перегляд','К просмотру':'До перегляду','Трейлер':'Трейлер',
        'Озвучка':'Озвучення','Озвучки':'Озвучення','Серии':'Серії','Фильм':'Фільм','Сериал':'Серіал',
        'Анонс':'Анонс','В списки':'До списків','Загрузка каталога':'Завантаження каталогу',
        'Постер недоступен':'Постер недоступний','Другие источники':'Інші джерела',
    };
    const navigation = '.komi-top-account,.komi-journey-nav,.komi-layout-navigation-links,.komi-bottom-nav,#komiQuickAccess,.komi-standalone-panel';
    const cards = '.komi-poster-actions,.komi-discovery-copy small,[data-komi-i18n]';
    const attributes = ['aria-label','title','placeholder'];
    const texts = new WeakMap();
    const labels = new WeakMap();
    let language = 'ru';
    let frame;
    try { if (localStorage.getItem(key) === 'uk') language = 'uk'; } catch {}

    function translate(string, cardFacts = false) {
        if (language === 'ru') return string;
        return string.split(cardFacts ? /(?= · )|(?<= · )/u : /$^/).map(part => {
            const term = part.trim();
            const episode = cardFacts && term.match(/^(\d+) (?:серий|серии|серия)$/u);
            const ending = episode && new Intl.PluralRules('uk').select(Number(episode[1]));
            const replacement = translations[term] || (episode ? episode[1] + ' ' +
                ({one:'серія',few:'серії',many:'серій'}[ending] || 'серії') : null);
            return replacement ? part.replace(term,replacement) : part;
        }).join('');
    }

    function localize(section) {
        const nodes = document.createTreeWalker(section,NodeFilter.SHOW_TEXT);
        const facts = section.matches('.komi-discovery-copy small');
        while (nodes.nextNode()) {
            const node = nodes.currentNode;
            const previous = texts.get(node);
            const original = previous?.translated === node.nodeValue ? previous.original : node.nodeValue;
            const translated = translate(original,facts);
            texts.set(node,{original,translated});
            if (node.nodeValue !== translated) node.nodeValue = translated;
        }
        for (const node of [section,...section.querySelectorAll('[aria-label],[title],[placeholder]')]) {
            if (node.matches('[data-komi-language]')) continue;
            const previous = labels.get(node) || {};
            for (const attr of attributes) {
                const value = node.getAttribute(attr);
                if (value === null) continue;
                const original = previous[attr]?.translated === value ? previous[attr].original : value;
                const translated = translate(original,facts);
                if (value !== translated) node.setAttribute(attr,translated);
                previous[attr] = {original,translated};
            }
            labels.set(node,previous);
        }
    }

    function refresh(restore = false) {
        frame = undefined;
        if (language === 'uk' || restore)
            for (const section of document.querySelectorAll(navigation + ',' + cards)) localize(section);
        for (const target of document.querySelectorAll(
            '.komi-top-account,.komi-layout-navigation-links,.komi-standalone-panel,#komiQuickAccess .komi-hub-tools-panel'
        )) {
            let toggle = target.querySelector(':scope > [data-komi-language]');
            if (!toggle) {
                toggle = document.createElement('button');
                toggle.type = 'button';
                toggle.className = 'komi-language-switch';
                toggle.dataset.komiLanguage = '';
                toggle.addEventListener('click',() => setLanguage(language === 'uk' ? 'ru' : 'uk'));
                const heading = target.querySelector(':scope > .komi-quick-heading');
                target.insertBefore(toggle,heading ? heading.nextSibling : target.firstChild);
            }
            const label = language === 'uk' ? 'UA / RU' : 'RU / UA';
            if (toggle.textContent !== label) toggle.textContent = label;
            toggle.setAttribute('aria-label',language === 'uk' ? 'Мова інтерфейсу. Перемкнути на російську' :
                'Язык интерфейса. Переключить на украинский');
        }
    }

    function setLanguage(value) {
        if (!['ru','uk'].includes(value)) return;
        language = value;
        document.documentElement.lang = language;
        try { localStorage.setItem(key,language); } catch {}
        refresh(true);
        root.dispatchEvent(new Event('komi-language-change'));
    }
    root.KomiLocale = {setLanguage, get language() { return language; }};
    document.documentElement.lang = language;
    refresh();
    new MutationObserver(() => {
        if (frame === undefined) frame = requestAnimationFrame(() => refresh());
    }).observe(document.body,{subtree:true,childList:true});
})(window);
