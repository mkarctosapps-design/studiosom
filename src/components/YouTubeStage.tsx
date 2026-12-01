import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import {
  Bluetooth,
  Mic,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Speaker,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AudioOutputDevice, PlaybackState, YouTubeVideo } from '../types/media';
import { formatSeconds } from '../utils/aiParser';

interface YTPlayerInstance {
  loadVideoById: (videoId: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YouTubeWindow extends Window {
  YT?: {
    Player: new (
      el: HTMLElement | string,
      opts: {
        videoId?: string;
        playerVars?: Record<string, number | string>;
        events?: {
          onReady?: (ev: { target: YTPlayerInstance }) => void;
          onStateChange?: (ev: { data: number; target: YTPlayerInstance }) => void;
          onError?: () => void;
        };
      }
    ) => YTPlayerInstance;
    PlayerState?: {
      ENDED: number;
      PLAYING: number;
      PAUSED: number;
      BUFFERING: number;
      CUED: number;
    };
  };
  onYouTubeIframeAPIReady?: () => void;
}

export interface YouTubeStageHandle {
  loadVideo: (video: YouTubeVideo) => void;
  play: () => void;
  pause: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  setMuted: (muted: boolean) => void;
}

interface YouTubeStageProps {
  currentVideo: YouTubeVideo | null;
  playback: PlaybackState;
  activeAudioDevice: AudioOutputDevice | null;
  onPlaybackSync: (patch: Partial<PlaybackState>) => void;
  onPlayPause: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onSeek: (seconds: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onAutoEnded: () => void;
  onQuickPrompt: (prompt: string) => void;
}

export const YouTubeStage = forwardRef<YouTubeStageHandle, YouTubeStageProps>(function YouTubeStage(
  {
    currentVideo,
    playback,
    activeAudioDevice,
    onPlaybackSync,
    onPlayPause,
    onNext,
    onPrevious,
    onSeek,
    onVolumeChange,
    onToggleMute,
    onAutoEnded,
    onQuickPrompt,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const pendingVideoRef = useRef<string | null>(null);
  const [needsUserGesture, setNeedsUserGesture] = useState(false);

  const syncRef = useRef(onPlaybackSync);
  syncRef.current = onPlaybackSync;
  const endedRef = useRef(onAutoEnded);
  endedRef.current = onAutoEnded;
  const volumeRef = useRef(playback.volume);
  volumeRef.current = playback.volume;

  // Load YouTube IFrame API once
  useEffect(() => {
    const win = window as YouTubeWindow;
    let cancelled = false;

    const initPlayer = () => {
      if (cancelled || !containerRef.current || !win.YT?.Player || playerRef.current) return;
      playerRef.current = new win.YT.Player(containerRef.current, {
        playerVars: {
          autoplay: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          enablejsapi: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (ev) => {
            readyRef.current = true;
            ev.target.setVolume(volumeRef.current);
            if (pendingVideoRef.current) {
              ev.target.loadVideoById(pendingVideoRef.current);
              pendingVideoRef.current = null;
            }
          },
          onStateChange: (ev) => {
            const YTState = win.YT?.PlayerState;
            if (!YTState) return;
            if (ev.data === YTState.PLAYING) {
              setNeedsUserGesture(false);
              syncRef.current({
                status: 'playing',
                currentTime: ev.target.getCurrentTime?.() || 0,
                duration: ev.target.getDuration?.() || 0,
              });
            } else if (ev.data === YTState.PAUSED) {
              syncRef.current({
                status: 'paused',
                currentTime: ev.target.getCurrentTime?.() || 0,
                duration: ev.target.getDuration?.() || 0,
              });
            } else if (ev.data === YTState.BUFFERING) {
              syncRef.current({ status: 'buffering' });
            } else if (ev.data === YTState.ENDED) {
              endedRef.current();
            }
          },
          onError: () => {
            setNeedsUserGesture(false);
          },
        },
      });
    };

    if (win.YT?.Player) {
      initPlayer();
    } else {
      const prevReady = win.onYouTubeIframeAPIReady;
      win.onYouTubeIframeAPIReady = () => {
        prevReady?.();
        initPlayer();
      };
      if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      playerRef.current?.destroy();
      playerRef.current = null;
      readyRef.current = false;
    };
  }, []);

  // Poll real currentTime while playing
  useEffect(() => {
    if (playback.status !== 'playing') return;
    const timer = window.setInterval(() => {
      const p = playerRef.current;
      if (!p || !readyRef.current) return;
      try {
        const currentTime = p.getCurrentTime();
        const duration = p.getDuration();
        if (Number.isFinite(currentTime) && Number.isFinite(duration)) {
          syncRef.current({ currentTime, duration });
        }
      } catch {
        // Ignore transient YT API read errors
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [playback.status]);

  // Detect blocked autoplay when remote triggers playback on unopened tab
  useEffect(() => {
    if (!currentVideo || playback.status !== 'playing') {
      setNeedsUserGesture(false);
      return;
    }
    const timer = window.setTimeout(() => {
      const p = playerRef.current;
      const win = window as YouTubeWindow;
      if (p && readyRef.current && win.YT?.PlayerState) {
        const state = p.getPlayerState?.();
        if (state === -1 || state === win.YT.PlayerState.CUED) {
          setNeedsUserGesture(true);
        }
      }
    }, 2600);
    return () => window.clearTimeout(timer);
  }, [currentVideo?.id, playback.status]);

  // Keep YT.Player volume & mute state synced whenever playback state updates (e.g. from phone)
  useEffect(() => {
    const p = playerRef.current;
    if (!p || !readyRef.current) return;
    try {
      p.setVolume(playback.volume);
      if (playback.muted || playback.volume === 0) {
        p.mute();
      } else {
        p.unMute();
      }
    } catch {
      // Ignore transient YT API read errors
    }
  }, [playback.volume, playback.muted]);

  useImperativeHandle(ref, () => ({
    loadVideo: (video) => {
      if (playerRef.current && readyRef.current) {
        playerRef.current.loadVideoById(video.id);
        playerRef.current.setVolume(volumeRef.current);
        playerRef.current.playVideo();
      } else {
        pendingVideoRef.current = video.id;
      }
    },
    play: () => {
      if (playerRef.current && readyRef.current) {
        playerRef.current.playVideo();
      }
    },
    pause: () => {
      if (playerRef.current && readyRef.current) {
        playerRef.current.pauseVideo();
      }
    },
    seek: (seconds) => {
      if (playerRef.current && readyRef.current) {
        playerRef.current.seekTo(seconds, true);
      }
    },
    setVolume: (vol) => {
      volumeRef.current = vol;
      if (playerRef.current && readyRef.current) {
        playerRef.current.setVolume(vol);
        if (vol === 0) playerRef.current.mute();
        else playerRef.current.unMute();
      }
    },
    setMuted: (muted) => {
      if (playerRef.current && readyRef.current) {
        if (muted) playerRef.current.mute();
        else playerRef.current.unMute();
      }
    },
  }));

  const isPlaying = playback.status === 'playing' || playback.status === 'buffering';
  const duration = playback.duration || 0;
  const currentTime = Math.min(playback.currentTime || 0, duration || playback.currentTime || 0);

  return (
    <section
      aria-label="Reprodutor YouTube do Notebook"
      className="rounded-2xl border border-white/10 bg-[#15171C] overflow-hidden"
    >
      {/* 16:9 Video Frame */}
      <div className="relative aspect-video w-full bg-[#090A0D]">
        {currentVideo && (
          <img
            src={currentVideo.thumbnail}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-35 blur-[2px]"
          />
        )}
        <div
          className={`relative z-10 h-full w-full ${currentVideo ? 'block' : 'hidden'}`}
          data-testid="youtube-player-frame"
        >
          <div ref={containerRef} className="h-full w-full" />
        </div>

        {!currentVideo && (
          <div className="relative h-full w-full overflow-hidden">
            <img
              src="/src/assets/images/studio_bluetooth_stage_1796161320130.jpg"
              alt="Estúdio de áudio Sonora AI conectado ao alto-falante Bluetooth"
              className="h-full w-full object-cover opacity-80"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0C0D10] via-[#0C0D10]/55 to-transparent" />
            <div className="absolute inset-0 flex flex-col justify-end p-6 sm:p-8">
              <p className="text-xs font-medium tracking-wide text-amber-400">
                Pronto para reproduzir no notebook
              </p>
              <h2 className="mt-2 max-w-xl text-2xl sm:text-3xl font-semibold tracking-tight text-white [text-wrap:balance]">
                Peça qualquer louvor, música ou vídeo por voz ou texto
              </h2>
              <p className="mt-2 max-w-lg text-sm text-zinc-300">
                A IA busca no YouTube em tempo real, inicia o vídeo aqui e envia o som para a caixa Bluetooth conectada.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onQuickPrompt('Eu quero louvor de Daniel e Samuel')}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
                >
                  <Mic className="h-4 w-4" />
                  Tocar Louvor Daniel e Samuel
                </button>
              </div>
            </div>
          </div>
        )}

        {currentVideo && needsUserGesture && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <button
              type="button"
              onClick={() => {
                playerRef.current?.playVideo();
                setNeedsUserGesture(false);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-3 text-sm font-semibold text-zinc-950 shadow-lg hover:bg-amber-400 transition-colors"
            >
              <Play className="h-4 w-4 fill-current" />
              Liberar som no Notebook
            </button>
          </div>
        )}
      </div>

      {/* Transport & Active Bluetooth Output Bar */}
      <div className="border-t border-white/10 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h3 className="truncate text-base sm:text-lg font-semibold text-white">
              {currentVideo ? currentVideo.title : 'Nenhuma faixa em reprodução'}
            </h3>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
              <span className="truncate max-w-[220px]">
                {currentVideo ? currentVideo.channel : 'Aguardando pedido por voz ou busca'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5 text-zinc-300">
                {activeAudioDevice?.isBluetooth ? (
                  <Bluetooth className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <Speaker className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                )}
                <span>
                  Saída: {activeAudioDevice ? activeAudioDevice.cleanName : 'Saída Padrão do Notebook'}
                </span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onPrevious}
              aria-label="Música anterior"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#1C1F26] text-zinc-200 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              <SkipBack className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onPlayPause}
              aria-label={isPlaying ? 'Pausar reprodução' : 'Tocar reprodução'}
              className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500 text-zinc-950 transition-colors hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-amber-300"
            >
              {isPlaying ? <Pause className="h-5 w-5 fill-current" /> : <Play className="h-5 w-5 fill-current ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={onNext}
              aria-label="Próxima música"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#1C1F26] text-zinc-200 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              <SkipForward className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrubber & Volume */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_180px] sm:items-center">
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs text-zinc-400 w-11 text-right">
              {formatSeconds(currentTime)}
            </span>
            <input
              type="range"
              aria-label="Progresso do vídeo"
              className="studio-slider w-full"
              min={0}
              max={duration > 0 ? Math.floor(duration) : 100}
              value={duration > 0 ? Math.floor(currentTime) : 0}
              disabled={!currentVideo || duration <= 0}
              onChange={(e) => onSeek(Number(e.target.value))}
            />
            <span className="font-mono text-xs text-zinc-400 w-11">
              {duration > 0 ? formatSeconds(duration) : currentVideo?.duration || '0:00'}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={playback.muted ? 'Ativar som' : 'Silenciar som'}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 shrink-0"
            >
              {playback.muted || playback.volume === 0 ? (
                <VolumeX className="h-4 w-4 text-zinc-400" />
              ) : (
                <Volume2 className="h-4 w-4 text-amber-400" />
              )}
            </button>
            <input
              type="range"
              aria-label="Volume do notebook"
              className="studio-slider w-full"
              min={0}
              max={100}
              value={playback.muted ? 0 : playback.volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
            />
            <span className="font-mono text-xs text-zinc-400 w-8 text-right">
              {playback.muted ? 0 : playback.volume}%
            </span>
          </div>
        </div>
      </div>
    </section>
  );
});
