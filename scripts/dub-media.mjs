import {execFile} from 'node:child_process';
import {readFile,stat} from 'node:fs/promises';
import {promisify} from 'node:util';
import {DubSourceMismatch,DubSourceTemporaryError,studioAudioIndex} from './dub-release-search.mjs';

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

export function russianSubtitle(info) {
  const matches = info.streams.filter(track=>track.codec_type==='subtitle' && textSubtitles.has(track.codec_name) &&
    (/^(?:ru|rus)$/i.test(track.tags?.language || '') || /russian|русск/i.test(track.tags?.title || '')));
  return matches.find(track=>!track.disposition?.forced &&
    !/signs|songs|надпис|песн/i.test(track.tags?.title || '')) || null;
}

export function matchingDubAudio(info,voice,videoDuration) {
  const tracks = info.streams.filter(track=>track.codec_type==='audio');
  const index = voice.torrent ? studioAudioIndex(info,voice.studio,voice.studioAliases,voice.requireStudioLabel) : 0;
  const duration = mediaDuration(tracks[index],info);
  const mismatch = !tracks[index] || !Number.isFinite(duration) ||
    Math.abs(duration-videoDuration+(voice.offsetMs || 0)/1000)>5;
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
    await exec(process.env.FFMPEG_PATH || 'ffmpeg',['-hide_banner','-loglevel','error','-nostdin',...args],
      {windowsHide:true,timeout,maxBuffer:256*1024});
  } catch (error) {
    if (error.code==='ENOENT') throw new Error('FFmpeg is required to prepare dub media');
    if (error.killed) throw new DubSourceTemporaryError('FFmpeg could not finish within the preparation window');
    throw new DubSourceMismatch('FFmpeg could not prepare the selected source');
  }
}

export async function validRussianAss(path) {
  const {size} = await stat(path);
  if (size<1 || size>2_000_000) return false;
  const payload = await readFile(path,'utf8');
  return /^\[Events\]/mi.test(payload) && /^Dialogue:.*[а-яё]/imu.test(payload);
}

export async function extractRussianAss(source,track,output) {
  if (!track) return false;
  await ffmpeg(['-protocol_whitelist','file,crypto,data','-i',source,'-map',`0:${track.index}`,
    '-c:s',track.codec_name==='ass' ? 'copy' : 'ass','-fs','2000000',output],30_000);
  return await validRussianAss(output);
}

export async function fitHlsVideo(source,track,output) {
  if (track.codec_name==='h264' && ['yuv420p','yuvj420p'].includes(track.pix_fmt)) return source;
  if (!['h264','hevc'].includes(track.codec_name)) throw new DubSourceMismatch('Indexed video codec cannot be packaged');
  await ffmpeg(['-protocol_whitelist','file,crypto,data','-i',source,'-map','0:v:0','-an','-sn',
    '-c:v','libx264','-preset','veryfast','-crf','21','-pix_fmt','yuv420p',
    '-force_key_frames','expr:gte(t,n_forced*4)',output],18*60*1000);
  return output;
}
