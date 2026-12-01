import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyAudioDevice,
  extractYouTubeVideosFromInnertube,
  formatIsoDuration,
  formatSeconds,
  parseVoiceIntentFallback,
  sanitizeRoomCode,
} from './aiParser';
import { safeParseJson } from './clientFallback';

test('parseVoiceIntentFallback extracts clean query from Portuguese worship request', () => {
  const res = parseVoiceIntentFallback('Eu quero louvor de Daniel e Samuel');
  assert.equal(res.action, 'play');
  assert.equal(res.query, 'louvor de Daniel e Samuel');
});

test('parseVoiceIntentFallback handles queue and playback controls', () => {
  const queued = parseVoiceIntentFallback('Adiciona na fila Fernandinho Faz Chover');
  assert.equal(queued.action, 'queue');
  assert.equal(queued.query, 'Fernandinho Faz Chover');

  assert.equal(parseVoiceIntentFallback('Próxima música').action, 'next');
  assert.equal(parseVoiceIntentFallback('Pausa').action, 'pause');
  assert.equal(parseVoiceIntentFallback('Continua').action, 'resume');

  const vol = parseVoiceIntentFallback('Coloca o volume em 65');
  assert.equal(vol.action, 'volume_set');
  assert.equal(vol.volume, 65);

  const volMax = parseVoiceIntentFallback('Volume no máximo');
  assert.equal(volMax.action, 'volume_set');
  assert.equal(volMax.volume, 100);

  const volPct = parseVoiceIntentFallback('Deixa o som em 40%');
  assert.equal(volPct.action, 'volume_set');
  assert.equal(volPct.volume, 40);
});

test('parseVoiceIntentFallback handles equalizer, church ambient sound, and amplifier commands', () => {
  const church = parseVoiceIntentFallback('Liga o som ambiente de igreja e amplificador');
  assert.equal(church.action, 'audio_fx');
  assert.equal(church.audioFxPatch?.churchReverbEnabled, true);
  assert.equal(church.audioFxPatch?.ambientPadEnabled, true);
  assert.equal(church.audioFxPatch?.ampEnabled, true);

  const eqBass = parseVoiceIntentFallback('Equalizador com mais graves');
  assert.equal(eqBass.action, 'audio_fx');
  assert.equal(eqBass.audioFxPatch?.eqPreset, 'bass');
});

test('classifyAudioDevice identifies Bluetooth speakers vs internal speakers', () => {
  const jbl = classifyAudioDevice('Default - JBL Flip 6 Stereo (Bluetooth)', 'abc123');
  assert.equal(jbl.isBluetooth, true);
  assert.equal(jbl.transport, 'bluetooth');
  assert.equal(jbl.cleanName, 'JBL Flip 6 Stereo (Bluetooth)');

  const realtek = classifyAudioDevice('Alto-falantes (Realtek(R) Audio)', 'def456');
  assert.equal(realtek.isBluetooth, false);
  assert.equal(realtek.transport, 'internal');
});

test('formatIsoDuration and formatSeconds format durations accurately', () => {
  assert.equal(formatIsoDuration('PT5M22S'), '5:22');
  assert.equal(formatIsoDuration('PT1H06M03S'), '1:06:03');
  assert.equal(formatSeconds(125), '2:05');
  assert.equal(formatSeconds(3665), '1:01:05');
});

test('extractYouTubeVideosFromInnertube normalizes nested videoRenderer entries', () => {
  const sample = {
    contents: {
      section: [
        {
          videoRenderer: {
            videoId: 'E9Zp6nb9m60',
            title: { runs: [{ text: 'Daniel & Samuel - Você É Especial' }] },
            ownerText: { runs: [{ text: 'Daniel & Samuel' }] },
            lengthText: { simpleText: '5:22' },
            shortViewCountText: { simpleText: '52 mi de visualizações' },
          },
        },
      ],
    },
  };

  const videos = extractYouTubeVideosFromInnertube(sample);
  assert.equal(videos.length, 1);
  assert.equal(videos[0].id, 'E9Zp6nb9m60');
  assert.equal(videos[0].title, 'Daniel & Samuel - Você É Especial');
  assert.equal(videos[0].thumbnail, 'https://i.ytimg.com/vi/E9Zp6nb9m60/hqdefault.jpg');
});

test('sanitizeRoomCode normalizes room strings safely', () => {
  assert.equal(sanitizeRoomCode('sala-02'), 'SALA02');
  assert.equal(sanitizeRoomCode('a'), 'CASA01');
});

test('safeParseJson returns null for empty or HTML responses instead of throwing', async () => {
  const emptyRes = new Response('', { status: 404 });
  assert.equal(await safeParseJson(emptyRes), null);

  const htmlRes = new Response('<!doctype html><html><body>Not Found</body></html>', { status: 404 });
  assert.equal(await safeParseJson(htmlRes), null);

  const validRes = new Response(JSON.stringify({ ok: true, count: 3 }), { status: 200 });
  assert.deepEqual(await safeParseJson(validRes), { ok: true, count: 3 });
});
