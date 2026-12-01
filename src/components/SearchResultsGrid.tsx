import { ListPlus, Play, Search } from 'lucide-react';
import type { YouTubeVideo } from '../types/media';
import { VideoThumbnail } from './VideoThumbnail';

interface SearchResultsGridProps {
  videos: YouTubeVideo[];
  currentVideoId?: string;
  query: string;
  loading: boolean;
  onPlayVideo: (video: YouTubeVideo) => void;
  onAddToQueue: (video: YouTubeVideo) => void;
}

export function SearchResultsGrid({
  videos,
  currentVideoId,
  query,
  loading,
  onPlayVideo,
  onAddToQueue,
}: SearchResultsGridProps) {
  return (
    <section aria-label="Resultados reais do YouTube" className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-white">
            {query ? `Resultados para "${query}"` : 'Busca integrada do YouTube'}
          </h2>
          <p className="text-xs text-zinc-400">
            {videos.length > 0
              ? `${videos.length} vídeos encontrados · Clique para tocar no notebook`
              : 'Peça por voz ou digite um artista, louvor ou música acima'}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="rounded-xl border border-white/8 bg-[#15171C] overflow-hidden animate-pulse"
            >
              <div className="aspect-video bg-[#1C1F26]" />
              <div className="p-3 space-y-2">
                <div className="h-4 w-4/5 rounded bg-[#1C1F26]" />
                <div className="h-3 w-1/2 rounded bg-[#1C1F26]" />
              </div>
            </div>
          ))}
        </div>
      ) : videos.length === 0 ? (
        <div className="rounded-2xl border border-white/8 bg-[#15171C] p-8 text-center">
          <Search className="mx-auto h-8 w-8 text-zinc-500" />
          <p className="mt-3 text-sm font-medium text-zinc-200">
            Nenhum vídeo carregado ainda
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            Diga ou digite algo como "Eu quero louvor de Daniel e Samuel" para buscar e tocar automaticamente.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {videos.map((video) => {
            const isPlaying = currentVideoId === video.id;
            return (
              <article
                key={video.id}
                className={`group flex flex-col rounded-xl border overflow-hidden transition-colors ${
                  isPlaying
                    ? 'border-amber-500/60 bg-[#1B1812]'
                    : 'border-white/8 bg-[#15171C] hover:border-white/20'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onPlayVideo(video)}
                  aria-label={`Tocar ${video.title}`}
                  className="relative aspect-video w-full overflow-hidden bg-black text-left"
                >
                  <VideoThumbnail
                    src={video.thumbnail}
                    alt={video.title}
                    className="h-full w-full transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                  <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white">
                    {video.duration}
                  </span>
                  <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded bg-amber-500 px-2 py-1 text-[11px] font-semibold text-zinc-950 opacity-95 group-hover:bg-amber-400">
                    <Play className="h-3 w-3 fill-current" />
                    {isPlaying ? 'Tocando' : 'Tocar'}
                  </span>
                </button>

                <div className="flex flex-1 flex-col justify-between p-3 gap-2">
                  <div>
                    <h3 className="line-clamp-2 text-sm font-medium text-white leading-snug">
                      {video.title}
                    </h3>
                    <div className="mt-1 flex items-center gap-1.5 text-xs text-zinc-400">
                      <span className="truncate">{video.channel}</span>
                      {video.views && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{video.views}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1 border-t border-white/6">
                    <button
                      type="button"
                      onClick={() => onAddToQueue(video)}
                      aria-label={`Adicionar ${video.title} na fila`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-zinc-300 hover:bg-white/10 hover:text-white whitespace-nowrap"
                    >
                      <ListPlus className="h-3.5 w-3.5 text-amber-400" />
                      <span>Na fila</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
