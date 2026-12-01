import { Bluetooth, Check, Laptop, RefreshCw, Speaker, Volume2 } from 'lucide-react';
import type { AudioOutputDevice } from '../types/media';

interface BluetoothRackProps {
  devices: AudioOutputDevice[];
  activeDevice: AudioOutputDevice | null;
  labelsUnlocked: boolean;
  scanning: boolean;
  bleError: string | null;
  testingDeviceId: string | null;
  onScanDevices: () => void;
  onPairBle: () => void;
  onSelectDevice: (deviceId: string) => void;
  onTestDevice: (deviceId: string) => void;
}

export function BluetoothRack({
  devices,
  activeDevice,
  labelsUnlocked,
  scanning,
  bleError,
  testingDeviceId,
  onScanDevices,
  onPairBle,
  onSelectDevice,
  onTestDevice,
}: BluetoothRackProps) {
  return (
    <section
      aria-label="Dispositivos Bluetooth e Saídas de Áudio do Notebook"
      className="rounded-2xl border border-white/10 bg-[#15171C] p-5 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">
            Caixas de Som e Bluetooth do Notebook
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Visível em tempo real para você no celular, mesmo à distância.
          </p>
        </div>
        <button
          type="button"
          onClick={onScanDevices}
          disabled={scanning}
          aria-label="Atualizar lista de dispositivos de áudio"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/10 bg-[#1C1F26] px-3 text-xs font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
          <span>Detectar Caixas</span>
        </button>
      </div>

      {/* Active Output Summary */}
      <div className="rounded-xl border border-white/10 bg-[#0C0D10] p-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-lg shrink-0 ${
              activeDevice?.isBluetooth ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'
            }`}
          >
            {activeDevice?.isBluetooth ? (
              <Bluetooth className="h-5 w-5" />
            ) : (
              <Laptop className="h-5 w-5" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs text-zinc-400">
              {activeDevice?.isBluetooth ? 'Caixa Bluetooth ativa' : 'Saída ativa no notebook'}
            </p>
            <p className="truncate text-sm font-semibold text-white">
              {activeDevice ? activeDevice.cleanName : 'Saída Padrão do Notebook'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onTestDevice(activeDevice?.deviceId || 'default')}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1C1F26] px-3 text-xs font-medium text-zinc-100 hover:bg-white/10 whitespace-nowrap shrink-0"
        >
          <Volume2 className="h-3.5 w-3.5 text-amber-400" />
          <span>{testingDeviceId ? 'Tocando...' : 'Testar Som'}</span>
        </button>
      </div>

      {!labelsUnlocked && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-2">
          <p>
            Para mostrar o nome exato da sua caixa Bluetooth (ex: JBL, Edifier, Fone), clique em Detectar Caixas e autorize o áudio do navegador.
          </p>
        </div>
      )}

      {/* Detected Device List */}
      <div className="space-y-2">
        {devices.length === 0 ? (
          <p className="py-4 text-center text-xs text-zinc-500">
            Nenhuma saída listada ainda. Clique em Detectar Caixas acima.
          </p>
        ) : (
          devices.map((device) => {
            const isSelected = activeDevice?.deviceId === device.deviceId;
            return (
              <div
                key={device.deviceId}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition-colors ${
                  isSelected
                    ? 'border-amber-500/50 bg-amber-500/10'
                    : 'border-white/8 bg-[#1C1F26]/70 hover:border-white/15'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectDevice(device.deviceId)}
                  className="flex flex-1 items-center gap-2.5 min-w-0 text-left"
                >
                  {device.isBluetooth ? (
                    <Bluetooth className="h-4 w-4 text-emerald-400 shrink-0" />
                  ) : (
                    <Speaker className="h-4 w-4 text-zinc-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-white">{device.cleanName}</p>
                    <p className="text-[11px] text-zinc-400">
                      {device.isBluetooth ? 'Bluetooth' : device.transport.toUpperCase()}
                      {device.batteryLevel !== undefined ? ` · Bateria ${device.batteryLevel}%` : ''}
                      {device.isDefault ? ' · Padrão do sistema' : ''}
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onTestDevice(device.deviceId)}
                    aria-label={`Testar som em ${device.cleanName}`}
                    className="h-8 rounded-lg px-2.5 text-[11px] font-medium text-zinc-300 hover:bg-white/10 whitespace-nowrap"
                  >
                    Testar
                  </button>
                  {isSelected && <Check className="h-4 w-4 text-amber-400" />}
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-white/8 pt-3">
        <span className="text-[11px] text-zinc-500">
          O YouTube toca na saída padrão do sistema ou aba selecionada.
        </span>
        <button
          type="button"
          onClick={onPairBle}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-[#1C1F26] px-3 text-xs font-medium text-zinc-200 hover:bg-white/10 whitespace-nowrap shrink-0"
        >
          <Bluetooth className="h-3.5 w-3.5 text-emerald-400" />
          <span>Parear BLE</span>
        </button>
      </div>

      {bleError && <p className="text-xs text-amber-300">{bleError}</p>}
    </section>
  );
}
