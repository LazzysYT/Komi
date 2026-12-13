import {DeleteObjectsCommand,ListObjectsV2Command} from '@aws-sdk/client-s3';

const managedPrefix = /^self-hosted\/[1-9]\d*\/[1-9]\d*\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\//;

export async function listMediaObjects(client,bucket,abortSignal) {
  const objects = new Map();
  let token;
  do {
    const page = await client.send(new ListObjectsV2Command({Bucket:bucket,ContinuationToken:token}),{abortSignal});
    for (const {Key,Size} of page.Contents || []) {
      if (typeof Key !== 'string' || !Number.isSafeInteger(Size) || Size < 0) throw new Error('S3 returned invalid object metadata');
      objects.set(Key,Size);
    }
    const next = page.IsTruncated ? page.NextContinuationToken : undefined;
    if (page.IsTruncated && (!next || next === token)) throw new Error('S3 did not advance the quota listing');
    token = next;
  } while (token);
  return objects;
}

export function managedMediaPrefix(master,cdn) {
  const url = URL.parse(master);
  if (!url || url.origin !== cdn.origin || url.username || url.password || url.search || url.hash ||
      !url.pathname.startsWith(cdn.pathname)) return null;
  const key = url.pathname.slice(cdn.pathname.length);
  const prefix = key.match(managedPrefix)?.[0];
  return prefix && key === prefix + 'master.m3u8' ? prefix : null;
}

export function rotationPlan(rows,objects,cdn,shortfall) {
  const groups = new Map();
  for (const [key,size] of objects) {
    const prefix = key.match(managedPrefix)?.[0];
    if (prefix) groups.set(prefix,(groups.get(prefix) || 0)+size);
  }
  const plan = [];
  for (const row of rows) {
    const prefix = managedMediaPrefix(row.master_m3u8_url,cdn);
    const bytes = groups.get(prefix);
    if (!bytes) continue;
    groups.delete(prefix);
    plan.push({...row,prefix,bytes});
    shortfall -= bytes;
    if (shortfall <= 0) return plan;
  }
  return [];
}

async function deletePrefix({client,supabase,bucket,abortSignal},objects,prefix) {
  if (prefix.match(managedPrefix)?.[0] !== prefix) throw new Error('Invalid retired media prefix');
  const keys = [...objects.keys()].filter(key => key.startsWith(prefix));
  for (let from=0;from<keys.length;from+=1000) {
    const batch = keys.slice(from,from+1000);
    const removed = await client.send(new DeleteObjectsCommand({
      Bucket:bucket,Delete:{Objects:batch.map(Key=>({Key})),Quiet:true},
    }),{abortSignal});
    if (removed.Errors?.length) throw new Error('S3 could not remove all retired media objects');
    for (const key of batch) objects.delete(key);
  }
  const {error} = await supabase.from('retired_dub_streams').delete().eq('bucket',bucket).eq('prefix',prefix);
  if (error) throw new Error('Could not clear the completed retirement',{cause:error});
}

export async function rotateDubStorage(context,objects,incoming,limit) {
  const {supabase,bucket,cdn,leaseId} = context;
  const {data:retired,error} = await supabase.from('retired_dub_streams').select('prefix')
    .eq('bucket',bucket).lte('retired_at',new Date().toISOString()).limit(200);
  if (error) throw new Error('Could not read incomplete retirements',{cause:error});
  for (const {prefix} of retired) await deletePrefix(context,objects,prefix);
  const shortfall = [...objects.values()].reduce((total,size)=>total+size,incoming) - limit;
  if (shortfall <= 0) return;

  const candidates = [];
  let cursor;
  let plan;
  do {
    const {data,error:readError} = await supabase.rpc('dub_rotation_candidates',{
      p_after:cursor?.opened_at ?? null,p_after_id:cursor?.id ?? null,
    });
    if (readError) throw new Error('Could not read rotation candidates',{cause:readError});
    candidates.push(...data.filter(row=>row.master_m3u8_url!==context.keepMaster));
    plan = rotationPlan(candidates,objects,cdn,shortfall);
    cursor = plan.length || data.length < 200 ? null : data.at(-1);
  } while (cursor);
  if (!plan.length) throw new Error('Insufficient space among inactive self-hosted episodes');
  for (const candidate of plan) {
    const {data,error:retireError} = await supabase.rpc('retire_dub_stream',{
      p_episode_id:candidate.id,p_master:candidate.master_m3u8_url,p_bucket:bucket,
      p_prefix:candidate.prefix,p_lease_id:leaseId,p_opened_at:candidate.opened_at,
    });
    if (retireError) throw new Error('Could not retire a self-hosted episode',{cause:retireError});
    if (data) await deletePrefix(context,objects,candidate.prefix);
  }
}
