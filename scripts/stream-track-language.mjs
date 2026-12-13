export function streamLanguage(value) {
  const code = String(value ?? '').trim().toLowerCase();
  return {ua:'uk',ukr:'uk',rus:'ru',jp:'ja',jpn:'ja'}[code] ||
    (['uk','ru','ja'].includes(code) ? code : null);
}

export const ukrainianStudios = [
  ['Amanogawa',['Amanogawa']],['FanVoxUA',['FanVoxUA','Fan Vox UA']],['AniUA',['AniUA']],
  ['Glass Moon',['Glass Moon','GlassMoon']],['Цікава Ідея',['Цікава Ідея','Cikava Ideya']],
  ['BambooUA',['BambooUA','Bamboo UA']],['InariDub',['InariDub','Inari Dub']],['Tsubaki',['Tsubaki']],
  ['Studio Качур',['Studio Качур','Студія Качур','Качур','Studio Kachur']],['Melon',['Melon']],['Melvoice',['Melvoice']],
];

export function studioLanguage(studio) {
  const tokens = ' ' + String(studio).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim() + ' ';
  if (/україн|украин/i.test(studio) || ukrainianStudios.some(([,names]) =>
    names.some(name=>tokens.includes(' '+name.toLowerCase()+' ')))) return 'uk';
  if (/япон|japanese|\(jp\)/i.test(studio)) return 'ja';
  if (/русск|russian/i.test(studio)) return 'ru';
  return null;
}
