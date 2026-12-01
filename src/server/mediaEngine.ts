import { GoogleGenAI } from '@google/genai';
import type { AiCommandResult, YouTubeVideo } from '../types/media';
import {
  extractYouTubeVideosFromInnertube,
  formatIsoDuration,
  parseVoiceIntentFallback,
} from '../utils/aiParser';

export async function searchYouTubeWithDataApiV3(
  query: string,
  apiKey: string,
  maxResults = 12
): Promise<YouTubeVideo[]> {
  const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
  searchUrl.searchParams.set('part', 'snippet');
  searchUrl.searchParams.set('type', 'video');
  searchUrl.searchParams.set('videoEmbeddable', 'true');
  searchUrl.searchParams.set('maxResults', String(maxResults));
  searchUrl.searchParams.set('regionCode', 'BR');
  searchUrl.searchParams.set('relevanceLanguage', 'pt');
  searchUrl.searchParams.set('q', query);
  searchUrl.searchParams.set('key', apiKey);

  const searchRes = await fetch(searchUrl.toString());
  if (!searchRes.ok) {
    throw new Error(`YouTube Data v3 HTTP ${searchRes.status}`);
  }
  const searchJson = (await searchRes.json()) as {
    items?: Array<{
      id?: { videoId?: string };
      snippet?: {
        title?: string;
        channelTitle?: string;
        publishedAt?: string;
        thumbnails?: {
          high?: { url?: string };
          medium?: { url?: string };
          default?: { url?: string };
        };
      };
    }>;
  };

  const items = searchJson.items ?? [];
  const videoIds = items.map((i) => i.id?.videoId).filter((id): id is string => Boolean(id));
  if (videoIds.length === 0) return [];

  const detailsMap = new Map<string, { duration: string; views: string }>();
  try {
    const videosUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
    videosUrl.searchParams.set('part', 'contentDetails,statistics');
    videosUrl.searchParams.set('id', videoIds.join(','));
    videosUrl.searchParams.set('key', apiKey);

    const detailsRes = await fetch(videosUrl.toString());
    if (detailsRes.ok) {
      const detailsJson = (await detailsRes.json()) as {
        items?: Array<{
          id?: string;
          contentDetails?: { duration?: string };
          statistics?: { viewCount?: string };
        }>;
      };
      for (const d of detailsJson.items ?? []) {
        if (!d.id) continue;
        const count = Number(d.statistics?.viewCount || 0);
        const formattedViews =
          count >= 1_000_000
            ? `${(count / 1_000_000).toFixed(1).replace('.', ',')} mi de visualizações`
            : count >= 1_000
              ? `${Math.round(count / 1_000)} mil visualizações`
              : count > 0
                ? `${count} visualizações`
                : '';
        detailsMap.set(d.id, {
          duration: formatIsoDuration(d.contentDetails?.duration ?? ''),
          views: formattedViews,
        });
      }
    }
  } catch {
    // Non-fatal metadata enrichment failure
  }

  return items
    .map((item): YouTubeVideo | null => {
      const id = item.id?.videoId;
      if (!id) return null;
      const details = detailsMap.get(id);
      return {
        id,
        title: item.snippet?.title || 'Vídeo do YouTube',
        channel: item.snippet?.channelTitle || 'YouTube',
        duration: details?.duration || 'YouTube',
        views: details?.views || '',
        thumbnail:
          item.snippet?.thumbnails?.high?.url ||
          item.snippet?.thumbnails?.medium?.url ||
          `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        publishedAt: item.snippet?.publishedAt,
      };
    })
    .filter((v): v is YouTubeVideo => v !== null);
}

export async function searchYouTubeLiveKeyless(query: string, maxResults = 12): Promise<YouTubeVideo[]> {
  const res = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    },
    body: JSON.stringify({
      context: {
        client: {
          clientName: 'WEB',
          clientVersion: '2.20250101.00.00',
          hl: 'pt',
          gl: 'BR',
        },
      },
      query,
    }),
  });

  if (!res.ok) {
    throw new Error(`YouTube live search HTTP ${res.status}`);
  }
  const json = await res.json();
  return extractYouTubeVideosFromInnertube(json, maxResults);
}

export async function searchYouTube(
  query: string,
  maxResults = 12
): Promise<{ videos: YouTubeVideo[]; source: 'youtube-data-v3' | 'youtube-live' }> {
  const ytKey = process.env.YOUTUBE_API_KEY?.trim();
  if (ytKey && ytKey !== 'MY_YOUTUBE_API_KEY') {
    try {
      const videos = await searchYouTubeWithDataApiV3(query, ytKey, maxResults);
      if (videos.length > 0) {
        return { videos, source: 'youtube-data-v3' };
      }
    } catch (err) {
      console.warn('YouTube Data v3 fallback to live search:', err instanceof Error ? err.message : err);
    }
  }

  const videos = await searchYouTubeLiveKeyless(query, maxResults);
  return { videos, source: 'youtube-live' };
}

const AI_SYSTEM_PROMPT = `Você é a inteligência artificial de controle musical do Sonora AI.
Analise o pedido do usuário em português e responda APENAS com um objeto JSON válido (sem markdown, sem blocos de código) no formato:
{
  "action": "play" | "queue" | "search_only" | "pause" | "resume" | "next" | "previous" | "volume_set" | "volume_up" | "volume_down" | "mute" | "unmute" | "audio_status" | "audio_fx",
  "query": "termo otimizado para buscar no YouTube (ex: louvor Daniel e Samuel, Fernandinho Faz Chover)",
  "volume": 0-100 (apenas quando action for volume_set),
  "deviceHint": "nome da caixa bluetooth se mencionado (opcional)",
  "audioFxPatch": {
    "eqPreset": "flat" | "church" | "worship" | "bass" | "vocal",
    "churchReverbEnabled": true | false,
    "ambientPadEnabled": true | false,
    "ampEnabled": true | false,
    "ampGainDb": 0-12
  },
  "reply": "resposta curta e natural em português confirmando a ação"
}

Regras:
- Se o usuário pedir qualquer música, cantor, dupla, louvor, pregação, podcast ou vídeo ("eu quero louvor de daniel e samuel", "toca...", "coloca..."), use action="play" e crie uma query limpa e precisa para o YouTube.
- Se pedir para colocar na fila ("adiciona na fila..."), use action="queue".
- Se pedir apenas para listar/pesquisar sem tocar ("só pesquisa..."), use action="search_only".
- Se pedir pausa/parar, use action="pause"; continuar, "resume"; próxima/pular, "next"; anterior/voltar, "previous".
- Se pedir equalizador, som ambiente de igreja, reverb, pad ou amplificador ("liga som ambiente de igreja", "ativar amplificador", "equalizador modo louvor"), use action="audio_fx" e preencha audioFxPatch.`;

function parseAiJson(rawText: string, originalPrompt: string): AiCommandResult | null {
  try {
    const cleaned = rawText
      .replace(/```json\s*/gi, '')
      .replace(/```\s*/g, '')
      .trim();
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace === -1 || lastBrace === -1) return null;
    const parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as Partial<AiCommandResult>;
    if (!parsed.action) return null;
    return {
      action: parsed.action,
      query: parsed.query?.trim() || undefined,
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(100, parsed.volume)) : undefined,
      deviceHint: parsed.deviceHint?.trim() || undefined,
      audioFxPatch: parsed.audioFxPatch,
      reply: parsed.reply?.trim() || `Executando comando para "${originalPrompt}".`,
      provider: 'openrouter',
    };
  } catch {
    return null;
  }
}

async function interpretWithOpenRouter(
  prompt: string,
  contextNote: string
): Promise<AiCommandResult | null> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return null;

  const freeModels = [
    'openrouter/free',
    'google/gemma-4-31b-it:free',
    'nvidia/nemotron-3-ultra:free',
    'meta-llama/llama-3.3-70b-instruct:free',
  ];

  for (const model of freeModels) {
    try {
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': process.env.APP_URL || process.env.URL || 'http://localhost:3000',
          'X-Title': 'Sonora AI YouTube Bluetooth Studio',
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_tokens: 220,
          messages: [
            { role: 'system', content: AI_SYSTEM_PROMPT },
            { role: 'user', content: `Contexto atual: ${contextNote}\nPedido do usuário: "${prompt}"` },
          ],
        }),
      });

      if (!response.ok) continue;
      const data = (await response.json()) as {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) continue;
      const parsed = parseAiJson(content, prompt);
      if (parsed) {
        return {
          ...parsed,
          provider: 'openrouter',
          modelUsed: data.model || model,
        };
      }
    } catch {
      // Try next free model
    }
  }
  return null;
}

async function interpretWithGeminiFallback(
  prompt: string,
  contextNote: string
): Promise<AiCommandResult | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `${AI_SYSTEM_PROMPT}\n\nContexto atual: ${contextNote}\nPedido do usuário: "${prompt}"`,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.2,
      },
    });
    const text = response.text;
    if (!text) return null;
    const parsed = parseAiJson(text, prompt);
    if (parsed) {
      return {
        ...parsed,
        provider: 'gemini',
        modelUsed: 'gemini-2.5-flash',
      };
    }
  } catch {
    // Fall back to deterministic Portuguese NLP
  }
  return null;
}

export async function processAiMediaCommand(
  prompt: string,
  currentSong = 'Nenhuma',
  activeDevice = 'Padrão do Notebook'
): Promise<{
  intent: AiCommandResult;
  videos: YouTubeVideo[];
  youtubeSource: 'youtube-data-v3' | 'youtube-live' | null;
}> {
  const contextNote = `Música atual: ${currentSong} | Saída de som do notebook: ${activeDevice}`;

  let intent =
    (await interpretWithOpenRouter(prompt, contextNote)) ||
    (await interpretWithGeminiFallback(prompt, contextNote)) ||
    parseVoiceIntentFallback(prompt);

  let videos: YouTubeVideo[] = [];
  let youtubeSource: 'youtube-data-v3' | 'youtube-live' | null = null;

  if ((intent.action === 'play' || intent.action === 'queue' || intent.action === 'search_only') && intent.query) {
    const searchResult = await searchYouTube(intent.query, 12);
    videos = searchResult.videos;
    youtubeSource = searchResult.source;

    if (videos.length === 0) {
      intent = {
        ...intent,
        reply: `Não encontrei vídeos no YouTube para "${intent.query}". Tente outro nome.`,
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

  return { intent, videos, youtubeSource };
}
