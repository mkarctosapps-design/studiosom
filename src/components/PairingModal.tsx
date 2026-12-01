import { useEffect, useState } from 'react';
import { Check, Copy, QrCode, Smartphone, X } from 'lucide-react';
import QRCode from 'qrcode';
import { sanitizeRoomCode } from '../utils/aiParser';

interface PairingModalProps {
  open: boolean;
  roomId: string;
  onChangeRoom: (newRoomId: string) => void;
  onClose: () => void;
}

export function PairingModal({ open, roomId, onChangeRoom, onClose }: PairingModalProps) {
  const [draftRoom, setDraftRoom] = useState(roomId);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setDraftRoom(roomId);
  }, [roomId]);

  const remoteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?mode=remote&room=${encodeURIComponent(roomId)}`
      : '';

  useEffect(() => {
    if (!open || !remoteUrl) return;
    let active = true;
    QRCode.toDataURL(remoteUrl, {
      width: 240,
      margin: 1,
      color: {
        dark: '#F4F4F6',
        light: '#15171C',
      },
    })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, remoteUrl]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(remoteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pairing-dialog-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/12 bg-[#15171C] p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Smartphone className="h-5 w-5 text-amber-400" />
            <h2 id="pairing-dialog-title" className="text-lg font-semibold text-white">
              Conectar Celular à Distância
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de conexão"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs text-zinc-300 leading-relaxed">
          Aponte a câmera do seu celular para o QR Code abaixo ou abra o link para controlar as músicas, pedir louvores à IA e ver qual caixa Bluetooth está tocando neste notebook.
        </p>

        {/* QR Code */}
        <div className="flex flex-col items-center justify-center rounded-xl border border-white/10 bg-[#0C0D10] p-5">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR Code para conectar na sala ${roomId}`}
              className="h-44 w-44 rounded-lg"
            />
          ) : (
            <div className="flex h-44 w-44 items-center justify-center text-zinc-500">
              <QrCode className="h-10 w-10 animate-pulse" />
            </div>
          )}
          <span className="mt-3 font-mono text-sm font-semibold tracking-wider text-amber-400">
            SALA: {roomId}
          </span>
        </div>

        {/* Room Code Editor */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onChangeRoom(sanitizeRoomCode(draftRoom));
          }}
          className="flex items-end gap-2"
        >
          <div className="flex-1">
            <label htmlFor="room-code-input" className="block text-xs text-zinc-400 mb-1">
              Código da sala (use o mesmo no notebook e no celular)
            </label>
            <input
              id="room-code-input"
              type="text"
              value={draftRoom}
              onChange={(e) => setDraftRoom(e.target.value.toUpperCase())}
              maxLength={8}
              className="h-10 w-full rounded-lg border border-white/12 bg-[#0C0D10] px-3 font-mono text-sm text-white focus:border-amber-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="h-10 rounded-lg border border-white/12 bg-[#1C1F26] px-4 text-xs font-medium text-white hover:bg-white/10 whitespace-nowrap"
          >
            Trocar Sala
          </button>
        </form>

        {/* Copy Link */}
        <div className="flex items-center gap-2">
          <input
            type="text"
            readOnly
            aria-label="Link do controle remoto"
            value={remoteUrl}
            className="h-10 flex-1 rounded-lg border border-white/10 bg-[#0C0D10] px-3 font-mono text-xs text-zinc-300"
          />
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-amber-500 px-4 text-xs font-semibold text-zinc-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copiado' : 'Copiar'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
