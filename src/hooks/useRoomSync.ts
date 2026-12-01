import { useCallback, useEffect, useRef, useState } from 'react';
import type {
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
  lastCommand: null,
});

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
  const directiveRef = useRef<DirectiveHandler>(onDirective);
  directiveRef.current = onDirective;

  const sendMessage = useCallback((msg: WsClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  useEffect(() => {
    let closedByUser = false;
    let reconnectTimer: number | undefined;

    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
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
        if (!closedByUser) {
          reconnectTimer = window.setTimeout(connect, 1800);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      closedByUser = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [roomId, role, deviceName]);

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
    publishAudioDevices,
    publishPlaybackSync,
  };
}
