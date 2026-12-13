import { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { CustomAnimePlayer, resolveMediaUrl } from './CustomAnimePlayer.jsx';

export const hasSource = (episode) => !!resolveMediaUrl((episode?.master_m3u8_url || episode?.stream_url));

export function mount(container, props) {
  const root = createRoot(container);
  const player = createRef();
  let resolveReady;
  const ready = new Promise((resolve) => { resolveReady = resolve; });
  root.render(<CustomAnimePlayer ref={player} {...props} onVideo={(video) => {
    props.onVideo?.(video);
    resolveReady(video);
  }} />);
  return {
    ready,
    play: (options) => player.current?.play(options),
    pause: (options) => player.current?.pause(options),
    seekTo: (time, options) => player.current?.seekTo(time, options),
    getCurrentTime: () => player.current?.getCurrentTime() ?? 0,
    unmount: () => { resolveReady(null); root.unmount(); },
  };
}
