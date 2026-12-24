// RepairAbility: Shopify-shop model reader (Igenix, Ewbank, Haden, Ciarra, Willow, Ferre) for the Update screen. POST { site, page } returns { totalPages, totalResults, rows } for up to 10 products. Uses each shop public product feed (products.json).
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const UA = 'Mozilla/5.0 (compatible; RepairAbility/1.0)';
const PAGE = 10;
async function get(url: string, tries = 3): Promise<Response> {
  let r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/json,application/xml,*/*' } });
  for (let i = 1; i < tries && (r.status === 429 || r.status === 503); i++) {
    const ra = Number(r.headers.get('retry-after'));
    await new Promise((ok) => setTimeout(ok, Math.min(ra > 0 ? ra * 1000 : 2000 * 2 ** i, 12000)));
    r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/json,application/xml,*/*' } });
  }
  return r;
}
const dec = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(+d))
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&#39;|&rsquo;/g, "'");
const txt = (s: string) => dec(String(s || '').replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const locs = (x: string) => [...x.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => dec(m[1]));
type Row = { modelId: string; ean: string; category: string; subcategory: string; description: string; notes: string; weight: string; height: string; width: string; depth: string; install: string; website: string; manual: string; pictures: string };
const ldNodes = (h: string) => {
  const out: Record<string, unknown>[] = [];
  for (const m of h.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const j = JSON.parse(m[1].trim()); const add = (n: unknown) => { if (Array.isArray(n)) n.forEach(add); else if (n && typeof n === 'object') { out.push(n as Record<string, unknown>); const g = (n as { '@graph'?: unknown })['@graph']; if (g) add(g); } }; add(j); } catch (_e) { /* skip bad block */ }
  }
  return out;
};
const mm = (v: string, unit: string) => { const n = parseFloat(String(v).replace(/,/g, '')); if (!(n > 0)) return ''; const u = (unit || '').toLowerCase(); return String(Math.round(/^c/.test(u) ? n * 10 : /^m(?!m)/.test(u) ? n * 1000 : n)); };
const cap = (s: string) => s.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
type Site = { list: () => Promise<string[]>; fn: (u: string) => Promise<Row[]> };
const CACHE: Record<string, { at: number; urls: string[] }> = {};
function serve(SITES: Record<string, Site>) {
  Deno.serve(async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return reply(405, { error: 'Use POST' });
    let b: { site?: string; page?: number };
    try { b = await req.json(); } catch { return reply(400, { error: 'The body must be JSON' }); }
    const key = String(b.site || '').toLowerCase().replace(/[^a-z]/g, ''); const S = SITES[key]; if (!S) return reply(400, { error: 'Unknown site' });
    const page = Math.max(0, Math.floor(Number(b.page) || 0));
    try {
      let hit = CACHE[key];
      if (!hit || Date.now() - hit.at > 15 * 60 * 1000) hit = CACHE[key] = { at: Date.now(), urls: await S.list() };
      const slice = hit.urls.slice(page * PAGE, page * PAGE + PAGE);
      const out: Row[][] = new Array(slice.length).fill([]); let next = 0;
      const worker = async () => { while (next < slice.length) { const i = next++; try { out[i] = await S.fn(slice[i]); } catch (_e) { /* skip a page that cannot be read */ } } };
      await Promise.all(Array.from({ length: 3 }, worker));
      return reply(200, { totalPages: Math.max(1, Math.ceil(hit.urls.length / PAGE)), totalResults: hit.urls.length, rows: out.flat().filter((x) => x && x.modelId) });
    } catch (e) { return reply(502, { error: String((e as Error).message || e) }); }
  });
}

const abs = (base: string, u: string) => { try { return new URL(dec(u), base).toString(); } catch { return ''; } };

type Prod = { handle: string; title: string; product_type?: string; tags?: string[] | string; body_html?: string; images?: { src: string }[]; variants?: { sku?: string; barcode?: string; title?: string }[] };
const HOSTS: Record<string, { host: string; brand: string; homeware?: boolean; titleRe?: RegExp; typeMap?: Record<string, [string, string]> }> = {
  igenix: { host: 'www.igenix.co.uk', brand: 'Igenix' },
  ewbank: { host: 'www.ewbank.co.uk', brand: 'Ewbank' },
  haden: { host: 'www.haden.com', brand: 'Haden', homeware: true },
  ciarra: { host: 'uk.ciarraappliances.com', brand: 'Ciarra' },
  willow: { host: 'willowappliances.com', brand: 'Willow' },
  ferre: { host: 'www.ferrecooker.co.uk', brand: 'Ferre', titleRe: /^ferre\b/i, typeMap: { 'Cooker Hoods': ['Cooking', 'Hoods'], 'Mini Oven': ['Cooking', 'Cooking appliances'], 'Built-in Oven': ['Cooking', 'Ovens'], 'Range Cooker': ['Cooking', 'Ovens'], 'Freestanding Cooker': ['Cooking', 'Ovens'], 'Built-in Gas Hob': ['Cooking', 'Hobs'], 'Built-in Ceramic Hob': ['Cooking', 'Hobs'] } }, // the shop also sells BlueFlame and Kitchenia products: only titles that start with Ferre are taken
};
const catOf = (key: string, p: Prod, low: string): [string, string] | null => { const m = HOSTS[key].typeMap; return m ? (m[String(p.product_type || '').trim()] || null) : classify(low); }; // a brand with a type map is read by the shop's own product types, so words like 'turbo fan' or 'cast iron' cannot mislead
const STORE: Record<string, { at: number; map: Map<string, Prod> }> = {};
const SKIP_TYPE = /parts|accessor|filter|\bbags?\b|batter|cleaning solution|sanitis|consumable|gift|bundle|dining|cookware|bakeware|cutlery|glass|mug|storage/i;
const classify = (low: string): [string, string] | null => {
  const t = (re: RegExp) => re.test(low);
  if (t(/heated (?:throw|blanket|underblanket|pad|mattress|poncho)|electric blanket|underblanket|\bthrows?\b|blanket|hot water bottle|\bpillow|\bmattress/)) return null;
  if (t(/cooker hood|\bhood\b|extractor/) && !t(/\bhob\b/)) return ['Cooking', 'Hoods'];
  if (t(/fridge[- ]?freezer/)) return ['Refrigeration', t(/american|side[- ]by[- ]side/) ? 'Large fridge freezers' : 'Fridge freezers'];
  if (t(/wine (?:cooler|cabinet)/)) return ['Refrigeration', 'Wine coolers'];
  if (t(/freezer/)) return ['Refrigeration', 'Freezers'];
  if (t(/fridge|refrigerator|cooler box|drinks cooler/)) return ['Refrigeration', 'Fridges'];
  if (t(/washer[- ]dryer/)) return ['Laundry', 'Washer dryers'];
  if (t(/washing machine/)) return ['Laundry', 'Washing machines'];
  if (t(/tumble ?dryer|condenser dryer|vented dryer/)) return ['Laundry', 'Tumble dryers'];
  if (t(/dishwasher/)) return ['Dishwashers', ''];
  if (t(/air condition|portable air con/)) return ['Air Conditioning', 'Air Conditioners'];
  if (t(/dehumidif/)) return ['Air Conditioning', 'Dehumidifiers'];
  if (t(/air purif/)) return ['Air Conditioning', 'Air purifiers'];
  if (t(/\bfans?\b|cooler|humidifier/)) return ['Air Conditioning', ''];
  if (t(/patio heater/)) return ['Heating', 'Patio heaters'];
  if (t(/radiator|oil[- ]filled|convector|panel heater/)) return ['Heating', 'Radiators'];
  if (t(/heater|heating|fire\b|halogen/)) return ['Heating', 'Heaters'];
  if (t(/steam generator|garment steamer|clothes steamer/)) return ['Ironing appliances', ''];
  if (t(/\biron\b|irons\b/)) return ['Ironing appliances', 'Irons'];
  if (t(/robot/)) return ['Vacuum cleaners', 'Robot'];
  if (t(/steam (?:cleaner|mop)|\bmop\b|floor clean|carpet clean/)) return ['Floorcare', 'Floor cleaners'];
  if (t(/handheld vac|hand[- ]held vac|handheld vacuum|car vac/)) return ['Vacuum cleaners', 'Handheld vacuum cleaners'];
  if (t(/cordless|stick vac|upright cordless/)) return ['Vacuum cleaners', 'Cordless vacuum cleaners'];
  if (t(/bagless|cylinder/)) return ['Vacuum cleaners', 'Bagless vacuum cleaners'];
  if (t(/bagged/)) return ['Vacuum cleaners', 'Bagged vacuum cleaners'];
  if (t(/vacuum|hoover|wet (?:&|and) dry/)) return ['Vacuum cleaners', 'Vacuum cleaners'];
  if (t(/air ?fryer|air fryer/)) return ['Small appliances', 'Airfryer'];
  if (t(/kettle|water boiler|\burn\b/)) return ['Small appliances', 'Kettles'];
  if (t(/toaster/) && !t(/sandwich/)) return ['Small appliances', 'Toasters'];
  if (t(/microwave/)) return ['Cooking', 'Microwaves'];
  if (t(/\bhob\b/)) return ['Cooking', 'Hobs'];
  if (t(/mini oven|\boven\b|\bcooker\b/)) return ['Cooking', t(/mini oven/) ? 'Cooking appliances' : 'Ovens'];
  if (t(/espresso|coffee|latte (?:machine|maker)|cappuccino|nespresso|pod machine/)) return ['Small appliances', 'Coffee machines'];
  if (t(/hand blender|stick blender/)) return ['Small appliances', 'Hand blenders'];
  if (t(/blender|smoothie/)) return ['Small appliances', 'Blenders'];
  if (t(/hand mixer/)) return ['Small appliances', 'Hand mixers'];
  if (t(/stand mixer|food mixer|kitchen machine/)) return ['Small appliances', 'Kitchen machines'];
  if (t(/food processor|chopper/)) return ['Small appliances', 'Food processors'];
  if (t(/soup maker/)) return ['Small appliances', 'Soup makers'];
  if (t(/dehydrator/)) return ['Small appliances', 'Dehydrators'];
  if (t(/vacuum seal/)) return ['Small appliances', 'Vacuum sealers'];
  if (t(/hair ?dryer/)) return ['Small appliances', 'Hair dryers'];
  if (t(/straightener/)) return ['Small appliances', 'Hair straighteners'];
  if (t(/slow cooker|rice cooker|pressure cooker|multi ?cooker|grill|sandwich|waffle|griddle|popcorn|fryer|steamer|egg |deep fat|bbq|barbecue|warming|plate warmer|ice cream|juicer|maker|machine/)) return ['Small appliances', 'Cooking appliances'];
  if (t(/blanket|throw|massager|scale|shaver|trimmer|lamp|clock|radio|speaker|torch/)) return ['Small appliances', ''];
  return null;
};
async function loadShop(key: string): Promise<Map<string, Prod>> {
  const hit = STORE[key]; if (hit && Date.now() - hit.at < 15 * 60 * 1000) return hit.map;
  const H = HOSTS[key]; const map = new Map<string, Prod>();
  for (let p = 1; p <= 12; p++) {
    const r = await get('https://' + H.host + '/products.json?limit=250&page=' + p);
    if (!r.ok) { if (p === 1) throw new Error('The ' + H.brand + ' shop did not return its product list (' + r.status + ')'); break; }
    const j = await r.json().catch(() => ({ products: [] })) as { products?: Prod[] };
    const list = j.products || []; if (!list.length) break;
    for (const x of list) map.set(x.handle, x);
    if (list.length < 250) break;
  }
  if (!map.size) throw new Error('The ' + H.brand + ' product list was empty');
  STORE[key] = { at: Date.now(), map }; return map;
}
const listShop = (key: string) => async () => {
  const map = await loadShop(key); const out: string[] = [];
  for (const [h, p] of map) {
    const type = String(p.product_type || '');
    if (SKIP_TYPE.test(type)) continue;
    if (HOSTS[key].titleRe && !HOSTS[key].titleRe!.test(p.title)) continue;
    const low = (p.title + ' ' + type).toLowerCase();
    if (!catOf(key, p, low)) continue;
    out.push(h);
  }
  return out;
};
const numU = (v: string, u: string) => mm(v, u);
const rowsShop = (key: string) => async (handle: string): Promise<Row[]> => {
  const H = HOSTS[key]; const map = await loadShop(key); const p = map.get(handle); if (!p) return [];
  const type = String(p.product_type || ''); const low = (p.title + ' ' + type).toLowerCase();
  const cat = catOf(key, p, low); if (!cat) return [];
  if (H.titleRe && !H.titleRe.test(p.title)) return [];
  const html = String(p.body_html || '');
  const body = txt(html.replace(/<\/(p|div|li|h\d|tr)>/gi, '$&. ').replace(/<br\s*\/?>/gi, '. '));
  const bullets = [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => txt(m[1])).filter((s) => s.length > 2 && s.length < 220).slice(0, 14);
  const url = 'https://' + H.host + '/products/' + p.handle;
  // the product page itself: spec table rows and linked documents
  let page = ''; try { const r = await get(url); if (r.ok) page = await r.text(); } catch (_e) { /* the shop feed is still enough */ }
  const spec: Record<string, string> = {}; const specLines: string[] = [];
  for (const m of page.matchAll(/<div class="feature-chart__heading[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<div class="feature-chart__value[^"]*"[^>]*>([\s\S]*?)<\/div>/gi)) {
    const k = txt(m[1]); const v = txt(m[2]); if (!k || !v || v.length > 300) continue; spec[k.toLowerCase()] = v; specLines.push(k + ': ' + v);
  }
  const dimsFrom = (s: string): [string, string, string] => {
    const seg = (s.match(/(?:dimensions?|size)(?:[^.]|\.(?=\d)){0,160}/i) || [s])[0];
    const unit = (seg.match(/\b(mm|cm)\b/i) || [])[1] || '';
    const g = (re: RegExp) => { const m = seg.match(re); return m ? parseFloat(m[1]) : 0; };
    const v = [g(/\b(?:height|h)(?![a-z])\W{0,3}(\d+(?:\.\d+)?)/i), g(/\b(?:width|w)(?![a-z])\W{0,3}(\d+(?:\.\d+)?)/i), g(/\b(?:depth|d)(?![a-z])\W{0,3}(\d+(?:\.\d+)?)/i)];
    if (!v.some((x) => x > 0)) return ['', '', ''];
    const u = unit || (Math.max(...v) >= 100 ? 'mm' : 'cm');
    return [v[0] > 0 ? mm(String(v[0]), u) : '', v[1] > 0 ? mm(String(v[1]), u) : '', v[2] > 0 ? mm(String(v[2]), u) : ''];
  };
  const dimSrc = spec['dimensions'] || spec['product dimensions'] || spec['product size'] || spec['size'] || (/dimension/i.test(body) ? body : '');
  const [hh, ww, dd] = dimSrc ? dimsFrom(dimSrc) : ['', '', ''];
  const wm = (spec['weight'] || spec['net weight'] || spec['product weight'] || '').match(/(\d+(?:\.\d+)?)\s*(kg|g)\b/i) || body.match(/\b(?:net |product )?weight\b[^0-9]{0,25}(\d+(?:\.\d+)?)\s*(kg|g)\b/i);
  const wt = wm ? String(/^g$/i.test(wm[2]) ? Math.round(parseFloat(wm[1])) / 1000 : parseFloat(wm[1])) : '';
  const eanSpec = Object.entries(spec).find(([k]) => /\b(ean|gtin|barcode)\b/.test(k));
  // linked documents on the description and on the page
  const docs: { name: string; url: string }[] = [];
  const addDoc = (u0: string, name: string) => {
    const u = abs(url, u0.startsWith('//') ? 'https:' + u0 : u0); if (!u) return;
    const key = u.split('?')[0]; if (docs.find((d) => d.url.split('?')[0] === key)) return;
    const fn = decodeURIComponent(key.split('/').pop() || '').replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ');
    docs.push({ name: (name && name.length < 80 ? name : fn) || 'Document', url: u });
  };
  for (const m of html.matchAll(/<a[^>]+href="([^"]+\.pdf[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) addDoc(m[1], txt(m[2]));
  for (const m of page.matchAll(/(?:https?:)?\/\/[^"'\s<>\\)]+\.pdf(?:\?[^"'\s<>\\)]*)?/gi)) if (/shopify|cdn|files|content/i.test(m[0])) addDoc(m[0], '');
  const man = (docs.find((d) => /manual|instruction|user guide|handbook/i.test(d.name + ' ' + d.url)) || docs[0] || { url: '' }).url;
  const imgs = (p.images || []).map((i) => abs(url, i.src)).filter(Boolean).slice(0, 20);
  const built = /built[- ]?in|integrated|under[- ]?counter/.test(low);
  const tags = (Array.isArray(p.tags) ? p.tags : String(p.tags || '').split(',')).map((t) => t.trim()).filter(Boolean);
  const intro = body.length > 700 ? body.slice(0, 700).replace(/\s+\S*$/, '') + '...' : body;
  const rows: Row[] = []; const seen = new Set<string>();
  const vs = (p.variants && p.variants.length ? p.variants : [{ sku: '', barcode: '' }]);
  for (const v of vs) {
    const sku = String(v.sku || '').trim().replace(key === 'ferre' ? /\s+/g : /^$/, ''); const model = sku || (vs.length === 1 ? p.handle.toUpperCase() : ''); if (!model || seen.has(model)) continue; seen.add(model);
    const vt = v.title && v.title !== 'Default Title' ? ' (' + v.title + ')' : '';
    const lines = ['* ' + p.title + vt, ...bullets.map((b) => '- ' + b)];
    for (const l of specLines.slice(0, 40)) lines.push('- ' + l);
    if (docs.length) lines.push('Documents: ' + docs.map((d) => d.name + ' ' + d.url).join('; '));
    if (tags.length) lines.push('Tags: ' + tags.slice(0, 8).join(', '));
    rows.push({ modelId: model, ean: (String(v.barcode || '').replace(/\D/g, '').length >= 8 ? String(v.barcode).replace(/\D/g, '') : ((eanSpec && (eanSpec[1].match(/\d{8,14}/) || [])[0]) || '')), category: cat[0], subcategory: cat[1], description: H.brand + ' ' + p.title + vt + (intro ? '. ' + intro : ''), notes: lines.join('\n'), weight: wt, height: hh, width: ww, depth: dd, install: built ? 'Integrated' : 'Freestanding', website: url, manual: man, pictures: imgs.join(' '), files: docs } as Row);
  }
  return rows;
};

serve({ igenix: { list: listShop('igenix'), fn: rowsShop('igenix') }, ewbank: { list: listShop('ewbank'), fn: rowsShop('ewbank') }, haden: { list: listShop('haden'), fn: rowsShop('haden') }, ciarra: { list: listShop('ciarra'), fn: rowsShop('ciarra') }, willow: { list: listShop('willow'), fn: rowsShop('willow') }, ferre: { list: listShop('ferre'), fn: rowsShop('ferre') } });
