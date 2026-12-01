import type { AmbientPadKey, AudioFxState, EqBands, EqPresetId } from '../types/media';

export const EQ_BAND_META: Array<{ key: keyof EqBands; label: string; freq: number }> = [
  { key: 'hz60', label: '60 Hz', freq: 60 },
  { key: 'hz230', label: '230 Hz', freq: 230 },
  { key: 'hz910', label: '910 Hz', freq: 910 },
  { key: 'hz3600', label: '3.6 kHz', freq: 3600 },
  { key: 'hz12000', label: '12 kHz', freq: 12000 },
];

export const EQ_PRESETS: Record<
  Exclude<EqPresetId, 'custom'>,
  { label: string; bands: EqBands }
> = {
  flat: {
    label: 'Padrão',
    bands: { hz60: 0, hz230: 0, hz910: 0, hz3600: 0, hz12000: 0 },
  },
  church: {
    label: 'Igreja',
    bands: { hz60: 3, hz230: 2, hz910: 1, hz3600: 4, hz12000: 5 },
  },
  worship: {
    label: 'Louvor',
    bands: { hz60: 5, hz230: 2, hz910: 0, hz3600: 3, hz12000: 4 },
  },
  bass: {
    label: 'Graves',
    bands: { hz60: 8, hz230: 5, hz910: -1, hz3600: 1, hz12000: 2 },
  },
  vocal: {
    label: 'Voz Clara',
    bands: { hz60: -2, hz230: 1, hz910: 4, hz3600: 5, hz12000: 2 },
  },
};

export const AMBIENT_PAD_KEYS: Array<{ key: AmbientPadKey; label: string; freqs: [number, number, number] }> = [
  { key: 'C', label: 'Dó (C)', freqs: [130.81, 196.0, 261.63] },
  { key: 'D', label: 'Ré (D)', freqs: [146.83, 220.0, 293.66] },
  { key: 'E', label: 'Mi (E)', freqs: [164.81, 246.94, 329.63] },
  { key: 'F', label: 'Fá (F)', freqs: [174.61, 261.63, 349.23] },
  { key: 'G', label: 'Sol (G)', freqs: [196.0, 293.66, 392.0] },
  { key: 'A', label: 'Lá (A)', freqs: [110.0, 164.81, 220.0] },
];

export const DEFAULT_AUDIO_FX: AudioFxState = {
  eqPreset: 'flat',
  eqBands: { ...EQ_PRESETS.flat.bands },
  churchReverbEnabled: false,
  churchReverbMix: 45,
  ambientPadEnabled: false,
  ambientPadLevel: 35,
  ambientPadKey: 'C',
  ampEnabled: false,
  ampGainDb: 4,
  ampLimiter: true,
};

const VALID_PRESETS = new Set<EqPresetId>(['flat', 'church', 'worship', 'bass', 'vocal', 'custom']);
const VALID_KEYS = new Set<AmbientPadKey>(['C', 'D', 'E', 'F', 'G', 'A']);

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function clampAudioFx(input: Partial<AudioFxState>, base: AudioFxState = DEFAULT_AUDIO_FX): AudioFxState {
  const eqPreset =
    input.eqPreset && VALID_PRESETS.has(input.eqPreset) ? input.eqPreset : base.eqPreset;

  const rawBands = input.eqBands || base.eqBands;
  const eqBands: EqBands = {
    hz60: clampNumber(rawBands.hz60, -12, 12, base.eqBands.hz60),
    hz230: clampNumber(rawBands.hz230, -12, 12, base.eqBands.hz230),
    hz910: clampNumber(rawBands.hz910, -12, 12, base.eqBands.hz910),
    hz3600: clampNumber(rawBands.hz3600, -12, 12, base.eqBands.hz3600),
    hz12000: clampNumber(rawBands.hz12000, -12, 12, base.eqBands.hz12000),
  };

  const ambientPadKey =
    input.ambientPadKey && VALID_KEYS.has(input.ambientPadKey)
      ? input.ambientPadKey
      : base.ambientPadKey;

  return {
    eqPreset,
    eqBands,
    churchReverbEnabled:
      typeof input.churchReverbEnabled === 'boolean'
        ? input.churchReverbEnabled
        : base.churchReverbEnabled,
    churchReverbMix: clampNumber(input.churchReverbMix, 0, 100, base.churchReverbMix),
    ambientPadEnabled:
      typeof input.ambientPadEnabled === 'boolean'
        ? input.ambientPadEnabled
        : base.ambientPadEnabled,
    ambientPadLevel: clampNumber(input.ambientPadLevel, 0, 100, base.ambientPadLevel),
    ambientPadKey,
    ampEnabled:
      typeof input.ampEnabled === 'boolean' ? input.ampEnabled : base.ampEnabled,
    ampGainDb: clampNumber(input.ampGainDb, 0, 12, base.ampGainDb),
    ampLimiter:
      typeof input.ampLimiter === 'boolean' ? input.ampLimiter : base.ampLimiter,
  };
}

export function applyEqPreset(
  preset: Exclude<EqPresetId, 'custom'>,
  current: AudioFxState
): AudioFxState {
  const presetDef = EQ_PRESETS[preset];
  return {
    ...current,
    eqPreset: preset,
    eqBands: { ...presetDef.bands },
  };
}

export function mergeAudioFx(current: AudioFxState, patch: Partial<AudioFxState>): AudioFxState {
  if (patch.eqPreset && patch.eqPreset !== 'custom' && !patch.eqBands) {
    const withPreset = applyEqPreset(patch.eqPreset, current);
    return clampAudioFx({ ...withPreset, ...patch, eqBands: withPreset.eqBands }, withPreset);
  }
  return clampAudioFx(
    {
      ...current,
      ...patch,
      eqBands: patch.eqBands ? { ...current.eqBands, ...patch.eqBands } : current.eqBands,
    },
    current
  );
}

export function dbToLinearGain(db: number): number {
  const clamped = Math.max(-24, Math.min(18, db));
  return Math.pow(10, clamped / 20);
}
