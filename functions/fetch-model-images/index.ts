// RepairAbility: fetch product pictures for the model import.
// POST { url, max? } where url is a Hisense UK product page link (…/p/<code>) or a direct image link on a Hisense image host.
// Returns { images: [{ type, data }] } with data as a base64 data URL. Only Hisense hosts are fetched.
//   supabase functions deploy fetch-model-images        (JWT check on: only signed-in users can call it)
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const UA = 'Mozilla/5.0 (compatible; RepairAbility/1.0)';
const okImgHost = (h: string) => h === 'hgecdn.net' || h.endsWith('.hgecdn.net');
const MAXB = 4 * 1024 * 1024;

async function grab(u: string) {
  const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: 'image/*' } });
  if (!r.ok) throw new Error('Image download failed (' + r.status + ')');
  const type = (r.headers.get('content-type') || '').split(';')[0] || 'image/jpeg';
  if (!/^image\//.test(type)) throw new Error('Not an image');
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length > MAXB) throw new Error('Image too large');
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { type, data: 'data:' + type + ';base64,' + btoa(bin) };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST' });
  let b: { url?: string; max?: number };
  try { b = await req.json(); } catch { return reply(400, { error: 'The body must be JSON' }); }
  const max = Math.min(Math.max(Number(b.max) || 6, 1), 10);
  let u: URL;
  try { u = new URL(String(b.url || '')); } catch { return reply(400, { error: 'Enter a valid link' }); }
  if (u.protocol !== 'https:') return reply(400, { error: 'Only https links are allowed' });
  try {
    if (okImgHost(u.hostname)) return reply(200, { images: [await grab(u.href)] });
    if (u.hostname === 'uk.hisense.com') {
      const m = u.pathname.match(/\/p\/(\d+)\/?$/);
      if (!m) return reply(422, { error: 'That is not a Hisense product page link' });
      const r = await fetch('https://uk.hisense.com/api/ggcommercewebservices/v2/hisense-uk/products/' + m[1] + '?fields=images(FULL)&lang=en_GB&curr=GBP', { headers: { 'User-Agent': UA, Accept: 'application/json' } });
      if (!r.ok) return reply(502, { error: 'The Hisense site did not return the product (' + r.status + ')' });
      const j = await r.json() as { images?: { imageType: string; format: string; galleryIndex?: number; url: string }[] };
      const g = (j.images || []).filter((x) => x.imageType === 'GALLERY' && x.format === 'zoom' && x.url).sort((x, y) => (x.galleryIndex || 0) - (y.galleryIndex || 0));
      const out: { type: string; data: string }[] = [];
      for (const x of g.slice(0, max)) {
        try { const h = new URL(x.url); if (okImgHost(h.hostname)) out.push(await grab(h.href)); } catch (_e) { /* skip a picture that cannot be fetched */ }
      }
      return reply(200, { images: out });
    }
    return reply(422, { error: 'Only Hisense links are supported' });
  } catch (e) {
    return reply(502, { error: String((e as Error).message || e) });
  }
});
