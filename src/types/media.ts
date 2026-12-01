export interface YouTubeVideo {
  id: string;
  title: string;
  channel: string;
  duration: string;
  views: string;
  thumbnail: string;
  publishedAt?: string;
}

export type AudioTransport = 'bluetooth' | 'usb' | 'hdmi' | 'internal';

export interface AudioOutputDevice {
  deviceId: string;
  label: string;
  cleanName: string;
  isBluetooth: boolean;
  transport: AudioTransport;
  isDefault: boolean;
  batteryLevel?: number;
}

export type PlaybackStatus = 'idle' | 'playing' | 'paused' | 'buffering';

export interface PlaybackState {
  status: PlaybackStatus;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  updatedAt: number;
}

export type AiActionType =
  | 'play'
  | 'queue'
  | 'search_only'
  | 'pause'
  | 'resume'
  | 'next'
  | 'previous'
  | 'volume_set'
  | 'volume_up'
  | 'volume_down'
  | 'mute'
  | 'unmute'
  | 'audio_status';

export interface AiCommandResult {
  action: AiActionType;
  query?: string;
  volume?: number;
  deviceHint?: string;
  reply: string;
  provider: 'openrouter' | 'gemini' | 'local-nlp';
  modelUsed?: string;
}

export interface RoomCommandLog {
  id: string;
  sender: string;
  role: 'host' | 'remote';
  text: string;
  reply: string;
  action: AiActionType;
  timestamp: number;
}

export interface RoomState {
  roomId: string;
  hostConnected: boolean;
  hostDeviceName: string;
  remoteCount: number;
  audioDevices: AudioOutputDevice[];
  activeAudioDevice: AudioOutputDevice | null;
  currentVideo: YouTubeVideo | null;
  queue: YouTubeVideo[];
  history: YouTubeVideo[];
  searchResults: YouTubeVideo[];
  lastSearchQuery: string;
  playback: PlaybackState;
  lastCommand: RoomCommandLog | null;
}

export type ClientRole = 'host' | 'remote';

export type WsClientMessage =
  | {
      type: 'room:join';
      roomId: string;
      role: ClientRole;
      deviceName: string;
    }
  | {
      type: 'host:audio_devices';
      devices: AudioOutputDevice[];
      activeDevice: AudioOutputDevice | null;
    }
  | {
      type: 'host:playback_sync';
      playback: Partial<PlaybackState>;
    }
  | {
      type: 'command:play_video';
      video: YouTubeVideo;
      sender: string;
      role: ClientRole;
    }
  | {
      type: 'command:queue_add';
      video: YouTubeVideo;
      sender: string;
    }
  | {
      type: 'command:queue_remove';
      videoId: string;
    }
  | {
      type: 'command:queue_clear';
    }
  | {
      type: 'command:search_results';
      query: string;
      results: YouTubeVideo[];
      commandLog?: RoomCommandLog;
    }
  | {
      type: 'command:control';
      action:
        | 'play'
        | 'pause'
        | 'next'
        | 'previous'
        | 'seek'
        | 'volume'
        | 'mute'
        | 'unmute'
        | 'select_audio'
        | 'test_audio';
      value?: number | string;
      sender: string;
      role: ClientRole;
      commandLog?: RoomCommandLog;
    };

export type WsServerMessage =
  | {
      type: 'room:state';
      state: RoomState;
    }
  | {
      type: 'player:execute';
      directive:
        | { kind: 'load_video'; video: YouTubeVideo }
        | { kind: 'play' }
        | { kind: 'pause' }
        | { kind: 'seek'; seconds: number }
        | { kind: 'set_volume'; volume: number }
        | { kind: 'set_muted'; muted: boolean }
        | { kind: 'select_audio'; deviceId: string }
        | { kind: 'test_audio'; deviceId?: string };
    }
  | {
      type: 'room:notice';
      message: string;
      sender: string;
    };
