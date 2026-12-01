import { useEffect, useRef, useState } from 'react';
import {
  Bluetooth,
  Laptop,
  ListPlus,
  Minus,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Speaker,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AudioFxState, RoomState, YouTubeVideo } from '../types/media';
import { formatSeconds } from '../utils/aiParser';
import { AudioStudioRack } from './AudioStudioRack';
import { VideoThumbnail } from './VideoThumbnail';
import { VoiceCommandBar } from './VoiceCommandBar';

interface MobileRemoteViewProps {
  roomState: RoomState;
  wsConnected: boolean;
  busy: boolean;
  aiFeedback: string | null;
  aiProviderLabel: string | null;
  errorMsg: string | null;
  onSubmitCommand: (text: string) => void;
  onPlayVideo: (video: YouTubeVideo) => void;
  onAddToQueue: (video: YouTubeVideo) => void;
  onChangeAudioFx: (patch: Partial<AudioFxState>) => void;
  onControl: (
    action: 'play' | 'pause' | 'next' | 'previous' | 'volume' | 'mute' | 'unmute' | 'select_audio' | 'test_audio',
    value?: number | string
  ) => void;
}

const VOLUME_PRESETS = [
  { label: 'Mudo', value: 0 },
  { label: '30%', value: 30 },
  { label: '60%', value: 60 },
  { label: '100%', value: 100 },
];

export function MobileRemoteView({
  roomState,
  wsConnected,
  busy,
  aiFeedback,
  aiProviderLabel,
  errorMsg,
  onSubmitCommand,
  onPlayVideo,
  onAddToQueue,
  onChangeAudioFx,
  onControl,
}: MobileRemoteViewProps) {
  const { currentVideo, playback, activeAudioDevice, audioDevices, hostConnected } = roomState;
  const isPlaying = playback.status === 'playing' || playback.status === 'buffering';
  const duration = playback.duration || 0;
  const currentTime = Math.min(playback.currentTime || 0, duration || playback.currentTime || 0);
  const progressPct = duration > 0 ? Math.min(100, Math.round((currentTime / duration) * 100)) : 0;

  const syncedVolume = playback.muted ? 0 : playback.volume;
  const [draftVolume, setDraftVolume] = useState(syncedVolume);
  const isDraggingRef = useRef(false);
  const lastEmitRef = useRef(0);

  useEffect(() => {
    if (!isDraggingRef.current) {
      setDraftVolume(syncedVolume);
    }
  }, [syncedVolume]);

  const commitVolume = (nextVol: number, force = false) => {
    const clamped = Math.max(0, Math.min(100, Math.round(nextVol)));
    setDraftVolume(clamped);
    const now = Date.now();
    if (force || now - lastEmitRef.current >= 110) {
      lastEmitRef.current = now;
      onControl('volume', clamped);
    }
  };

  return (
    <div className="space-y-5 pb-20 lg:pb-6">
      {/* Top Status & Controls Split on Desktop, Stacked Ergonomically on Mobile */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Notebook Live Mirror + Bluetooth Output + Remote Transport */}
        <section
          aria-label="Espelho do Notebook e Bluetooth"
          className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#15171C] p-5 space-y-5"
        >
          {/* Notebook & Bluetooth Connection Header */}
          <div className="flex items-start justify-between gap-3 border-b border-white/8 pb-4">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`flex h-11 w-11 items-center justify-center rounded-xl shrink-0 ${
                  hostConnected ? 'bg-emerald-500/15 text-emerald-400' : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                <Laptop className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs">
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${hostConnected ? 'bg-emerald-400' : 'bg-amber-400'}`}
                    aria-hidden="true"
                  />
                  <span className="truncate font-medium text-zinc-200">
                    {hostConnected ? `${roomState.hostDeviceName} online` : 'Aguardando notebook abrir a sala'}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 min-w-0 text-sm font-semibold">
                  {activeAudioDevice?.isBluetooth ? (
                    <>
                      <Bluetooth className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      <span className="truncate text-emerald-300">{activeAudioDevice.cleanName}</span>
                    </>
                  ) : (
                    <>
                      <Speaker className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                      <span className="truncate text-white">
                        {activeAudioDevice ? activeAudioDevice.cleanName : 'Saída Padrão do Notebook'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <span className="font-mono text-xs text-zinc-400 shrink-0 whitespace-nowrap">
              {wsConnected ? `Sala ${roomState.roomId}` : 'Offline'}
            </span>
          </div>

          {/* Now Playing Mirror */}
          <div className="flex items-center gap-3.5">
            <div className="h-16 w-24 overflow-hidden rounded-xl border border-white/10 bg-black shrink-0">
              <VideoThumbnail
                src={currentVideo?.thumbnail}
                alt={currentVideo?.title || 'Sem faixa tocando'}
                className="h-full w-full"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-amber-400 font-medium">
                {isPlaying ? 'Tocando agora no notebook' : currentVideo ? 'Pausado no notebook' : 'Pronto para tocar'}
              </p>
              <h2 className="truncate text-base font-semibold text-white mt-0.5">
                {currentVideo ? currentVideo.title : 'Nenhuma música selecionada'}
              </h2>
              <p className="truncate text-xs text-zinc-400">
                {currentVideo ? currentVideo.channel : 'Peça pelo microfone ou digite abaixo'}
              </p>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="space-y-1.5">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-amber-500 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex justify-between font-mono text-[11px] text-zinc-400">
              <span>{formatSeconds(currentTime)}</span>
              <span>{duration > 0 ? formatSeconds(duration) : currentVideo?.duration || '0:00'}</span>
            </div>
          </div>

          {/* Tactile >= 48px Transport Buttons */}
          <div className="flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => onControl('previous')}
              aria-label="Voltar música anterior no notebook"
              className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-[#1C1F26] text-white hover:bg-white/10 active:scale-95 transition-transform"
            >
              <SkipBack className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => onControl(isPlaying ? 'pause' : 'play')}
              aria-label={isPlaying ? 'Pausar no notebook' : 'Tocar no notebook'}
              className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500 text-zinc-950 shadow-lg hover:bg-amber-400 active:scale-95 transition-transform"
            >
              {isPlaying ? <Pause className="h-6 w-6 fill-current" /> : <Play className="h-6 w-6 fill-current ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={() => onControl('next')}
              aria-label="Avançar para próxima música no notebook"
              className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-[#1C1F26] text-white hover:bg-white/10 active:scale-95 transition-transform"
            >
              <SkipForward className="h-5 w-5" />
            </button>
          </div>

          {/* Remote Volume Control (Slider + Tactile -/+ Steps + Presets) */}
          <div className="space-y-3 border-t border-white/8 pt-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-300">Volume do Notebook</span>
              <span className="font-mono font-semibold text-amber-400">
                {draftVolume === 0 ? 'Mudo (0%)' : `${draftVolume}%`}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onControl(playback.muted || draftVolume === 0 ? 'unmute' : 'mute')}
                aria-label={playback.muted || draftVolume === 0 ? 'Reativar som do notebook' : 'Silenciar notebook'}
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#1C1F26] text-zinc-200 hover:bg-white/10 active:scale-95 transition-transform shrink-0"
              >
                {playback.muted || draftVolume === 0 ? (
                  <VolumeX className="h-5 w-5 text-zinc-400" />
                ) : (
                  <Volume2 className="h-5 w-5 text-amber-400" />
                )}
              </button>

              <button
                type="button"
                onClick={() => commitVolume(draftVolume - 10, true)}
                aria-label="Diminuir volume em 10%"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#1C1F26] text-white hover:bg-white/10 active:scale-95 transition-transform shrink-0"
              >
                <Minus className="h-4 w-4" />
              </button>

              <input
                type="range"
                aria-label="Volume remoto do notebook"
                className="studio-slider w-full"
                min={0}
                max={100}
                value={draftVolume}
                onPointerDown={() => {
                  isDraggingRef.current = true;
                }}
                onPointerUp={(e) => {
                  isDraggingRef.current = false;
                  commitVolume(Number((e.target as HTMLInputElement).value), true);
                }}
                onChange={(e) => commitVolume(Number(e.target.value), !isDraggingRef.current)}
              />

              <button
                type="button"
                onClick={() => commitVolume(draftVolume + 10, true)}
                aria-label="Aumentar volume em 10%"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#1C1F26] text-white hover:bg-white/10 active:scale-95 transition-transform shrink-0"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {VOLUME_PRESETS.map((preset) => {
                const isActive = draftVolume === preset.value;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => commitVolume(preset.value, true)}
                    className={`h-10 rounded-xl border font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                        : 'border-white/10 bg-[#1C1F26] text-zinc-300 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick Bluetooth Audio Output Switcher */}
          {audioDevices.length > 0 && (
            <div className="border-t border-white/8 pt-4 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-zinc-300">
                  Dispositivos detectados no notebook
                </p>
                <button
                  type="button"
                  onClick={() => onControl('test_audio', activeAudioDevice?.deviceId)}
                  className="text-xs font-medium text-amber-400 hover:text-amber-300"
                >
                  Testar som
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {audioDevices.map((dev) => {
                  const active = activeAudioDevice?.deviceId === dev.deviceId;
                  return (
                    <button
                      key={dev.deviceId}
                      type="button"
                      onClick={() => onControl('select_audio', dev.deviceId)}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                          : 'border-white/10 bg-[#1C1F26] text-zinc-300 hover:text-white'
                      }`}
                    >
                      {dev.isBluetooth ? (
                        <Bluetooth className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <Speaker className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                      )}
                      <span className="truncate max-w-[180px]">{dev.cleanName}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Right: AI Voice Request + Audio Studio Rack + Remote Video Switcher */}
        <div className="lg:col-span-7 space-y-4">
          <VoiceCommandBar
            busy={busy}
            aiFeedback={aiFeedback}
            aiProviderLabel={aiProviderLabel}
            errorMsg={errorMsg}
            onSubmitCommand={onSubmitCommand}
            compact
          />

          <AudioStudioRack
            audioFx={roomState.audioFx}
            onChangeFx={onChangeAudioFx}
            compact
          />

          <section
            aria-label="Escolher e trocar músicas pelo celular"
            className="rounded-2xl border border-white/10 bg-[#15171C] p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-white truncate">
                {roomState.lastSearchQuery
                  ? `YouTube: "${roomState.lastSearchQuery}"`
                  : 'Músicas encontradas'}
              </h3>
              <span className="font-mono text-xs text-zinc-400 whitespace-nowrap shrink-0">
                {roomState.searchResults.length} vídeos
              </span>
            </div>

            {roomState.searchResults.length === 0 ? (
              <p className="py-6 text-center text-xs text-zinc-400">
                Peça uma música acima (ex: "Eu quero louvor de Daniel e Samuel") para tocar e trocar faixas direto pelo celular.
              </p>
            ) : (
              <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {roomState.searchResults.map((video) => {
                  const isCurrent = currentVideo?.id === video.id;
                  return (
                    <div
                      key={video.id}
                      className={`flex items-center gap-3 rounded-xl border p-2.5 transition-colors ${
                        isCurrent
                          ? 'border-amber-500/50 bg-amber-500/10'
                          : 'border-white/8 bg-[#1C1F26]/70'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onPlayVideo(video)}
                        aria-label={`Tocar ${video.title} no notebook`}
                        className="relative h-14 w-24 overflow-hidden rounded-lg shrink-0"
                      >
                        <VideoThumbnail src={video.thumbnail} alt={video.title} className="h-full w-full" />
                        <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 font-mono text-[10px] text-white">
                          {video.duration}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onPlayVideo(video)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="line-clamp-2 text-sm font-medium text-white leading-snug">
                          {video.title}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-zinc-400">
                          {video.channel}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => onAddToQueue(video)}
                        aria-label={`Adicionar ${video.title} na fila`}
                        className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#0C0D10] text-zinc-200 hover:text-amber-400 shrink-0"
                      >
                        <ListPlus className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
