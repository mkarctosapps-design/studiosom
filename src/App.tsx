import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bluetooth, Laptop, ListMusic, Smartphone } from 'lucide-react';
import type { AiCommandResult, ClientRole, RoomCommandLog, YouTubeVideo } from './types/media';
import { sanitizeRoomCode } from './utils/aiParser';
import { executeClientFallbackCommand, safeParseJson } from './utils/clientFallback';
import { useRoomSync } from './hooks/useRoomSync';
import { useBluetoothAudio } from './hooks/useBluetoothAudio';
import { useAudioDsp } from './hooks/useAudioDsp';
import { YouTubeStage, type YouTubeStageHandle } from './components/YouTubeStage';
import { VoiceCommandBar } from './components/VoiceCommandBar';
import { AudioStudioRack } from './components/AudioStudioRack';
import { SearchResultsGrid } from './components/SearchResultsGrid';
import { BluetoothRack } from './components/BluetoothRack';
import { QueuePanel } from './components/QueuePanel';
import { MobileRemoteView } from './components/MobileRemoteView';
import { PairingModal } from './components/PairingModal';

type ActiveTab = 'player' | 'remote' | 'bluetooth' | 'queue';

function getInitialConfig(): { tab: ActiveTab; room: string; role: ClientRole } {
  if (typeof window === 'undefined') {
    return { tab: 'player', room: 'CASA01', role: 'host' };
  }
  const params = new URLSearchParams(window.location.search);
  const modeParam = params.get('mode');
  const room = sanitizeRoomCode(params.get('room'));
  const isNarrowPhone = window.innerWidth < 768;

  if (modeParam === 'remote' || (modeParam !== 'host' && isNarrowPhone)) {
    return { tab: 'remote', room, role: 'remote' };
  }
  return { tab: 'player', room, role: 'host' };
}

export default function App() {
  const initial = useMemo(() => getInitialConfig(), []);
  const [activeTab, setActiveTab] = useState<ActiveTab>(initial.tab);
  const [roomCode, setRoomCode] = useState<string>(initial.room);
  const [pairingOpen, setPairingOpen] = useState(false);

  const [busy, setBusy] = useState(false);
  const [aiFeedback, setAiFeedback] = useState<string | null>(null);
  const [aiProviderLabel, setAiProviderLabel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const role: ClientRole = activeTab === 'remote' ? 'remote' : 'host';
  const deviceLabel = role === 'host' ? 'Notebook Principal' : 'Celular Remoto';

  const stageRef = useRef<YouTubeStageHandle | null>(null);
  const btAudio = useBluetoothAudio(role === 'host');
  const btRef = useRef(btAudio);
  btRef.current = btAudio;

  const handleServerDirective = useCallback(
    (directive: Parameters<Parameters<typeof useRoomSync>[3]>[0]) => {
      const player = stageRef.current;
      switch (directive.kind) {
        case 'load_video':
          player?.loadVideo(directive.video);
          break;
        case 'play':
          player?.play();
          break;
        case 'pause':
          player?.pause();
          break;
        case 'seek':
          player?.seek(directive.seconds);
          break;
        case 'set_volume':
          player?.setVolume(directive.volume);
          break;
        case 'set_muted':
          player?.setMuted(directive.muted);
          break;
        case 'select_audio':
          btRef.current.setActiveDeviceId(directive.deviceId);
          break;
        case 'test_audio':
          btRef.current.testAudioOnDevice(directive.deviceId);
          break;
        case 'set_audio_fx':
          break;
      }
    },
    []
  );

  const {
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
  } = useRoomSync(roomCode, role, deviceLabel, handleServerDirective);

  const audioDsp = useAudioDsp(
    role === 'host',
    roomState.audioFx,
    btAudio.activeDeviceId
  );

  // Sync detected Bluetooth / audio output devices from Notebook Host to the room
  useEffect(() => {
    if (role !== 'host') return;
    publishAudioDevices(btAudio.devices, btAudio.activeDevice);
  }, [role, btAudio.devices, btAudio.activeDevice, publishAudioDevices]);

  const handleSubmitAiCommand = useCallback(
    async (rawText: string) => {
      const prompt = rawText.trim();
      if (!prompt) return;
      setBusy(true);
      setErrorMsg(null);

      try {
        let intent: AiCommandResult | undefined;
        let videos: YouTubeVideo[] = [];

        try {
          const res = await fetch('/api/ai/command', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              prompt,
              currentSong: roomState.currentVideo?.title || 'Nenhuma',
              activeDevice: roomState.activeAudioDevice?.cleanName || 'Saída Padrão do Notebook',
            }),
          });

          const data = await safeParseJson<{
            intent?: AiCommandResult;
            videos?: YouTubeVideo[];
            youtubeSource?: string;
            error?: string;
          }>(res);

          if (res.ok && data?.intent) {
            intent = data.intent;
            videos = data.videos || [];
          } else if (data?.error) {
            throw new Error(data.error);
          }
        } catch (apiErr) {
          if (apiErr instanceof Error && apiErr.message && !apiErr.message.includes('JSON')) {
            throw apiErr;
          }
        }

        // Static hosting fallback (e.g., Netlify Drop without Functions)
        if (!intent) {
          const fallback = await executeClientFallbackCommand(prompt);
          intent = fallback.intent;
          videos = fallback.videos;
        }

        const sender = role === 'host' ? 'Notebook' : 'Celular';
        const commandLog: RoomCommandLog = {
          id: `${Date.now()}`,
          sender,
          role,
          text: prompt,
          reply: intent.reply,
          action: intent.action,
          timestamp: Date.now(),
        };

        const providerText =
          intent.provider === 'openrouter'
            ? `OpenRouter · ${intent.modelUsed || 'free'}`
            : intent.provider === 'gemini'
              ? 'IA · Gemini'
              : 'IA · Português';
        setAiProviderLabel(providerText);

        if (intent.action === 'audio_status') {
          const dev = roomState.activeAudioDevice;
          setAiFeedback(
            dev
              ? `O notebook está conectado em "${dev.cleanName}" (${dev.isBluetooth ? 'Bluetooth' : dev.transport}).`
              : 'O notebook está usando a saída de som padrão do sistema.'
          );
          return;
        }

        setAiFeedback(intent.reply);

        if (intent.action === 'play' || intent.action === 'queue' || intent.action === 'search_only') {
          publishSearchResults(intent.query || prompt, videos, commandLog);
          if (videos.length > 0) {
            if (intent.action === 'play') {
              playVideo(videos[0], sender);
            } else if (intent.action === 'queue') {
              addToQueue(videos[0], sender);
            }
          }
          return;
        }

        if (intent.action === 'audio_fx' && intent.audioFxPatch) {
          updateAudioFx(intent.audioFxPatch, sender, commandLog);
          return;
        }

        if (intent.action === 'pause') sendControl('pause', sender, undefined, commandLog);
        else if (intent.action === 'resume') sendControl('play', sender, undefined, commandLog);
        else if (intent.action === 'next') sendControl('next', sender, undefined, commandLog);
        else if (intent.action === 'previous') sendControl('previous', sender, undefined, commandLog);
        else if (intent.action === 'mute') sendControl('mute', sender, undefined, commandLog);
        else if (intent.action === 'unmute') sendControl('unmute', sender, undefined, commandLog);
        else if (intent.action === 'volume_set' && typeof intent.volume === 'number') {
          sendControl('volume', sender, intent.volume, commandLog);
        } else if (intent.action === 'volume_up') {
          sendControl('volume', sender, Math.min(100, roomState.playback.volume + 15), commandLog);
        } else if (intent.action === 'volume_down') {
          sendControl('volume', sender, Math.max(0, roomState.playback.volume - 15), commandLog);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Erro ao executar comando.');
      } finally {
        setBusy(false);
      }
    },
    [roomState, role, publishSearchResults, playVideo, addToQueue, sendControl, updateAudioFx]
  );

  const handleSelectAudio = (deviceId: string) => {
    if (role === 'host') {
      btAudio.setActiveDeviceId(deviceId);
    }
    sendControl('select_audio', role === 'host' ? 'Notebook' : 'Celular', deviceId);
  };

  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'player', label: 'Player Notebook' },
    { id: 'remote', label: 'Controle Celular' },
    { id: 'bluetooth', label: 'Bluetooth' },
    { id: 'queue', label: 'Fila' },
  ];

  return (
    <div className="min-h-screen bg-[#0C0D10] text-[#F4F4F6] flex flex-col">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0C0D10]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1380px] items-center justify-between gap-8 px-4 sm:px-6">
          <a
            href="/"
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Sonora AI
          </a>

          <nav aria-label="Navegação principal" className="hidden md:flex items-center gap-7">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'text-white underline decoration-amber-500 decoration-2 underline-offset-8'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setPairingOpen(true)}
              className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
            >
              Conectar Celular
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1380px] flex-1 px-4 py-5 sm:px-6 sm:py-6">
        {notice && (
          <div
            role="status"
            className="mb-4 flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200"
          >
            <span>
              {notice.sender}: {notice.message}
            </span>
          </div>
        )}

        {activeTab === 'remote' ? (
          <MobileRemoteView
            roomState={roomState}
            wsConnected={wsConnected}
            busy={busy}
            aiFeedback={aiFeedback}
            aiProviderLabel={aiProviderLabel}
            errorMsg={errorMsg}
            onSubmitCommand={handleSubmitAiCommand}
            onPlayVideo={(video) => playVideo(video, 'Celular')}
            onAddToQueue={(video) => addToQueue(video, 'Celular')}
            onChangeAudioFx={(patch) => updateAudioFx(patch, 'Celular')}
            onControl={(action, value) => sendControl(action, 'Celular', value)}
          />
        ) : activeTab === 'bluetooth' ? (
          <div className="mx-auto max-w-3xl space-y-5 pb-20 md:pb-6">
            <BluetoothRack
              devices={role === 'host' ? btAudio.devices : roomState.audioDevices}
              activeDevice={role === 'host' ? btAudio.activeDevice : roomState.activeAudioDevice}
              labelsUnlocked={btAudio.labelsUnlocked}
              scanning={btAudio.scanning}
              bleError={btAudio.bleError}
              testingDeviceId={btAudio.testingDeviceId}
              onScanDevices={btAudio.unlockAndScanDevices}
              onPairBle={btAudio.pairBleSpeaker}
              onSelectDevice={handleSelectAudio}
              onTestDevice={(id) => btAudio.testAudioOnDevice(id)}
            />
          </div>
        ) : activeTab === 'queue' ? (
          <div className="mx-auto max-w-2xl pb-20 md:pb-6">
            <QueuePanel
              roomState={roomState}
              wsConnected={wsConnected}
              onPlayVideo={(video) => playVideo(video, 'Notebook')}
              onRemoveFromQueue={removeFromQueue}
              onClearQueue={clearQueue}
              onOpenPairing={() => setPairingOpen(true)}
            />
          </div>
        ) : (
          /* Desktop Notebook Host Console */
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start pb-20 md:pb-6">
            <div className="lg:col-span-8 space-y-5">
              <VoiceCommandBar
                busy={busy}
                aiFeedback={aiFeedback}
                aiProviderLabel={aiProviderLabel}
                errorMsg={errorMsg}
                onSubmitCommand={handleSubmitAiCommand}
              />

              <YouTubeStage
                ref={stageRef}
                currentVideo={roomState.currentVideo}
                playback={roomState.playback}
                activeAudioDevice={btAudio.activeDevice || roomState.activeAudioDevice}
                onPlaybackSync={publishPlaybackSync}
                onPlayPause={() =>
                  sendControl(
                    roomState.playback.status === 'playing' ? 'pause' : 'play',
                    'Notebook'
                  )
                }
                onNext={() => sendControl('next', 'Notebook')}
                onPrevious={() => sendControl('previous', 'Notebook')}
                onSeek={(sec) => sendControl('seek', 'Notebook', sec)}
                onVolumeChange={(vol) => sendControl('volume', 'Notebook', vol)}
                onToggleMute={() =>
                  sendControl(roomState.playback.muted ? 'unmute' : 'mute', 'Notebook')
                }
                onAutoEnded={() => sendControl('next', 'Notebook')}
                onQuickPrompt={handleSubmitAiCommand}
              />

              <AudioStudioRack
                audioFx={roomState.audioFx}
                onChangeFx={(patch) => updateAudioFx(patch, 'Notebook')}
                isHost
                tabAudioActive={audioDsp.tabAudioActive}
                dspError={audioDsp.dspError}
                onToggleTabAudio={
                  audioDsp.tabAudioActive ? audioDsp.disconnectTabAudio : audioDsp.connectTabAudio
                }
              />

              <SearchResultsGrid
                videos={roomState.searchResults}
                currentVideoId={roomState.currentVideo?.id}
                query={roomState.lastSearchQuery}
                loading={busy}
                onPlayVideo={(video) => playVideo(video, 'Notebook')}
                onAddToQueue={(video) => addToQueue(video, 'Notebook')}
              />
            </div>

            <div className="lg:col-span-4 space-y-5">
              <BluetoothRack
                devices={btAudio.devices}
                activeDevice={btAudio.activeDevice}
                labelsUnlocked={btAudio.labelsUnlocked}
                scanning={btAudio.scanning}
                bleError={btAudio.bleError}
                testingDeviceId={btAudio.testingDeviceId}
                onScanDevices={btAudio.unlockAndScanDevices}
                onPairBle={btAudio.pairBleSpeaker}
                onSelectDevice={handleSelectAudio}
                onTestDevice={(id) => btAudio.testAudioOnDevice(id)}
              />

              <QueuePanel
                roomState={roomState}
                wsConnected={wsConnected}
                onPlayVideo={(video) => playVideo(video, 'Notebook')}
                onRemoveFromQueue={removeFromQueue}
                onClearQueue={clearQueue}
                onOpenPairing={() => setPairingOpen(true)}
              />
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (<= 15% mobile viewport height) */}
      <nav
        aria-label="Navegação móvel"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 grid grid-cols-4 h-14 border-t border-white/10 bg-[#0C0D10]/95 backdrop-blur-md"
      >
        <button
          type="button"
          onClick={() => setActiveTab('player')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeTab === 'player' ? 'text-amber-400' : 'text-zinc-400'
          }`}
        >
          <Laptop className="h-4 w-4" />
          <span>Notebook</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('remote')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeTab === 'remote' ? 'text-amber-400' : 'text-zinc-400'
          }`}
        >
          <Smartphone className="h-4 w-4" />
          <span>Controle</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('bluetooth')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeTab === 'bluetooth' ? 'text-amber-400' : 'text-zinc-400'
          }`}
        >
          <Bluetooth className="h-4 w-4" />
          <span>Bluetooth</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('queue')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeTab === 'queue' ? 'text-amber-400' : 'text-zinc-400'
          }`}
        >
          <ListMusic className="h-4 w-4" />
          <span>Fila</span>
        </button>
      </nav>

      <PairingModal
        open={pairingOpen}
        roomId={roomState.roomId}
        onChangeRoom={(nextRoom) => {
          setRoomCode(nextRoom);
        }}
        onClose={() => setPairingOpen(false)}
      />
    </div>
  );
}
