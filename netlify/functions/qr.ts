import QRCode from 'qrcode';

export default async (req: Request) => {
  const url = new URL(req.url);
  const targetUrl = url.searchParams.get('url') || '';
  if (!targetUrl) {
    return new Response(JSON.stringify({ error: 'URL ausente.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  try {
    const dataUrl = await QRCode.toDataURL(targetUrl, {
      width: 240,
      margin: 1,
      color: { dark: '#F4F4F6', light: '#15171C' },
    });
    return new Response(JSON.stringify({ dataUrl }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Falha ao gerar QR Code.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
