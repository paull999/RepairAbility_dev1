// RepairAbility: read the Hisense UK product catalogue for the model Update screen.
// POST { page } returns { totalPages, totalResults, rows } for that page of up to 100 products.
// Each row holds the model fields (category, description, details, size, manual and product links) ready for the model import/export.
//   supabase functions deploy hisense-catalogue         (JWT check on: only signed-in users can call it)
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const UA = 'Mozilla/5.0 (compatible; RepairAbility/1.0)';
const API = 'https://uk.hisense.com/api/ggcommercewebservices/v2/hisense-uk';
const Q = 'lang=en_GB&curr=GBP';

// Hisense category (last part of the product address) -> category, subcategory used in RepairAbility
const CAT: Record<string, [string, string]> = {
  'portable-speakers': ['Audio', 'Portable speakers'], 'home-audio': ['Audio', 'Soundbars'],
  'cross-door-refrigerators': ['Fridge freezers', 'Cross door fridge freezers'], 'combi-refrigerators': ['Fridge freezers', 'Freestanding fridge freezers'],
  'french-door-refrigerators': ['Fridge freezers', 'French door fridge freezers'], 'american-side-by-side-refrigerators': ['Fridge freezers', 'American fridge freezers'],
  'built-in-combi-door-refrigerator': ['Fridge freezers', 'Integrated fridge freezers'],
  'washer-dryers': ['Washer dryers', 'Freestanding washer dryers'], 'intergrated-washer-dryer': ['Washer dryers', 'Integrated washer dryers'],
  'washing-machines': ['Washing machines', 'Freestanding washing machines'], 'intergrated-washing': ['Washing machines', 'Integrated washing machines'],
  'freestanding-dishwashers': ['Dishwashers', 'Freestanding dishwashers'], 'built-in-dishwashers': ['Dishwashers', 'Integrated dishwashers'],
  'tumble-dryers': ['Tumble dryers', 'Tumble dryers'], 'accessories': ['Laundry accessories', 'Laundry accessories'],
  'induction-hobs': ['Cooking', 'Induction hobs'], 'glass-ceramic-hobs': ['Cooking', 'Glass-ceramic hobs'], 'gas-hobs': ['Cooking', 'Gas hobs'],
  'venting-hobs': ['Cooking', 'Hobs with extractor'], 'hobs': ['Cooking', 'Glass-ceramic hobs'],
  'built-in-ovens': ['Cooking', 'Built-in ovens'], 'built-in-compact-ovens': ['Cooking', 'Built-in compact ovens'], 'built-in-double-ovens': ['Cooking', 'Built-in double ovens'],
  'microwave-ovens': ['Cooking', 'Microwave ovens'], 'cookers-with-double-ovens': ['Cooking', 'Cookers'], 'warming-drawers': ['Cooking', 'Warming drawers'],
  'wall-hoods': ['Cooking', 'Hoods'], 'hoods': ['Cooking', 'Hoods'],
  'chest-freezers': ['Freezers', 'Chest freezers'], 'upright-freezers': ['Freezers', 'Upright freezers'], 'undercounter-freezers': ['Freezers', 'Undercounter freezers'],
  'single-door-refrigerators': ['Fridges', 'Freestanding fridges'], 'built-in-single-door-refrigerators': ['Fridges', 'Integrated fridges'],
  'built-in-undercounter-refrigerators': ['Fridges', 'Undercounter fridges'],
  'wine-coolers': ['Wine coolers', 'Wine coolers'], 'monitors': ['Monitors', 'Monitors'], 'vacuum-cleaners': ['Floorcare', 'Vacuum cleaners'],
  'heat-pumps-for-ambient-heating': ['Heat pumps', 'Air-water heat pumps'],
  'laser-tv': ['Televisions', 'Laser TVs'], 'laser-projector': ['Televisions', 'Projectors'], 'laser-cinema': ['Televisions', 'Projectors'], 'laser-accessories': ['Televisions', 'Accessories'],
  'tv-accessories': ['Televisions', 'Accessories'], 'deco-tv': ['Televisions', 'Deco TVs'], 'fhd-hd-tv': ['Televisions', 'FHD and HD TVs'],
  'hi-qled-tv': ['Televisions', 'Hi-QLED TVs'], 'uhd-tv': ['Televisions', 'UHD TVs'], 'roamview-touchscreen': ['Televisions', 'RoamView touchscreens'],
  'canvas-tv': ['Televisions', 'Canvas TVs'], 'uled-miniled-tv': ['Televisions', 'ULED MiniLED TVs'], 'rgb-miniled-tv': ['Televisions', 'RGB MiniLED TVs'],
  'microled-tv': ['Televisions', 'MicroLED TVs'], 'oled-tv': ['Televisions', 'OLED TVs'],
};
const BUILT_IN = new Set(['induction-hobs', 'glass-ceramic-hobs', 'gas-hobs', 'venting-hobs', 'hobs', 'built-in-ovens', 'built-in-compact-ovens', 'built-in-double-ovens',
  'warming-drawers', 'built-in-dishwashers', 'intergrated-washer-dryer', 'intergrated-washing', 'built-in-combi-door-refrigerator', 'built-in-single-door-refrigerators',
  'built-in-undercounter-refrigerators', 'undercounter-freezers']);

type P = { code: string; ean?: string; modelMark?: string; name?: string; summary?: string; technicalDesc?: string; url?: string; categoryHierarchy?: { name: string }[] };

function dim(td: string, label: string) {
  const m = td.match(new RegExp(label + ' of the product: (\\d+(?:\\.\\d+)?) mm'));
  return m ? m[1] : '';
}
function rank(d: string) { return /^Instructions for use/i.test(d) ? 0 : /^Instructions for (connection and )?installation/i.test(d) ? 1 : 2; }

async function manual(code: string): Promise<string> {
  const n = code.replace(/^0+/, '');
  try {
    const r = await fetch(API + '/products/manuals/search?query=' + n + '&' + Q, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (!r.ok) return '';
    const j = await r.json() as { products?: { code: string; manuals?: { desc: string; url: string }[] }[] };
    const pr = (j.products || []).find((x) => x.code.endsWith(code));
    const man = ((pr && pr.manuals) || []).filter((x) => /instruction|manual|user/i.test(x.desc)).sort((a, b) => rank(a.desc) - rank(b.desc));
    if (!man.length) return '';
    const m = man[0].url.match(/^https:\/\/partners\.gorenje\.com\/fts\/GetDigitDoc\.aspx\?sifra=(\d+)&jezik=en&tipVsebine=(\d+)&docName=([^&]+)$/);
    if (!m || m[1] !== n) return '';
    return 'https://partners.gorenje.com/fts/GetDigitDoc.aspx?sifra=' + m[1] + '&jezik=en&tipVsebine=' + m[2] + '&docName=' + encodeURIComponent(decodeURIComponent(m[3].replace(/%(?![0-9A-Fa-f]{2})/g, '%25')));
  } catch (_e) { return ''; }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST' });
  let b: { page?: number };
  try { b = await req.json(); } catch { return reply(400, { error: 'The body must be JSON' }); }
  const page = Math.max(0, Math.floor(Number(b.page) || 0));
  try {
    const r = await fetch(API + '/products/search?fields=products(code,ean,modelMark,name,summary,technicalDesc,url,categoryHierarchy),pagination(totalPages,totalResults)&query=%3A%3AallCategories%3Ahisenseprod00&pageSize=100&currentPage=' + page + '&' + Q,
      { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (!r.ok) return reply(502, { error: 'The Hisense site did not return its product list (' + r.status + ')' });
    const j = await r.json() as { products?: P[]; pagination?: { totalPages?: number; totalResults?: number } };
    const ps = j.products || [];
    const man: string[] = new Array(ps.length).fill('');
    let next = 0;
    const worker = async () => { while (next < ps.length) { const i = next++; man[i] = await manual(ps[i].code); } };
    await Promise.all(Array.from({ length: 8 }, worker));
    const rows = ps.map((p, i) => {
      const td = p.technicalDesc || '';
      const segs = td ? td.split(', ') : [];
      const path = (p.url || '').replace(/\/[^\/]+\/p\/\d+$/, '');
      const leaf = path.split('/').filter(Boolean).pop() || '';
      const h = (p.categoryHierarchy || []).map((c) => c.name);
      const ct = [...(CAT[leaf] || [h[1] || '', h[h.length - 1] || h[1] || ''])];
      const model = p.modelMark || '';
      if (leaf === 'hobs') { const nm = (p.name || '') + ' ' + (p.summary || ''); if (/gas/i.test(nm)) ct[1] = 'Gas hobs'; else if (/induction/i.test(nm)) ct[1] = 'Induction hobs'; }
      const cons = (td.match(/Construction type: ([^,]+)/) || [])[1] || '';
      const integ = cons ? /built|integrated/i.test(cons) : (BUILT_IN.has(leaf) || /^(BIM|HB)\d/i.test(model));
      return {
        modelId: model, ean: p.ean || '', category: ct[0], subcategory: ct[1],
        description: (p.summary || p.name || '').replace(/(\d+) ''/g, '$1"').replace(/''/g, '"').replace(/\s+/g, ' ').trim(),
        notes: segs.map((s) => '* ' + (s.includes(': ') ? s.replace(': ', ' : ') : s)).join('\n'),
        weight: '', height: dim(td, 'Height'), width: dim(td, 'Width'), depth: dim(td, 'Depth'),
        install: integ ? 'Integrated' : 'Freestanding',
        website: 'https://uk.hisense.com/products/p/' + p.code, manual: man[i], pictures: 'https://uk.hisense.com/products/p/' + p.code,
      };
    }).filter((x) => x.modelId);
    return reply(200, { totalPages: j.pagination?.totalPages ?? 1, totalResults: j.pagination?.totalResults ?? rows.length, rows });
  } catch (e) {
    return reply(502, { error: String((e as Error).message || e) });
  }
});
