const seasonSuffix = /\s*(?:[-:–]\s*)?(?:season\s+(\d+)|(\d+)(?:st|nd|rd|th)\s+season|сезон\s+(\d+)|(\d+)(?:-й)?\s+сезон)\s*$/iu;

function normalized(value) {
  return String(value ?? '').normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function kind(value) {
  const key = normalized(value);
  return ({сериал:'tv',серіал:'tv',тв:'tv',фильм:'movie',фільм:'movie',ova:'ova',она:'ona','special episode':'special'})[key] || key;
}

function names(values, root = false) {
  return new Set(values.flat(Infinity).filter(value => typeof value === 'string')
    .flatMap(value => [value,...value.split(/\s+(?:\/|\|)\s+/u)])
    .map(value => normalized(root ? value.replace(seasonSuffix,'') : value)).filter(Boolean));
}

function cardNames(row, root = false) {
  return names([row.title,row.original_title,row.english_title,row.synonyms],root);
}

function overlaps(a,b) {
  return [...a].some(value => b.has(value));
}

export function providerMetadata(release) {
  const fields = [release.name?.main,release.name?.english,release.name?.alternative,release.name?.romaji];
  const numbers = new Set(fields.filter(Boolean).flatMap(value => {
    const found = value.match(seasonSuffix)?.slice(1).find(Boolean);
    return found ? [Number(found)] : [];
  }));
  return {
    id:Number(release.shikimori?.id), aliases:names(fields), roots:names(fields,true),
    year:Number(release.year), type:kind(release.type?.value), count:Number(release.episodes_total),
    season:numbers.size===1 ? [...numbers][0] : null,
  };
}

export function exactMetadataMatch(release, rows) {
  const provider=providerMetadata(release);
  if (!provider.year || !provider.type || !provider.count || !provider.aliases.size) return null;
  const candidates=rows.filter(row => {
    const counts=Object.values(row.seasons ?? {});
    return counts.length===1 && Number(counts[0])===provider.count && Number(row.release_year)===provider.year
      && kind(row.release_type)===provider.type
      && overlaps(cardNames(row),provider.aliases);
  });
  return candidates.length===1 ? candidates[0] : null;
}

export function matchSeasonLinks(parent, releases, importedIds) {
  const entries=Object.entries(parent.seasons ?? {});
  if (entries.length<2 && !parent.explicit_links) return [];
  const aliases=cardNames(parent,true);
  const id=Number(parent.anime_id);
  const links=[];
  const used=new Set();
  for (const [seasonValue,count] of entries.sort(([a],[b])=>Number(a)-Number(b))) {
    const season=Number(seasonValue);
    const explicit=Number(parent.explicit_links?.[season]);
    const eligible=releases.filter(release => importedIds.has(release.id) && !used.has(release.id) &&
      (explicit ? release.id===explicit : season===1 ? release.id===id :
        release.season===season && release.type===kind(parent.release_type) &&
        release.count===Number(count) && release.year>=Number(parent.release_year) &&
        overlaps(aliases,release.roots)));
    const unique=[...new Set(eligible.map(release=>release.id))];
    if (unique.length!==1) continue;
    used.add(unique[0]);
    links.push({anime_id:id,season_number:season,stream_anime_id:unique[0]});
  }
  return links;
}

export function matchStandaloneSeasonLinks(catalog, releases, importedIds) {
  const byId = new Map(catalog.map(card => [Number(card.anime_id),card]));
  const verified = releases.filter(release => {
    const card = byId.get(release.id);
    const counts = Object.values(card?.seasons ?? {});
    return importedIds.has(release.id) && counts.length === 1 && Number(counts[0]) === release.count
      && release.year === Number(card.release_year) && release.type === kind(card.release_type)
      && overlaps(release.aliases,cardNames(card));
  });
  const roots = verified.filter(release => !release.season || release.season === 1);
  const candidates = new Map();
  for (const release of verified.filter(item => item.season > 1)) {
    const parents = roots.filter(root => root.id !== release.id && root.type === release.type
      && root.year <= release.year && overlaps(root.roots,release.roots));
    if (parents.length !== 1) continue;
    const parent = parents[0];
    const key = parent.id + ':' + release.season;
    if (!candidates.has(key)) candidates.set(key,{parent,season:release.season,ids:new Set()});
    candidates.get(key).ids.add(release.id);
  }
  const links = new Map();
  for (const {parent,season,ids} of candidates.values()) {
    if (ids.size !== 1) continue;
    links.set(parent.id + ':1',{anime_id:parent.id,season_number:1,stream_anime_id:parent.id});
    links.set(parent.id + ':' + season,{anime_id:parent.id,season_number:season,stream_anime_id:[...ids][0]});
  }
  return [...links.values()];
}

export async function readCatalogMetadata(supabase, {withAliases = false} = {}) {
  const result=[];
  let after=0;
  for (;;) {
    const {data,error}=await supabase.rpc('stream_catalog_metadata',{p_after:after});
    if (error) throw new Error(`Read stream catalogue metadata: ${error.message}`);
    if (!data?.length) return result;
    if (withAliases) {
      const {data: aliases, error: aliasError} = await supabase.rpc('stream_catalog_aliases',{p_after:after});
      if (aliasError) throw new Error(`Read stream catalogue aliases: ${aliasError.message}`);
      const byId = new Map(aliases.map(row => [row.anime_id,row.synonyms]));
      for (const row of data) row.synonyms = byId.get(row.anime_id);
    }
    result.push(...data);
    after=data.at(-1).anime_id;
  }
}

export async function reconcileSeasonLinks(supabase, catalog, metadata, importedIds) {
  const known = catalog.flatMap(parent=>matchSeasonLinks(parent,metadata,importedIds));
  const unique = new Map([...matchStandaloneSeasonLinks(catalog,metadata,importedIds),...known]
    .map(link => [link.anime_id + ':' + link.season_number, link]));
  const links = [...unique.values()];
  for (let offset=0;offset<links.length;offset+=100) {
    const {error}=await supabase.from('stream_season_links')
      .upsert(links.slice(offset,offset+100),{onConflict:'anime_id,season_number',ignoreDuplicates:true});
    if (error) throw new Error(`Store season links: ${error.message}`);
  }
  console.info('AniLiberty season mappings confirmed:',links.length);
}
