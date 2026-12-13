export function streamLanguage(value) {
  const code = String(value ?? '').trim().toLowerCase();
  return {ua:'uk',ukr:'uk',rus:'ru',jp:'ja',jpn:'ja'}[code] ||
    (['uk','ru','ja'].includes(code) ? code : null);
}

export function studioLanguage(studio) {
  if (/україн|украин|amanogawa|fanvoxua|aniua|glass moon|цікава ідея/i.test(studio)) return 'uk';
  if (/япон|japanese|\(jp\)/i.test(studio)) return 'ja';
  if (/русск|russian/i.test(studio)) return 'ru';
  return null;
}
