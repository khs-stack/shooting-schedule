// 매뉴얼 편집 (관리자 전용). 관리자 화면에서 만든 입장권(admin_tickets, 12시간)으로만 동작.
// 파일은 서명된 업로드 주소로 브라우저가 storage 에 직접 올린다 (최대 50MB).
import { createClient } from "jsr:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const sb = createClient(SB_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const BUCKET = "manuals";
const PUB = `${SB_URL}/storage/v1/object/public/${BUCKET}/`;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, apikey, authorization", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const PARTS = ["공통", "시공", "촬영"];
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };
const ytId = (u: string) => (/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/.exec(u) || [])[1] || "";

async function ticketOk(t: string) {
  if (!/^[0-9a-f]{48}$/.test(t)) return false;
  const { data } = await sb.from("admin_tickets").select("expires_at").eq("token", t).maybeSingle();
  return !!data && new Date(data.expires_at) > new Date();
}
function cleanMedia(list: unknown) {
  if (!Array.isArray(list)) return [];
  const res: Record<string, string>[] = [];
  for (const x of list.slice(0, 40)) {
    const m = (x || {}) as Record<string, unknown>, cap = String(m.caption || "").slice(0, 300);
    if (m.type === "youtube") { const id = ytId(String(m.url || "")); if (id) res.push({ type: "youtube", url: `https://www.youtube.com/watch?v=${id}`, yt: id, caption: cap }); continue; }
    const path = String(m.path || "");
    if ((m.type === "image" || m.type === "video") && /^[0-9a-f-]{36}\/[0-9a-z]+\.[a-z0-9]+$/.test(path)) res.push({ type: String(m.type), path, url: PUB + path, name: String(m.name || "").slice(0, 120), caption: cap });
  }
  return res;
}
const pathsOf = (media: unknown) => (Array.isArray(media) ? media : []).map((m: Record<string, string>) => m && m.path).filter(Boolean) as string[];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return out({ ok: false, error: "method" }, 405);
  const p = await req.json().catch(() => ({}));
  if (!(await ticketOk(String(p.t || "")))) return out({ ok: false, error: "ticket" });

  if (p.action === "list") {
    const { data, error } = await sb.from("manuals").select("*").order("sort").order("created_at");
    return error ? out({ ok: false, error: "db" }) : out({ ok: true, items: data });
  }
  if (p.action === "save") {
    const m = p.m || {};
    const row = { part: PARTS.includes(m.part) ? m.part : "공통", title: String(m.title || "").trim().slice(0, 200), body: String(m.body || "").slice(0, 20000),
      media: cleanMedia(m.media), sort: Number.isFinite(+m.sort) ? Math.trunc(+m.sort) : 100, active: m.active !== false, updated_at: new Date().toISOString() };
    if (!row.title) return out({ ok: false, error: "title" });
    let before: string[] = [];
    if (m.id) { const { data } = await sb.from("manuals").select("media").eq("id", m.id).maybeSingle(); before = pathsOf(data && data.media); }
    const q = m.id ? sb.from("manuals").update(row).eq("id", m.id).select().single() : sb.from("manuals").insert(row).select().single();
    const { data, error } = await q;
    if (error) return out({ ok: false, error: "db" });
    const keep = new Set(pathsOf(row.media)), gone = before.filter((x) => !keep.has(x));
    if (gone.length) await sb.storage.from(BUCKET).remove(gone);
    return out({ ok: true, item: data });
  }
  if (p.action === "delete") {
    const { data } = await sb.from("manuals").select("media").eq("id", p.id).maybeSingle();
    if (!data) return out({ ok: false, error: "not_found" });
    const paths = pathsOf(data.media); if (paths.length) await sb.storage.from(BUCKET).remove(paths);
    await sb.from("manuals").delete().eq("id", p.id);
    return out({ ok: true });
  }
  if (p.action === "sign") {
    const ext = EXT[String(p.type || "")];
    if (!ext) return out({ ok: false, error: "type" });
    if (Number(p.size) > 50 * 1024 * 1024) return out({ ok: false, error: "too_big" });
    const path = `${crypto.randomUUID()}/${Date.now().toString(36)}.${ext}`;
    const { data, error } = await sb.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error || !data) return out({ ok: false, error: "sign" });
    return out({ ok: true, path, upload: data.signedUrl, url: PUB + path, kind: String(p.type).startsWith("video/") ? "video" : "image" });
  }
  if (p.action === "discard") {
    const path = String(p.path || "");
    if (/^[0-9a-f-]{36}\/[0-9a-z]+\.[a-z0-9]+$/.test(path)) {
      const { data } = await sb.from("manuals").select("id").contains("media", [{ path }]).limit(1);
      if (!data || !data.length) await sb.storage.from(BUCKET).remove([path]);
    }
    return out({ ok: true });
  }
  return out({ ok: false, error: "action" });
});
