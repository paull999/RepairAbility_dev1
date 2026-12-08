// RepairAbility: deletes stored photos/files from the "photos" bucket once nothing refers to them.
// The app calls this after a photo or file is removed from a job (or a job is deleted) with the ids of the
// stored files that record used to refer to. An id is only deleted when no record refers to it any more.
// The caller must be a signed-in, active person. Deploy with JWT verification ON:
//   supabase functions deploy purge-blobs
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST' });

  const caller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: active, error: e1 } = await caller.rpc('ra_is_active');
  if (e1 || active !== true) return reply(403, { error: 'You must be signed in as an active person' });

  let b: { ids?: unknown; sweep?: unknown };
  try { b = await req.json(); } catch { return reply(400, { error: 'The body must be valid JSON' }); }
  // Administrators can sweep the whole bucket: every stored file that no record refers to, and that was
  // added more than an hour ago (so a file that is still being attached to a job is never touched).
  if (b?.sweep === true) {
    const { data: isAdmin } = await caller.rpc('ra_is_admin');
    if (isAdmin !== true) return reply(403, { error: 'Only a system administrator can clean up storage' });
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const cutoff = Date.now() - 3600_000, names: string[] = [];
    for (let o = 0; ; o += 1000) {
      const { data, error } = await admin.storage.from('photos').list('', { limit: 1000, offset: o });
      if (error) return reply(502, { error: 'Could not list stored files: ' + error.message });
      for (const x of data || []) if (x.name && (!x.created_at || Date.parse(x.created_at) < cutoff)) names.push(x.name);
      if (!data || data.length < 1000) break;
    }
    const del: string[] = [];
    for (let i = 0; i < names.length; i += 200) {
      const { data, error } = await admin.rpc('ra_blob_unused', { ids: names.slice(i, i + 200) });
      if (error) return reply(500, { error: 'Could not check which files are still used' });
      del.push(...(data || []));
    }
    for (let i = 0; i < del.length; i += 100) {
      const { error } = await admin.storage.from('photos').remove(del.slice(i, i + 100));
      if (error) return reply(502, { error: 'The files could not be deleted from storage: ' + error.message });
    }
    return reply(200, { deleted: del, kept: names.length - del.length });
  }

  const ids = Array.isArray(b?.ids) ? [...new Set(b.ids.map(String))].filter((x) => /^[a-z0-9]{3,64}$/.test(x)) : [];
  if (!ids.length) return reply(200, { deleted: [], kept: 0 });
  if (ids.length > 200) return reply(400, { error: 'Too many files in one call' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: unused, error: e2 } = await admin.rpc('ra_blob_unused', { ids });
  if (e2) { console.error('ra_blob_unused', e2); return reply(500, { error: 'Could not check which files are still used' }); }
  const del: string[] = unused || [];
  if (del.length) {
    const { error: e3 } = await admin.storage.from('photos').remove(del);
    if (e3) { console.error('remove', e3); return reply(502, { error: 'The files could not be deleted from storage: ' + e3.message }); }
  }
  return reply(200, { deleted: del, kept: ids.length - del.length });
});
