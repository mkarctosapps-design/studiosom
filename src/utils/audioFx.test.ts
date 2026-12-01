import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEqPreset,
  clampAudioFx,
  dbToLinearGain,
  DEFAULT_AUDIO_FX,
  EQ_PRESETS,
  mergeAudioFx,
} from './audioFx';

test('applyEqPreset switches bands accurately to Igreja and Louvor presets', () => {
  const church = applyEqPreset('church', DEFAULT_AUDIO_FX);
  assert.equal(church.eqPreset, 'church');
  assert.deepEqual(church.eqBands, EQ_PRESETS.church.bands);

  const worship = applyEqPreset('worship', church);
  assert.equal(worship.eqPreset, 'worship');
  assert.equal(worship.eqBands.hz60, 5);
});

test('clampAudioFx clamps EQ bands, reverb mix, pad level, and amplifier gain safely', () => {
  const clamped = clampAudioFx({
    eqBands: { hz60: 99, hz230: -40, hz910: 3, hz3600: 15, hz12000: -13 },
    churchReverbMix: 140,
    ambientPadLevel: -10,
    ampGainDb: 30,
  });

  assert.equal(clamped.eqBands.hz60, 12);
  assert.equal(clamped.eqBands.hz230, -12);
  assert.equal(clamped.eqBands.hz910, 3);
  assert.equal(clamped.eqBands.hz3600, 12);
  assert.equal(clamped.eqBands.hz12000, -12);
  assert.equal(clamped.churchReverbMix, 100);
  assert.equal(clamped.ambientPadLevel, 0);
  assert.equal(clamped.ampGainDb, 12);
});

test('mergeAudioFx applies preset bands when eqPreset is patched without explicit bands', () => {
  const updated = mergeAudioFx(DEFAULT_AUDIO_FX, {
    eqPreset: 'church',
    churchReverbEnabled: true,
    ampEnabled: true,
    ampGainDb: 8,
  });

  assert.deepEqual(updated.eqBands, EQ_PRESETS.church.bands);
  assert.equal(updated.churchReverbEnabled, true);
  assert.equal(updated.ampEnabled, true);
  assert.equal(updated.ampGainDb, 8);
});

test('dbToLinearGain converts decibels to linear multiplier cleanly', () => {
  assert.equal(dbToLinearGain(0), 1);
  assert.ok(Math.abs(dbToLinearGain(6) - 1.99526) < 0.01);
  assert.ok(Math.abs(dbToLinearGain(12) - 3.98107) < 0.02);
});
