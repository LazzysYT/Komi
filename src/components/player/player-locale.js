export const playerLabels = {
  ru: {
    player:'Плеер', play:'Воспроизвести', resume:'Продолжить', pause:'Пауза', next:'Следующая серия',
    episode:'Серия', mute:'Выключить звук', unmute:'Включить звук', volume:'Громкость', settings:'Настройки',
    tracks:'Озвучка и субтитры', audio:'Озвучка', subtitles:'Субтитры', speed:'Скорость', quality:'Качество',
    auto:'Авто', off:'Выключены', skip:'Пропустить опенинг', autoSkip:'Автопропуск опенинга', timeline:'Позиция воспроизведения',
    cinema:'Кинотеатр', pip:'Картинка в картинке', full:'Полный экран', exitFull:'Выйти из полного экрана',
    loading:'Загрузка видео…', shortcuts:'Горячие клавиши', keys:'Space — пауза · ←/→ — перемотка · ↑/↓ — громкость · F — полный экран · M — звук · N — следующая серия',
    videoError:'Не удалось воспроизвести видео.', streamError:'Поток недоступен. Попробуйте обновить страницу.',
    hlsError:'Этот браузер не поддерживает воспроизведение HLS.', subtitleError:'Не удалось загрузить субтитры.',
    missing:'Видео для этой серии пока недоступно.', track:'Дорожка', languages:{uk:'Українська',ru:'Русский',ja:'Оригинал',und:'Другие'},
  },
  uk: {
    player:'Програвач', play:'Відтворити', resume:'Продовжити', pause:'Пауза', next:'Наступна серія',
    episode:'Серія', mute:'Вимкнути звук', unmute:'Увімкнути звук', volume:'Гучність', settings:'Налаштування',
    tracks:'Озвучення та субтитри', audio:'Озвучення', subtitles:'Субтитри', speed:'Швидкість', quality:'Якість',
    auto:'Авто', off:'Вимкнено', skip:'Пропустити опенінг', autoSkip:'Автопропуск опенінгу', timeline:'Позиція відтворення',
    cinema:'Кінотеатр', pip:'Картинка в картинці', full:'На весь екран', exitFull:'Вийти з повноекранного режиму',
    loading:'Завантаження відео…', shortcuts:'Гарячі клавіші', keys:'Space — пауза · ←/→ — перемотування · ↑/↓ — гучність · F — повний екран · M — звук · N — наступна серія',
    videoError:'Не вдалося відтворити відео.', streamError:'Потік недоступний. Спробуйте оновити сторінку.',
    hlsError:'Цей браузер не підтримує відтворення HLS.', subtitleError:'Не вдалося завантажити субтитри.',
    missing:'Відео для цієї серії поки недоступне.', track:'Доріжка', languages:{uk:'Українська',ru:'Русский',ja:'Оригінал',und:'Інші'},
  },
};

export function storedPlayerChoice(key, fallback = null) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
export function savePlayerChoice(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage may be disabled. */ }
}
export function uiLanguage() {
  return document.documentElement.lang === 'uk' ? 'uk' : 'ru';
}
export function trackLanguage(value, label = '') {
  const code = String(value || '').trim().toLowerCase().split(/[-_]/)[0];
  if (['uk','ukr','ua'].includes(code)) return 'uk';
  if (['ru','rus'].includes(code)) return 'ru';
  if (['ja','jpn','jp'].includes(code)) return 'ja';
  if (/україн|украин|\b(?:ua|ukrainian|amanogawa|fanvoxua|aniua|glass moon)\b|цікава ідея/i.test(label)) return 'uk';
  if (/русск|\b(?:ru|russian|anilibria)\b/i.test(label)) return 'ru';
  if (/япон|\b(?:jp|japanese)\b/i.test(label)) return 'ja';
  return 'und';
}
export const languageBadge = {uk:'UA',ru:'RU',ja:'JP'};
