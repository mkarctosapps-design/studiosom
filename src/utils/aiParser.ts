import type { AiCommandResult, AudioTransport, YouTubeVideo } from '../types/media';

const BLUETOOTH_KEYWORDS = [
  'bluetooth',
  'a2dp',
  'hands-free',
  'jbl',
  'bose',
  'sony',
  'wh-1000',
  'wf-1000',
  'airpods',
  'galaxy buds',
  'buds',
  'soundcore',
  'anker',
  'edifier',
  'harman',
  'kardon',
  'marshall',
  'beats',
  'philips',
  'lg xboom',
  'xboom',
  'pulse',
  'flip',
  'charge',
  'boombox',
  'partybox',
  'caixa',
  'fone sem fio',
  'headset',
  'earbuds',
  'bt-',
  'bt ',
];

const HDMI_KEYWORDS = ['hdmi', 'displayport', 'dp ', 'nvidia', 'amd high definition', 'monitor', 'tv'];
const USB_KEYWORDS = ['usb', 'dac', 'focusrite', 'scarlett', 'behringer', 'hyperx', 'logitech'];

export function sanitizeRoomCode(raw: string | null | undefined): string {
  const cleaned = (raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  return cleaned.length >= 3 ? cleaned : 'CASA01';
}

export function classifyAudioDevice(
  label: string,
  deviceId: string
): {
  isBluetooth: boolean;
  transport: AudioTransport;
  cleanName: string;
} {
  const rawLabel = label.trim() || (deviceId === 'default' ? 'Saída Padrão do Sistema' : 'Dispositivo de Áudio');
  const lower = rawLabel.toLowerCase();

  let cleanName = rawLabel
    .replace(/^default\s*-\s*/i, '')
    .replace(/^padr[aã]o\s*-\s*/i, '')
    .replace(/^communications\s*-\s*/i, '')
    .replace(/^comunica[çc][oõ]es\s*-\s*/i, '')
    .trim();

  if (!cleanName) {
    cleanName = rawLabel;
  }

  if (BLUETOOTH_KEYWORDS.some((kw) => lower.includes(kw))) {
    return { isBluetooth: true, transport: 'bluetooth', cleanName };
  }
  if (HDMI_KEYWORDS.some((kw) => lower.includes(kw))) {
    return { isBluetooth: false, transport: 'hdmi', cleanName };
  }
  if (USB_KEYWORDS.some((kw) => lower.includes(kw))) {
    return { isBluetooth: false, transport: 'usb', cleanName };
  }
  return { isBluetooth: false, transport: 'internal', cleanName };
}

export function parseVoiceIntentFallback(rawInput: string): AiCommandResult {
  const input = rawInput.trim();
  const lower = input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  if (!lower) {
    return {
      action: 'search_only',
      query: '',
      reply: 'Diga ou digite o nome de um louvor, música ou artista.',
      provider: 'local-nlp',
    };
  }

  // Extract optional speaker hint ("na caixa jbl", "no bluetooth")
  let deviceHint: string | undefined;
  const deviceMatch = lower.match(/\b(?:na|no)\s+(?:caixa(?:\s+de\s+som)?|bluetooth|alto[- ]?falante)\s*([a-z0-9\s-]{2,25})?$/i);
  if (deviceMatch) {
    deviceHint = (deviceMatch[1] || 'bluetooth').trim();
  }

  // Playback control shortcuts
  if (/^(?:pausa|pausar|pause|para a musica|parar|para o som|para de tocar|silencio|stop)\b/.test(lower)) {
    return {
      action: 'pause',
      reply: 'Reprodução pausada no notebook.',
      provider: 'local-nlp',
    };
  }

  if (/^(?:continua|continuar|retoma|retomar|play|dar play|toca de novo|voltar a tocar)\b/.test(lower)) {
    return {
      action: 'resume',
      reply: 'Retomando a música no notebook.',
      provider: 'local-nlp',
    };
  }

  if (/^(?:proxima|proximo|pula|pular|avanca|avancar|muda de musica|troca a musica|next)\b/.test(lower)) {
    return {
      action: 'next',
      reply: 'Avançando para a próxima faixa.',
      provider: 'local-nlp',
    };
  }

  if (/^(?:anterior|volta|voltar|musica anterior|faixa anterior|previous)\b/.test(lower)) {
    return {
      action: 'previous',
      reply: 'Voltando para a música anterior.',
      provider: 'local-nlp',
    };
  }

  if (/\b(?:qual|onde|em que)\s+(?:caixa|dispositivo|bluetooth|alto[- ]?falante).*\btocando\b/.test(lower)) {
    return {
      action: 'audio_status',
      reply: 'Verificando o dispositivo Bluetooth ativo no notebook.',
      provider: 'local-nlp',
    };
  }

  if (/^(?:muta|mutar|mudo|tirar o som|sem som|mute)\b/.test(lower)) {
    return {
      action: 'mute',
      reply: 'Áudio silenciado.',
      provider: 'local-nlp',
    };
  }

  if (/^(?:desmuta|desmutar|com som|ativar som|unmute)\b/.test(lower)) {
    return {
      action: 'unmute',
      reply: 'Som reativado.',
      provider: 'local-nlp',
    };
  }

  if (/\b(?:volume|som)\s*(?:no\s*)?(?:maximo|100|total)\b/.test(lower)) {
    return {
      action: 'volume_set',
      volume: 100,
      reply: 'Ajustando o volume do notebook para o máximo (100%).',
      provider: 'local-nlp',
    };
  }

  if (/\b(?:volume|som)\s*(?:no\s*)?(?:minimo|baixinho)\b/.test(lower)) {
    return {
      action: 'volume_set',
      volume: 15,
      reply: 'Ajustando o volume do notebook para o mínimo (15%).',
      provider: 'local-nlp',
    };
  }

  const volumeExact = lower.match(/\b(?:volume|som|audio|deixa|coloca|poe)\s*(?:em|para|no|na|a)?\s*(\d{1,3})\s*%?/);
  if (volumeExact) {
    const vol = Math.max(0, Math.min(100, Number(volumeExact[1])));
    return {
      action: 'volume_set',
      volume: vol,
      reply: `Ajustando o volume do notebook para ${vol}%.`,
      provider: 'local-nlp',
    };
  }

  if (/^(?:aumenta|aumentar|sobe|subir|mais alto)\b/.test(lower)) {
    return {
      action: 'volume_up',
      reply: 'Aumentando o volume do notebook.',
      provider: 'local-nlp',
    };
  }

  if (/^(?:abaixa|abaixar|diminui|diminuir|mais baixo)\b/.test(lower)) {
    return {
      action: 'volume_down',
      reply: 'Diminuindo o volume do notebook.',
      provider: 'local-nlp',
    };
  }

  // Equalizer, Church Ambient Sound, and Amplifier voice shortcuts
  const mentionsChurch = /\b(?:igreja|catedral|templo|culto|oracao|ambiente\s+de\s+igreja|som\s+ambiente|pad)\b/.test(lower);
  const mentionsAmp = /\b(?:amplificador|amp|boost|potencia|ganho)\b/.test(lower);
  const mentionsEq = /\b(?:equalizador|eq|graves|voz\s+clara|modo\s+louvor)\b/.test(lower);

  if (mentionsChurch || mentionsAmp || mentionsEq) {
    const isOff = /\b(?:desliga|desligar|desativa|desativar|tira|tirar|off|zero)\b/.test(lower);
    const patch: NonNullable<AiCommandResult['audioFxPatch']> = {};
    const actionsDesc: string[] = [];

    if (mentionsChurch) {
      if (isOff && !mentionsAmp) {
        patch.churchReverbEnabled = false;
        patch.ambientPadEnabled = false;
        actionsDesc.push('som ambiente de igreja desligado');
      } else {
        patch.churchReverbEnabled = true;
        patch.churchReverbMix = 55;
        if (/\b(?:pad|fundo|oracao|ambiente)\b/.test(lower)) {
          patch.ambientPadEnabled = true;
        }
        if (!mentionsEq) {
          patch.eqPreset = 'church';
        }
        actionsDesc.push('som ambiente de igreja ativado');
      }
    }

    if (mentionsAmp) {
      if (isOff && !mentionsChurch) {
        patch.ampEnabled = false;
        actionsDesc.push('amplificador desligado');
      } else {
        patch.ampEnabled = true;
        patch.ampGainDb = /\b(?:maximo|forte|alto|turbo|12)\b/.test(lower) ? 10 : 6;
        actionsDesc.push(`amplificador ligado (+${patch.ampGainDb} dB)`);
      }
    }

    if (mentionsEq) {
      if (/\b(?:grave|graves|bass)\b/.test(lower)) {
        patch.eqPreset = 'bass';
        actionsDesc.push('equalizador em Graves');
      } else if (/\b(?:voz|prega|palestra|clara)\b/.test(lower)) {
        patch.eqPreset = 'vocal';
        actionsDesc.push('equalizador em Voz Clara');
      } else if (/\b(?:louvor|adoracao)\b/.test(lower)) {
        patch.eqPreset = 'worship';
        actionsDesc.push('equalizador em Louvor');
      } else if (/\b(?:padrao|normal|flat|zerar)\b/.test(lower)) {
        patch.eqPreset = 'flat';
        actionsDesc.push('equalizador em Padrão');
      } else if (!patch.eqPreset) {
        patch.eqPreset = 'church';
        actionsDesc.push('equalizador em Igreja');
      }
    }

    return {
      action: 'audio_fx',
      audioFxPatch: patch,
      reply: `Áudio atualizado: ${actionsDesc.join(' e ')}.`,
      provider: 'local-nlp',
    };
  }

  // Queue intent vs Search-only intent vs Play intent
  const isQueue = /\b(?:na fila|a fila|proxima da fila|adiciona|adicionar|enfileira)\b/.test(lower);
  const isSearchOnly = /^(?:so\s+pesquisa|apenas\s+pesquisa|lista|mostra\s+videos|buscar\s+sem\s+tocar)\b/.test(lower);

  // Strip conversational lead-ins while preserving accented Portuguese in original input
  let cleanedQuery = input
    .replace(/^(?:ei\s+ia|ok\s+ia|por\s+favor|oi\s+ia|assistente)[,:\s]*/i, '')
    .replace(
      /^(?:eu\s+quero\s+ouvir|eu\s+quero\s+assistir|eu\s+quero|eu\s+gostaria\s+de\s+ouvir|eu\s+gostaria\s+de|quero\s+ouvir|quero\s+assistir|quero|pode\s+tocar|coloca\s+pra\s+tocar|coloca\s+para\s+tocar|coloca\s+na\s+fila|adiciona\s+na\s+fila|poe\s+na\s+fila|coloca|bota\s+pra\s+tocar|bota|toca\s+ai|toca\s+pra\s+mim|toca|da\s+play\s+em|dá\s+play\s+em|play\s+em|pesquisa\s+no\s+youtube|pesquisa|busca|procura|so\s+pesquisa|só\s+pesquisa|mostra\s+videos\s+de|mostra\s+vídeos\s+de)\s+/i,
      ''
    )
    .replace(/\b(?:no\s+youtube|na\s+caixa\s+bluetooth|na\s+caixa\s+de\s+som|por\s+favor)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanedQuery) {
    cleanedQuery = input;
  }

  if (isQueue) {
    return {
      action: 'queue',
      query: cleanedQuery,
      deviceHint,
      reply: `Adicionando "${cleanedQuery}" à fila de reprodução.`,
      provider: 'local-nlp',
    };
  }

  if (isSearchOnly) {
    return {
      action: 'search_only',
      query: cleanedQuery,
      deviceHint,
      reply: `Mostrando resultados no YouTube para "${cleanedQuery}".`,
      provider: 'local-nlp',
    };
  }

  return {
    action: 'play',
    query: cleanedQuery,
    deviceHint,
    reply: `Buscando "${cleanedQuery}" no YouTube e dando play no notebook.`,
    provider: 'local-nlp',
  };
}

export function formatIsoDuration(iso: string): string {
  if (!iso) return '0:00';
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return '0:00';
  const hours = Number(match[1] || 0);
  const minutes = Number(match[2] || 0);
  const seconds = Number(match[3] || 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${minutes}:${pad(seconds)}`;
}

export function formatSeconds(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${minutes}:${pad(seconds)}`;
}

interface InnertubeVideoRenderer {
  videoId?: string;
  title?: { runs?: Array<{ text?: string }>; simpleText?: string };
  ownerText?: { runs?: Array<{ text?: string }> };
  longBylineText?: { runs?: Array<{ text?: string }> };
  lengthText?: { simpleText?: string };
  shortViewCountText?: { simpleText?: string };
  publishedTimeText?: { simpleText?: string };
  thumbnail?: { thumbnails?: Array<{ url?: string }> };
}

export function extractYouTubeVideosFromInnertube(data: unknown, limit = 12): YouTubeVideo[] {
  const results: YouTubeVideo[] = [];
  const seen = new Set<string>();

  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object' || results.length >= limit) return;
    const record = node as Record<string, unknown>;
    if (record.videoRenderer && typeof record.videoRenderer === 'object') {
      const v = record.videoRenderer as InnertubeVideoRenderer;
      const id = v.videoId;
      if (id && !seen.has(id)) {
        seen.add(id);
        const title =
          v.title?.runs?.map((r) => r.text ?? '').join('').trim() ||
          v.title?.simpleText ||
          'Vídeo do YouTube';
        const channel =
          v.ownerText?.runs?.[0]?.text ||
          v.longBylineText?.runs?.[0]?.text ||
          'Canal do YouTube';
        const duration = v.lengthText?.simpleText || 'AO VIVO';
        const views = v.shortViewCountText?.simpleText || '';
        const rawThumb = v.thumbnail?.thumbnails?.slice(-1)?.[0]?.url;
        const thumbnail = rawThumb?.startsWith('http')
          ? rawThumb
          : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

        results.push({
          id,
          title,
          channel,
          duration,
          views,
          thumbnail,
          publishedAt: v.publishedTimeText?.simpleText,
        });
      }
      return;
    }

    if (Array.isArray(node)) {
      for (const item of node) {
        if (results.length >= limit) break;
        walk(item);
      }
      return;
    }

    for (const val of Object.values(record)) {
      if (results.length >= limit) break;
      walk(val);
    }
  };

  walk(data);
  return results;
}
