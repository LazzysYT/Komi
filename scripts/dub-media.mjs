import {execFile} from 'node:child_process';
import {readFile,stat} from 'node:fs/promises';
import {promisify} from 'node:util';
import {DubSourceMismatch,DubSourceTemporaryError,studioAudioIndex} from './dub-release-search.mjs';
import {streamLanguage} from './stream-track-language.mjs';

const exec = promisify(execFile);
const textSubtitles = new Set(['ass','ssa','subrip','text','webvtt','mov_text']);
export const originalStudio = 'Оригинал (JP)';

export function mediaDuration(stream,info) {
  const clock = stream?.tags?.DURATION?.match(/^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/);
  for (const value of [stream?.duration,clock && Number(clock[1])*3600+Number(clock[2])*60+Number(clock[3]),info.format?.duration]) {
    if (Number.isFinite(Number(value)) && Number(value)>0) return Number(value);
  }
  return Number.NaN;
}

export function japaneseAudio(info) {
  const tracks = info.streams.filter(track=>track.codec_type==='audio');
  const matches = tracks.flatMap((track,index)=>/^(?:ja|jpn)$/i.test(track.tags?.language || '') ||
    /japanese|японск/i.test(track.tags?.title || '') ? [{track,index}] : []);
  return matches.find(({track})=>track.disposition?.default)?.index ?? matches[0]?.index ?? null;
}

export function languageSubtitle(info,language) {
  const matches = info.streams.filter(track=>track.codec_type==='subtitle' && textSubtitles.has(track.codec_name) &&
    (streamLanguage(track.tags?.language)===language ||
      (language==='uk' ? /ukrainian|україн/i : /russian|русск/i).test(track.tags?.title || '')));
  return matches.find(track=>!track.disposition?.forced &&
    !/signs|songs|надпис|песн|пісн/i.test(track.tags?.title || '')) || null;
}
export const russianSubtitle = info=>languageSubtitle(info,'ru');

export function matchingDubAudio(info,voice,videoDuration) {
  const tracks = info.streams.filter(track=>track.codec_type==='audio');
  const index = voice.torrent ? studioAudioIndex(info,voice.studio,voice.studioAliases,voice.requireStudioLabel,voice.lang || 'ru') : 0;
  const duration = mediaDuration(tracks[index],info);
  const mismatch = !tracks[index] || !Number.isFinite(duration) ||
    Math.abs(duration-videoDuration+(voice.offsetMs || 0)/1000)>25;
  return mismatch ? null : index;
}

export function alignedRussianSubtitle(info,videoDuration,offsetMs) {
  const video = info.streams.find(stream=>stream.codec_type==='video');
  if (offsetMs || Math.abs(mediaDuration(video,info)-videoDuration)>5 ||
      !Number.isFinite(mediaDuration(video,info))) return null;
  return russianSubtitle(info);
}

async function ffmpeg(args,timeout) {
  try {
    return await exec(process.env.FFMPEG_PATH || 'ffmpeg',['-hide_banner','-nostdin',...args],
      {windowsHide:true,timeout,maxBuffer:256*1024});
  } catch (error) {
    if (error.code==='ENOENT') throw new Error('FFmpeg is required to prepare dub media');
    if (error.killed) throw new DubSourceTemporaryError('FFmpeg could not finish within the preparation window');
    throw new DubSourceMismatch('FFmpeg could not prepare the selected source');
  }
}

export function estimateDubOffset(delta,referenceSilence,dubSilence) {
  if (!Number.isFinite(delta) || Math.abs(delta)>25) return null;
  const measured = referenceSilence-dubSilence;
  if (Number.isFinite(measured) && Math.abs(measured)<=25 && Math.abs(delta+measured)<=2.5 &&
      (Math.abs(delta)>2.5 || Math.abs(measured)>=.35)) return Math.round(measured*1000);
  return Math.abs(delta)<=2.5 ? 0 : null;
}

async function leadingSilence(path,index) {
  const {stderr}=await ffmpeg(['-loglevel','info','-protocol_whitelist','file,crypto,data','-i',path,
    '-map',`0:a:${index}`,'-t','30','-af','silencedetect=n=-40dB:d=0.35','-f','null','-'],30_000);
  const first=/silence_start:\s*([\d.]+)[\s\S]*?silence_end:\s*([\d.]+)/.exec(stderr);
  return first && Number(first[1])<=.08 ? Number(first[2]) : 0;
}

async function audioEnvelope(path,index) {
  const {stdout} = await exec(process.env.FFMPEG_PATH || 'ffmpeg',[
    '-hide_banner','-nostdin','-loglevel','error','-protocol_whitelist','file,crypto,data','-i',path,
    '-map',`0:a:${index}`,'-t','95','-ac','1','-ar','1000','-f','s16le','pipe:1',
  ],{encoding:'buffer',windowsHide:true,timeout:30000,maxBuffer:256*1024}).catch(error=>{
    throw new DubSourceMismatch('Could not sample audio for alignment',{cause:error});
  });
  const blocks=[];
  for (let offset=0;offset+200<=stdout.length;offset+=200) {
    let energy=0;
    for (let sample=offset;sample<offset+200;sample+=2) energy+=stdout.readInt16LE(sample)**2;
    blocks.push(Math.log1p(Math.sqrt(energy/100)));
  }
  return blocks.slice(1).map((value,index)=>value-blocks[index]);
}

export function fingerprintOffset(reference,dub,delta) {
  const scores=[];
  for (let lag=-250;lag<=250;lag++) {
    // Equal runtimes can still hide an opening shift when the tail was trimmed or padded.
    if (Math.abs(delta)>2.5 && Math.abs(delta-lag/10)>4) continue;
    let a=0,b=0,cross=0,count=0;
    for (let i=Math.max(40,-lag);i<Math.min(reference.length,dub.length-lag);i++) {
      const x=reference[i],y=dub[i+lag];
      a+=x*x;
      b+=y*y;
      cross+=x*y;
      count++;
    }
    if (count>=180 && a>1 && b>1) scores.push({lag,score:cross/Math.sqrt(a*b)});
  }
  scores.sort((a,b)=>b.score-a.score);
  const [best]=scores;
  const competitor=scores.find(other=>Math.abs(other.lag-best.lag)>8);
  return best?.score>=.72 && best.score-(competitor?.score ?? 0)>=.1 ? -best.lag*100 : null;
}

export async function alignDubAudio(reference,voice) {
  const delta = voice.duration-reference.duration;
  if (!Number.isFinite(delta) || Math.abs(delta)>25) return null;
  if (voice.offsetMs) return Number.isSafeInteger(voice.offsetMs) && Math.abs(voice.offsetMs)<=25_000 &&
    Math.abs(delta+voice.offsetMs/1000)<=5 ? voice.offsetMs : null;
  if (reference.index==null) return estimateDubOffset(delta);
  if (reference.path===voice.path && reference.index===voice.index) return 0;
  const [original,dub] = await Promise.all([
    leadingSilence(reference.path,reference.index),leadingSilence(voice.path,voice.index),
  ]);
  const direct=estimateDubOffset(delta,original,dub);
  if (direct) return direct;
  const [originalEnvelope,voiceEnvelope]=await Promise.all([
    audioEnvelope(reference.path,reference.index),audioEnvelope(voice.path,voice.index),
  ]);
  return fingerprintOffset(originalEnvelope,voiceEnvelope,delta) ?? direct;
}

export async function validRussianAss(path) {
  const {size} = await stat(path);
  if (size<1 || size>2_000_000) return false;
  const payload = await readFile(path,'utf8');
  return /^\[Events\]/mi.test(payload) && /^Dialogue:.*[а-яё]/imu.test(payload);
}

export async function extractRussianAss(source,track,output,offsetMs=0) {
  if (!track) return false;
  await ffmpeg(['-loglevel','error','-protocol_whitelist','file,crypto,data',
    ...(offsetMs ? ['-itsoffset',(offsetMs/1000).toFixed(3)] : []),'-i',source,'-map',`0:${track.index}`,
    '-avoid_negative_ts','disabled','-c:s',track.codec_name==='ass' ? 'copy' : 'ass','-fs','2000000',output],30_000);
  return await validRussianAss(output);
}

export async function fitHlsVideo(source,track,output) {
  if (track.codec_name==='h264' && ['yuv420p','yuvj420p'].includes(track.pix_fmt)) return source;
  if (!['h264','hevc'].includes(track.codec_name)) throw new DubSourceMismatch('Indexed video codec cannot be packaged');
  await ffmpeg(['-loglevel','error','-protocol_whitelist','file,crypto,data','-i',source,'-map','0:v:0','-an','-sn',
    '-c:v','libx264','-preset','veryfast','-crf','21','-pix_fmt','yuv420p',
    '-force_key_frames','expr:gte(t,n_forced*4)',output],18*60*1000);
  return output;
}
