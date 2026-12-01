import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import QRCode from 'qrcode';
import { GoogleGenAI } from '@google/genai';
import type {
  AiCommandResult,
  ClientRole,
  RoomState,
  WsClientMessage,
  WsServerMessage,
  YouTubeVideo,
} from './src/types/media.ts';
import {
  extractYouTubeVideosFromInnertube,
  formatIsoDuration,
  parseVoiceIntentFallback,
  sanitizeRoomCode,
} from './src/utils/aiParser.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

// --- YouTube Search Engine (YouTube Data API v3 + Automatic Keyless Live Search) ---
async function searchYouTubeWithDataApiV3(query: string, apiKey: string, maxResults = 12): Promise<YouTubeVideo[]> {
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

  // Fetch durations and view counts via videos.list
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

async function searchYouTubeLiveKeyless(query: string, maxResults = 12): Promise<YouTubeVideo[]> {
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

async function searchYouTube(query: string, maxResults = 12): Promise<{ videos: YouTubeVideo[]; source: 'youtube-data-v3' | 'youtube-live' }> {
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

// --- OpenRouter Free AI Intent Engine (+ Gemini + Local Portuguese NLP fallback) ---
const AI_SYSTEM_PROMPT = `Você é a inteligência artificial de controle musical do Sonora AI.
Analise o pedido do usuário em português e responda APENAS com um objeto JSON válido (sem markdown, sem blocos de código) no formato:
{
  "action": "play" | "queue" | "search_only" | "pause" | "resume" | "next" | "previous" | "volume_set" | "volume_up" | "volume_down" | "mute" | "unmute" | "audio_status",
  "query": "termo otimizado para buscar no YouTube (ex: louvor Daniel e Samuel, Fernandinho Faz Chover)",
  "volume": 0-100 (apenas quando action for volume_set),
  "deviceHint": "nome da caixa bluetooth se mencionado (opcional)",
  "reply": "resposta curta e natural em português confirmando a ação"
}

Regras:
- Se o usuário pedir qualquer música, cantor, dupla, louvor, pregação, podcast ou vídeo ("eu quero louvor de daniel e samuel", "toca...", "coloca..."), use action="play" e crie uma query limpa e precisa para o YouTube.
- Se pedir para colocar na fila ("adiciona na fila..."), use action="queue".
- Se pedir apenas para listar/pesquisar sem tocar ("só pesquisa..."), use action="search_only".
- Se pedir pausa/parar, use action="pause"; continuar, "resume"; próxima/pular, "next"; anterior/voltar, "previous".`;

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
          'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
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

// --- Real-Time WebSocket Room State Management ---
interface ConnectedClient {
  ws: WebSocket;
  roomId: string;
  role: ClientRole;
  deviceName: string;
}

const rooms = new Map<string, RoomState>();
const clients = new Map<WebSocket, ConnectedClient>();

function getOrCreateRoom(rawRoomId: string): RoomState {
  const roomId = sanitizeRoomCode(rawRoomId);
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      roomId,
      hostConnected: false,
      hostDeviceName: 'Notebook Principal',
      remoteCount: 0,
      audioDevices: [],
      activeAudioDevice: null,
      currentVideo: null,
      queue: [],
      history: [],
      searchResults: [],
      lastSearchQuery: '',
      playback: {
        status: 'idle',
        currentTime: 0,
        duration: 0,
        volume: 85,
        muted: false,
        updatedAt: Date.now(),
      },
      lastCommand: null,
    };
    rooms.set(roomId, room);
  }
  return room;
}

function recomputePresence(roomId: string) {
  const room = rooms.get(roomId);
  if (!room) return;
  let hasHost = false;
  let hostName = room.hostDeviceName;
  let remoteCount = 0;

  for (const client of clients.values()) {
    if (client.roomId !== roomId) continue;
    if (client.role === 'host') {
      hasHost = true;
      hostName = client.deviceName || 'Notebook Principal';
    } else {
      remoteCount += 1;
    }
  }

  room.hostConnected = hasHost;
  room.hostDeviceName = hostName;
  room.remoteCount = remoteCount;
}

function sendJson(ws: WebSocket, payload: WsServerMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoomState(roomId: string) {
  const room = rooms.get(roomId);
  if (!room) return;
  for (const client of clients.values()) {
    if (client.roomId === roomId) {
      sendJson(client.ws, { type: 'room:state', state: room });
    }
  }
}

function sendToHosts(roomId: string, payload: WsServerMessage) {
  for (const client of clients.values()) {
    if (client.roomId === roomId && client.role === 'host') {
      sendJson(client.ws, payload);
    }
  }
}

function broadcastNotice(roomId: string, message: string, sender: string) {
  for (const client of clients.values()) {
    if (client.roomId === roomId) {
      sendJson(client.ws, { type: 'room:notice', message, sender });
    }
  }
}

function playVideoInRoom(room: RoomState, video: YouTubeVideo) {
  if (room.currentVideo && room.currentVideo.id !== video.id) {
    room.history = [room.currentVideo, ...room.history.filter((h) => h.id !== room.currentVideo!.id)].slice(0, 20);
  }
  room.currentVideo = video;
  room.playback = {
    ...room.playback,
    status: 'playing',
    currentTime: 0,
    updatedAt: Date.now(),
  };
  sendToHosts(room.roomId, {
    type: 'player:execute',
    directive: { kind: 'load_video', video },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Health & config status (safe metadata only, never exposes keys)
  app.get('/api/status', (_req, res) => {
    const hasOpenRouter = Boolean(process.env.OPENROUTER_API_KEY?.trim());
    const hasYouTubeV3 = Boolean(
      process.env.YOUTUBE_API_KEY?.trim() && process.env.YOUTUBE_API_KEY !== 'MY_YOUTUBE_API_KEY'
    );
    const hasGemini = Boolean(
      process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );

    res.json({
      ok: true,
      aiProvider: hasOpenRouter ? 'openrouter/free' : hasGemini ? 'gemini-2.5-flash' : 'portuguese-nlp',
      youtubeSource: hasYouTubeV3 ? 'youtube-data-v3' : 'youtube-live',
    });
  });

  // Real YouTube search endpoint
  app.get('/api/youtube/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.status(400).json({ error: 'Informe um termo para pesquisar no YouTube.' });
      return;
    }

    try {
      const { videos, source } = await searchYouTube(q, 12);
      res.json({ query: q, source, videos });
    } catch (err) {
      console.error('YouTube search error:', err);
      res.status(502).json({
        error: 'Não foi possível consultar o YouTube no momento. Tente novamente em instantes.',
      });
    }
  });

  // Intelligent AI Command Endpoint (OpenRouter Free -> Gemini -> Portuguese NLP) + Instant YouTube Search
  app.post('/api/ai/command', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const currentSong = typeof req.body?.currentSong === 'string' ? req.body.currentSong : 'Nenhuma';
    const activeDevice = typeof req.body?.activeDevice === 'string' ? req.body.activeDevice : 'Padrão do Notebook';

    if (!prompt) {
      res.status(400).json({ error: 'Diga ou digite um pedido para a IA.' });
      return;
    }

    const contextNote = `Música atual: ${currentSong} | Saída de som do notebook: ${activeDevice}`;

    let intent =
      (await interpretWithOpenRouter(prompt, contextNote)) ||
      (await interpretWithGeminiFallback(prompt, contextNote)) ||
      parseVoiceIntentFallback(prompt);

    let videos: YouTubeVideo[] = [];
    let youtubeSource: 'youtube-data-v3' | 'youtube-live' | null = null;

    if ((intent.action === 'play' || intent.action === 'queue' || intent.action === 'search_only') && intent.query) {
      try {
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
      } catch (err) {
        console.error('AI YouTube search error:', err);
        res.status(502).json({
          error: 'A IA entendeu seu pedido, mas a busca no YouTube falhou temporariamente.',
          intent,
        });
        return;
      }
    }

    res.json({
      intent,
      videos,
      youtubeSource,
    });
  });

  // QR Code SVG generator for quick Phone Pairing
  app.get('/api/qr', async (req, res) => {
    const targetUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!targetUrl) {
      res.status(400).json({ error: 'URL ausente.' });
      return;
    }
    try {
      const dataUrl = await QRCode.toDataURL(targetUrl, {
        width: 240,
        margin: 1,
        color: {
          dark: '#F4F4F6',
          light: '#15171C',
        },
      });
      res.json({ dataUrl });
    } catch {
      res.status(500).json({ error: 'Falha ao gerar QR Code.' });
    }
  });

  // HTTP & WebSocket Server
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      let msg: WsClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as WsClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'room:join') {
        const roomId = sanitizeRoomCode(msg.roomId);
        const room = getOrCreateRoom(roomId);
        clients.set(ws, {
          ws,
          roomId,
          role: msg.role,
          deviceName: msg.deviceName || (msg.role === 'host' ? 'Notebook Principal' : 'Celular Remoto'),
        });
        recomputePresence(roomId);
        broadcastRoomState(roomId);
        return;
      }

      const client = clients.get(ws);
      if (!client) return;
      const room = getOrCreateRoom(client.roomId);

      switch (msg.type) {
        case 'host:audio_devices': {
          if (client.role === 'host') {
            room.audioDevices = msg.devices;
            room.activeAudioDevice = msg.activeDevice;
            broadcastRoomState(room.roomId);
          }
          break;
        }
        case 'host:playback_sync': {
          if (client.role === 'host') {
            room.playback = {
              ...room.playback,
              ...msg.playback,
              updatedAt: Date.now(),
            };
            broadcastRoomState(room.roomId);
          }
          break;
        }
        case 'command:play_video': {
          playVideoInRoom(room, msg.video);
          broadcastNotice(room.roomId, `Tocando "${msg.video.title}"`, msg.sender);
          broadcastRoomState(room.roomId);
          break;
        }
        case 'command:queue_add': {
          if (!room.queue.some((item) => item.id === msg.video.id)) {
            room.queue = [...room.queue, msg.video];
          }
          broadcastNotice(room.roomId, `Adicionado à fila: "${msg.video.title}"`, msg.sender);
          broadcastRoomState(room.roomId);
          break;
        }
        case 'command:queue_remove': {
          room.queue = room.queue.filter((item) => item.id !== msg.videoId);
          broadcastRoomState(room.roomId);
          break;
        }
        case 'command:queue_clear': {
          room.queue = [];
          broadcastRoomState(room.roomId);
          break;
        }
        case 'command:search_results': {
          room.lastSearchQuery = msg.query;
          room.searchResults = msg.results;
          if (msg.commandLog) {
            room.lastCommand = msg.commandLog;
          }
          broadcastRoomState(room.roomId);
          break;
        }
        case 'command:control': {
          if (msg.commandLog) {
            room.lastCommand = msg.commandLog;
          }

          if (msg.action === 'play') {
            room.playback = { ...room.playback, status: 'playing', updatedAt: Date.now() };
            sendToHosts(room.roomId, { type: 'player:execute', directive: { kind: 'play' } });
          } else if (msg.action === 'pause') {
            room.playback = { ...room.playback, status: 'paused', updatedAt: Date.now() };
            sendToHosts(room.roomId, { type: 'player:execute', directive: { kind: 'pause' } });
          } else if (msg.action === 'seek' && typeof msg.value === 'number') {
            room.playback = { ...room.playback, currentTime: msg.value, updatedAt: Date.now() };
            sendToHosts(room.roomId, { type: 'player:execute', directive: { kind: 'seek', seconds: msg.value } });
          } else if (msg.action === 'volume' && typeof msg.value === 'number') {
            const vol = Math.max(0, Math.min(100, Math.round(msg.value)));
            room.playback = { ...room.playback, volume: vol, muted: vol === 0, updatedAt: Date.now() };
            sendToHosts(room.roomId, { type: 'player:execute', directive: { kind: 'set_volume', volume: vol } });
          } else if (msg.action === 'mute') {
            room.playback = { ...room.playback, muted: true, updatedAt: Date.now() };
            sendToHosts(room.roomId, { type: 'player:execute', directive: { kind: 'set_muted', muted: true } });
          } else if (msg.action === 'unmute') {
            room.playback = { ...room.playback, muted: false, updatedAt: Date.now() };
            sendToHosts(room.roomId, { type: 'player:execute', directive: { kind: 'set_muted', muted: false } });
          } else if (msg.action === 'next') {
            if (room.queue.length > 0) {
              const [nextVideo, ...rest] = room.queue;
              room.queue = rest;
              playVideoInRoom(room, nextVideo);
            } else if (room.searchResults.length > 1 && room.currentVideo) {
              const idx = room.searchResults.findIndex((v) => v.id === room.currentVideo?.id);
              const nextCandidate = room.searchResults[(idx + 1) % room.searchResults.length];
              if (nextCandidate) playVideoInRoom(room, nextCandidate);
            }
          } else if (msg.action === 'previous') {
            if (room.history.length > 0) {
              const [prevVideo, ...rest] = room.history;
              if (room.currentVideo) {
                room.queue = [room.currentVideo, ...room.queue];
              }
              room.history = rest;
              room.currentVideo = prevVideo;
              room.playback = { ...room.playback, status: 'playing', currentTime: 0, updatedAt: Date.now() };
              sendToHosts(room.roomId, { type: 'player:execute', directive: { kind: 'load_video', video: prevVideo } });
            }
          } else if (msg.action === 'select_audio' && typeof msg.value === 'string') {
            const target = room.audioDevices.find((d) => d.deviceId === msg.value);
            if (target) {
              room.activeAudioDevice = target;
              sendToHosts(room.roomId, { type: 'player:execute', directive: { kind: 'select_audio', deviceId: target.deviceId } });
              broadcastNotice(room.roomId, `Saída selecionada: ${target.cleanName}`, msg.sender);
            }
          } else if (msg.action === 'test_audio') {
            sendToHosts(room.roomId, {
              type: 'player:execute',
              directive: { kind: 'test_audio', deviceId: typeof msg.value === 'string' ? msg.value : undefined },
            });
          }

          broadcastRoomState(room.roomId);
          break;
        }
      }
    });

    ws.on('close', () => {
      const existing = clients.get(ws);
      if (existing) {
        clients.delete(ws);
        recomputePresence(existing.roomId);
        broadcastRoomState(existing.roomId);
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Sonora AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
