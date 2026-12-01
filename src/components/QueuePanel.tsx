import { Play, Smartphone, Trash2 } from 'lucide-react';
import type { RoomState, YouTubeVideo } from '../types/media';
import { VideoThumbnail } from './VideoThumbnail';

interface QueuePanelProps {
  roomState: RoomState;
  wsConnected: boolean;
  onPlayVideo: (video: YouTubeVideo) => void;
  onRemoveFromQueue: (videoId: string) => void;
  onClearQueue: () => void;
  onOpenPairing: () => void;
}

export function QueuePanel({
  roomState,
  wsConnected,
  onPlayVideo,
  onRemoveFromQueue,
  onClearQueue,
  onOpenPairing,
}: QueuePanelProps) {
  return (
    <aside className="space-y-4">
      {/* Live Remote Room Status */}
      <section
        aria-label="Conexão com o Celular"
        className="rounded-2xl border border-white/10 bg-[#15171C] p-5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Smartphone className="h-4 w-4 text-amber-400 shrink-0" />
            <h2 className="text-base font-semibold text-white">Controle à Distância</h2>
          </div>
          <span className="font-mono text-xs text-zinc-300">
            Sala {roomState.roomId}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-300 border-t border-white/8 pt-3">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${wsConnected ? 'bg-emerald-400' : 'bg-zinc-500'}`}
              aria-hidden="true"
            />
            <span>{wsConnected ? 'Sincronizado em tempo real' : 'Reconectando...'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">
              {roomState.remoteCount} {roomState.remoteCount === 1 ? 'celular' : 'celulares'}
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenPairing}
            className="text-xs font-medium text-amber-400 hover:text-amber-300 underline underline-offset-4 whitespace-nowrap"
          >
            QR Code
          </button>
        </div>

        {roomState.lastCommand && (
          <div className="rounded-xl border border-white/8 bg-[#0C0D10] px-3 py-2.5 text-xs">
            <p className="text-zinc-400">
              Último pedido ({roomState.lastCommand.sender})
            </p>
            <p className="mt-0.5 text-white font-medium">"{roomState.lastCommand.text}"</p>
          </div>
        )}
      </section>

      {/* Queue List */}
      <section
        aria-label="Fila de reprodução"
        className="rounded-2xl border border-white/10 bg-[#15171C] p-5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">Próximas na Fila</h2>
            <p className="text-xs text-zinc-400">
              {roomState.queue.length === 0
                ? 'Fila vazia'
                : `${roomState.queue.length} ${roomState.queue.length === 1 ? 'faixa aguardando' : 'faixas aguardando'}`}
            </p>
          </div>
          {roomState.queue.length > 0 && (
            <button
              type="button"
              onClick={onClearQueue}
              className="text-xs text-zinc-400 hover:text-white whitespace-nowrap"
            >
              Limpar fila
            </button>
          )}
        </div>

        {roomState.queue.length === 0 ? (
          <p className="py-4 text-center text-xs text-zinc-500">
            Adicione louvores ou vídeos pelos resultados ou peça por voz: "Adiciona na fila..."
          </p>
        ) : (
          <ul className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
            {roomState.queue.map((video, index) => (
              <li
                key={video.id}
                className="flex items-center gap-2.5 rounded-xl border border-white/8 bg-[#1C1F26]/60 p-2"
              >
                <span className="font-mono text-xs text-zinc-500 w-5 text-center shrink-0">
                  {index + 1}
                </span>
                <button
                  type="button"
                  onClick={() => onPlayVideo(video)}
                  aria-label={`Tocar agora ${video.title}`}
                  className="relative h-11 w-16 overflow-hidden rounded-lg shrink-0"
                >
                  <VideoThumbnail src={video.thumbnail} alt={video.title} className="h-full w-full" />
                  <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 hover:opacity-100 transition-opacity">
                    <Play className="h-3.5 w-3.5 fill-white text-white" />
                  </span>
                </button>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-white">{video.title}</p>
                  <p className="truncate text-[11px] text-zinc-400">
                    {video.channel} · {video.duration}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveFromQueue(video.id)}
                  aria-label={`Remover ${video.title} da fila`}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-red-400 shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}
