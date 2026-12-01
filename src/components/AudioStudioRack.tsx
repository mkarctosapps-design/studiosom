import { useState } from 'react';
import { Church, Radio, Sliders, Volume2, Zap } from 'lucide-react';
import type { AudioFxState, EqPresetId } from '../types/media';
import {
  AMBIENT_PAD_KEYS,
  dbToLinearGain,
  EQ_BAND_META,
  EQ_PRESETS,
} from '../utils/audioFx';

type RackSection = 'eq' | 'church' | 'amp';

interface AudioStudioRackProps {
  audioFx: AudioFxState;
  onChangeFx: (patch: Partial<AudioFxState>) => void;
  compact?: boolean;
  isHost?: boolean;
  tabAudioActive?: boolean;
  dspError?: string | null;
  onToggleTabAudio?: () => void;
}

const PRESET_LIST: Array<{ id: Exclude<EqPresetId, 'custom'>; label: string }> = [
  { id: 'flat', label: EQ_PRESETS.flat.label },
  { id: 'church', label: EQ_PRESETS.church.label },
  { id: 'worship', label: EQ_PRESETS.worship.label },
  { id: 'bass', label: EQ_PRESETS.bass.label },
  { id: 'vocal', label: EQ_PRESETS.vocal.label },
];

export function AudioStudioRack({
  audioFx,
  onChangeFx,
  compact = false,
  isHost = false,
  tabAudioActive = false,
  dspError = null,
  onToggleTabAudio,
}: AudioStudioRackProps) {
  const [mobileSection, setMobileSection] = useState<RackSection>('eq');

  const formatDb = (db: number) => (db > 0 ? `+${db} dB` : `${db} dB`);
  const gainMultiplier = audioFx.ampEnabled ? dbToLinearGain(audioFx.ampGainDb).toFixed(1) : '1.0';

  const renderEqPanel = () => (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
          <Sliders className="h-4 w-4 text-amber-400 shrink-0" />
          Equalizador 5 Bandas
        </span>
        <span className="font-mono tabular-nums text-xs text-zinc-400 whitespace-nowrap">
          {audioFx.eqPreset === 'custom'
            ? 'Personalizado'
            : EQ_PRESETS[audioFx.eqPreset]?.label || 'Padrão'}
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {PRESET_LIST.map((preset) => {
          const active = audioFx.eqPreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onChangeFx({ eqPreset: preset.id })}
              className={`min-h-[36px] rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                  : 'border-white/10 bg-[#1C1F26] text-zinc-300 hover:text-white'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      <div className="space-y-2.5 pt-1">
        {EQ_BAND_META.map((band) => {
          const val = audioFx.eqBands[band.key];
          return (
            <div key={band.key} className="grid grid-cols-[54px_1fr_52px] items-center gap-2.5">
              <span className="font-mono tabular-nums text-[11px] text-zinc-400 whitespace-nowrap">
                {band.label}
              </span>
              <input
                type="range"
                aria-label={`Equalizador ${band.label}`}
                className="studio-slider w-full"
                min={-12}
                max={12}
                step={1}
                value={val}
                onChange={(e) =>
                  onChangeFx({
                    eqPreset: 'custom',
                    eqBands: {
                      ...audioFx.eqBands,
                      [band.key]: Number(e.target.value),
                    },
                  })
                }
              />
              <span
                className={`font-mono tabular-nums text-[11px] text-right whitespace-nowrap ${
                  val > 0 ? 'text-amber-400' : val < 0 ? 'text-zinc-300' : 'text-zinc-500'
                }`}
              >
                {formatDb(val)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderChurchPanel = () => (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
          <Church className="h-4 w-4 text-amber-400 shrink-0" />
          Som Ambiente de Igreja
        </span>
        <span className="font-mono tabular-nums text-xs text-zinc-400 whitespace-nowrap">
          {audioFx.churchReverbEnabled || audioFx.ambientPadEnabled ? 'Ativo' : 'Desligado'}
        </span>
      </div>

      {/* Church Hall Acoustic Reverb */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-zinc-300">Acústica / Reverb Catedral</span>
          <button
            type="button"
            onClick={() => onChangeFx({ churchReverbEnabled: !audioFx.churchReverbEnabled })}
            aria-label="Alternar acústica de igreja"
            className={`min-h-[36px] rounded-lg border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              audioFx.churchReverbEnabled
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                : 'border-white/10 bg-[#1C1F26] text-zinc-400 hover:text-white'
            }`}
          >
            {audioFx.churchReverbEnabled ? 'Ligado' : 'Desligado'}
          </button>
        </div>

        <div className="grid grid-cols-[72px_1fr_40px] items-center gap-2.5">
          <span className="text-[11px] text-zinc-400 whitespace-nowrap">Ambiência</span>
          <input
            type="range"
            aria-label="Intensidade do som ambiente de igreja"
            className="studio-slider w-full"
            min={0}
            max={100}
            value={audioFx.churchReverbMix}
            onChange={(e) =>
              onChangeFx({
                churchReverbEnabled: true,
                churchReverbMix: Number(e.target.value),
              })
            }
          />
          <span className="font-mono tabular-nums text-[11px] text-right text-zinc-300">
            {audioFx.churchReverbMix}%
          </span>
        </div>
      </div>

      {/* Continuous Worship Pad */}
      <div className="space-y-2.5 border-t border-white/8 pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-zinc-300">Fundo Musical de Oração (Pad)</span>
          <button
            type="button"
            onClick={() => onChangeFx({ ambientPadEnabled: !audioFx.ambientPadEnabled })}
            aria-label="Alternar fundo musical ambiente de igreja"
            className={`min-h-[36px] rounded-lg border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              audioFx.ambientPadEnabled
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                : 'border-white/10 bg-[#1C1F26] text-zinc-400 hover:text-white'
            }`}
          >
            {audioFx.ambientPadEnabled ? 'Tocando' : 'Desligado'}
          </button>
        </div>

        <div className="grid grid-cols-[72px_1fr_40px] items-center gap-2.5">
          <span className="text-[11px] text-zinc-400 whitespace-nowrap">Volume Pad</span>
          <input
            type="range"
            aria-label="Volume do fundo musical de igreja"
            className="studio-slider w-full"
            min={0}
            max={100}
            value={audioFx.ambientPadLevel}
            onChange={(e) => onChangeFx({ ambientPadLevel: Number(e.target.value) })}
          />
          <span className="font-mono tabular-nums text-[11px] text-right text-zinc-300">
            {audioFx.ambientPadLevel}%
          </span>
        </div>

        <div className="grid grid-cols-6 gap-1.5">
          {AMBIENT_PAD_KEYS.map((item) => {
            const active = audioFx.ambientPadKey === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() =>
                  onChangeFx({ ambientPadKey: item.key, ambientPadEnabled: true })
                }
                aria-label={`Tom do fundo de igreja ${item.label}`}
                className={`min-h-[36px] rounded-lg border font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                    : 'border-white/10 bg-[#1C1F26] text-zinc-300 hover:text-white'
                }`}
              >
                {item.key}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  const renderAmpPanel = () => (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
          <Zap className="h-4 w-4 text-amber-400 shrink-0" />
          Amplificador
        </span>
        <span className="font-mono tabular-nums text-xs text-amber-400 whitespace-nowrap">
          {audioFx.ampEnabled ? `+${audioFx.ampGainDb} dB · ${gainMultiplier}x` : 'Bypass (1.0x)'}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-zinc-300">Ganho de Potência</span>
        <button
          type="button"
          onClick={() => onChangeFx({ ampEnabled: !audioFx.ampEnabled })}
          aria-label="Alternar amplificador"
          className={`min-h-[36px] rounded-lg border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            audioFx.ampEnabled
              ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
              : 'border-white/10 bg-[#1C1F26] text-zinc-400 hover:text-white'
          }`}
        >
          {audioFx.ampEnabled ? 'Amplificador ON' : 'Desligado'}
        </button>
      </div>

      <div className="grid grid-cols-[54px_1fr_52px] items-center gap-2.5">
        <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400 whitespace-nowrap">
          <Volume2 className="h-3.5 w-3.5" />
          Boost
        </span>
        <input
          type="range"
          aria-label="Ganho do amplificador em decibéis"
          className="studio-slider w-full"
          min={0}
          max={12}
          step={1}
          value={audioFx.ampGainDb}
          onChange={(e) =>
            onChangeFx({
              ampEnabled: true,
              ampGainDb: Number(e.target.value),
            })
          }
        />
        <span className="font-mono tabular-nums text-[11px] text-right text-amber-400 whitespace-nowrap">
          +{audioFx.ampGainDb} dB
        </span>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {[2, 6, 9, 12].map((db) => {
          const active = audioFx.ampEnabled && audioFx.ampGainDb === db;
          return (
            <button
              key={db}
              type="button"
              onClick={() => onChangeFx({ ampEnabled: true, ampGainDb: db })}
              className={`min-h-[36px] rounded-lg border font-mono tabular-nums text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                  : 'border-white/10 bg-[#1C1F26] text-zinc-300 hover:text-white'
              }`}
            >
              +{db} dB
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-white/8 pt-3">
        <span className="text-xs text-zinc-300">Limitador Anti-Distorção</span>
        <button
          type="button"
          onClick={() => onChangeFx({ ampLimiter: !audioFx.ampLimiter })}
          aria-label="Alternar limitador anti-distorção"
          className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            audioFx.ampLimiter
              ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
              : 'border-white/10 bg-[#1C1F26] text-zinc-400'
          }`}
        >
          {audioFx.ampLimiter ? 'Proteção Ativa' : 'Desativado'}
        </button>
      </div>
    </div>
  );

  return (
    <section
      aria-label="Equalizador, Som Ambiente de Igreja e Amplificador"
      className="rounded-2xl border border-white/10 bg-[#15171C] p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-col gap-3 border-b border-white/8 pb-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-white">
            Mesa de Som · Equalizador, Igreja e Amplificador
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Sincronizado entre notebook e celular para moldar o áudio ao vivo na caixa Bluetooth.
          </p>
        </div>

        {isHost && onToggleTabAudio && (
          <button
            type="button"
            onClick={onToggleTabAudio}
            className={`inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              tabAudioActive
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/20'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
            }`}
          >
            <Radio className="h-3.5 w-3.5 shrink-0" />
            <span>{tabAudioActive ? 'DSP Ativo no YouTube' : 'Processar YouTube no DSP'}</span>
          </button>
        )}
      </div>

      {dspError && (
        <p className="text-xs text-amber-300">{dspError}</p>
      )}

      {compact ? (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#0C0D10] p-1">
            <button
              type="button"
              onClick={() => setMobileSection('eq')}
              className={`min-h-[40px] rounded-lg px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mobileSection === 'eq'
                  ? 'bg-[#1C1F26] text-amber-300'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Equalizador
            </button>
            <button
              type="button"
              onClick={() => setMobileSection('church')}
              className={`min-h-[40px] rounded-lg px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mobileSection === 'church'
                  ? 'bg-[#1C1F26] text-amber-300'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Igreja
            </button>
            <button
              type="button"
              onClick={() => setMobileSection('amp')}
              className={`min-h-[40px] rounded-lg px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mobileSection === 'amp'
                  ? 'bg-[#1C1F26] text-amber-300'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Amplificador
            </button>
          </div>

          {mobileSection === 'eq' && renderEqPanel()}
          {mobileSection === 'church' && renderChurchPanel()}
          {mobileSection === 'amp' && renderAmpPanel()}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 lg:gap-5">
          <div>{renderEqPanel()}</div>
          <div className="border-t border-white/8 pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5">
            {renderChurchPanel()}
          </div>
          <div className="border-t border-white/8 pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5">
            {renderAmpPanel()}
          </div>
        </div>
      )}
    </section>
  );
}
