import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import QRCode from 'qrcode';
import type {
  ClientRole,
  RoomState,
  WsClientMessage,
  WsServerMessage,
  YouTubeVideo,
} from './src/types/media.ts';
import { sanitizeRoomCode } from './src/utils/aiParser.ts';
import { DEFAULT_AUDIO_FX, mergeAudioFx } from './src/utils/audioFx.ts';
import { processAiMediaCommand, searchYouTube } from './src/server/mediaEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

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
      audioFx: { ...DEFAULT_AUDIO_FX, eqBands: { ...DEFAULT_AUDIO_FX.eqBands } },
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

  app.post('/api/ai/command', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const currentSong = typeof req.body?.currentSong === 'string' ? req.body.currentSong : 'Nenhuma';
    const activeDevice = typeof req.body?.activeDevice === 'string' ? req.body.activeDevice : 'Padrão do Notebook';

    if (!prompt) {
      res.status(400).json({ error: 'Diga ou digite um pedido para a IA.' });
      return;
    }

    try {
      const result = await processAiMediaCommand(prompt, currentSong, activeDevice);
      res.json(result);
    } catch (err) {
      console.error('AI YouTube search error:', err);
      res.status(502).json({
        error: 'A IA entendeu seu pedido, mas a busca no YouTube falhou temporariamente.',
      });
    }
  });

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
        case 'command:audio_fx': {
          room.audioFx = mergeAudioFx(room.audioFx, msg.patch);
          if (msg.commandLog) {
            room.lastCommand = msg.commandLog;
          }
          sendToHosts(room.roomId, {
            type: 'player:execute',
            directive: { kind: 'set_audio_fx', audioFx: room.audioFx },
          });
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
