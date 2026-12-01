import { useCallback, useEffect, useRef, useState } from 'react';
import type { AudioFxState } from '../types/media';
import { AMBIENT_PAD_KEYS, dbToLinearGain } from '../utils/audioFx';

interface DspGraph {
  ctx: AudioContext;
  inputBus: GainNode;
  filters: BiquadFilterNode[];
  dryGain: GainNode;
  wetGain: GainNode;
  convolver: ConvolverNode;
  ampGain: GainNode;
  shaper: WaveShaperNode;
  compressor: DynamicsCompressorNode;
  streamDest: MediaStreamAudioDestinationNode;
  sinkAudioEl: HTMLAudioElement;
}

function createChurchImpulse(ctx: AudioContext, durationSec = 3.2, decay = 2.6): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * durationSec);
  const impulse = ctx.createBuffer(2, length, rate);

  for (let ch = 0; ch < 2; ch += 1) {
    const channelData = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i += 1) {
      const t = i / length;
      // Early sanctuary reflections + smooth diffused cathedral tail
      const earlyBoost = i < rate * 0.08 ? 0.65 : 1.0;
      const env = Math.pow(1 - t, decay) * earlyBoost;
      const white = Math.random() * 2 - 1;
      // Warm stone/wood low-pass damping on the reverb tail
      lp = lp * 0.68 + white * 0.32;
      channelData[i] = lp * env;
    }
  }
  return impulse;
}

function makeSoftClipCurve(enabled: boolean): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / samples - 1;
    curve[i] = enabled ? Math.tanh(x * 1.6) / Math.tanh(1.6) : x;
  }
  return curve;
}

export function useAudioDsp(
  enabled: boolean,
  audioFx: AudioFxState,
  activeDeviceId: string
) {
  const [tabAudioActive, setTabAudioActive] = useState(false);
  const [dspError, setDspError] = useState<string | null>(null);

  const graphRef = useRef<DspGraph | null>(null);
  const tabStreamRef = useRef<MediaStream | null>(null);
  const tabSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const padNodesRef = useRef<{
    oscillators: OscillatorNode[];
    padGain: GainNode;
    lpFilter: BiquadFilterNode;
  } | null>(null);

  const ensureGraph = useCallback((): DspGraph | null => {
    if (!enabled || typeof window === 'undefined') return null;
    if (graphRef.current) {
      if (graphRef.current.ctx.state === 'suspended') {
        graphRef.current.ctx.resume().catch(() => {});
      }
      return graphRef.current;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const inputBus = ctx.createGain();
    inputBus.gain.value = 1;

    const bands: Array<{ freq: number; type: BiquadFilterType }> = [
      { freq: 60, type: 'lowshelf' },
      { freq: 230, type: 'peaking' },
      { freq: 910, type: 'peaking' },
      { freq: 3600, type: 'peaking' },
      { freq: 12000, type: 'highshelf' },
    ];

    const filters = bands.map((b) => {
      const f = ctx.createBiquadFilter();
      f.type = b.type;
      f.frequency.value = b.freq;
      f.Q.value = 1.1;
      f.gain.value = 0;
      return f;
    });

    inputBus.connect(filters[0]);
    for (let i = 0; i < filters.length - 1; i += 1) {
      filters[i].connect(filters[i + 1]);
    }
    const eqOut = filters[filters.length - 1];

    const dryGain = ctx.createGain();
    const wetGain = ctx.createGain();
    const convolver = ctx.createConvolver();
    convolver.buffer = createChurchImpulse(ctx);

    const ampGain = ctx.createGain();
    const shaper = ctx.createWaveShaper();
    shaper.oversample = '2x';
    shaper.curve = makeSoftClipCurve(true);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -8;
    compressor.knee.value = 12;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.16;

    eqOut.connect(dryGain);
    eqOut.connect(convolver);
    convolver.connect(wetGain);

    dryGain.connect(ampGain);
    wetGain.connect(ampGain);
    ampGain.connect(shaper);
    shaper.connect(compressor);

    const streamDest = ctx.createMediaStreamDestination();
    compressor.connect(streamDest);

    const sinkAudioEl = new Audio();
    sinkAudioEl.srcObject = streamDest.stream;
    sinkAudioEl.autoplay = true;

    const graph: DspGraph = {
      ctx,
      inputBus,
      filters,
      dryGain,
      wetGain,
      convolver,
      ampGain,
      shaper,
      compressor,
      streamDest,
      sinkAudioEl,
    };

    graphRef.current = graph;
    return graph;
  }, [enabled]);

  // Apply EQ, Church Reverb, and Amplifier parameters smoothly
  useEffect(() => {
    if (!enabled) return;
    const g = graphRef.current;
    if (!g) return;

    const now = g.ctx.currentTime;
    const bandValues = [
      audioFx.eqBands.hz60,
      audioFx.eqBands.hz230,
      audioFx.eqBands.hz910,
      audioFx.eqBands.hz3600,
      audioFx.eqBands.hz12000,
    ];
    bandValues.forEach((db, idx) => {
      g.filters[idx].gain.setTargetAtTime(db, now, 0.04);
    });

    const reverbRatio = audioFx.churchReverbEnabled ? audioFx.churchReverbMix / 100 : 0;
    g.dryGain.gain.setTargetAtTime(1 - reverbRatio * 0.25, now, 0.05);
    g.wetGain.gain.setTargetAtTime(reverbRatio * 0.85, now, 0.05);

    const gainMul = audioFx.ampEnabled ? dbToLinearGain(audioFx.ampGainDb) : 1;
    g.ampGain.gain.setTargetAtTime(gainMul, now, 0.05);
    g.shaper.curve = makeSoftClipCurve(audioFx.ampEnabled && audioFx.ampLimiter);
    g.compressor.threshold.setTargetAtTime(audioFx.ampLimiter ? -8 : 0, now, 0.05);
    g.compressor.ratio.setTargetAtTime(audioFx.ampLimiter ? 8 : 1.5, now, 0.05);
  }, [enabled, audioFx]);

  // Route DSP stream to active Bluetooth / audio sink
  useEffect(() => {
    const g = graphRef.current;
    if (!enabled || !g) return;
    if (
      activeDeviceId &&
      activeDeviceId !== 'default' &&
      !activeDeviceId.startsWith('ble-') &&
      typeof g.sinkAudioEl.setSinkId === 'function'
    ) {
      g.sinkAudioEl.setSinkId(activeDeviceId).catch(() => {});
    }
    if (g.sinkAudioEl.paused && (audioFx.ambientPadEnabled || tabAudioActive)) {
      g.sinkAudioEl.play().catch(() => {});
    }
  }, [enabled, activeDeviceId, audioFx.ambientPadEnabled, tabAudioActive]);

  // Manage real Church Worship Ambient Pad synthesis
  useEffect(() => {
    if (!enabled) return;

    if (!audioFx.ambientPadEnabled) {
      if (padNodesRef.current && graphRef.current) {
        const now = graphRef.current.ctx.currentTime;
        padNodesRef.current.padGain.gain.setTargetAtTime(0, now, 0.25);
        const old = padNodesRef.current;
        padNodesRef.current = null;
        window.setTimeout(() => {
          old.oscillators.forEach((osc) => {
            try {
              osc.stop();
              osc.disconnect();
            } catch {
              // Ignore already stopped
            }
          });
          old.lpFilter.disconnect();
          old.padGain.disconnect();
        }, 650);
      }
      return;
    }

    const g = ensureGraph();
    if (!g) return;
    g.sinkAudioEl.play().catch(() => {});

    // Rebuild or retune pad chord for the chosen key
    if (padNodesRef.current) {
      padNodesRef.current.oscillators.forEach((osc) => {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // Ignore
        }
      });
      padNodesRef.current.lpFilter.disconnect();
      padNodesRef.current.padGain.disconnect();
      padNodesRef.current = null;
    }

    const keyMeta =
      AMBIENT_PAD_KEYS.find((k) => k.key === audioFx.ambientPadKey) || AMBIENT_PAD_KEYS[0];
    const padGain = g.ctx.createGain();
    const lpFilter = g.ctx.createBiquadFilter();
    lpFilter.type = 'lowpass';
    lpFilter.frequency.value = 920;
    lpFilter.Q.value = 0.7;

    const targetVol = (audioFx.ambientPadLevel / 100) * 0.22;
    padGain.gain.setValueAtTime(0.0001, g.ctx.currentTime);
    padGain.gain.setTargetAtTime(targetVol, g.ctx.currentTime, 0.35);

    const oscillators: OscillatorNode[] = [];
    const detunes = [-5, 5];
    keyMeta.freqs.forEach((freq, idx) => {
      detunes.forEach((detune, dIdx) => {
        const osc = g.ctx.createOscillator();
        osc.type = idx === 2 && dIdx === 1 ? 'triangle' : 'sine';
        osc.frequency.value = freq;
        osc.detune.value = detune;
        osc.connect(lpFilter);
        osc.start();
        oscillators.push(osc);
      });
    });

    lpFilter.connect(padGain);
    padGain.connect(g.inputBus);
    padNodesRef.current = { oscillators, padGain, lpFilter };
  }, [enabled, audioFx.ambientPadEnabled, audioFx.ambientPadKey, ensureGraph]);

  // Smoothly update pad volume without restarting oscillators
  useEffect(() => {
    if (!enabled || !padNodesRef.current || !graphRef.current) return;
    const targetVol = audioFx.ambientPadEnabled ? (audioFx.ambientPadLevel / 100) * 0.22 : 0;
    padNodesRef.current.padGain.gain.setTargetAtTime(targetVol, graphRef.current.ctx.currentTime, 0.08);
  }, [enabled, audioFx.ambientPadEnabled, audioFx.ambientPadLevel]);

  const disconnectTabAudio = useCallback(() => {
    try {
      tabSourceRef.current?.disconnect();
    } catch {
      // Ignore
    }
    tabSourceRef.current = null;
    tabStreamRef.current?.getTracks().forEach((t) => t.stop());
    tabStreamRef.current = null;
    setTabAudioActive(false);
  }, []);

  const connectTabAudio = useCallback(async () => {
    setDspError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setDspError('Captura de áudio da aba requer Chrome ou Edge no desktop.');
      return;
    }

    try {
      const g = ensureGraph();
      if (!g) {
        setDspError('Web Audio API indisponível neste navegador.');
        return;
      }

      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });

      // Discard video frames immediately — only audio feeds the DSP
      stream.getVideoTracks().forEach((track) => track.stop());

      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        stream.getTracks().forEach((t) => t.stop());
        setDspError('Marque a opção "Compartilhar áudio da guia" ao selecionar a aba do navegador.');
        return;
      }

      disconnectTabAudio();

      const source = g.ctx.createMediaStreamSource(stream);
      source.connect(g.inputBus);
      tabStreamRef.current = stream;
      tabSourceRef.current = source;
      setTabAudioActive(true);
      g.sinkAudioEl.play().catch(() => {});

      audioTracks[0].addEventListener('ended', () => {
        disconnectTabAudio();
      });
    } catch (err) {
      if (err instanceof Error && err.name !== 'NotAllowedError') {
        setDspError('Não foi possível iniciar o processador DSP ao vivo na guia.');
      }
    }
  }, [ensureGraph, disconnectTabAudio]);

  // Cleanup everything when host unmounts
  useEffect(() => {
    return () => {
      disconnectTabAudio();
      if (padNodesRef.current) {
        padNodesRef.current.oscillators.forEach((osc) => {
          try {
            osc.stop();
          } catch {
            // Ignore
          }
        });
        padNodesRef.current = null;
      }
      if (graphRef.current) {
        graphRef.current.sinkAudioEl.pause();
        graphRef.current.ctx.close().catch(() => {});
        graphRef.current = null;
      }
    };
  }, [disconnectTabAudio]);

  return {
    tabAudioActive,
    dspError,
    connectTabAudio,
    disconnectTabAudio,
  };
}
