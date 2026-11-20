import { supabase } from "./supabase";

// 신고 · 문의 읽음 표시 (서버 admin_reads — 운영자 모두 함께 씀, supabase/admin_inbox.sql)
export type InboxKind = "report" | "inquiry";

export async function loadReads(kind: InboxKind): Promise<Set<string>> {
  const { data, error } = await supabase.from("admin_reads").select("item_id").eq("kind", kind).limit(5000);
  if (error) return new Set();
  return new Set((data ?? []).map((r) => r.item_id as string));
}

export async function setRead(kind: InboxKind, ids: string[], read: boolean): Promise<string | null> {
  if (ids.length === 0) return null;
  const { error } = read
    ? await supabase.from("admin_reads").upsert(ids.map((item_id) => ({ kind, item_id })), { onConflict: "kind,item_id" })
    : await supabase.from("admin_reads").delete().eq("kind", kind).in("item_id", ids);
  if (!error) return null;
  return /admin_reads/.test(error.message)
    ? "읽음 표가 아직 없습니다. supabase/admin_inbox.sql 을 실행하십시오."
    : error.message;
}

// 위쪽 탭의 숫자: 신규(안 읽음 · 처리 대기) 신고 게시물 수 · 문의 수
export async function loadInboxCounts(): Promise<{ reports: number; inquiries: number }> {
  const [reads, rep, inq] = await Promise.all([
    supabase.from("admin_reads").select("kind,item_id").limit(10000),
    supabase.from("reports").select("id,spot_id,resolved_at,spot:spots(hidden_at)").is("resolved_at", null).limit(1000),
    supabase.from("inquiries").select("id").eq("status", "open").limit(1000),
  ]);
  const read = new Set((reads.data ?? []).map((r) => `${r.kind}:${r.item_id}`));
  const spots = new Set<string>();
  for (const r of (rep.data ?? []) as unknown as { id: string; spot_id: string; spot: { hidden_at: string | null } | null }[]) {
    if (r.spot && !r.spot.hidden_at && !read.has(`report:${r.id}`)) spots.add(r.spot_id);
  }
  const inquiries = (inq.data ?? []).filter((i) => !read.has(`inquiry:${i.id}`)).length;
  return { reports: spots.size, inquiries };
}
