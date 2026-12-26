// RepairAbility: "Check all imports" running silently on the server.
// POST {action:'start'|'status'|'stop'} with a signed-in user's JWT. The server then reads each manufacturer's importer one page at a time
// (each step schedules the next one itself), compares it with the models already in the system and emails a report to the user. Nothing is imported or changed, unless the person ticked the import option when starting it: then each page that is read is also imported through the import-models function.
import { createClient } from 'npm:@supabase/supabase-js@2';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const URL_ = Deno.env.get('SUPABASE_URL')!, SVC = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sb = createClient(URL_, SVC, { auth: { persistSession: false, autoRefreshToken: false } });
const MU_SITE: string[] = ['stoves','belling','baumatic','asko','breville','teknix','midea',"de'longhi",'karcher','polti','ninja','tower','bush','kenwood','miele','hotpoint','liebherr','smeg','indesit','candy','beko','montpellier','caple','cda','cata','elica','leisure','blomberg','grundig','flavel','whirlpool','teka','new world','newworld','electriq','fridgemaster','cookology','bosch','siemens','neff','gaggenau','electrolux','bertazzoni','cooke & lewis','lg','samsung','panasonic','haier','sharp','shark','rangemaster','falcon','falmec','la cornue','hoover','fisher & paykel','franke','faber','morphy richards','gtech','sebo','roborock','eufy','dreame','vax','switchbot','narwal','irobot','tapo','xiaomi','ikea','statesman','pifco','dualit','lakeland','yeedi','proscenic','lefant','kitchenaid','krups','igenix','ewbank','haden','beldray','sage','swan','tineco','dyson','philips','tefal','black+decker','braun','sub-zero','wolf','ecovacs','sia','matrix','altimo','abode',"comfee'",'hye','goodhome','chiq','ferre','ciarra','willow','denon','marantz','bowers & wilkins','bose','sonos','baridi','dellonda','subcold','dometic','waeco','thetford','costway','homcom','contender','coolmed','quest','komore','prodex','living and home','white knight','husky','marlborough','xample','sterling','klarstein','daewoo','geepas','hamilton beach','vonshef','vonhaus','ariete','duronic','emtronics','vytronix','rediffusion','keplin','kaiser','ignis','creda','wpro','loops','hoveni','london boutique','garvee','dmd collective','cello','toshiba','melitta','gaggia','jura','gastroback','solis','tristar','cooks professional','westinghouse','vibox','veltech','sylvox','polaroid','vestel','akai','bissell','cecotec','dirt devil','henry','kirby','lindhaus','nilfisk','numatic','rowenta','rug doctor','russell hobbs','vileda','vorwerk','benq','yamaha','hyundai','kodak','motorola','nokia','mitchell & brown','medion','hitachi','linsar','amazon','groov-e','telefunken'];
const MU_OK = ['hisense', 'aeg', 'aga', 'amica', ...MU_SITE];
const MU_CATF: Record<string, string> = {stoves:'site-catalogue-stoves',belling:'site-catalogue-belling',baumatic:'site-catalogue-baumatic',asko:'site-catalogue-x',breville:'site-catalogue-y',teknix:'site-catalogue-y',midea:'site-catalogue-z',"de'longhi":'site-catalogue-v',karcher:'site-catalogue-u',polti:'site-catalogue-w',ninja:'site-catalogue-s',tower:'site-catalogue-t',bush:'site-catalogue-bush',kenwood:'site-catalogue-kw',aga:'aga-catalogue',ikea:'site-catalogue-r',statesman:'site-catalogue-r',pifco:'site-catalogue-r',dualit:'site-catalogue-r',lakeland:'site-catalogue-r',yeedi:'site-catalogue-r',proscenic:'site-catalogue-r',lefant:'site-catalogue-r',kitchenaid:'site-catalogue-r',krups:'site-catalogue-r',igenix:'site-catalogue-shop',ewbank:'site-catalogue-shop',haden:'site-catalogue-shop',beldray:'site-catalogue-bel',switchbot:'site-catalogue-n',narwal:'site-catalogue-n',irobot:'site-catalogue-q',tapo:'site-catalogue-q',xiaomi:'site-catalogue-q',amica:'amica-catalogue',montpellier:'site-catalogue-b',caple:'site-catalogue-b',cda:'site-catalogue-b',cata:'site-catalogue-b',elica:'site-catalogue-o',leisure:'site-catalogue-c',blomberg:'site-catalogue-c',grundig:'site-catalogue-d',flavel:'site-catalogue-d',whirlpool:'site-catalogue-d',teka:'site-catalogue-e','new world':'site-catalogue-f',newworld:'site-catalogue-f',electriq:'site-catalogue-f',fridgemaster:'site-catalogue-f',cookology:'site-catalogue-i',samsung:'site-catalogue-i',panasonic:'site-catalogue-i',shark:'site-catalogue-j',rangemaster:'site-catalogue-j',falcon:'site-catalogue-j',falmec:'site-catalogue-j','la cornue':'site-catalogue-j',hoover:'site-catalogue-k','fisher & paykel':'site-catalogue-l',franke:'site-catalogue-l',faber:'site-catalogue-l','morphy richards':'site-catalogue-k',gtech:'site-catalogue-m',sebo:'site-catalogue-m',roborock:'site-catalogue-n',vax:'site-catalogue-p',eufy:'site-catalogue-n',dreame:'site-catalogue-n',haier:'site-catalogue-i',sharp:'site-catalogue-i',bosch:'site-catalogue-g',siemens:'site-catalogue-g',neff:'site-catalogue-g',gaggenau:'site-catalogue-g',electrolux:'site-catalogue-g',bertazzoni:'site-catalogue-g','cooke & lewis':'site-catalogue-h',lg:'site-catalogue-h',sage:'site-catalogue-sage',swan:'site-catalogue-swan','tineco':'site-catalogue-tineco','dyson':'site-catalogue-dyson','philips':'site-catalogue-philips','tefal':'site-catalogue-tefal','black+decker':'site-catalogue-blackdecker','braun':'site-catalogue-braun','sub-zero':'site-catalogue-subzero','wolf':'site-catalogue-subzero','ecovacs':'site-catalogue-ecovacs','sia':'site-catalogue-newbrands','matrix':'site-catalogue-newbrands','altimo':'site-catalogue-newbrands','abode':'site-catalogue-newbrands',"comfee'":'site-catalogue-newbrands','hye':'site-catalogue-newbrands','goodhome':'site-catalogue-newbrands','chiq':'site-catalogue-newbrands','ferre':'site-catalogue-shop','ciarra':'site-catalogue-shop','willow':'site-catalogue-shop','denon':'site-catalogue-audio','marantz':'site-catalogue-audio','bowers & wilkins':'site-catalogue-audio','bose':'site-catalogue-audio','sonos':'site-catalogue-audio','baridi':'site-catalogue-newbrands','dellonda':'site-catalogue-newbrands','subcold':'site-catalogue-newbrands','dometic':'site-catalogue-newbrands','waeco':'site-catalogue-newbrands','thetford':'site-catalogue-newbrands','costway':'site-catalogue-newbrands','homcom':'site-catalogue-newbrands','contender':'site-catalogue-newbrands','coolmed':'site-catalogue-newbrands','quest':'site-catalogue-newbrands','komore':'site-catalogue-newbrands','prodex':'site-catalogue-newbrands','living and home':'site-catalogue-newbrands','white knight':'site-catalogue-newbrands','husky':'site-catalogue-newbrands','marlborough':'site-catalogue-newbrands','xample':'site-catalogue-newbrands','sterling':'site-catalogue-newbrands','klarstein':'site-catalogue-newbrands','daewoo':'site-catalogue-newbrands','geepas':'site-catalogue-newbrands','hamilton beach':'site-catalogue-newbrands','vonshef':'site-catalogue-newbrands','vonhaus':'site-catalogue-newbrands','ariete':'site-catalogue-newbrands','duronic':'site-catalogue-newbrands','emtronics':'site-catalogue-newbrands','vytronix':'site-catalogue-newbrands','rediffusion':'site-catalogue-newbrands','keplin':'site-catalogue-newbrands','kaiser':'site-catalogue-newbrands','ignis':'site-catalogue-newbrands','creda':'site-catalogue-newbrands','wpro':'site-catalogue-newbrands','loops':'site-catalogue-newbrands','hoveni':'site-catalogue-newbrands','london boutique':'site-catalogue-newbrands','garvee':'site-catalogue-newbrands','dmd collective':'site-catalogue-newbrands',cello:'site-catalogue-tv',toshiba:'site-catalogue-tv','melitta':'site-catalogue-newbrands','gaggia':'site-catalogue-newbrands','jura':'site-catalogue-newbrands','gastroback':'site-catalogue-newbrands','solis':'site-catalogue-newbrands','tristar':'site-catalogue-newbrands','cooks professional':'site-catalogue-newbrands','westinghouse':'site-catalogue-newbrands','vibox':'site-catalogue-newbrands','veltech':'site-catalogue-newbrands','sylvox':'site-catalogue-newbrands','polaroid':'site-catalogue-newbrands','vestel':'site-catalogue-newbrands',akai:'site-catalogue-newbrands',benq:'site-catalogue-audio',"hyundai":'site-catalogue-newbrands',"kodak":'site-catalogue-newbrands',"motorola":'site-catalogue-newbrands',"nokia":'site-catalogue-newbrands',"mitchell & brown":'site-catalogue-newbrands',"medion":'site-catalogue-newbrands',"hitachi":'site-catalogue-newbrands',"linsar":'site-catalogue-newbrands',"amazon":'site-catalogue-newbrands',"groov-e":'site-catalogue-newbrands',"telefunken":'site-catalogue-newbrands',yamaha:'site-catalogue-audio','bissell':'site-catalogue-newbrands','cecotec':'site-catalogue-newbrands','dirt devil':'site-catalogue-newbrands','henry':'site-catalogue-newbrands','kirby':'site-catalogue-newbrands','lindhaus':'site-catalogue-newbrands','nilfisk':'site-catalogue-newbrands','numatic':'site-catalogue-newbrands','rowenta':'site-catalogue-newbrands','rug doctor':'site-catalogue-newbrands','russell hobbs':'site-catalogue-newbrands','vileda':'site-catalogue-newbrands','vorwerk':'site-catalogue-newbrands'};
const SLOW = ['vax', 'elica'];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isIron = (x: { category?: string; subcategory?: string; description?: string }) => { const c = String(x.category || ''), s = String(x.subcategory || ''), d = String(x.description || ''); return /^irons?$/i.test(s.trim()) || (/ironing/i.test(c) && /\birons?\b/i.test(d) && !/steam generator|garment steamer|clothes steamer|ironing board/i.test(d)); };
const key = (n: unknown) => String(n || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const fnOf = (k: string) => MU_CATF[k] || (MU_SITE.includes(k) ? 'site-catalogue' : 'hisense-catalogue');
// deno-lint-ignore no-explicit-any
const EdgeRuntime_: any = (globalThis as any).EdgeRuntime;
// The gateway has already verified the signature (verify_jwt); here we only check it is this project's public (anon) key, whichever form the platform currently hands the function.
const isAnonCall = (auth: string) => { try { const t = auth.replace(/^Bearer /, ''); if (t === Deno.env.get('SUPABASE_ANON_KEY')) return true; const p = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return p.role === 'anon' && p.ref === new URL(URL_).hostname.split('.')[0]; } catch { return false; } };
const kick = (id: string) => fetch(URL_ + '/functions/v1/import-check', { method: 'POST', headers: { Authorization: 'Bearer ' + SVC, 'Content-Type': 'application/json' }, body: JSON.stringify({ step: id }) }).then(async (r) => { await r.text(); return r.ok; }).catch(() => false);

async function systemIds(mid: string): Promise<string[]> {
  const out: string[] = [];
  for (let a = 0; ; a += 1000) {
    const { data, error } = await sb.from('docs').select('id,data').eq('coll', 'models').filter('data->>manufacturer', 'eq', mid).order('id').range(a, a + 999);
    if (error) throw new Error(error.message);
    for (const r of data || []) out.push(String((r.data as { modelId?: string }).modelId || ''));
    if (!data || data.length < 1000) break;
  }
  return out.filter(Boolean);
}
type Imp = { added: number; updated: number; unchanged: number; pics: number; files: number; missed: number; err?: string };
type Res = { name: string; sys: number; site: number; nw: { id: string; url: string }[]; gone: string[]; err?: string; src?: string; imp?: Imp };
function report(res: Res[], started: string) {
  const L: string[] = [], ok = res.filter((x) => !x.err), bad = res.filter((x) => x.err), dif = ok.filter((x) => x.nw.length || x.gone.length);
  L.push("Check of the manufacturer imports, started " + new Date(started).toUTCString() + ". " + (res.some((x) => x.imp) ? "The import option was on: new models were imported and gaps in existing models were filled (blank values, up to 20 photos on models with none, and linked documents). Nothing was overwritten." : "Nothing was imported or changed: this only compares each manufacturer's website with the models already in RepairAbility.") + "", '');
  L.push('Checked ' + res.length + ' manufacturers: ' + ok.length + ' read, ' + bad.length + ' could not be read, ' + dif.length + ' with differences.', '');
  L.push('SUMMARY (manufacturer: in system / on website / new on website / in system but not on website)');
  for (const x of res) L.push('- ' + x.name + ': ' + (x.err ? 'COULD NOT BE READ (' + x.err + '), ' + x.sys + ' in system' : x.sys + ' / ' + x.site + ' / ' + x.nw.length + ' new / ' + x.gone.length + ' not on website') + (x.imp ? '; imported ' + x.imp.added + ' new, filled gaps in ' + x.imp.updated + (x.imp.pics ? ', ' + x.imp.pics + ' photos' : '') + (x.imp.files ? ', ' + x.imp.files + ' documents' : '') + (x.imp.missed ? ', ' + x.imp.missed + ' not reached (run again to finish)' : '') + (x.imp.err ? ' (' + x.imp.err + ')' : '') : ''));
  L.push('');
  for (const x of dif.filter((y) => y.nw.length)) {
    L.push('NEW MODELS: ' + x.name + ' (' + x.nw.length + ' new)', 'Where to find them: the ' + x.name + ' website (each link is the model page' + (x.src ? ', on ' + x.src : '') + ').');
    for (const n of x.nw.slice(0, 40)) L.push('  ' + n.id + (n.url ? '  ' + n.url : ''));
    if (x.nw.length > 40) L.push('  ...and ' + (x.nw.length - 40) + ' more');
    L.push('');
  }
  for (const x of dif.filter((y) => y.gone.length)) {
    L.push('IN RepairAbility BUT NOT FOUND ON THE WEBSITE: ' + x.name + ' (' + x.gone.length + ')', '  ' + x.gone.slice(0, 40).join(', ') + (x.gone.length > 40 ? ' ...and ' + (x.gone.length - 40) + ' more' : ''), '  (They may have been withdrawn, renamed, or the website did not list them.)', '');
  }
  if (bad.length) { L.push('COULD NOT BE READ'); for (const x of bad) L.push('- ' + x.name + ': ' + x.err); L.push(''); }
  return L.join('\n').slice(0, 90000);
}
async function buildQueue() {
  const { data: ms, error } = await sb.from('docs').select('id,data').eq('coll', 'manufacturers'); if (error) throw new Error(error.message);
  return (ms || []).map((x) => ({ id: x.id as string, name: String((x.data as { name?: string }).name || '') })).filter((x) => MU_OK.includes(key(x.name)) && key(x.name) !== 'aeg')
    .sort((a, c) => (SLOW.includes(key(a.name)) ? 1 : 0) - (SLOW.includes(key(c.name)) ? 1 : 0) || a.name.localeCompare(c.name, undefined, { sensitivity: 'base' }));
}
async function mail(to: string, subject: string, text: string) {
  const k = Deno.env.get('RESEND_API_KEY'); if (!k) return false;
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: 'RepairAbility <noreply@repairability.co.uk>', to: [to], subject, text }) });
  if (!r.ok) console.error('resend', r.status, await r.text());
  return r.ok;
}
// deno-lint-ignore no-explicit-any
async function save(id: string, patch: Record<string, any>) { await sb.from('import_checks').update({ ...patch, last_step_at: new Date().toISOString() }).eq('id', id); }

async function step(id: string): Promise<'more' | 'stop' | 'pause'> {
  const { data: j } = await sb.from('import_checks').select('*').eq('id', id).maybeSingle();
  if (!j || j.status !== 'running') return 'stop';
  const queue = j.queue as { id: string; name: string }[];
  if (j.idx >= queue.length) {
    const res = j.results as Res[];
    const ok = await mail(j.email, 'RepairAbility import check: ' + res.filter((x) => x.nw.length).length + ' manufacturers with new models (' + new Date(j.started_at).toISOString().slice(0, 10) + ')', report(res, j.started_at));
    await save(id, { status: ok ? 'done' : 'done-email-failed' });
    return 'stop';
  }
  const m = queue[j.idx], k = key(m.name);
  // deno-lint-ignore no-explicit-any
  let page = j.page, tries = j.tries, cur: any[] = j.cur, finished = false, err = '', totalPages = 1;
  try {
    const r = await fetch(URL_ + '/functions/v1/' + fnOf(k), { method: 'POST', headers: { Authorization: 'Bearer ' + SVC, 'Content-Type': 'application/json' }, body: JSON.stringify(MU_SITE.includes(k) ? { site: k, page } : { page }), signal: AbortSignal.timeout(60000) });
    const t = await r.text(); let d: { error?: string; totalPages?: number; rows?: { modelId: string; website?: string; category?: string; subcategory?: string; description?: string }[] } = {};
    try { d = JSON.parse(t); } catch { /* not JSON */ }
    if (!r.ok) {
      const rl = /Retry after (\d+)\s*ms/i.exec(d.error || t);
      if (r.status === 429 || /\(429\)/.test(d.error || t) || rl) {
        /* a per-trace rate limit: wait it out twice, then end this chain without failing the brand; the 5-minute timer restarts the job on a fresh trace */
        if (tries < 2) { tries++; await save(id, { tries }); await sleep(rl ? Math.min(+rl[1] + 1000, 45000) : 45000); } else { await save(id, { tries: 0 }); return 'pause'; }
      }
      else if (tries < 2) { tries++; await save(id, { tries }); await sleep(6000); }
      else { err = (d.error || t || 'status ' + r.status).slice(0, 160); finished = true; }
    } else {
      tries = 0; totalPages = Math.max(1, d.totalPages || 1);
      const seen = new Set(cur.map((x) => x.i));
      for (const x of d.rows || []) { const i = String(x.modelId).trim().toLowerCase(); if (i && !seen.has(i) && !isIron(x)) { seen.add(i); cur.push({ i, m: x.modelId, u: x.website || '' }); } }
      if (j.import_new && (d.rows || []).length) {
        const im = { ...((j.imp as Imp) || {}) } as Imp; im.added ||= 0; im.updated ||= 0; im.unchanged ||= 0; im.pics ||= 0; im.files ||= 0; im.missed ||= 0;
        // Rows go to import-models in small chunks (it holds pictures in memory, so a big batch can run the worker out of resources).
        // A chunk that fails is retried once after a pause (and a "retry after" rate-limit answer is waited out); the work is safe to repeat
        // because rows already imported are only gap-filled. Rows that still fail are counted as missed and the error is kept.
        const rowsAll = (d.rows || []).filter((x) => !isIron(x)); let lastErr = ''; const tp0 = Date.now();
        for (let ci = 0; ci < rowsAll.length; ci += 10) {
          const chunk = rowsAll.slice(ci, ci + 10); let okc = false;
          if (Date.now() - tp0 > 100000) { im.missed += chunk.length; im.err = 'out of time, run again'; continue; }
          for (let at = 0; at < 3 && !okc; at++) {
            try {
              if (at > 0 && chunk.length > 1) { /* retry the rows one at a time so one heavy row cannot sink the others */
                let allok = true; for (const one1 of chunk) { let ok1 = false; for (let a1 = 0; a1 < 2 && !ok1; a1++) { try { const r1 = await fetch(URL_ + '/functions/v1/import-models', { method: 'POST', headers: { Authorization: 'Bearer ' + SVC, 'Content-Type': 'application/json' }, body: JSON.stringify({ mid: m.id, rows: [one1] }), signal: AbortSignal.timeout(100000) }); const t1 = await r1.text(); let d1: Partial<Imp> & { error?: string } = {}; try { d1 = JSON.parse(t1); } catch { /* not JSON */ } if (r1.ok) { im.added += d1.added || 0; im.updated += d1.updated || 0; im.unchanged += d1.unchanged || 0; im.pics += d1.pics || 0; im.files += d1.files || 0; im.missed += d1.missed || 0; ok1 = true; } else { lastErr = (d1.error || t1 || 'status ' + r1.status).slice(0, 80); await sleep(3000); } } catch (e1) { lastErr = String((e1 as Error).message || e1).slice(0, 80); await sleep(3000); } } if (!ok1) { allok = false; im.missed++; } }
                okc = true; if (!allok) im.err = lastErr; continue;
              }
              const ri = await fetch(URL_ + '/functions/v1/import-models', { method: 'POST', headers: { Authorization: 'Bearer ' + SVC, 'Content-Type': 'application/json' }, body: JSON.stringify({ mid: m.id, rows: chunk }), signal: AbortSignal.timeout(100000) });
              const ti = await ri.text(); let di: Partial<Imp> & { error?: string } = {}; try { di = JSON.parse(ti); } catch { /* not JSON */ }
              if (!ri.ok) { lastErr = (di.error || ti || 'status ' + ri.status).slice(0, 80); const rl2 = /Retry after (\d+)\s*m?s/i.exec(di.error || ti); await sleep(rl2 ? Math.min(+rl2[1] + 1000, 20000) : 4000); continue; }
              im.added += di.added || 0; im.updated += di.updated || 0; im.unchanged += di.unchanged || 0; im.pics += di.pics || 0; im.files += di.files || 0; im.missed += di.missed || 0; okc = true;
            } catch (e) { lastErr = String((e as Error).message || e).slice(0, 80); await sleep(4000); }
          }
          if (!okc) { im.missed += chunk.length; im.err = lastErr; }
        }
        await save(id, { imp: im }); j.imp = im;
      }
      page++; if (page >= totalPages) finished = true;
    }
  } catch (e) { if (tries < 2) { tries++; await save(id, { tries }); await sleep(6000); } else { err = String((e as Error).message || e).slice(0, 160); finished = true; } }
  if (!finished) { await save(id, { page, tries, cur }); return 'more'; }
  const results = j.results as Res[];
  let sys: string[] = []; try { sys = await systemIds(m.id); } catch (_e) { /* leave empty */ }
  const impDone = j.import_new ? (j.imp as Imp) : undefined;
  if (err) results.push({ name: m.name, sys: sys.length, site: 0, nw: [], gone: [], err, imp: impDone });
  else {
    const have = new Set(sys.map((x) => x.trim().toLowerCase())), on = new Set(cur.map((x) => x.i));
    const u = (cur.find((x) => x.u) || {}).u || '';
    results.push({ name: m.name, sys: sys.length, site: cur.length, nw: cur.filter((x) => !have.has(x.i)).map((x) => ({ id: x.m, url: x.u })), gone: sys.filter((x) => !on.has(x.trim().toLowerCase())), src: (u.match(/^https?:\/\/[^/]+/) || [''])[0], imp: impDone });
  }
  await save(id, { idx: j.idx + 1, page: 0, tries: 0, cur: [], results, imp: {} });
  return 'more';
}
// One invocation does as many pages as fit in about 70 seconds (pausing between reads and honouring 'retry after'), then starts the next invocation.
// Fewer, longer links keep the chain under the platform's per-trace call limit, and a failed hand-over is retried.
async function work(id: string) {
  const t0 = Date.now();
  try { while (Date.now() - t0 < 70000) { const s = await step(id); if (s === 'stop' || s === 'pause') return; await sleep(1500); } } catch (e) { console.error('step', e); }
  const { data: n } = await sb.from('import_checks').select('status').eq('id', id).maybeSingle();
  if (n && n.status === 'running') { for (let a = 0; a < 5; a++) { if (await kick(id)) break; await sleep(8000 * (a + 1)); } }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST' });
  // deno-lint-ignore no-explicit-any
  let b: any; try { b = await req.json(); } catch { return reply(400, { error: 'The body must be JSON' }); }
  const auth = req.headers.get('Authorization') || '';
  if (b.step && auth === 'Bearer ' + SVC) {
    const id = String(b.step);
    const { data: j } = await sb.from('import_checks').select('status,idx,queue').eq('id', id).maybeSingle();
    if (!j || j.status !== 'running') return reply(200, { ok: 'not running' });
    const p = work(id);
    if (EdgeRuntime_ && EdgeRuntime_.waitUntil) EdgeRuntime_.waitUntil(p); else await p;
    return reply(202, { ok: 'step started' });
  }
  // Scheduled calls (from the database's own timer, using the public key): 'tick' restarts any check that has stalled, 'nightly' starts a fresh one for the last person who ran it.
  if ((b.cron === 'tick' || b.cron === 'nightly') && isAnonCall(auth)) {
    const now = Date.now(); let kicked = 0, started = false;
    const { data: run } = await sb.from('import_checks').select('id,last_step_at,started_at').eq('status', 'running');
    for (const j of run || []) {
      if (now - new Date(j.started_at).getTime() > 30 * 3600 * 1000) { await sb.from('import_checks').update({ status: 'stopped' }).eq('id', j.id); continue; }
      if (now - new Date(j.last_step_at).getTime() > 4 * 60 * 1000) { await save(j.id, {}); const p = kick(j.id); if (EdgeRuntime_ && EdgeRuntime_.waitUntil) EdgeRuntime_.waitUntil(p); kicked++; }
    }
    if (b.cron === 'nightly') {
      const { data: last } = await sb.from('import_checks').select('email,started_at,status').order('started_at', { ascending: false }).limit(1);
      const l = last && last[0];
      if (l && l.email && l.status !== 'running' && now - new Date(l.started_at).getTime() > 20 * 3600 * 1000) {
        const queue = await buildQueue();
        const { data: ins } = await sb.from('import_checks').insert({ email: l.email, queue }).select('id').single();
        if (ins) { const p = kick(ins.id); if (EdgeRuntime_ && EdgeRuntime_.waitUntil) EdgeRuntime_.waitUntil(p); started = true; }
      }
    }
    return reply(200, { kicked, started });
  }
  const caller = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: active } = await caller.rpc('ra_is_active'); if (active !== true) return reply(403, { error: 'You must be signed in as an active person' });
  const { data: u } = await caller.auth.getUser(); const email = String(u?.user?.email || '').trim(); if (!email) return reply(422, { error: 'Your sign-in has no email address, so the report cannot be sent' });
  const { data: mine } = await sb.from('import_checks').select('*').eq('email', email).eq('status', 'running').order('started_at', { ascending: false }).limit(1);
  const job = mine && mine[0];
  const prog = (j: { queue: { name: string }[]; idx: number; results: unknown[] }) => ({ done: j.idx, total: j.queue.length, current: (j.queue[j.idx] || { name: '' }).name });
  if (b.action === 'stop') {
    if (!job) return reply(200, { stopped: false, message: 'No check is running.' });
    await sb.from('import_checks').update({ status: 'stopped' }).eq('id', job.id);
    return reply(200, { stopped: true, ...prog(job) });
  }
  if (job) {
    const stalled = Date.now() - new Date(job.last_step_at).getTime() > 6 * 60 * 1000;
    if (stalled) { await save(job.id, {}); const p = kick(job.id); if (EdgeRuntime_ && EdgeRuntime_.waitUntil) EdgeRuntime_.waitUntil(p); }
    return reply(200, { already: true, resumed: stalled, email, importNew: job.import_new === true, ...prog(job) });
  }
  if (b.action === 'status') return reply(200, { running: false });
  const { data: ms, error } = await sb.from('docs').select('id,data').eq('coll', 'manufacturers'); if (error) return reply(500, { error: error.message });
  const queue = (ms || []).map((x) => ({ id: x.id as string, name: String((x.data as { name?: string }).name || '') })).filter((x) => MU_OK.includes(key(x.name)) && key(x.name) !== 'aeg')
    .sort((a, c) => (SLOW.includes(key(a.name)) ? 1 : 0) - (SLOW.includes(key(c.name)) ? 1 : 0) || a.name.localeCompare(c.name, undefined, { sensitivity: 'base' }));
  if (!queue.length) return reply(200, { error: 'There are no importers to check.' });
  const { data: ins, error: e2 } = await sb.from('import_checks').insert({ email, queue, import_new: b.importNew === true }).select('id').single(); if (e2 || !ins) return reply(500, { error: e2?.message || 'Could not start' });
  const p = kick(ins.id); if (EdgeRuntime_ && EdgeRuntime_.waitUntil) EdgeRuntime_.waitUntil(p);
  return reply(200, { started: true, email, total: queue.length, importNew: b.importNew === true });
});
