import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AudioFxState,
  AudioOutputDevice,
  ClientRole,
  PlaybackState,
  RoomCommandLog,
  RoomState,
  WsClientMessage,
  WsServerMessage,
  YouTubeVideo,
} from '../types/media';
import { sanitizeRoomCode } from '../utils/aiParser';
import { DEFAULT_AUDIO_FX, mergeAudioFx } from '../utils/audioFx';

type DirectiveHandler = (directive: Extract<WsServerMessage, { type: 'player:execute' }>['directive']) => void;

const EMPTY_ROOM = (roomId: string): RoomState => ({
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
});

type RelayEnvelope =
  | { kind: 'client'; clientId: string; msg: WsClientMessage }
  | { kind: 'server'; clientId: string; msg: WsServerMessage };

export function useRoomSync(
  rawRoomId: string,
  role: ClientRole,
  deviceName: string,
  onDirective: DirectiveHandler
) {
  const roomId = sanitizeRoomCode(rawRoomId);
  const [roomState, setRoomState] = useState<RoomState>(() => EMPTY_ROOM(roomId));
  const [wsConnected, setWsConnected] = useState(false);
  const [notice, setNotice] = useState<{ message: string; sender: string } | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const modeRef = useRef<'ws' | 'relay'>('ws');
  const relayTopicRef = useRef(`sonora_ai_room_v2_${roomId}`);
  const clientIdRef = useRef(`cli_${Math.random().toString(36).slice(2, 10)}`);
  const bcRef = useRef<BroadcastChannel | null>(null);
  const stateRef = useRef<RoomState>(roomState);
  stateRef.current = roomState;

  const directiveRef = useRef<DirectiveHandler>(onDirective);
  directiveRef.current = onDirective;
  const roleRef = useRef<ClientRole>(role);
  roleRef.current = role;
  const deviceNameRef = useRef<string>(deviceName);
  deviceNameRef.current = deviceName;

  const postRelayEnvelope = useCallback((envelope: RelayEnvelope) => {
    const topic = relayTopicRef.current;
    try {
      bcRef.current?.postMessage(envelope);
    } catch {
      // Ignore BroadcastChannel errors
    }
    fetch(`https://ntfy.sh/${topic}`, {
      method: 'POST',
      body: JSON.stringify(envelope),
    }).catch(() => {});
  }, []);

  // Host-authoritative reducer when running in serverless Relay mode (e.g. Netlify)
  const applyHostRelayMessage = useCallback(
    (msg: WsClientMessage) => {
      if (roleRef.current !== 'host') return;
      const prev = stateRef.current;
      let next: RoomState = {
        ...prev,
        hostConnected: true,
        hostDeviceName: deviceNameRef.current || 'Notebook Principal',
      };

      const runDirective = (directive: Extract<WsServerMessage, { type: 'player:execute' }>['directive']) => {
        directiveRef.current(directive);
      };

      const playVideoInRelay = (video: YouTubeVideo) => {
        const nextHistory =
          next.currentVideo && next.currentVideo.id !== video.id
            ? [next.currentVideo, ...next.history.filter((h) => h.id !== next.currentVideo!.id)].slice(0, 20)
            : next.history;
        next = {
          ...next,
          history: nextHistory,
          currentVideo: video,
          playback: { ...next.playback, status: 'playing', currentTime: 0, updatedAt: Date.now() },
        };
        runDirective({ kind: 'load_video', video });
      };

      switch (msg.type) {
        case 'room:join': {
          if (msg.role === 'remote') {
            next = { ...next, remoteCount: Math.max(1, next.remoteCount) };
          }
          break;
        }
        case 'host:audio_devices': {
          next = { ...next, audioDevices: msg.devices, activeAudioDevice: msg.activeDevice };
          break;
        }
        case 'host:playback_sync': {
          next = { ...next, playback: { ...next.playback, ...msg.playback, updatedAt: Date.now() } };
          break;
        }
        case 'command:play_video': {
          playVideoInRelay(msg.video);
          setNotice({ message: `Tocando "${msg.video.title}"`, sender: msg.sender });
          break;
        }
        case 'command:queue_add': {
          if (!next.queue.some((i) => i.id === msg.video.id)) {
            next = { ...next, queue: [...next.queue, msg.video] };
          }
          setNotice({ message: `Adicionado à fila: "${msg.video.title}"`, sender: msg.sender });
          break;
        }
        case 'command:queue_remove': {
          next = { ...next, queue: next.queue.filter((i) => i.id !== msg.videoId) };
          break;
        }
        case 'command:queue_clear': {
          next = { ...next, queue: [] };
          break;
        }
        case 'command:search_results': {
          next = {
            ...next,
            lastSearchQuery: msg.query,
            searchResults: msg.results,
            lastCommand: msg.commandLog || next.lastCommand,
          };
          break;
        }
        case 'command:audio_fx': {
          const mergedFx = mergeAudioFx(next.audioFx, msg.patch);
          next = {
            ...next,
            audioFx: mergedFx,
            lastCommand: msg.commandLog || next.lastCommand,
          };
          runDirective({ kind: 'set_audio_fx', audioFx: mergedFx });
          break;
        }
        case 'command:control': {
          if (msg.commandLog) next = { ...next, lastCommand: msg.commandLog };
          if (msg.action === 'play') {
            next = { ...next, playback: { ...next.playback, status: 'playing', updatedAt: Date.now() } };
            runDirective({ kind: 'play' });
          } else if (msg.action === 'pause') {
            next = { ...next, playback: { ...next.playback, status: 'paused', updatedAt: Date.now() } };
            runDirective({ kind: 'pause' });
          } else if (msg.action === 'seek' && typeof msg.value === 'number') {
            next = { ...next, playback: { ...next.playback, currentTime: msg.value, updatedAt: Date.now() } };
            runDirective({ kind: 'seek', seconds: msg.value });
          } else if (msg.action === 'volume' && typeof msg.value === 'number') {
            const vol = Math.max(0, Math.min(100, Math.round(msg.value)));
            next = { ...next, playback: { ...next.playback, volume: vol, muted: vol === 0, updatedAt: Date.now() } };
            runDirective({ kind: 'set_volume', volume: vol });
          } else if (msg.action === 'mute') {
            next = { ...next, playback: { ...next.playback, muted: true, updatedAt: Date.now() } };
            runDirective({ kind: 'set_muted', muted: true });
          } else if (msg.action === 'unmute') {
            next = { ...next, playback: { ...next.playback, muted: false, updatedAt: Date.now() } };
            runDirective({ kind: 'set_muted', muted: false });
          } else if (msg.action === 'next') {
            if (next.queue.length > 0) {
              const [nextVideo, ...rest] = next.queue;
              next = { ...next, queue: rest };
              playVideoInRelay(nextVideo);
            } else if (next.searchResults.length > 1 && next.currentVideo) {
              const idx = next.searchResults.findIndex((v) => v.id === next.currentVideo?.id);
              const candidate = next.searchResults[(idx + 1) % next.searchResults.length];
              if (candidate) playVideoInRelay(candidate);
            }
          } else if (msg.action === 'previous' && next.history.length > 0) {
            const [prevVideo, ...rest] = next.history;
            const updatedQueue = next.currentVideo ? [next.currentVideo, ...next.queue] : next.queue;
            next = {
              ...next,
              history: rest,
              queue: updatedQueue,
              currentVideo: prevVideo,
              playback: { ...next.playback, status: 'playing', currentTime: 0, updatedAt: Date.now() },
            };
            runDirective({ kind: 'load_video', video: prevVideo });
          } else if (msg.action === 'select_audio' && typeof msg.value === 'string') {
            const target = next.audioDevices.find((d) => d.deviceId === msg.value);
            if (target) {
              next = { ...next, activeAudioDevice: target };
              runDirective({ kind: 'select_audio', deviceId: target.deviceId });
            }
          } else if (msg.action === 'test_audio') {
            runDirective({
              kind: 'test_audio',
              deviceId: typeof msg.value === 'string' ? msg.value : undefined,
            });
          }
          break;
        }
      }

      stateRef.current = next;
      setRoomState(next);

      // Avoid blasting relay HTTP POST on 1Hz playback ticks unless video/status changed
      if (msg.type !== 'host:playback_sync') {
        postRelayEnvelope({
          kind: 'server',
          clientId: clientIdRef.current,
          msg: { type: 'room:state', state: next },
        });
      }
    },
    [postRelayEnvelope]
  );

  const sendMessage = useCallback(
    (msg: WsClientMessage) => {
      if (modeRef.current === 'ws') {
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(msg));
          return;
        }
      }

      // Serverless / Netlify Relay mode
      if (roleRef.current === 'host') {
        applyHostRelayMessage(msg);
      } else {
        postRelayEnvelope({
          kind: 'client',
          clientId: clientIdRef.current,
          msg,
        });
      }
    },
    [applyHostRelayMessage, postRelayEnvelope]
  );

  useEffect(() => {
    relayTopicRef.current = `sonora_ai_room_v2_${roomId}`;
    setRoomState(EMPTY_ROOM(roomId));
    let closedByUser = false;
    let reconnectTimer: number | undefined;
    let relayWs: WebSocket | null = null;
    let failedLocalWs = 0;

    if (typeof BroadcastChannel !== 'undefined') {
      bcRef.current = new BroadcastChannel(relayTopicRef.current);
    }

    const handleEnvelope = (env: RelayEnvelope) => {
      if (!env || env.clientId === clientIdRef.current) return;
      if (env.kind === 'client' && roleRef.current === 'host') {
        applyHostRelayMessage(env.msg);
      } else if (env.kind === 'server' && roleRef.current === 'remote') {
        if (env.msg.type === 'room:state') {
          setRoomState(env.msg.state);
        } else if (env.msg.type === 'room:notice') {
          setNotice({ message: env.msg.message, sender: env.msg.sender });
        }
      }
    };

    if (bcRef.current) {
      bcRef.current.onmessage = (ev) => {
        handleEnvelope(ev.data as RelayEnvelope);
      };
    }

    const connectCloudRelay = () => {
      if (closedByUser) return;
      modeRef.current = 'relay';
      const topic = relayTopicRef.current;
      const socket = new WebSocket(`wss://ntfy.sh/${topic}/ws`);
      relayWs = socket;

      socket.onopen = () => {
        setWsConnected(true);
        if (roleRef.current === 'host') {
          const initial: RoomState = {
            ...stateRef.current,
            roomId,
            hostConnected: true,
            hostDeviceName: deviceNameRef.current || 'Notebook Principal',
          };
          stateRef.current = initial;
          setRoomState(initial);
          postRelayEnvelope({
            kind: 'server',
            clientId: clientIdRef.current,
            msg: { type: 'room:state', state: initial },
          });
        } else {
          postRelayEnvelope({
            kind: 'client',
            clientId: clientIdRef.current,
            msg: {
              type: 'room:join',
              roomId,
              role: 'remote',
              deviceName: deviceNameRef.current || 'Celular Remoto',
            },
          });
        }
      };

      socket.onmessage = (event) => {
        try {
          const frame = JSON.parse(event.data as string) as { event?: string; message?: string };
          if (frame.event !== 'message' || !frame.message) return;
          const env = JSON.parse(frame.message) as RelayEnvelope;
          handleEnvelope(env);
        } catch {
          // Ignore keepalive/non-JSON frames
        }
      };

      socket.onclose = () => {
        setWsConnected(false);
        if (!closedByUser) {
          reconnectTimer = window.setTimeout(connectCloudRelay, 2500);
        }
      };

      socket.onerror = () => {
        socket.close();
      };
    };

    const connectPrimaryWs = () => {
      modeRef.current = 'ws';
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;
      let opened = false;

      ws.onopen = () => {
        opened = true;
        failedLocalWs = 0;
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'room:join',
            roomId,
            role,
            deviceName,
          } satisfies WsClientMessage)
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as WsServerMessage;
          if (msg.type === 'room:state') {
            setRoomState(msg.state);
          } else if (msg.type === 'player:execute') {
            directiveRef.current(msg.directive);
          } else if (msg.type === 'room:notice') {
            setNotice({ message: msg.message, sender: msg.sender });
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (closedByUser) return;
        if (!opened) {
          failedLocalWs += 1;
          if (failedLocalWs >= 1) {
            // Deployed on serverless/static hosting (e.g. Netlify) -> use cloud relay
            connectCloudRelay();
            return;
          }
        }
        reconnectTimer = window.setTimeout(connectPrimaryWs, 1800);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connectPrimaryWs();

    return () => {
      closedByUser = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
      relayWs?.close();
      bcRef.current?.close();
      bcRef.current = null;
    };
  }, [roomId, role, deviceName, applyHostRelayMessage, postRelayEnvelope]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const playVideo = useCallback(
    (video: YouTubeVideo, sender: string) => {
      sendMessage({ type: 'command:play_video', video, sender, role });
    },
    [sendMessage, role]
  );

  const addToQueue = useCallback(
    (video: YouTubeVideo, sender: string) => {
      sendMessage({ type: 'command:queue_add', video, sender });
    },
    [sendMessage]
  );

  const removeFromQueue = useCallback(
    (videoId: string) => {
      sendMessage({ type: 'command:queue_remove', videoId });
    },
    [sendMessage]
  );

  const clearQueue = useCallback(() => {
    sendMessage({ type: 'command:queue_clear' });
  }, [sendMessage]);

  const publishSearchResults = useCallback(
    (query: string, results: YouTubeVideo[], commandLog?: RoomCommandLog) => {
      sendMessage({ type: 'command:search_results', query, results, commandLog });
    },
    [sendMessage]
  );

  const sendControl = useCallback(
    (
      action: Extract<WsClientMessage, { type: 'command:control' }>['action'],
      sender: string,
      value?: number | string,
      commandLog?: RoomCommandLog
    ) => {
      if (role === 'remote') {
        setRoomState((prev) => {
          if (action === 'volume' && typeof value === 'number') {
            const vol = Math.max(0, Math.min(100, Math.round(value)));
            return { ...prev, playback: { ...prev.playback, volume: vol, muted: vol === 0 } };
          }
          if (action === 'mute') {
            return { ...prev, playback: { ...prev.playback, muted: true } };
          }
          if (action === 'unmute') {
            return { ...prev, playback: { ...prev.playback, muted: false } };
          }
          if (action === 'play') {
            return { ...prev, playback: { ...prev.playback, status: 'playing' } };
          }
          if (action === 'pause') {
            return { ...prev, playback: { ...prev.playback, status: 'paused' } };
          }
          return prev;
        });
      }
      sendMessage({ type: 'command:control', action, value, sender, role, commandLog });
    },
    [sendMessage, role]
  );

  const publishAudioDevices = useCallback(
    (devices: AudioOutputDevice[], activeDevice: AudioOutputDevice | null) => {
      if (role !== 'host') return;
      sendMessage({ type: 'host:audio_devices', devices, activeDevice });
    },
    [sendMessage, role]
  );

  const updateAudioFx = useCallback(
    (patch: Partial<AudioFxState>, sender: string, commandLog?: RoomCommandLog) => {
      setRoomState((prev) => ({
        ...prev,
        audioFx: mergeAudioFx(prev.audioFx, patch),
      }));
      sendMessage({ type: 'command:audio_fx', patch, sender, role, commandLog });
    },
    [sendMessage, role]
  );

  const publishPlaybackSync = useCallback(
    (playback: Partial<PlaybackState>) => {
      if (role !== 'host') return;
      sendMessage({ type: 'host:playback_sync', playback });
    },
    [sendMessage, role]
  );

  return {
    roomId,
    roomState,
    wsConnected,
    notice,
    playVideo,
    addToQueue,
    removeFromQueue,
    clearQueue,
    publishSearchResults,
    sendControl,
    updateAudioFx,
    publishAudioDevices,
    publishPlaybackSync,
  };
}
