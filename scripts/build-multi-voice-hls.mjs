import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
const segmentSeconds = 4;
const streamCopyMaxBytes = 250_000_000;
const videoTranscodeTimeoutMs = 18 * 60 * 1000;
const localProtocols = ['-protocol_whitelist', 'file,crypto,data'];

export function compactBitrateProfile(duration, voiceCount) {
  // Budget the video and all stored AAC renditions together. This is a
  // target, not a promise about final bytes; the bucket guard uses file sizes.
  const audioKbps = 128;
  const usableKbps = Math.floor(170_000_000 * 8 * 0.96 / duration / 1000);
  const videoKbps = Math.max(350, Math.min(1450, usableKbps - voiceCount * audioKbps));
  return {audioKbps, videoKbps};
}


export class HlsVideoInputError extends Error {
  constructor(message, { cause, retryable = false } = {}) {
    super(message, { cause });
    this.retryable = retryable;
  }
}

export function videoEncodingArgs(video, sourceBytes) {
  if (video.codec_name === 'h264' && ['yuv420p', 'yuvj420p'].includes(video.pix_fmt) &&
      Number.isSafeInteger(sourceBytes) && sourceBytes > 0 && sourceBytes <= streamCopyMaxBytes) {
    return ['-c:v', 'copy'];
  }
  return [
    '-c:v', 'libx264', '-crf', '23', '-preset', 'veryfast', '-maxrate', '2200k', '-bufsize', '4400k',
    '-pix_fmt', 'yuv420p', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2',
    '-force_key_frames', `expr:gte(t,n_forced*${segmentSeconds})`,
  ];
}

async function run(command, args, options) {
  try {
    const { stdout } = await runFile(command, args, {
      windowsHide: true, maxBuffer: 8 * 1024 * 1024, ...options,
    });
    return stdout;
  } catch (error) {
    throw new Error(`${command}: ${error.stderr?.trim() || error.message}`, { cause: error });
  }
}

function normalizeVoices(voices) {
  if (!Array.isArray(voices) || !voices.length) throw new Error('At least one audio track is required');
  const names = new Set();
  const defaultIndex = voices.findIndex((voice) => voice.isDefault);
  if (voices.filter((voice) => voice.isDefault).length > 1) throw new Error('Choose one default audio track');

  return voices.map(({studio,path,lang='ru',offsetSeconds=0,offsetMs=offsetSeconds*1000,audioIndex=0},index) => {
    const name = studio?.trim();
    if (!name || names.has(name.toLowerCase()) || /["\u0000-\u001f\u007f]/u.test(name)) {
      throw new Error('Audio track names must be unique and contain no quotes or control characters');
    }
    if (!path || !/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(lang) || !Number.isSafeInteger(Math.round(offsetMs)) ||
        !Number.isSafeInteger(audioIndex) || audioIndex<0) {
      throw new Error(`Invalid audio path, track, language or offset for ${name}`);
    }
    names.add(name.toLowerCase());
    return {studio:name,path:resolve(path),lang,isDefault:index===Math.max(0,defaultIndex),delayMs:Math.round(offsetMs),audioIndex};
  });
}

async function segmentBandwidth(directory) {
  const playlist = await readFile(join(directory, 'index.m3u8'), 'utf8');
  const segments = [...playlist.matchAll(/^#EXTINF:([\d.]+),[^\r\n]*\r?\n([^#\r\n]+)/gm)];
  if (!segments.length) throw new Error(`Empty HLS rendition: ${directory}`);
  const bitrates = await Promise.all(segments.map(async ([, duration, file]) => {
    const { size } = await stat(join(directory, file.trim()));
    return Math.ceil(size * 8 / Number(duration));
  }));
  return Math.max(...bitrates);
}

export async function buildMultiVoiceHls({ videoPath, voices, outputDir, compact=false }) {
  const renditions = normalizeVoices(voices);
  const destination = resolve(outputDir);
  const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
  const ffprobe = process.env.FFPROBE_PATH || 'ffprobe';
  const input = resolve(videoPath);
  const file = await stat(input);
  if (!file.isFile() || !file.size) throw new HlsVideoInputError('Use a non-empty local episode source');
  const { streams, format } = JSON.parse(await run(ffprobe, [
    '-v', 'error', ...localProtocols, '-select_streams', 'v:0', '-show_streams', '-show_format', '-of', 'json', input,
  ], { timeout: 30_000 }).catch(error => {
    if (error.cause?.code === 'ENOENT') throw error;
    throw new HlsVideoInputError('Could not inspect the episode video', { cause: error, retryable: Boolean(error.cause?.killed) });
  }));
  const video = streams?.[0];
  const duration = Number(video?.duration ?? video?.tags?.DURATION?.split(':').reduce(
    (seconds, part) => seconds * 60 + Number(part), 0,
  ) ?? format?.duration);
  if (!Number.isSafeInteger(video?.width) || video.width <= 0 ||
      !Number.isSafeInteger(video?.height) || video.height <= 0 || !Number.isFinite(duration) || duration <= 0) {
    throw new HlsVideoInputError('Use a video with valid dimensions and a finite duration');
  }
  const encoding = videoEncodingArgs(video, compact ? Infinity : file.size);
  const transcode = encoding[1] !== 'copy';
  const ratio=compact ? Math.min(1,720/video.height,1280/video.width) : 1;
  const width = transcode ? Math.ceil(video.width*ratio/2)*2 : video.width;
  const height = transcode ? Math.ceil(video.height*ratio/2)*2 : video.height;
  const compactRate = compact ? compactBitrateProfile(duration, renditions.length) : null;
  if (compactRate) {
    encoding[encoding.indexOf('-vf')+1]='scale='+width+':'+height;
    encoding[encoding.indexOf('-crf')+1]='25';
    encoding[encoding.indexOf('-maxrate')+1]=compactRate.videoKbps+'k';
    encoding[encoding.indexOf('-bufsize')+1]=(2*compactRate.videoKbps)+'k';
  }

  await mkdir(dirname(destination), { recursive: true });
  const stage = await mkdtemp(join(dirname(destination), `.${basename(destination)}-`));
  const hls = [
    '-f', 'hls', '-hls_time', String(segmentSeconds), '-hls_playlist_type', 'vod',
    '-hls_segment_type', 'fmp4', '-hls_segment_filename', 'segment-%05d.m4s', 'index.m3u8',
  ];
  const base = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'];

  try {
    const videoDir = join(stage, 'video');
    await mkdir(videoDir);
    await run(ffmpeg, [
      ...base, ...localProtocols, '-noautorotate', '-i', input, '-map', '0:v:0', '-an', ...encoding, ...hls,
    ], { cwd: videoDir, timeout: videoTranscodeTimeoutMs }).catch(error => {
      if (error.cause?.code === 'ENOENT') throw error;
      if (error.cause?.killed) {
        throw new HlsVideoInputError('Episode video exceeded the preparation window', { cause: error, retryable: true });
      }
      throw new HlsVideoInputError('Could not prepare the episode video for HLS', { cause: error });
    });

    const init = await readFile(join(videoDir, 'init.mp4'));
    const avcConfig = init.indexOf('avcC');
    if (avcConfig < 0 || init[avcConfig + 4] !== 1) throw new Error('Missing H.264 codec configuration');
    const codec = `avc1.${init.subarray(avcConfig + 5, avcConfig + 8).toString('hex')}`;
    let audioBandwidth = 0;

    for (const [index, voice] of renditions.entries()) {
      const audioDir = join(stage, `audio-${index}`);
      await mkdir(audioDir);
      const advanced = voice.delayMs < 0;
      const inputOffset = advanced ? ['-copyts', '-start_at_zero', '-itsoffset', (voice.delayMs / 1000).toFixed(3)] : [];
      const filter = advanced ? [] : ['asetpts=PTS-STARTPTS'];
      filter.push('aresample=48000:async=1:first_pts=0');
      if (voice.delayMs > 0) {
        filter.push('aformat=channel_layouts=stereo', `adelay=${voice.delayMs}|${voice.delayMs}`);
      }
      filter.push('apad', `atrim=duration=${duration}`);
      await run(ffmpeg, [
        ...base, ...inputOffset, '-i', voice.path, '-map', `0:a:${voice.audioIndex}`, '-vn', '-af', filter.join(','),
        '-acodec', 'aac', '-b:a', (compactRate?.audioKbps ?? 192)+'k', '-ac', '2', ...hls,
      ], { cwd: audioDir });
      audioBandwidth = Math.max(audioBandwidth, await segmentBandwidth(audioDir));
    }

    const bandwidth = await segmentBandwidth(videoDir) + audioBandwidth;
    const mediaLines = renditions.map((voice, index) =>
      `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="voices",NAME="${voice.studio}",LANGUAGE="${voice.lang}",` +
      `DEFAULT=${voice.isDefault ? 'YES' : 'NO'},AUTOSELECT=${voice.isDefault ? 'YES' : 'NO'},CHANNELS="2",URI="audio-${index}/index.m3u8"`,
    );
    await writeFile(join(stage, 'master.m3u8'), [
      '#EXTM3U', '#EXT-X-VERSION:7', ...mediaLines,
      `#EXT-X-STREAM-INF:BANDWIDTH=${bandwidth},RESOLUTION=${width}x${height},CODECS="${codec},mp4a.40.2",AUDIO="voices"`,
      'video/index.m3u8', '',
    ].join('\n'));

    await rename(stage, destination);
    return {
      masterPath: join(destination, 'master.m3u8'),
      voices: renditions.map(({ studio, lang, isDefault }) => ({ studio_name: studio, lang, is_default: isDefault })),
    };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
