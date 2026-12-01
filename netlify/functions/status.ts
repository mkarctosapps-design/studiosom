export default async () => {
  const hasOpenRouter = Boolean(process.env.OPENROUTER_API_KEY?.trim());
  const hasYouTubeV3 = Boolean(
    process.env.YOUTUBE_API_KEY?.trim() && process.env.YOUTUBE_API_KEY !== 'MY_YOUTUBE_API_KEY'
  );
  const hasGemini = Boolean(
    process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  );

  return new Response(
    JSON.stringify({
      ok: true,
      runtime: 'netlify-functions',
      aiProvider: hasOpenRouter ? 'openrouter/free' : hasGemini ? 'gemini-2.5-flash' : 'portuguese-nlp',
      youtubeSource: hasYouTubeV3 ? 'youtube-data-v3' : 'youtube-live',
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }
  );
};
