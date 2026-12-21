import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import { loadNames, when } from "../spots";
import { loadReads, setRead } from "../inbox";

type Inquiry = {
  id: string; user_id: string; reply_email: string; body: string; app_version: string;
  status: "open" | "done"; created_at: string; handled_at: string | null;
  reply?: string; replied_at?: string | null;
  ack?: string; acked_at?: string | null;
  photos?: string[]; // 첨부 사진 경로 (비공개 버킷 inquiry-files)
};
const REPLY_MAX = 2000;

type Filter = "todo" | "new" | "done" | "all";

export default function InquiriesPage({ notify, onInbox }: { notify: (m: string) => void; onInbox?: () => void }) {
  const [items, setItems] = useState<Inquiry[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("todo");
  const [reads, setReads] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({}); // 경로 → 1시간짜리 서명 주소

  // 답변 보내기 → 문의한 사람에게 푸시 · 앱 알림(서버 트리거)
  //  확인 답변(ack): 처리 대기 그대로 / 처리 완료 답변(reply): 처리 완료로
  const sendReply = async (i: Inquiry, final: boolean) => {
    const text = (drafts[i.id] ?? "").trim();
    if (!text) return;
    setBusy(i.id);
    const now = new Date().toISOString();
    const { error } = await supabase
      .from("inquiries")
      .update(final ? { reply: text, replied_at: now, status: "done", handled_at: now } : { ack: text, acked_at: now })
      .eq("id", i.id);
    setBusy("");
    if (error) {
      return notify(/reply|ack/.test(error.message)
        ? "답변 칸이 아직 없습니다. supabase/admin_more.sql 을 SQL Editor 에서 실행하십시오."
        : `보내지 못했습니다: ${error.message}`);
    }
    setDrafts((d) => ({ ...d, [i.id]: "" }));
    await mark(i, true);
    notify(final ? "처리 완료 답변을 보냈습니다. 문의한 사람에게 푸시와 앱 알림이 갑니다."
      : "확인 답변을 보냈습니다. 문의는 처리 대기로 남습니다.");
    await load();
    onInbox?.();
  };

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("inquiries")
      .select("id,user_id,reply_email,body,app_version,status,created_at,handled_at,reply,replied_at,ack,acked_at,photos")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) {
      setError(/inquiries/.test(error.message)
        ? "문의 표가 아직 없습니다. supabase/inquiry.sql 을 SQL Editor 에서 실행하십시오."
        : `불러오지 못했습니다: ${error.message}`);
      setLoading(false);
      return;
    }
    const list = (data ?? []) as Inquiry[];
    const paths = list.flatMap((i) => i.photos ?? []);
    const [n, rd, signed] = await Promise.all([
      loadNames(list.map((i) => i.user_id)),
      loadReads("inquiry"),
      paths.length ? supabase.storage.from("inquiry-files").createSignedUrls(paths, 3600) : Promise.resolve({ data: [] }),
    ]);
    setNames(n);
    setReads(rd);
    setPhotoUrls(Object.fromEntries((signed.data ?? []).filter((x) => x.signedUrl && x.path).map((x) => [x.path!, x.signedUrl as string])));
    setItems(list);
    setError("");
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const open = useMemo(() => items.filter((i) => i.status === "open"), [items]);
  const fresh = useMemo(() => open.filter((i) => !reads.has(i.id)), [open, reads]);
  const done = useMemo(() => items.filter((i) => i.status === "done"), [items]);
  const list = filter === "todo" ? open : filter === "new" ? fresh : filter === "done" ? done : items;

  const mark = async (i: Inquiry, read: boolean) => {
    if (reads.has(i.id) === read) return;
    const err = await setRead("inquiry", [i.id], read);
    if (err) return notify(`읽음 표시를 저장하지 못했습니다: ${err}`);
    setReads((prev) => {
      const next = new Set(prev);
      if (read) next.add(i.id); else next.delete(i.id);
      return next;
    });
    onInbox?.();
  };

  // 처리 완료한 문의 삭제 (서버 RLS 도 처리 완료만 허용). 문의한 사람 앱의 '문의 답변' 알림도 사라짐
  const remove = async (targets: Inquiry[]) => {
    if (targets.length === 0) return;
    const msg = targets.length === 1
      ? "이 문의를 삭제할까요? 첨부 사진과 문의한 사람 앱의 답변 알림도 사라집니다."
      : `처리 완료된 문의 ${targets.length}건을 모두 삭제할까요? 첨부 사진과 문의한 사람 앱의 답변 알림도 사라집니다.`;
    if (!window.confirm(msg)) return;
    const ids = targets.map((i) => i.id);
    const { data, error } = await supabase.from("inquiries").delete().in("id", ids).eq("status", "done").select("id");
    if (error) return notify(`삭제하지 못했습니다: ${error.message}`);
    if (!data?.length) return notify("삭제하지 못했습니다. supabase/admin_inbox.sql 을 실행했는지 확인하십시오.");
    await setRead("inquiry", ids, false);
    notify(`문의 ${data.length}건을 삭제했습니다.`);
    await load();
  };

  const setStatus = async (i: Inquiry, status: "open" | "done") => {
    setBusy(i.id);
    const { error } = await supabase
      .from("inquiries")
      .update({ status, handled_at: status === "done" ? new Date().toISOString() : null })
      .eq("id", i.id);
    setBusy("");
    if (error) return notify(`바꾸지 못했습니다: ${error.message}`);
    if (status === "done") await mark(i, true);
    notify(status === "done" ? "처리 완료로 바꿨습니다." : "처리 대기로 되돌렸습니다.");
    await load();
    onInbox?.();
  };

  const mailto = (i: Inquiry) =>
    `mailto:${encodeURIComponent(i.reply_email)}?subject=${encodeURIComponent("[ViewPin] 문의 답변")}` +
    `&body=${encodeURIComponent(`\n\n---\n보내신 문의 (${when(i.created_at)}):\n${i.body}`)}`;

  return (
    <section>
      <div className="section-head">
        <h1>문의</h1>
        <div className="actions">
          <div className="chips">
            {([["todo", `확인 필요 ${open.length}`], ["new", `신규 ${fresh.length}`], ["done", `처리 완료 ${done.length}`], ["all", `전체 ${items.length}`]] as [Filter, string][]).map(([k, l]) => (
              <button key={k} className={filter === k ? "chip on" : "chip"} onClick={() => setFilter(k)}>{l}</button>
            ))}
          </div>
          {filter === "done" && done.length > 0 && (
            <button className="danger-ghost" onClick={() => remove(done)}>처리 완료 모두 삭제</button>
          )}
          <button className="ghost" onClick={load} disabled={loading}>{loading ? "불러오는 중…" : "새로고침"}</button>
        </div>
      </div>
      {error && <p className="error card">{error}</p>}
      {!loading && !error && list.length === 0 && (
        <p className="card muted empty">{filter === "done" ? "처리한 문의가 없습니다." : filter === "all" ? "문의가 없습니다." : "처리할 문의가 없습니다."}</p>
      )}

      <div className="reports">
        {list.map((i) => {
          const unread = i.status === "open" && !reads.has(i.id);
          return (
          <article key={i.id} className={`card inquiry${i.status === "done" ? " is-done" : ""}${unread ? " is-unread" : ""}`}>
            <div className="report-head">
              <strong>{names[i.user_id] || "포토그래퍼"}</strong>
              <span className={i.status === "done" ? "badge good-badge" : unread ? "badge critical" : "badge warning"}>
                {i.status === "done" ? "처리 완료" : unread ? "신규" : "확인함 · 처리 중"}
              </span>
            </div>
            <div className="muted small">
              {when(i.created_at)} · {i.app_version || "버전 정보 없음"}
              {i.handled_at && ` · 처리 ${when(i.handled_at)}`}
            </div>
            <p className="inquiry-body">{i.body}</p>
            {!!i.photos?.length && (
              <div className="inquiry-photos">
                {i.photos.map((path) => photoUrls[path]
                  ? <a key={path} href={photoUrls[path]} target="_blank" rel="noreferrer"><img src={photoUrls[path]} alt="첨부 사진" loading="lazy" /></a>
                  : <span key={path} className="muted small">사진을 불러오지 못했습니다</span>)}
              </div>
            )}
            {i.ack && (
              <div className="reply-box">
                <div className="small muted">보낸 확인 답변 · {i.acked_at ? when(i.acked_at) : ""}</div>
                <p className="inquiry-body">{i.ack}</p>
              </div>
            )}
            {i.reply ? (
              <div className="reply-box">
                <div className="small muted">보낸 처리 완료 답변 · {i.replied_at ? when(i.replied_at) : ""}</div>
                <p className="inquiry-body">{i.reply}</p>
              </div>
            ) : (
              <div className="reply-compose">
                <textarea rows={3} maxLength={REPLY_MAX} placeholder="답변을 쓰면 문의한 사람에게 앱 알림 · 푸시로 갑니다"
                  value={drafts[i.id] ?? ""} onFocus={() => void mark(i, true)} onChange={(e) => setDrafts((d) => ({ ...d, [i.id]: e.target.value }))} />
                <div className="row">
                  {!i.ack && (
                    <button disabled={busy === i.id || !(drafts[i.id] ?? "").trim()} onClick={() => sendReply(i, false)}>
                      확인 답변 보내기
                    </button>
                  )}
                  <button className="primary" disabled={busy === i.id || !(drafts[i.id] ?? "").trim()} onClick={() => sendReply(i, true)}>
                    처리 완료 답변 보내기
                  </button>
                </div>
              </div>
            )}
            <div className="row">
              {i.reply_email ? (
                <a className="btn-link" href={mailto(i)}>메일로 답장 ({i.reply_email})</a>
              ) : (
                <span className="muted small">회신 이메일 없음</span>
              )}
              <span style={{ flex: 1 }} />
              {i.status === "open" && (unread
                ? <button className="ghost" onClick={() => mark(i, true)}>읽음으로 표시</button>
                : <button className="ghost" onClick={() => mark(i, false)}>안 읽음으로</button>)}
              {i.status === "open" ? (
                <button disabled={busy === i.id} onClick={() => setStatus(i, "done")}>처리 완료</button>
              ) : (
                <>
                  <button className="ghost" disabled={busy === i.id} onClick={() => setStatus(i, "open")}>처리 대기로</button>
                  <button className="danger-ghost" disabled={busy === i.id} onClick={() => remove([i])}>삭제</button>
                </>
              )}
            </div>
          </article>
          );
        })}
      </div>
      <p className="muted small note">앱 메뉴 &gt; 문의에서 보낸 글입니다. 1년이 지나면 첨부 사진과 함께 자동으로 지워집니다(삭제할 때도 사진까지). 이메일로 온 문의는 메일함에서 확인하십시오.</p>
    </section>
  );
}
