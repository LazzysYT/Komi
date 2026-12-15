import {scan} from './resolvers/scan.mjs';
import {lightScan,LIGHT_LIMITS} from './resolvers/light-scan.mjs';
import { createClient } from '@supabase/supabase-js';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readPartnerConfig } from './resolvers/approved-hls.mjs';
import { readWorkerEnv } from './sync-anime-streams.mjs';

function whole(input, label, fallback, max) {
  if (input === undefined) return fallback;
  if (!/^(?:0|[1-9]\d*)$/.test(input) || !Number.isSafeInteger(Number(input)) || Number(input)>max) throw Error('Invalid '+label);
  return Number(input);
}
export async function main(args=process.argv.slice(2)) {
  await readWorkerEnv();
  const {values:v}=parseArgs({args,options:{
    all:{type:'boolean'},full:{type:'boolean'},light:{type:'boolean'},apply:{type:'boolean'},due:{type:'boolean'},popular:{type:'boolean'},'from-id':{type:'string'},
    limit:{type:'string'},'shikimori-id':{type:'string'},episode:{type:'string'},
  }});
  const providers=readPartnerConfig(process.env.KOMI_EXTERNAL_HLS_APIS);
  if(v.apply && process.env.KOMI_EXTERNAL_HLS_ENABLE_WRITES!=='1') throw Error('External HLS writes remain disabled');
  const from=whole(v['from-id'],'--from-id',0,Number.MAX_SAFE_INTEGER), target=whole(v['shikimori-id'],'--shikimori-id',null,Number.MAX_SAFE_INTEGER);
  const limit=whole(v.limit,'--limit',v.light?LIGHT_LIMITS.titles:v.due?6:30,v.light?LIGHT_LIMITS.titles:v.due?12:100), episode=whole(v.episode,'--episode',null,10000);
  if(!limit || target===0 || episode===0 || (episode&&!target) || [v.all,v.due,v.popular,target].filter(Boolean).length>1 || (v['from-id']!==undefined&&((v.due&&!v.light)||v.popular||target)))
    throw Error('Choose one scan mode, and pair --episode with --shikimori-id');
  if((v.light&&(v.full||v.all||v.popular||(!v.due&&!target)))||(!v.light&&!v.full&&!v.all))
    throw Error('Choose --light with --due or --shikimori-id; use --full/--all explicitly for the upstream catalogue scan');
  const url=process.env.SUPABASE_URL;
  const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key) throw Error('Server-side Supabase URL and service credentials required');
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  if(v.light) await lightScan({db,providers,apply:v.apply,target,limit,episode,cursor:v['from-id']===undefined?null:from});
  else await scan({db,providers,apply:v.apply,all:v.all,due:v.due,popular:v.popular,target,from,limit,episode});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) main().catch(e=>{console.error(e.message);process.exitCode=1});
