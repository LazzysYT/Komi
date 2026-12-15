import Artplayer from 'artplayer';
import Hls from 'hls.js';
import {
  forwardRef, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState,
} from 'react';
import './custom-anime-player.css';
import {languageBadge,playerLabels,savePlayerChoice,storedPlayerChoice,trackLanguage,uiLanguage} from './player-locale.js';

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

function trackOptions(tracks, labels) {
  return ['uk','ru','ja','und'].map(lang=>{
    const group=tracks.filter(track=>track.lang===lang);
    return group.length ? <optgroup key={lang} label={labels.languages[lang]}>
      {group.map(({id,label})=><option key={id} value={id}>{label}</option>)}
    </optgroup> : null;
  });
}

const audioKey='komi.player.audio';
const subtitlesKey='komi.player.subtitles';
const skipKey='komi.player.skip-opening';

const StreamPlayer = forwardRef(function StreamPlayer({
  episode, source, progressKey, title, episodeTitle, preferredLanguage, fontUrls, autoPlay = false, autoNext = true,
  onPlay, onPause, onSeek, onNext, onProgress, onEnded, onVideo, onError,
  videoId, locked = false, lockSpeed = false, restoreSeparateVoice = true,
}, ref) {
  const rootRef = useRef(null);
  const mountRef = useRef(null);
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const changeMedia = useRef(null);
  const changingMedia = useRef(null);
  const voices = episode?.episode_voices ?? noTracks;
  const endpoints = voices.map((voice,index)=>({id:String(index),label:voice.studio_name,
    lang:trackLanguage(voice.lang,voice.studio_name),path:resolveMediaUrl(voice.stream_url) || source,default:Boolean(voice.is_default)}));
  const separate = endpoints.some(voice=>voice.path!==source);
  const [startVoice] = useState(()=>{
    if (!restoreSeparateVoice || !separate) return null;
    const saved=storedPlayerChoice(audioKey);
    if (!saved?.lang || saved.lang==='und') return null;
    return endpoints.find(voice=>voice.lang===saved.lang && voice.label===saved.label)
      ?? endpoints.find(voice=>voice.lang===saved.lang)
      ?? null;
  });
  // Choose before mounting the media engine. Avoid requesting the wrong
  // manifest first or overwriting a preference when this episode lacks it.
  const selectedVoice = useRef(startVoice);
  const [voiceId,setVoiceId] = useState(startVoice?.id ?? '');
  const [activeSource,setActiveSource] = useState(startVoice?.path ?? source);
  const readAudio = useRef(null);
  const commands = useRef({});
  const suppressed = useRef({});
  const initialized = useRef(false);
  const escapeSettings = useRef(null);
  const controlTimer = useRef();
  const tap = useRef(null);
  const pointer = useRef(null);
  const jumpTimer = useRef();
  const manualAudio = useRef(false);
  const audioAttempts = useRef(new Map());
  const settingsId = useId();
  const [language, setLanguage] = useState(uiLanguage);
  const labels = playerLabels[language];
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [preview, setPreview] = useState(null);
  const [chrome, setChrome] = useState(true);
  const [loading, setLoading] = useState(true);
  const [cinema, setCinema] = useState(false);
  const [pip, setPip] = useState(false);
  const [pipAvailable, setPipAvailable] = useState(false);
  const [jump, setJump] = useState(0);
  const [volume, setVolume] = useState(0.75);
  const [skipAutomatically, setSkipAutomatically] = useState(()=>storedPlayerChoice(skipKey,false));
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [audio, setAudio] = useState({ tracks: [], picked: -1 });
  const [quality, setQuality] = useState({ tracks: [], picked: -1 });
  const [settings, setSettings] = useState(false);
  const [subtitles, setSubtitles] = useState(()=>{
    const saved=storedPlayerChoice(subtitlesKey);
    const matches=episode?.episode_subtitles?.filter(item=>saved && trackLanguage(item.lang,item.label)===saved.lang) ?? [];
    const track=matches.find(item=>item.label===saved.label) ?? matches[0];
    return track ? String(track.id) : '';
  });
  const [subtitleError, setSubtitleError] = useState('');
  const [fatalError, setFatalError] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const [webFullscreen, setWebFullscreen] = useState(false);
  const callbacks = useRef({});
  const byExplicitVoice = endpoints.find(voice=>voice.id===voiceId);
  const initialVoice = endpoints.find(voice=>voice.path===source && voice.default) ?? endpoints.find(voice=>voice.path===source);
  useEffect(()=>{
    const update=()=>setLanguage(uiLanguage());
    window.addEventListener('komi-language-change',update);
    return ()=>window.removeEventListener('komi-language-change',update);
  },[]);

  function revealControls() {
    setChrome(true);
    clearTimeout(controlTimer.current);
    if (playing && !settings) controlTimer.current=setTimeout(()=>setChrome(false),2500);
  }
  useEffect(()=>{
    revealControls();
    return ()=>clearTimeout(controlTimer.current);
  },[playing,settings]);
  useEffect(()=>()=>clearTimeout(jumpTimer.current),[]);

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
    setTime(video.currentTime);
  }

  async function play({ silent = false } = {}) {
    if(changingMedia.current) changingMedia.current.play=true;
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
    if(changingMedia.current) changingMedia.current.play=false;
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
    let mediaEvents = new AbortController();
    let lastSave = 0;
    let lastProgress = '';
    let completed = false;
    let recoveries = 0;
    let networkRetries = 0;
    const eventHandlers = new AbortController();
    const { signal } = eventHandlers;

    function saveProgress(force = false) {
      if (changingMedia.current || !initialized.current || (!force && Date.now() - lastSave < 5000)) return;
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
      const desired=selectedVoice.current;
      if (desired && tracks.length > 1) {
        const named=tracks.findIndex(track=>(track.name || track.label)===desired.label &&
          trackLanguage(track.lang || track.language,track.name || track.label)===desired.lang);
        if (named>=0) {
          if (hls && hls.audioTrack!==named) hls.audioTrack=named;
          else if (!hls && !tracks[named].enabled) for (const [idx,track] of tracks.entries()) track.enabled=idx===named;
        }
      }
      setAudio({
        tracks: tracks.map((track, index) => ({
          id:index, label:track.name || track.label || (tracks.length===voices.length && voices[index]?.studio_name) || '',
          lang:trackLanguage(track.lang || track.language,
            track.name || track.label || (tracks.length===voices.length && voices[index]?.studio_name) || ''),
        })),
        picked: hls?.audioTrack ?? tracks.findIndex((track) => track.enabled),
        native:Boolean(nativeAudio),
        ready:playerVideo?.readyState ?? 0,
      });
    }

    readAudio.current = updateAudio;

    function loadNativeHls(video, url) {
      // Metadata alone may omit alternate audio until WebKit buffers media.
      if (voices.length > 1) video.preload = 'auto';
      function discoverAudio() {
        if (video.audioTracks !== nativeAudio) {
          nativeAudio = video.audioTracks;
          for (const event of ['addtrack', 'removetrack', 'change']) {
            nativeAudio?.addEventListener(event, updateAudio, { signal:mediaEvents.signal });
          }
        }
        updateAudio();
      }
      for (const event of ['loadedmetadata','loadeddata','canplay','playing'])
        video.addEventListener(event, discoverAudio, { signal:mediaEvents.signal });
      discoverAudio();
      video.src = url;
      if (changingMedia.current?.nativePaused) video.load();
    }

    const attach = (video) => {
      playerVideo = video;
      videoRef.current = video;
      if (videoId) video.id = videoId;
      video.disableRemotePlayback = true;
      video.playsInline = true;
      video.controls = false;
      video.addEventListener('waiting',()=>setLoading(true),{signal});
      for (const event of ['canplay','playing']) video.addEventListener(event,()=>setLoading(false),{signal});
      video.addEventListener('progress',()=>{
        setBuffered(video.buffered.length ? video.buffered.end(video.buffered.length-1) : 0);
      },{signal});
      video.addEventListener('enterpictureinpicture',()=>setPip(true),{signal});
      video.addEventListener('leavepictureinpicture',()=>setPip(false),{signal});
      video.addEventListener('webkitpresentationmodechanged',()=>setPip(video.webkitPresentationMode==='picture-in-picture'),{signal});

      function finishMediaSwitch(swap) {
        changingMedia.current=null;
        initialized.current=true;
        setTime(video.currentTime);
        if (swap.play) void play({silent:true});
        else if (!video.paused) pause({silent:true});
      }

      function restoreMediaPosition(event) {
        const swap=changingMedia.current;
        if (!swap || video.readyState < 1 || !Number.isFinite(video.duration)) return;
        if (swap.nativePaused) {
          if (video.currentSrc!==swap.url || video.readyState<2) return;
          if (event?.type === 'loadeddata' || event?.type === 'canplay') swap.hasFrame=true;
          if (!swap.hasFrame || !video.seekable.length || swap.checkSeek || video.seeking) return;
        }
        const queued=commands.current.seek;
        const target=Math.max(0,Math.min(queued?.value ?? swap.time,video.duration-0.05));
        // Native HLS metadata can arrive before the replacement timeline can seek.
        if (swap.native && target > 0 && !Array.from({length:video.seekable.length},(_,index)=>index)
          .some(index=>target>=video.seekable.start(index) && target<=video.seekable.end(index))) return;

        if (swap.nativePaused) {
          swap.time=target;
          delete commands.current.seek;
          if (Math.abs(video.currentTime-target)<0.015) {
            finishMediaSwitch(swap);
          } else {
            swap.checkSeek=true;
            swap.attempts=(swap.attempts ?? 0)+1;
            video.currentTime=target;
          }
          return;
        }

        changingMedia.current=null;
        initialized.current=true;
        delete commands.current.seek;
        seekTo(target,{silent:true});
        if (swap.play) void play({silent:true});
        else if (!video.paused) pause({silent:true});
      }

      for (const event of ['loadeddata','progress','canplay','durationchange']) {
        video.addEventListener(event,restoreMediaPosition,{signal});
      }
      video.addEventListener('loadedmetadata', () => {
        if (!Number.isFinite(video.duration)) return;
        setDuration(video.duration);
        setPipAvailable(Boolean(document.pictureInPictureEnabled && video.requestPictureInPicture ||
          video.webkitSupportsPresentationMode?.('picture-in-picture')));
        if (changingMedia.current) {
          restoreMediaPosition();
          return;
        }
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
        if(!changingMedia.current) setTime(video.currentTime);
        saveProgress();
      }, { signal });
      video.addEventListener('play', () => {
        completed = false;
        setPlaying(true);
        if (!changingMedia.current && !suppressed.current.play) callbacks.current.onPlay?.(video.currentTime);
        suppressed.current.play = false;
      }, { signal });
      video.addEventListener('pause', () => {
        setPlaying(false);
        if (!changingMedia.current && !video.ended && !suppressed.current.pause) callbacks.current.onPause?.(video.currentTime);
        suppressed.current.pause = false;
        saveProgress(true);
      }, { signal });
      video.addEventListener('seeking', () => {
        if (!changingMedia.current) setTime(video.currentTime);
      }, { signal });
      video.addEventListener('seeked', () => {
        const swap=changingMedia.current;
        if (swap?.nativePaused) {
          if (!swap.checkSeek) return;
          swap.checkSeek=false;
          if (commands.current.seek) {
            swap.attempts=0;
            restoreMediaPosition();
          } else if (Math.abs(video.currentTime-swap.time)<=0.25 || swap.attempts>=3) {
            finishMediaSwitch(swap);
          } else {
            // Safari can acknowledge the seek while still reporting time zero.
            restoreMediaPosition();
          }
          return;
        }
        setTime(video.currentTime);
        const target = suppressed.current.seek;
        suppressed.current.seek = undefined;
        if (!changingMedia.current && (target === undefined || Math.abs(video.currentTime - target) > 0.25)) {
          callbacks.current.onSeek?.(video.currentTime);
        }
        saveProgress(true);
      }, { signal });
      video.addEventListener('volumechange', () => {setMuted(video.muted);setVolume(video.volume);}, { signal });
      video.addEventListener('ratechange', () => setSpeed(video.playbackRate), { signal });
      video.addEventListener('ended', () => {
        completed = true;
        saveProgress(true);
        callbacks.current.onEnded?.();
        if (callbacks.current.autoNext) callbacks.current.onNext?.({ autoplay: true });
      }, { signal });
      video.addEventListener('error', () => {
        const swap=changingMedia.current;
        if (!video.error) return;
        if (swap) {
          // Aborting the previous resource may dispatch an error during src teardown.
          // Native/MP4 failures for the selected URL and fatal hls.js errors still surface.
          if (swap.resetting || video.error.code===1 || hls || video.currentSrc!==swap.url) return;
          changingMedia.current=null;
        }
        setFatalError('videoError');
      }, { signal });
      window.addEventListener('pagehide', () => saveProgress(true), { signal });
      onVideo?.(video);

      const request = commands.current.playing;
      delete commands.current.playing;
      if (request?.value ?? autoPlay) void play({ silent: request?.silent });
    };

    function loadMedia(video, url) {
      mediaEvents.abort();
      mediaEvents=new AbortController();
      if(hls) hls.destroy();
      hls=undefined; nativeAudio=undefined; hlsRef.current=null;
      recoveries=0; networkRetries=0;
      setAudio({tracks:[],picked:-1}); setQuality({tracks:[],picked:-1});
      setBuffered(0); setFatalError(''); setLoading(true);
      if(/\.mp4(?:[?#]|$)/i.test(url)) { video.src=url; return; }
      const nativeHls = video.canPlayType('application/vnd.apple.mpegurl');
      const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      const supportsMse = Hls.isSupported();
      if (nativeHls && (appleMobile || !supportsMse)) {
        if (changingMedia.current) {
          changingMedia.current.native=true;
          changingMedia.current.nativePaused=!changingMedia.current.play;
          // A paused switch still needs to load the frame at the restored position.
          video.preload='auto';
        }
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
            setFatalError('streamError');
          }
        });
        hls.loadSource(url);
        hls.attachMedia(video);
      } else {
        setFatalError('hlsError');
      }
    }
    changeMedia.current = (url) => {
      const video=playerVideo;
      if(!video) return;
      const previous=changingMedia.current;
      const swap={url,time:previous?.time ?? video.currentTime,play:previous?.play ?? !video.paused,resetting:true};
      changingMedia.current=swap;
      if(swap.play) suppressed.current.play=true;
      initialized.current=false;
      try {
        loadMedia(video,url);
      } finally {
        swap.resetting=false;
      }
      if(changingMedia.current?.play) void play({silent:true});
    };
    const art = new Artplayer({
      container: mountRef.current, url: startVoice?.path ?? source, type: 'm3u8', volume: 0.75, theme: '#f1f1f3',
      playsInline: true, hotkey: false, autoPlayback: false, autoplay: false, mutex: false,
      backdrop: false, fastForward: false, gesture: false, miniProgressBar: false,
      moreVideoAttr: { preload: 'metadata', playsInline: true },
      customType:{m3u8(video,url){loadMedia(video,url); attach(video);}},
    });

    function updateFullscreen() {
      setFullscreen(document.fullscreenElement === rootRef.current);
    }
    document.addEventListener('fullscreenchange', updateFullscreen, { signal });

    return () => {
      saveProgress(true);
      initialized.current = false;
      eventHandlers.abort();
      mediaEvents.abort();
      changeMedia.current=null;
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
    if (fatalError) onError?.(playerLabels[uiLanguage()][fatalError]);
  }, [fatalError, onError]);

  const subtitleTracks = episode?.episode_subtitles ?? noTracks;
  // Episode-level ASS is timed to the primary edition, not a partner's alternative cut.
  const subtitleUrl = activeSource===source ? resolveMediaUrl(subtitleTracks.find(({ id }) => String(id) === subtitles)?.ass_url) : '';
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
      if (!cancelled) setSubtitleError('subtitleError');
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

  function selectAudio(id,persist=true) {
    const track=audio.tracks.find(item=>item.id===id);
    if (persist && track) {
      manualAudio.current=true;
      savePlayerChoice(audioKey,{label:track.label,lang:track.lang});
    }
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
  useEffect(()=>{
    if (separate || manualAudio.current || audio.tracks.length<2 || (audio.native && audio.ready<1)) return;
    const saved=storedPlayerChoice(audioKey);
    const preferred=trackLanguage(preferredLanguage);
    const match=audio.tracks.find(track=>saved && saved.lang===track.lang && saved.label===track.label)
      ?? audio.tracks.find(track=>track.lang===(saved?.lang ?? (preferred==='und' ? 'und' : preferred)) && track.lang!=='und')
      ?? (language==='uk' ? audio.tracks.find(track=>track.lang==='uk') : null);
    if (!match || match.id===audio.picked) return;
    // WebKit can restore its preferred media selection after initially exposing
    // the tracks. Reapply after metadata and on subsequent readiness changes.
    const stage = `${match.id}:${audio.tracks.length}:${audio.ready}`;
    const attempts = audioAttempts.current.get(stage) || 0;
    if (attempts>=3) return;
    const timer=setTimeout(()=>{
      if (manualAudio.current) return;
      audioAttempts.current.set(stage,attempts+1);
      selectAudio(match.id,false);
    },audio.native ? 75 : 0);
    return ()=>clearTimeout(timer);
  },[audio,preferredLanguage,language,separate]);

  function selectEndpoint(id) {
    const target=endpoints.find(x=>x.id===id);
    if(!target) return;
    manualAudio.current=true;
    selectedVoice.current=target;
    savePlayerChoice(audioKey,{label:target.label,lang:target.lang});
    setVoiceId(target.id);
    if(target.path!==activeSource) { changeMedia.current?.(target.path); setActiveSource(target.path); }
    else readAudio.current?.();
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

  function adjustVolume(value) {
    const video=videoRef.current;
    if (!video) return;
    video.volume=Math.max(0,Math.min(1,value));
    video.muted=video.volume===0;
  }
  async function togglePip() {
    const video=videoRef.current;
    if (!video) return;
    try {
      if (document.pictureInPictureElement===video) await document.exitPictureInPicture();
      else if (document.pictureInPictureEnabled && video.requestPictureInPicture) await video.requestPictureInPicture();
      else video.webkitSetPresentationMode?.(pip?'inline':'picture-in-picture');
    } catch { /* The browser can temporarily deny picture-in-picture. */ }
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
      case 'ArrowUp': adjustVolume(volume+0.05); break;
      case 'ArrowDown': adjustVolume(volume-0.05); break;
      case 'KeyF': void toggleFullscreen(); break;
      case 'KeyM': toggleMute(); break;
      case 'KeyN': if (locked || !onNext) return; onNext({autoplay:playing}); break;
      default: return;
    }
    event.preventDefault();
    revealControls();
  }

  const opStart = episode?.op_start;
  const opEnd = episode?.op_end;
  const showSkip = !locked && Number.isInteger(opStart) && Number.isInteger(opEnd)
    && opEnd > opStart && opEnd <= duration && time >= opStart && time < opEnd;
  const displayTime = Math.min(time, duration);
  const played = duration ? displayTime / duration * 100 : 0;
  const hasOpening=Number.isInteger(opStart)&&Number.isInteger(opEnd)&&opEnd>opStart&&opStart>=0&&opEnd<=duration;
  const skipped=useRef(false);
  useEffect(()=>{
    if (showSkip && playing && skipAutomatically && !skipped.current) {
      skipped.current=true;
      seekTo(opEnd);
    }
  },[showSkip,playing,skipAutomatically,opEnd]);
  const defaultVoice = (voices.find((voice) => voice.is_default) ?? voices[0])?.studio_name;
  const selectedAudio = audio.tracks.find(({ id }) => id === audio.picked) ?? audio.tracks[0];
  const studio = (separate && byExplicitVoice?.label) || selectedAudio?.label || defaultVoice;
  const studioLang=(separate && byExplicitVoice?.lang) || selectedAudio?.lang!=='und' && selectedAudio?.lang ||
    trackLanguage(voices.find(voice=>voice.studio_name===studio)?.lang,studio);

  function screenTap(event) {
    revealControls();
    const start=pointer.current;
    if (event.pointerType!=='touch' || locked || !start || event.target.closest('button') ||
        Math.hypot(event.clientX-start.x,event.clientY-start.y)>16) return;
    const rect=event.currentTarget.getBoundingClientRect();
    const side=event.clientX-rect.left<rect.width/2 ? -1 : 1;
    const now=performance.now();
    if (tap.current?.side===side && now-tap.current.at<340) {
      seekTo((videoRef.current?.currentTime ?? 0)+side*10);
      setJump(side);
      clearTimeout(jumpTimer.current);
      jumpTimer.current=setTimeout(()=>setJump(0),520);
      tap.current=null;
    } else tap.current={side,at:now};
  }

  return <section
    className={`anime-player${webFullscreen ? ' anime-player--web-fullscreen' : ''}${cinema ? ' anime-player--cinema' : ''}${chrome || !playing || settings ? '' : ' anime-player--idle'}`}
    ref={rootRef} tabIndex={0} aria-label={title} onKeyDown={handleHotkey} onPointerMove={revealControls} data-komi-player
  >
    <div className="anime-player__screen" onPointerDown={(event)=>{pointer.current={x:event.clientX,y:event.clientY};}}
      onPointerUp={screenTap} onClick={(event) => {
      if (!event.target.closest('button')) rootRef.current.focus({ preventScroll: true });
    }}>
      <div className="anime-player__art" ref={mountRef} />
      <div className="anime-player__hud">
        <div className="anime-player__heading"><strong>{title}</strong>
          {episode?.episode_number && <small>{labels.episode} {episode.episode_number}
            {episodeTitle ? ` · ${episodeTitle}` : ''}</small>}
        </div>
        {studio && <div className="anime-player__studio" title={studio}>
          {languageBadge[studioLang] && <span aria-hidden="true">{languageBadge[studioLang]} · </span>}
          <span className="anime-player__voice">{studio}</span>
        </div>}
      </div>
      {!locked && !playing && !fatalError && <button type="button" className="anime-player__center"
        onClick={togglePlay} aria-label={time ? labels.resume : labels.play}>{buttonIcon('play')}</button>}
      {jump!==0 && <div className={`anime-player__jump anime-player__jump--${jump<0?'back':'forward'}`} aria-live="polite">
        {jump<0?'−':'+'}10
      </div>}
      {showSkip && <button type="button" className="anime-player__skip" onClick={() => seekTo(opEnd)}>
        {labels.skip} {buttonIcon('next')}
      </button>}
      {loading && playing && !fatalError && <p className="anime-player__error" role="status">{labels.loading}</p>}
      {fatalError && <p className="anime-player__error" role="alert">{labels[fatalError]}</p>}
      {subtitleError && <p className="anime-player__subtitle-error" role="status">{labels[subtitleError]}</p>}
    </div>
    <div className="anime-player__controls">
      <div className="anime-player__track" style={{
        '--played':`${played}%`,'--buffered':`${duration?Math.min(buffered,duration)/duration*100:0}%`,
        '--opening-start':`${hasOpening?opStart/duration*100:0}%`,
        '--opening-width':`${hasOpening?(opEnd-opStart)/duration*100:0}%`,
      }}>
        <span className="anime-player__track-rail" aria-hidden="true" />
        {preview!==null && <output className="anime-player__preview" aria-hidden="true"
          style={{left:`clamp(22px, ${preview*100}%, calc(100% - 22px))`}}>{timeLabel(preview*duration)}</output>}
        <input className="anime-player__timeline" type="range" aria-label={labels.timeline}
        aria-valuetext={timeLabel(displayTime)} min="0" max={duration || 1} step="0.05" value={displayTime}
        disabled={locked || !duration} onPointerMove={event=>{
          const rect=event.currentTarget.getBoundingClientRect();
          if(duration)setPreview(Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width)));
        }} onPointerLeave={()=>setPreview(null)} onPointerUp={()=>setPreview(null)}
        onChange={(event) => seekTo(Number(event.target.value))} />
      </div>
      <div className="anime-player__toolbar">
        {!locked && <IconButton icon={playing ? 'pause' : 'play'} label={playing ? labels.pause : labels.play} onClick={togglePlay} />}
        {onNext && <IconButton icon="next" label={labels.next} onClick={() => onNext({ autoplay: playing })} />}
        <IconButton icon={muted ? 'mute' : 'volume'} label={muted ? labels.unmute : labels.mute} onClick={toggleMute} />
        <input type="range" className="anime-player__volume" min="0" max="1" step=".01" aria-label={labels.volume}
          value={muted?0:volume} onChange={event=>adjustVolume(Number(event.target.value))} />
        <span className="anime-player__time">{timeLabel(displayTime)} <span>/ {timeLabel(duration)}</span></span>
        <div className="anime-player__spacer"/>
        {(studio || subtitleTracks.length>0) && <IconButton icon="tracks" label={labels.tracks}
          aria-expanded={settings==='tracks'} aria-controls={settings==='tracks'?settingsId:undefined}
          onClick={event=>{escapeSettings.current=event.currentTarget;setSettings(value=>value==='tracks'?false:'tracks');}} />}
        <IconButton icon="settings" label={labels.settings} aria-expanded={settings==='all'}
          aria-controls={settings==='all'?settingsId:undefined}
          onClick={event=>{escapeSettings.current=event.currentTarget;setSettings(value=>value==='all'?false:'all');}} />
        <IconButton icon="cinema" label={labels.cinema} aria-pressed={cinema} onClick={()=>setCinema(!cinema)} />
        {pipAvailable && <IconButton icon="pip" label={labels.pip} aria-pressed={pip} onClick={()=>void togglePip()}/>}
        <IconButton icon="fullscreen" label={fullscreen || webFullscreen ? labels.exitFull : labels.full}
          onClick={() => void toggleFullscreen()} />
      </div>
    </div>
    {settings && <div className="anime-player__settings" id={settingsId}>
      {settings==='all' && <label className="anime-player__mobile-volume">{labels.volume}
        <input type="range" min="0" max="1" step=".01" value={muted?0:volume}
          onChange={event=>adjustVolume(Number(event.target.value))} />
      </label>}
      {settings==='all' && !lockSpeed && <label>{labels.speed}<select value={speed} onChange={(event) => { if (videoRef.current) videoRef.current.playbackRate = Number(event.target.value); }}>
        {speeds.map((value) => <option key={value} value={value}>{value}×</option>)}
      </select></label>}
      {settings==='all' && <label>{labels.quality}<select value={quality.picked} disabled={quality.tracks.length < 2}
        onChange={(event) => selectQuality(Number(event.target.value))}>
        {(quality.tracks.length ? quality.tracks : [autoQuality]).map(({ id, label }) => <option key={id} value={id}>{id<0?labels.auto:label}</option>)}
      </select></label>}
      {separate && <label>{labels.audio}
        <select aria-label={labels.audio} value={byExplicitVoice?.id ?? initialVoice?.id ?? ''} onChange={event=>selectEndpoint(event.target.value)}>
          {!initialVoice && <option value="">{labels.audio}</option>}
          {trackOptions(endpoints,labels)}
        </select></label>}
      {!separate && studio && <label>{labels.audio}
        <select aria-label={labels.audio} value={selectedAudio?.id ?? -1}
          disabled={audio.tracks.length < 2} onChange={(event) => selectAudio(Number(event.target.value))}>
          {trackOptions(audio.tracks.length ? audio.tracks.map(track=>({...track,label:track.label || `${labels.track} ${track.id+1}`}))
            : [{id:-1,label:studio,lang:studioLang}],labels)}
        </select></label>}
      {activeSource===source && subtitleTracks.length > 0 && <label>{labels.subtitles}<select aria-label={labels.subtitles} value={subtitles} onChange={(event) => {
        setSubtitleError('');
        const id=event.target.value;
        const track=subtitleTracks.find(item=>String(item.id)===id);
        savePlayerChoice(subtitlesKey,track ? {label:track.label,lang:trackLanguage(track.lang,track.label)} : null);
        setSubtitles(id);
      }}>
        <option value="">{labels.off}</option>
        {trackOptions(subtitleTracks.map(track=>({...track,id:String(track.id),lang:trackLanguage(track.lang,track.label)})),labels)}
      </select></label>}
      {settings==='all' && <label className="anime-player__toggle"><input type="checkbox" checked={skipAutomatically}
        onChange={event=>{setSkipAutomatically(event.target.checked);savePlayerChoice(skipKey,event.target.checked);}} />{labels.autoSkip}</label>}
      {settings==='all' && <details className="anime-player__keys"><summary>{labels.shortcuts}</summary><p>{labels.keys}</p></details>}
    </div>}
  </section>;
});

export const CustomAnimePlayer = forwardRef(function CustomAnimePlayer({
  episode, fallbackUrl, title = playerLabels[uiLanguage()].player, progressKey, fontUrls = noFonts, ...options
}, ref) {
  const source = resolveMediaUrl(episode?.master_m3u8_url || episode?.stream_url);
  if (!source) {
    const fallback = resolveMediaUrl(fallbackUrl, globalThis.location?.href);
    return <section className="anime-player anime-player--fallback" aria-label={title}>
      {fallback ? <iframe src={fallback} title={title} allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
        allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        : <p>{playerLabels[uiLanguage()].missing}</p>}
    </section>;
  }
  const identity = episode.id ?? `${episode.anime_id ?? 'anime'}/${episode.episode_number}`;
  const storageKey = progressKey === false ? null : `anime-player:progress:${progressKey ?? identity}`;
  return <StreamPlayer key={`${identity}:${storageKey}:${source}`} ref={ref}
    title={title} episode={episode} source={source} fontUrls={fontUrls} progressKey={storageKey} {...options} />;
});
