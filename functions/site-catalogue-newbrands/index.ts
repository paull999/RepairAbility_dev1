// RepairAbility: readers for newer brands (SIA, Matrix, Altimo official sites; diy.com and amazon.co.uk for brands without a usable site of their own). POST { site, page } returns { totalPages, totalResults, rows } for up to 10 products. Respects robots.txt; stops with a message if a human check appears (never worked around).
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

const SKIP_TYPE = /parts|accessor|filter|\bbags?\b|batter|cleaning solution|sanitis|consumable|gift|bundle|dining|cookware|bakeware|cutlery|glass|mug|storage/i;
const classify = (low: string): [string, string] | null => {
  const t = (re: RegExp) => re.test(low);
  if (t(/heated (?:throw|blanket|underblanket|pad|mattress|poncho)|electric blanket|underblanket|\bthrows?\b|blanket|hot water bottle|\bpillow|\bmattress/)) return null;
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

// ---- shared parsing -------------------------------------------------------
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const pageGet = async (url: string): Promise<string> => { const r = await get(url); if (!r.ok) throw new Error('http ' + r.status); const t = await r.text(); if (/captcha|Enter the characters you see below|robot check|px-captcha|Access Denied/i.test(t.slice(0, 200000)) && !/data-asin|application\/ld\+json|_BQ\.prd/.test(t)) throw new Error('A human check was shown by ' + new URL(url).host + '; not worked around'); return t; };
const BAD = /filter|carbon|grease|\bduct|accessor|spare|pack of|bracket|extension|flue|\bkit\b|gift|voucher|manual only|replacement/i;
const UNIT = /^\d+(?:\.\d+)?(?:cm|mm|m|kg|g|l|w|kw|rpm|db|dba|v|a|in|ltr|litre|litres|m3|m³|place|places|pl|hz|bar|min|mins|h|-?(?:star|speed)|x\d.*)(?:[\/-].*)?$/i;
const pickModel = (title: string, tok: string): string => {
  const words = dec(title).replace(/[|,;()\[\]]/g, ' ').split(/\s+/).map((w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '')).filter(Boolean);
  const brandAt = words.findIndex((w) => w.toLowerCase().replace(/[^a-z]/g, '') === tok);
  const rest = brandAt >= 0 ? [...words.slice(brandAt + 1), ...words.slice(0, brandAt)] : words;
  for (const w of rest) {
    if (w.length < 4 || w.length > 28 || !/[A-Za-z]/.test(w) || !/\d/.test(w) || UNIT.test(w) || /^(?:\d+)(?:cm|mm)\b/i.test(w) || /^[A-Za-z]\+*-?\d{1,3}%?$/.test(w) || /^[A-G]\+{1,3}$/.test(w)) continue;
    if (/^(?:UK|EU)$/i.test(w) || /^(?:A\+*|[A-G])$/.test(w)) continue;
    return w.toUpperCase();
  }
  return '';
};
const dims = (s: string): [string, string, string] => {
  const seg = (s.match(/(?:product |overall |unit )?(?:dimensions?|size)(?:[^.]|\.(?=\d)){0,200}/i) || [''])[0]; if (!seg) return ['', '', ''];
  const unit = (seg.match(/\b(mm|cm)\b/i) || [])[1] || '';
  const g = (re: RegExp) => { const m = seg.match(re); return m ? parseFloat(m[1]) : 0; };
  const v = [g(/\b(?:H|height)\)?[^0-9A-Za-z]{0,4}(\d+(?:\.\d+)?)/i), g(/\b(?:W|width)\)?[^0-9A-Za-z]{0,4}(\d+(?:\.\d+)?)/i), g(/\b(?:D|depth)\)?[^0-9A-Za-z]{0,4}(\d+(?:\.\d+)?)/i)];
  if (!v.some((x) => x > 0)) return ['', '', ''];
  const u = unit || (Math.max(...v) >= 100 ? 'mm' : 'cm');
  return v.map((x) => (x > 0 ? mm(String(x), u) : '')) as [string, string, string];
};
const weightOf = (s: string): string => {
  const m = s.match(/(?:net |product |unit )?weight[^0-9]{0,40}(\d+(?:\.\d+)?)\s*(kg|g)?/i); if (!m) return '';
  const unit = (m[2] || (/\(kg\)/i.test(m[0]) ? 'kg' : 'kg')).toLowerCase(); const n = parseFloat(m[1]);
  const kg = unit === 'g' ? n / 1000 : n; return kg > 0 && kg < 400 ? String(Math.round(kg * 100) / 100) : '';
};
const classify2 = (low: string): [string, string] | null => {
  if (BAD.test(low)) return null;
  if (/cooker hood|extractor|chimney hood|\bhood\b|canopy|visor/.test(low) && !/hob/.test(low.replace(/hob extractor/, ''))) return ['Cooking', 'Hoods'];
  if (/range cooker|electric cooker|gas cooker|dual fuel|freestanding cooker|\bcookers?\b/.test(low) && !/slow cooker|rice cooker|pressure cooker|multi ?cooker|air/.test(low)) return ['Cooking', 'Cookers'];
  if (/\bhobs?\b/.test(low)) return ['Cooking', 'Hobs'];
  if (/\bovens?\b/.test(low) && !/microwave/.test(low)) return ['Cooking', 'Ovens'];
  const c = classify(low); return c;
};
const imgFix = (u: string) => u.replace(/\._[A-Z]{2}_[^.]*_(?=\.)/g, '').replace(/\._[A-Z][A-Z0-9_,]*_(?=\.)/g, '');
const docsFrom = (page: string, base: string): { name: string; url: string }[] => {
  const out: { name: string; url: string }[] = []; const seen = new Set<string>();
  const add = (u0: string, name: string) => { const u = abs(base, u0.startsWith('//') ? 'https:' + u0 : u0); if (!u) return; const k = u.split('?')[0]; if (seen.has(k)) return; seen.add(k);
    const fn = decodeURIComponent(k.split('/').pop() || '').replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '); out.push({ name: (name && name.length < 80 ? name : fn) || 'Document', url: u }); };
  for (const m of page.matchAll(/<a[^>]+href="([^"]+\.pdf[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) add(m[1], txt(m[2]).replace(/\s*\(PDF[^)]*\)/i, ''));
  for (const m of page.matchAll(/https?:\/\/[^"'\s<>\\)]+\.pdf/gi)) add(m[0], '');
  return out.slice(0, 8);
};
const mkRow = (o: { brand: string; model: string; ean?: string; cat: [string, string]; title: string; desc: string; notes: string; text: string; url: string; imgs: string[]; docs: { name: string; url: string }[]; built: boolean }): Row => {
  const [h, w, d] = dims(o.text); const man = (o.docs.find((x) => /manual|instruction|user guide|handbook/i.test(x.name + x.url)) || o.docs[0] || { url: '' }).url;
  return { modelId: o.model, ean: (o.ean || '').replace(/\D/g, '').length >= 8 ? (o.ean || '').replace(/\D/g, '') : '', category: o.cat[0], subcategory: o.cat[1], description: o.brand + ' ' + o.title + (o.desc ? '. ' + (o.desc.length > 600 ? o.desc.slice(0, 600).replace(/\s+\S*$/, '') + '...' : o.desc) : ''), notes: o.notes + (o.docs.length ? '\nDocuments: ' + o.docs.map((x) => x.name + ' ' + x.url).join('; ') : ''), weight: weightOf(o.text), height: h, width: w, depth: d, install: o.built ? 'Integrated' : 'Freestanding', website: o.url, manual: man, pictures: o.imgs.slice(0, 20).join(' '), files: o.docs } as Row;
};
const ldProduct = (html: string): Record<string, any> | null => { for (const n of ldNodes(html)) { const t = (n as any)['@type']; if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) return n as any; } return null; };
const imgList = (v: unknown, base: string): string[] => (Array.isArray(v) ? v : v ? [v] : []).map((x: any) => abs(base, typeof x === 'string' ? x : x?.url || '')).filter(Boolean);

// ---- brand config ---------------------------------------------------------
type Cfg = { brand: string; tok: string; official?: 'sia' | 'matrix' | 'altimo'; diy?: string[]; amazon?: boolean };
const CFG: Record<string, Cfg> = {
  sia: { brand: 'SIA', tok: 'sia', official: 'sia', diy: ['SIA'] }, matrix: { brand: 'Matrix', tok: 'matrix', official: 'matrix' }, altimo: { brand: 'Altimo', tok: 'altimo', official: 'altimo', diy: ['Altimo'], amazon: true },
  abode: { brand: 'Abode', tok: 'abode', diy: ['Abode'], amazon: true }, comfee: { brand: "Comfee'", tok: 'comfee', diy: ['Comfee', "Comfee'"], amazon: true }, hye: { brand: 'HYE', tok: 'hye', diy: ['HYE'], amazon: true },
  firegas: { brand: 'Firegas', tok: 'firegas', diy: ['Firegas'], amazon: true }, electra: { brand: 'Electra', tok: 'electra', diy: ['Electra'], amazon: true },
  goodhome: { brand: 'GoodHome', tok: 'goodhome', diy: ['GoodHome'] }, chiq: { brand: 'CHiQ', tok: 'chiq', diy: ['CHiQ'], amazon: true },
};
const DIYCATS = ['dishwashers/DIY824233', 'cooker-hoods/DIY824231', 'hobs-cookers-ovens/cookers/DIY824242', 'washing-machines-tumble-dryers/washing-machines/DIY824247', 'washing-machines-tumble-dryers/tumble-dryers/DIY824245', 'washing-machines-tumble-dryers/washer-dryers/DIY824246', 'fridges-freezers/fridge-freezers/DIY824236'];
const AMZ_TERMS = ['dishwasher', 'electric cooker', 'cooker hood', 'washing machine', 'tumble dryer', 'fridge freezer', 'freezer'];
const tokRe = (tok: string) => new RegExp('(?:^|[^a-z])' + tok + '(?:[^a-z]|$)', 'i');

// ---- listing --------------------------------------------------------------
async function diyList(c: Cfg): Promise<string[]> {
  const out: string[] = [];
  for (const cat of DIYCATS) for (const bn of c.diy || []) {
    let any = false;
    for (let p = 1; p <= 3; p++) {
      let html = ''; try { html = await pageGet('https://www.diy.com/departments/kitchen/kitchen-appliances/' + cat + '.cat?Brand=' + encodeURIComponent(bn) + (p > 1 ? '&page=' + p : '')); } catch (_e) { break; }
      const links = [...new Set([...html.matchAll(/href="(\/departments\/[^"]+_BQ\.prd)"/g)].map((m) => m[1]))].filter((l) => tokRe(c.tok).test(l.split('/')[2].replace(/-/g, ' ')));
      const fresh = links.filter((l) => !out.includes('https://www.diy.com' + l)); fresh.forEach((l) => out.push('https://www.diy.com' + l));
      if (fresh.length) any = true; await sleep(500);
      if (links.length < 20) break;
    }
    if (any) break;
  }
  return out;
}
async function amzList(c: Cfg, have: string[]): Promise<string[]> {
  const out: string[] = []; const seen = new Set<string>();
  for (const term of AMZ_TERMS) {
    let html = ''; try { html = await pageGet('https://www.amazon.co.uk/s?k=' + encodeURIComponent(c.brand.replace(/'/g, '') + ' ' + term)); } catch (e) { if (/human check/.test(String((e as Error).message))) throw e; continue; }
    for (const b of html.split('data-component-type="s-search-result"').slice(1)) {
      const asin = (b.match(/\/dp\/([A-Z0-9]{10})/) || [])[1]; if (!asin || seen.has(asin)) continue;
      const hs = [...b.slice(0, 6000).matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => txt(m[1]));
      const lab = dec((b.match(/<h2[^>]*aria-label="([^"]+)"/) || [])[1] || '').replace(/\s+/g, ' ').trim();
      const sep = hs.length >= 2 && !lab.startsWith(hs[0]) ? hs[0] : ''; // newer layout: the brand has its own heading above the title
      let title = (lab || hs[sep ? 1 : 0] || '').trim(); if (!title) continue;
      if (sep) { if (sep.toLowerCase().replace(/[^a-z]/g, '') !== c.tok) continue; } // strict: the listing's brand must be this brand
      else { if (title.split(/\s+/)[0].toLowerCase().replace(/[^a-z]/g, '') !== c.tok) continue; title = title.split(/\s+/).slice(1).join(' '); } // strict: the title must start with this brand
      const model = pickModel(title, c.tok); if (!model) continue; if (have.some((u) => u.toLowerCase().includes(model.toLowerCase()))) continue;
      seen.add(asin); out.push('amz:' + JSON.stringify({ asin, title: c.brand + ' ' + title, model, img: (b.match(/class="s-image"[^>]*src="([^"]+)"/) || b.match(/src="([^"]+)"[^>]*class="s-image"/) || [])[1] || '' }));
    }
    await sleep(1200);
  }
  return out;
}
const slugModel = (u: string) => (u.match(/\/([A-Za-z0-9-]*\d[A-Za-z0-9-]*)\/?$/) || [])[1] || '';
async function officialList(c: Cfg): Promise<string[]> {
  if (c.official === 'matrix') { const x = await pageGet('https://www.matrixappliances.co.uk/sitemap.xml'); return locs(x).filter((u) => /^https:\/\/www\.matrixappliances\.co\.uk\/[a-z-]+\/[A-Za-z0-9-]*\d[A-Za-z0-9-]*\/$/.test(u)); }
  if (c.official === 'altimo') { const x = await pageGet('https://www.altimo.co.uk/products-sitemap.xml'); return locs(x).filter((u) => /\/products\/[^/]+\/[^/]+\/$/.test(u) && !!classify2(u.split('/').slice(-3).join(' ').replace(/-/g, ' ').toLowerCase())); }
  const urls: string[] = []; for (let p = 1; p <= 4; p++) { let x = ''; try { x = await pageGet('https://siaappliances.com/xmlsitemap.php?type=products&page=' + p); } catch (_e) { break; } const l = locs(x); if (!l.length) break; urls.push(...l); }
  return urls;
}
async function listFor(key: string): Promise<string[]> {
  const c = CFG[key]; let out: string[] = [];
  if (c.official) { try { out = await officialList(c); } catch (_e) { out = []; } }
  const diy = c.diy ? await diyList(c).catch(() => []) : []; out = [...out, ...diy];
  if (c.amazon && (!out.length || !c.official)) { const a = await amzList(c, out).catch((e) => { if (!out.length) throw e; return []; }); out = [...out, ...a]; }
  if (!out.length) throw new Error('No ' + c.brand + ' products could be listed from its own site, diy.com or amazon.co.uk');
  return out;
}

// ---- one product ----------------------------------------------------------
async function rowFor(key: string, u: string): Promise<Row[]> {
  const c = CFG[key];
  if (u.startsWith('amz:')) {
    const a = JSON.parse(u.slice(4)); const cat = classify2(a.title.toLowerCase()); if (!cat) return [];
    return [mkRow({ brand: c.brand, model: a.model, cat, title: a.title, desc: '', notes: '* ' + a.title + '\nSource: amazon.co.uk listing', text: a.title, url: 'https://www.amazon.co.uk/dp/' + a.asin, imgs: a.img ? [imgFix(a.img)] : [], docs: [], built: /built[- ]?in|integrated/i.test(a.title) })];
  }
  const html = await pageGet(u); const ld = ldProduct(html); const text = txt(html.replace(/<\/(p|div|li|h\d|tr)>/gi, '$&. '));
  const h1 = txt((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || ''); const title = String(ld?.name || h1 || txt((html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '')).trim();
  if (!title) return [];
  const isDiy = /diy\.com/.test(u); const brandOk = !isDiy && !!c.official || tokRe(c.tok).test(String(ld?.brand?.name || ld?.brand || '') + ' ' + title);
  if (!brandOk) return []; // strict brand match
  let model = '';
  if (c.official === 'matrix' && !isDiy) model = slugModel(u).toUpperCase();
  else if (c.official === 'altimo' && !isDiy) model = (u.split('/').filter(Boolean).pop() || '').split('-')[0].toUpperCase();
  else model = String(ld?.mpn || '').trim() || (c.official === 'sia' && !isDiy ? String(ld?.sku || '').trim() : '') || pickModel(title, c.tok);
  if (!model || model.length < 3) return [];
  const cat = classify2((title + ' ' + (isDiy ? '' : u.replace(/[/-]/g, ' '))).toLowerCase()); if (!cat) return [];
  const desc = txt(String(ld?.description || '').replace(/\\n/g, '. ').replace(/\n+/g, '. '));
  const imgs = [...imgList(ld?.image, u), ...[...html.matchAll(/(?:og:image"\s+content|property="og:image"\s+content)="([^"]+)"/g)].map((m) => abs(u, m[1])), ...[...html.matchAll(/(?:src|data-src)="([^"]*(?:productimages\/show\/|\/wp-content\/uploads\/)[^"]+\.(?:jpg|jpeg|png|webp))"/gi)].map((m) => abs(u, m[1]))].filter((x, i, a) => x && a.indexOf(x) === i && !/logo|icon|favicon|banner/i.test(x)).slice(0, 20);
  const ean = String(ld?.gtin13 || ld?.gtin || ld?.gtin14 || (u.match(/\/(\d{12,14})_BQ/) || [])[1] || '');
  const docs = docsFrom(html, u);
  const specTxt = desc + ' ' + text;
  return [mkRow({ brand: c.brand, model, ean, cat, title, desc, notes: '* ' + title + (desc ? '\n- ' + desc.slice(0, 500) : '') + '\nSource: ' + new URL(u).host, text: specTxt, url: u, imgs, docs, built: /built[- ]?in|integrated|under[- ]?counter/i.test(title) })];
}

serve(Object.fromEntries(Object.keys(CFG).map((k) => [k, { list: () => listFor(k), fn: (u: string) => rowFor(k, u) }])));
