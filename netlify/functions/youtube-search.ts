import { searchYouTube } from '../../src/server/mediaEngine';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
};

export default async (req: Request) => {
  const url = new URL(req.url);
  const q = url.searchParams.get('q')?.trim() || '';
  if (!q) {
    return new Response(JSON.stringify({ error: 'Informe um termo para pesquisar no YouTube.' }), {
      status: 400,
      headers: CORS_HEADERS,
    });
  }

  try {
    const { videos, source } = await searchYouTube(q, 12);
    return new Response(JSON.stringify({ query: q, source, videos }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  } catch (err) {
    console.error('Netlify youtube-search error:', err);
    return new Response(
      JSON.stringify({ error: 'Não foi possível consultar o YouTube no momento.' }),
      { status: 502, headers: CORS_HEADERS }
    );
  }
};
