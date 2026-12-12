import Artplayer from 'artplayer';
import Hls from 'hls.js';
import {
  forwardRef, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState,
} from 'react';
import './custom-anime-player.css';

const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const autoQuality = { id: -1, label: 'Авто' };
const noTracks = [];
const noFonts = {};

export function resolveMediaUrl(value, base = __KOMI_MEDIA_CDN_URL__) {
  if (!value) return '';
  try {
    const prefix = base ? `${base.replace(/\/+$/, '')}/` : globalThis.location?.href;
    const url = new URL(value, prefix);
    const allowed = url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === globalThis.location?.origin);
    return allowed && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

function readProgress(key) {
  try {
    const progress = JSON.parse(localStorage.getItem(key));
    return !progress?.completed && Number.isFinite(progress?.time) ? progress.time : 0;
  } catch {
    return 0;
  }
}

function timeLabel(value) {
  const seconds = Math.max(0, Math.floor(value));
  const minutes = Math.floor(seconds / 60);
  const tail = String(seconds % 60).padStart(2, '0');
  if (minutes < 60) return `${minutes}:${tail}`;
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${tail}`;
}

function buttonIcon(name) {
  return <span className={`anime-icon anime-icon--${name}`} aria-hidden="true" />;
}

function IconButton({ icon, label, ...props }) {
  return <button type="button" className="anime-icon-button" aria-label={label} title={label} {...props}>
    {buttonIcon(icon)}
  </button>;
}

const StreamPlayer = forwardRef(function StreamPlayer({
  episode, source, progressKey, title, fontUrls, autoPlay = false, autoNext = true,
  onPlay, onPause, onSeek, onNext, onProgress, onEnded, onVideo, onError,
  videoId, locked = false, lockSpeed = false,
}, ref) {
  const rootRef = useRef(null);
  const mountRef = useRef(null);
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const readAudio = useRef(null);
  const commands = useRef({});
  const suppressed = useRef({});
  const initialized = useRef(false);
  const escapeSettings = useRef(null);
  const settingsId = useId();
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [audio, setAudio] = useState({ tracks: [], picked: -1 });
  const [quality, setQuality] = useState({ tracks: [], picked: -1 });
  const [settings, setSettings] = useState(false);
  const [subtitles, setSubtitles] = useState('');
  const [subtitleError, setSubtitleError] = useState('');
  const [fatalError, setFatalError] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const [webFullscreen, setWebFullscreen] = useState(false);
  const callbacks = useRef({});

  useLayoutEffect(() => {
    callbacks.current = { onPlay, onPause, onSeek, onNext, onProgress, onEnded, autoNext };
  }, [onPlay, onPause, onSeek, onNext, onProgress, onEnded, autoNext]);

  function seekTo(value, { silent = false } = {}) {
    if (!Number.isFinite(value)) return;
    const video = videoRef.current;
    if (!initialized.current) {
      commands.current.seek = { value, silent };
      return;
    }
    const target = Math.min(Math.max(0, value), video.duration);
    if (Math.abs(video.currentTime - target) < 0.015) return;
    suppressed.current.seek = silent ? target : undefined;
    video.currentTime = target;
  }

  async function play({ silent = false } = {}) {
    if (!videoRef.current) {
      commands.current.playing = { value: true, silent };
      return false;
    }
    const video = videoRef.current;
    if (!video.paused) return true;
    suppressed.current.play = silent;
    try {
      await video.play();
      return true;
    } catch {
      suppressed.current.play = false;
      return false;
    }
  }

  function pause({ silent = false } = {}) {
    const video = videoRef.current;
    if (!video) {
      commands.current.playing = { value: false, silent };
      return;
    }
    if (video.paused) return;
    suppressed.current.pause = silent;
    video.pause();
  }

  useImperativeHandle(ref, () => ({
    seekTo, play, pause, getCurrentTime: () => videoRef.current?.currentTime ?? 0,
    isPlaying: () => Boolean(videoRef.current && !videoRef.current.paused),
  }));

  useEffect(() => {
    let playerVideo;
    let hls;
    let nativeAudio;
    let lastSave = 0;
    let lastProgress = '';
    let completed = false;
    let recoveries = 0;
    let networkRetries = 0;
    const eventHandlers = new AbortController();
    const { signal } = eventHandlers;

    function saveProgress(force = false) {
      if (!initialized.current || (!force && Date.now() - lastSave < 5000)) return;
      const state = {
        time: Number(playerVideo.currentTime.toFixed(2)), duration: playerVideo.duration, completed,
      };
      const json = JSON.stringify(state);
      if (json === lastProgress) return;
      lastProgress = json;
      lastSave = Date.now();
      try {
        if (progressKey) localStorage.setItem(progressKey, json);
      } catch { /* The host can still persist progress through onProgress. */ }
      callbacks.current.onProgress?.(state);
    }

    function updateAudio() {
      const tracks = hls?.audioTracks ?? Array.from(nativeAudio ?? []);
      setAudio({
        tracks: tracks.map((track, index) => ({
          id: index, label: track.name || track.label || track.lang || track.language || `Дорожка ${index + 1}`,
        })),
        picked: hls?.audioTrack ?? tracks.findIndex((track) => track.enabled),
      });
    }

    readAudio.current = updateAudio;

    function loadNativeHls(video, url) {
      function discoverAudio() {
        if (video.audioTracks !== nativeAudio) {
          nativeAudio = video.audioTracks;
          for (const event of ['addtrack', 'removetrack', 'change']) {
            nativeAudio?.addEventListener(event, updateAudio, { signal });
          }
        }
        updateAudio();
      }
      video.addEventListener('loadedmetadata', discoverAudio, { signal });
      discoverAudio();
      video.src = url;
    }

    const attach = (video) => {
      playerVideo = video;
      videoRef.current = video;
      if (videoId) video.id = videoId;
      video.disableRemotePlayback = true;
      video.playsInline = true;
      video.controls = false;

      video.addEventListener('loadedmetadata', () => {
        if (!Number.isFinite(video.duration)) return;
        setDuration(video.duration);
        if (initialized.current) return;
        initialized.current = true;
        const queued = commands.current.seek;
        delete commands.current.seek;
        const saved = progressKey ? readProgress(progressKey) : 0;
        if (queued) seekTo(queued.value, queued);
        else if (saved > 0 && saved < video.duration - 1) seekTo(saved, { silent: true });
      }, { signal });
      video.addEventListener('durationchange', () => {
        if (Number.isFinite(video.duration)) setDuration(video.duration);
      }, { signal });
      video.addEventListener('timeupdate', () => {
        setTime(video.currentTime);
        saveProgress();
      }, { signal });
      video.addEventListener('play', () => {
        completed = false;
        setPlaying(true);
        if (!suppressed.current.play) callbacks.current.onPlay?.(video.currentTime);
        suppressed.current.play = false;
      }, { signal });
      video.addEventListener('pause', () => {
        setPlaying(false);
        if (!video.ended && !suppressed.current.pause) callbacks.current.onPause?.(video.currentTime);
        suppressed.current.pause = false;
        saveProgress(true);
      }, { signal });
      video.addEventListener('seeked', () => {
        const target = suppressed.current.seek;
        suppressed.current.seek = undefined;
        if (target === undefined || Math.abs(video.currentTime - target) > 0.25) {
          callbacks.current.onSeek?.(video.currentTime);
        }
        saveProgress(true);
      }, { signal });
      video.addEventListener('volumechange', () => setMuted(video.muted), { signal });
      video.addEventListener('ratechange', () => setSpeed(video.playbackRate), { signal });
      video.addEventListener('ended', () => {
        completed = true;
        saveProgress(true);
        callbacks.current.onEnded?.();
        if (callbacks.current.autoNext) callbacks.current.onNext?.({ autoplay: true });
      }, { signal });
      video.addEventListener('error', () => setFatalError('Не удалось воспроизвести видео.'), { signal });
      window.addEventListener('pagehide', () => saveProgress(true), { signal });
      onVideo?.(video);

      const request = commands.current.playing;
      delete commands.current.playing;
      if (request?.value ?? autoPlay) void play({ silent: request?.silent });
    };

    const art = new Artplayer({
      container: mountRef.current, url: source, type: 'm3u8', volume: 0.75, theme: '#f1f1f3',
      playsInline: true, hotkey: false, autoPlayback: false, autoplay: false, mutex: false,
      backdrop: false, fastForward: false, gesture: false, miniProgressBar: false,
      moreVideoAttr: { preload: 'metadata', playsInline: true },
      customType: {
        m3u8(video, url) {
          const nativeHls = video.canPlayType('application/vnd.apple.mpegurl');
          const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
            || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
          const supportsMse = Hls.isSupported();
          if (nativeHls && (appleMobile || !supportsMse)) {
            loadNativeHls(video, url);
          } else if (supportsMse) {
            hls = new Hls({ capLevelToPlayerSize: false });
            hlsRef.current = hls;
            hls.on(Hls.Events.MANIFEST_PARSED, () => {
              const unique = new Map();
              hls.levels.forEach((level, id) => {
                if (level.height && (!unique.has(level.height) || unique.get(level.height).bitrate < level.bitrate)) {
                  unique.set(level.height, { id, label: `${level.height}p`, bitrate: level.bitrate });
                }
              });
              setQuality({ tracks: [autoQuality, ...[...unique.values()].reverse()], picked: -1 });
              updateAudio();
            });
            hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, updateAudio);
            hls.on(Hls.Events.AUDIO_TRACK_SWITCHING, updateAudio);
            hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, updateAudio);
            hls.on(Hls.Events.ERROR, (_event, error) => {
              if (!error.fatal) return;
              if (error.type === Hls.ErrorTypes.MEDIA_ERROR && recoveries++ === 0) {
                hls.recoverMediaError();
              } else if (error.type === Hls.ErrorTypes.NETWORK_ERROR && hls.levels.length && networkRetries++ === 0) {
                hls.startLoad();
              } else {
                setFatalError('Поток недоступен. Попробуйте обновить страницу.');
              }
            });
            hls.loadSource(url);
            hls.attachMedia(video);
          } else {
            setFatalError('Этот браузер не поддерживает воспроизведение HLS.');
          }
          attach(video);
        },
      },
    });

    function updateFullscreen() {
      setFullscreen(document.fullscreenElement === rootRef.current);
    }
    document.addEventListener('fullscreenchange', updateFullscreen, { signal });

    return () => {
      saveProgress(true);
      initialized.current = false;
      eventHandlers.abort();
      hlsRef.current = null;
      readAudio.current = null;
      videoRef.current = null;
      hls?.destroy();
      art.destroy(false);
    };
    // The outer key remounts the entire session when the episode or its source changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, progressKey]);

  useEffect(() => {
    if (fatalError) onError?.(fatalError);
  }, [fatalError, onError]);

  const subtitleTracks = episode?.episode_subtitles ?? noTracks;
  const subtitleUrl = resolveMediaUrl(subtitleTracks.find(({ id }) => String(id) === subtitles)?.ass_url);
  useEffect(() => {
    let cancelled = false;
    let renderer;
    if (!subtitleUrl || !videoRef.current) return undefined;
    const video = videoRef.current;
    const controller = new AbortController();
    import('jassub').then(async ({ default: JASSUB }) => {
      if (cancelled) return;
      if (!HTMLCanvasElement.prototype.transferControlToOffscreen) {
        throw new Error('OffscreenCanvas unavailable');
      }
      const subResponse = await fetch(subtitleUrl, { signal: controller.signal });
      if (!subResponse.ok) throw new Error(`ASS HTTP ${subResponse.status}`);
      const subContent = await subResponse.text();
      if (cancelled) return;
      renderer = new JASSUB({ video, subContent, availableFonts: fontUrls, queryFonts: false });
      await renderer.ready;
      if (!cancelled && video.paused && video.videoWidth) {
        await renderer.manualRender({
          mediaTime: video.currentTime, width: video.videoWidth, height: video.videoHeight,
          expectedDisplayTime: performance.now(),
        }, true);
      }
    }).catch(() => {
      if (!cancelled) setSubtitleError('Не удалось загрузить субтитры.');
    });
    return () => {
      cancelled = true;
      controller.abort();
      void renderer?.destroy().catch(() => {});
    };
  }, [subtitleUrl, fontUrls]);

  useEffect(() => {
    if (!webFullscreen) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const exit = (event) => {
      if (event.key === 'Escape') setWebFullscreen(false);
    };
    document.addEventListener('keydown', exit);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', exit);
    };
  }, [webFullscreen]);

  function selectAudio(id) {
    if (hlsRef.current) {
      hlsRef.current.audioTrack = id;
    } else {
      const tracks = Array.from(videoRef.current?.audioTracks ?? []);
      if (!tracks[id]) return;
      for (const [index, track] of tracks.entries()) {
        if (index !== id && track.enabled) track.enabled = false;
      }
      tracks[id].enabled = true;
    }
    readAudio.current?.();
  }

  function selectQuality(id) {
    const hls = hlsRef.current;
    if (!hls) return;
    if (id < 0) hls.loadLevel = -1;
    else hls.nextLevel = id;
    setQuality((current) => ({ ...current, picked: id }));
  }

  function togglePlay() {
    if (videoRef.current?.paused) void play();
    else pause();
  }

  function toggleMute() {
    if (videoRef.current) videoRef.current.muted = !videoRef.current.muted;
  }

  async function toggleFullscreen() {
    if (document.fullscreenElement === rootRef.current) {
      await document.exitFullscreen();
    } else if (webFullscreen) {
      setWebFullscreen(false);
    } else {
      try {
        await rootRef.current.requestFullscreen();
      } catch {
        setWebFullscreen(true);
      }
    }
  }

  function handleHotkey(event) {
    if (event.key === 'Escape' && settings) {
      setSettings(false);
      escapeSettings.current?.focus();
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
      || event.target.closest('input, select, textarea, [contenteditable]')) return;
    switch (event.code) {
      case 'Space':
        if (locked || event.target.closest('button, a')) return;
        togglePlay();
        break;
      case 'ArrowLeft': if (locked) return; seekTo((videoRef.current?.currentTime ?? 0) - 5); break;
      case 'ArrowRight': if (locked) return; seekTo((videoRef.current?.currentTime ?? 0) + 5); break;
      case 'KeyF': void toggleFullscreen(); break;
      case 'KeyM': toggleMute(); break;
      default: return;
    }
    event.preventDefault();
  }

  const opStart = episode?.op_start;
  const opEnd = episode?.op_end;
  const showSkip = !locked && Number.isInteger(opStart) && Number.isInteger(opEnd)
    && opEnd > opStart && opEnd <= duration && time >= opStart && time < opEnd;
  const displayTime = Math.min(time, duration);
  const played = duration ? displayTime / duration * 100 : 0;
  const voices = episode?.episode_voices ?? noTracks;
  const defaultVoice = (voices.find((voice) => voice.is_default) ?? voices[0])?.studio_name;
  const selectedAudio = audio.tracks.find(({ id }) => id === audio.picked) ?? audio.tracks[0];
  const studio = selectedAudio?.label ?? defaultVoice;

  return <section
    className={`anime-player${webFullscreen ? ' anime-player--web-fullscreen' : ''}`}
    ref={rootRef} tabIndex={0} aria-label={title} onKeyDown={handleHotkey} data-komi-player
  >
    <div className="anime-player__screen" onClick={(event) => {
      if (!event.target.closest('button')) rootRef.current.focus({ preventScroll: true });
    }}>
      <div className="anime-player__art" ref={mountRef} />
      {!locked && !playing && !fatalError && <button type="button" className="anime-player__center"
        onClick={togglePlay} aria-label={time ? 'Продолжить' : 'Воспроизвести'}>{buttonIcon('play')}</button>}
      {showSkip && <button type="button" className="anime-player__skip" onClick={() => seekTo(opEnd)}>
        Пропустить опенинг {buttonIcon('next')}
      </button>}
      {fatalError && <p className="anime-player__error" role="alert">{fatalError}</p>}
      {subtitleError && <p className="anime-player__subtitle-error" role="status">{subtitleError}</p>}
    </div>
    <div className="anime-player__controls">
      <input className="anime-player__timeline" type="range" aria-label="Позиция воспроизведения"
        aria-valuetext={timeLabel(displayTime)} min="0" max={duration || 1} step="0.05" value={displayTime}
        disabled={locked || !duration} style={{ '--played': `${played}%` }} onChange={(event) => seekTo(Number(event.target.value))} />
      <div className="anime-player__toolbar">
        {!locked && <IconButton icon={playing ? 'pause' : 'play'} label={playing ? 'Пауза' : 'Воспроизвести'} onClick={togglePlay} />}
        <IconButton icon={muted ? 'mute' : 'volume'} label={muted ? 'Включить звук' : 'Выключить звук'} onClick={toggleMute} />
        <span className="anime-player__time">{timeLabel(displayTime)} <span>/ {timeLabel(duration)}</span></span>
        <div className="anime-player__spacer">
          {studio && <span className="anime-player__voice" title={studio}>{studio}</span>}
        </div>
        {onNext && <IconButton icon="next" label="Следующая серия" onClick={() => onNext({ autoplay: playing })} />}
        <button type="button" className="anime-icon-button" aria-label="Настройки"
          aria-expanded={settings} aria-controls={settings ? settingsId : undefined}
          ref={escapeSettings} onClick={() => setSettings((open) => !open)} title="Настройки">{buttonIcon('settings')}</button>
        <IconButton icon="fullscreen" label={fullscreen || webFullscreen ? 'Выйти из полного экрана' : 'Полный экран'}
          onClick={() => void toggleFullscreen()} />
      </div>
    </div>
    {settings && <div className="anime-player__settings" id={settingsId}>
      {!lockSpeed && <label>Скорость<select value={speed} onChange={(event) => { if (videoRef.current) videoRef.current.playbackRate = Number(event.target.value); }}>
        {speeds.map((value) => <option key={value} value={value}>{value}×</option>)}
      </select></label>}
      <label>Качество<select value={quality.picked} disabled={quality.tracks.length < 2}
        onChange={(event) => selectQuality(Number(event.target.value))}>
        {(quality.tracks.length ? quality.tracks : [autoQuality]).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      {studio && <label>Озвучка
        <select value={selectedAudio?.id ?? -1}
          disabled={audio.tracks.length < 2} onChange={(event) => selectAudio(Number(event.target.value))}>
          {(audio.tracks.length ? audio.tracks : [{ id: -1, label: studio }]).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select></label>}
      {subtitleTracks.length > 0 && <label>Субтитры<select value={subtitles} onChange={(event) => {
        setSubtitleError('');
        setSubtitles(event.target.value);
      }}>
        <option value="">Выключены</option>
        {subtitleTracks.map(({ id, label }) => <option key={id} value={String(id)}>{label}</option>)}
      </select></label>}
    </div>}
  </section>;
});

export const CustomAnimePlayer = forwardRef(function CustomAnimePlayer({
  episode, fallbackUrl, title = 'Плеер', progressKey, fontUrls = noFonts, ...options
}, ref) {
  const source = resolveMediaUrl(episode?.master_m3u8_url);
  if (!source) {
    const fallback = resolveMediaUrl(fallbackUrl, globalThis.location?.href);
    return <section className="anime-player anime-player--fallback" aria-label={title}>
      {fallback ? <iframe src={fallback} title={title} allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
        allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        : <p>Видео для этой серии пока недоступно.</p>}
    </section>;
  }
  const identity = episode.id ?? `${episode.anime_id ?? 'anime'}/${episode.episode_number}`;
  const storageKey = progressKey === false ? null : `anime-player:progress:${progressKey ?? identity}`;
  return <StreamPlayer key={`${identity}:${storageKey}:${source}`} ref={ref}
    title={title} episode={episode} source={source} fontUrls={fontUrls} progressKey={storageKey} {...options} />;
});
