import { useCallback, useEffect, useRef, useState } from 'react';
import type { AudioOutputDevice } from '../types/media';
import { classifyAudioDevice } from '../utils/aiParser';

interface MediaDevicesWithSelect extends MediaDevices {
  selectAudioOutput?: (options?: { deviceId?: string }) => Promise<MediaDeviceInfo>;
}

interface BluetoothNavigator extends Navigator {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }) => Promise<{
      id: string;
      name?: string;
      gatt?: {
        connect: () => Promise<{
          getPrimaryService: (service: string) => Promise<{
            getCharacteristic: (char: string) => Promise<{
              readValue: () => Promise<DataView>;
            }>;
          }>;
        }>;
      };
    }>;
  };
}

export function useBluetoothAudio(enabled: boolean) {
  const [devices, setDevices] = useState<AudioOutputDevice[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string>('default');
  const [labelsUnlocked, setLabelsUnlocked] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [bleError, setBleError] = useState<string | null>(null);
  const [testingDeviceId, setTestingDeviceId] = useState<string | null>(null);
  const blePairedRef = useRef<AudioOutputDevice | null>(null);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const raw = await navigator.mediaDevices.enumerateDevices();
      const outputs = raw.filter((d) => d.kind === 'audiooutput');
      const hasRealLabels = outputs.some((d) => Boolean(d.label?.trim()));
      setLabelsUnlocked(hasRealLabels);

      const mapped: AudioOutputDevice[] = outputs.map((d, index) => {
        const classified = classifyAudioDevice(d.label || '', d.deviceId);
        const fallbackLabel =
          d.deviceId === 'default'
            ? 'Saída Padrão do Notebook'
            : d.label?.trim() || `Saída de Áudio ${index + 1}`;
        return {
          deviceId: d.deviceId || `output-${index}`,
          label: d.label || fallbackLabel,
          cleanName: d.label ? classified.cleanName : fallbackLabel,
          isBluetooth: classified.isBluetooth,
          transport: classified.transport,
          isDefault: d.deviceId === 'default' || index === 0,
        };
      });

      if (blePairedRef.current) {
        const alreadyListed = mapped.some(
          (m) =>
            m.deviceId === blePairedRef.current?.deviceId ||
            m.cleanName.toLowerCase().includes((blePairedRef.current?.cleanName || '').toLowerCase())
        );
        if (!alreadyListed) {
          mapped.unshift(blePairedRef.current);
        }
      }

      setDevices(mapped);
      setActiveDeviceId((prev) => {
        if (mapped.some((d) => d.deviceId === prev)) return prev;
        const bt = mapped.find((d) => d.isBluetooth);
        return bt?.deviceId || mapped[0]?.deviceId || 'default';
      });
    } catch {
      // Ignore enumeration errors in restricted contexts
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    refreshDevices();
    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;
    const handler = () => {
      refreshDevices();
    };
    md.addEventListener('devicechange', handler);
    return () => md.removeEventListener('devicechange', handler);
  }, [enabled, refreshDevices]);

  const unlockAndScanDevices = useCallback(async () => {
    setScanning(true);
    setBleError(null);
    try {
      const md = navigator.mediaDevices as MediaDevicesWithSelect | undefined;
      if (md?.selectAudioOutput) {
        try {
          const picked = await md.selectAudioOutput();
          if (picked?.deviceId) {
            setActiveDeviceId(picked.deviceId);
          }
          await refreshDevices();
          setScanning(false);
          return;
        } catch {
          // User canceled picker or API blocked; try mic permission unlock to read labels
        }
      }

      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
      }
      await refreshDevices();
    } catch {
      setBleError(
        'Permita o acesso ao áudio do navegador para exibir os nomes reais das caixas Bluetooth conectadas ao notebook.'
      );
    } finally {
      setScanning(false);
    }
  }, [refreshDevices]);

  const pairBleSpeaker = useCallback(async () => {
    setBleError(null);
    const nav = navigator as BluetoothNavigator;
    if (!nav.bluetooth?.requestDevice) {
      setBleError('Web Bluetooth direto requer Chrome ou Edge em HTTPS/localhost. Use "Detectar Caixas" para listar as saídas Bluetooth já pareadas no sistema.');
      return;
    }

    try {
      const device = await nav.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: ['battery_service'],
      });

      let batteryLevel: number | undefined;
      try {
        const server = await device.gatt?.connect();
        const service = await server?.getPrimaryService('battery_service');
        const char = await service?.getCharacteristic('battery_level');
        const val = await char?.readValue();
        if (val) batteryLevel = val.getUint8(0);
      } catch {
        // Not all speakers expose GATT battery_service
      }

      const name = device.name || 'Caixa Bluetooth Pareada';
      const bleDevice: AudioOutputDevice = {
        deviceId: `ble-${device.id}`,
        label: `${name} (Bluetooth BLE)`,
        cleanName: name,
        isBluetooth: true,
        transport: 'bluetooth',
        isDefault: false,
        batteryLevel,
      };
      blePairedRef.current = bleDevice;
      await refreshDevices();
      setActiveDeviceId(bleDevice.deviceId);
    } catch (err) {
      if (err instanceof Error && err.name !== 'NotFoundError') {
        setBleError('Não foi possível parear via Bluetooth BLE neste momento.');
      }
    }
  }, [refreshDevices]);

  const testAudioOnDevice = useCallback(async (targetId?: string) => {
    const id = targetId || activeDeviceId;
    setTestingDeviceId(id);
    setBleError(null);

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const dest = ctx.createMediaStreamDestination();

      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.12);
        gain.gain.setValueAtTime(0.001, now + i * 0.12);
        gain.gain.exponentialRampToValueAtTime(0.18, now + i * 0.12 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.25);
        osc.connect(gain);
        gain.connect(dest);
        osc.start(now + i * 0.12);
        osc.stop(now + i * 0.12 + 0.26);
      });

      const audioEl = new Audio();
      audioEl.srcObject = dest.stream;
      if (id && id !== 'default' && !id.startsWith('ble-') && typeof audioEl.setSinkId === 'function') {
        await audioEl.setSinkId(id);
      }
      await audioEl.play();
      window.setTimeout(() => {
        audioEl.pause();
        ctx.close().catch(() => {});
        setTestingDeviceId(null);
      }, 800);
    } catch {
      setTestingDeviceId(null);
      setBleError('Clique na página para liberar o áudio do navegador e testar a saída selecionada.');
    }
  }, [activeDeviceId]);

  const activeDevice =
    devices.find((d) => d.deviceId === activeDeviceId) ||
    devices.find((d) => d.isBluetooth) ||
    devices[0] ||
    null;

  return {
    devices,
    activeDevice,
    activeDeviceId,
    setActiveDeviceId,
    labelsUnlocked,
    scanning,
    bleError,
    testingDeviceId,
    refreshDevices,
    unlockAndScanDevices,
    pairBleSpeaker,
    testAudioOnDevice,
  };
}
