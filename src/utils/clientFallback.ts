import type { AiCommandResult, YouTubeVideo } from '../types/media';
import { formatSeconds, parseVoiceIntentFallback } from './aiParser';

export async function safeParseJson<T>(res: Response): Promise<T | null> {
  try {
    const raw = await res.text();
    if (!raw || !raw.trim()) return null;
    const trimmed = raw.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
      return null;
    }
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

interface PipedItem {
  url?: string;
  type?: string;
  title?: string;
  uploaderName?: string;
  duration?: number;
  views?: number;
  thumbnail?: string;
}

interface InvidiousItem {
  type?: string;
  videoId?: string;
  title?: string;
  author?: string;
  lengthSeconds?: number;
  viewCount?: number;
  videoThumbnails?: Array<{ url?: string }>;
}

export async function searchYouTubeClientFallback(query: string): Promise<YouTubeVideo[]> {
  const pipedMirrors = [
    'https://pipedapi.kavin.rocks',
    'https://pipedapi.adminforge.de',
    'https://api.piped.private.coffee',
  ];

  for (const base of pipedMirrors) {
    try {
      const res = await fetch(
        `${base}/search?q=${encodeURIComponent(query)}&filter=videos`,
        { signal: AbortSignal.timeout(5500) }
      );
      if (!res.ok) continue;
      const data = await safeParseJson<{ items?: PipedItem[] }>(res);
      const items = (data?.items || []).filter((i) => i.url?.includes('watch?v='));
      if (items.length > 0) {
        return items.slice(0, 12).map((item) => {
          const id = item.url?.split('v=')[1]?.split('&')[0] || '';
          const views = item.views
            ? item.views >= 1_000_000
              ? `${(item.views / 1_000_000).toFixed(1).replace('.', ',')} mi de visualizações`
              : `${Math.round(item.views / 1_000)} mil visualizações`
            : '';
          return {
            id,
            title: item.title || 'Vídeo do YouTube',
            channel: item.uploaderName || 'YouTube',
            duration: item.duration && item.duration > 0 ? formatSeconds(item.duration) : 'AO VIVO',
            views,
            thumbnail: item.thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          };
        }).filter((v) => Boolean(v.id));
      }
    } catch {
      // Try next mirror
    }
  }

  const invidiousMirrors = [
    'https://inv.nadeko.net',
    'https://invidious.nerdvpn.de',
  ];

  for (const base of invidiousMirrors) {
    try {
      const res = await fetch(
        `${base}/api/v1/search?q=${encodeURIComponent(query)}&type=video`,
        { signal: AbortSignal.timeout(5500) }
      );
      if (!res.ok) continue;
      const items = await safeParseJson<InvidiousItem[]>(res);
      if (items && items.length > 0) {
        return items
          .filter((i) => Boolean(i.videoId))
          .slice(0, 12)
          .map((item) => ({
            id: item.videoId!,
            title: item.title || 'Vídeo do YouTube',
            channel: item.author || 'YouTube',
            duration: item.lengthSeconds ? formatSeconds(item.lengthSeconds) : 'AO VIVO',
            views: item.viewCount ? `${Math.round(item.viewCount / 1_000)} mil visualizações` : '',
            thumbnail:
              item.videoThumbnails?.[0]?.url ||
              `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`,
          }));
      }
    } catch {
      // Try next mirror
    }
  }

  throw new Error('Não foi possível conectar aos servidores de busca do YouTube no modo estático.');
}

export async function executeClientFallbackCommand(prompt: string): Promise<{
  intent: AiCommandResult;
  videos: YouTubeVideo[];
}> {
  let intent = parseVoiceIntentFallback(prompt);
  let videos: YouTubeVideo[] = [];

  if ((intent.action === 'play' || intent.action === 'queue' || intent.action === 'search_only') && intent.query) {
    videos = await searchYouTubeClientFallback(intent.query);
    if (videos.length === 0) {
      intent = {
        ...intent,
        reply: `Não encontrei vídeos no YouTube para "${intent.query}".`,
      };
    } else if (intent.action === 'play') {
      intent = {
        ...intent,
        reply: `Tocando "${videos[0].title}" de ${videos[0].channel}.`,
      };
    } else if (intent.action === 'queue') {
      intent = {
        ...intent,
        reply: `"${videos[0].title}" adicionado à fila do notebook.`,
      };
    }
  }

  return { intent, videos };
}
