import { useState, type FormEvent } from 'react';
import { Loader2, Mic, MicOff, Send, Sparkles } from 'lucide-react';
import { useVoiceRecognition } from '../hooks/useVoiceRecognition';

interface VoiceCommandBarProps {
  busy: boolean;
  aiFeedback: string | null;
  aiProviderLabel: string | null;
  errorMsg: string | null;
  onSubmitCommand: (text: string) => void;
  compact?: boolean;
}

const SUGGESTIONS = [
  'Eu quero louvor de Daniel e Samuel',
  'Toca Fernandinho Faz Chover',
  'Adiciona na fila Gabriela Rocha',
  'Instrumental gospel para orar',
];

export function VoiceCommandBar({
  busy,
  aiFeedback,
  aiProviderLabel,
  errorMsg,
  onSubmitCommand,
  compact = false,
}: VoiceCommandBarProps) {
  const [input, setInput] = useState('');

  const { supported, listening, transcript, voiceError, startListening } = useVoiceRecognition(
    (spokenText) => {
      setInput(spokenText);
      onSubmitCommand(spokenText);
    }
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    onSubmitCommand(text);
  };

  return (
    <section
      aria-label="Comando de voz e inteligência artificial"
      className="rounded-2xl border border-white/10 bg-[#15171C] p-4 sm:p-5 space-y-3"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <label htmlFor="ai-voice-input" className="sr-only">
            Pedir música ou comando à IA
          </label>
          <input
            id="ai-voice-input"
            type="text"
            value={listening && transcript ? transcript : input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              listening
                ? 'Ouvindo seu pedido em português...'
                : 'Peça à IA: "Eu quero louvor de Daniel e Samuel"'
            }
            className="h-12 w-full rounded-xl border border-white/12 bg-[#0C0D10] px-4 text-sm text-white placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {supported && (
            <button
              type="button"
              onClick={startListening}
              aria-label={listening ? 'Parar reconhecimento de voz' : 'Falar pedido por voz'}
              className={`inline-flex h-12 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                listening
                  ? 'bg-red-500/20 border border-red-500/50 text-red-200'
                  : 'border border-white/12 bg-[#1C1F26] text-zinc-100 hover:bg-white/10'
              }`}
            >
              {listening ? (
                <MicOff className="h-4 w-4 text-red-400" />
              ) : (
                <Mic className="h-4 w-4 text-amber-400" />
              )}
              <span>{listening ? 'Ouvindo...' : 'Falar'}</span>
            </button>
          )}

          <button
            type="submit"
            disabled={busy || (!input.trim() && !transcript.trim())}
            className="inline-flex h-12 flex-1 sm:flex-initial items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            <span>{busy ? 'Buscando...' : 'Pedir e Tocar'}</span>
          </button>
        </div>
      </form>

      {!compact && (
        <div className="flex flex-wrap items-center gap-2">
          {SUGGESTIONS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => {
                setInput(item);
                onSubmitCommand(item);
              }}
              className="rounded-lg border border-white/8 bg-[#1C1F26] px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-amber-500/40 hover:text-white whitespace-nowrap shrink-0"
            >
              {item}
            </button>
          ))}
        </div>
      )}

      {(aiFeedback || voiceError || errorMsg) && (
        <div className="flex flex-col gap-1 border-t border-white/8 pt-2.5 text-xs">
          {aiFeedback && (
            <div className="flex items-start justify-between gap-3 text-zinc-200">
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                <span>{aiFeedback}</span>
              </span>
              {aiProviderLabel && (
                <span className="font-mono text-[11px] text-zinc-500 whitespace-nowrap shrink-0">
                  {aiProviderLabel}
                </span>
              )}
            </div>
          )}
          {(voiceError || errorMsg) && (
            <p className="text-red-400">{voiceError || errorMsg}</p>
          )}
        </div>
      )}
    </section>
  );
}
