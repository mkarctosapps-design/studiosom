import { processAiMediaCommand } from '../../src/server/mediaEngine';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export default async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Método não permitido.' }), {
      status: 405,
      headers: CORS_HEADERS,
    });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      prompt?: string;
      currentSong?: string;
      activeDevice?: string;
    };
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) {
      return new Response(JSON.stringify({ error: 'Diga ou digite um pedido para a IA.' }), {
        status: 400,
        headers: CORS_HEADERS,
      });
    }

    const result = await processAiMediaCommand(
      prompt,
      typeof body.currentSong === 'string' ? body.currentSong : 'Nenhuma',
      typeof body.activeDevice === 'string' ? body.activeDevice : 'Padrão do Notebook'
    );

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: CORS_HEADERS,
    });
  } catch (err) {
    console.error('Netlify ai-command error:', err);
    return new Response(
      JSON.stringify({
        error: 'Não foi possível consultar o YouTube no momento. Tente novamente.',
      }),
      { status: 502, headers: CORS_HEADERS }
    );
  }
};
