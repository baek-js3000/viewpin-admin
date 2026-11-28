import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabase";
import SpotDetail from "../SpotDetail";
import { SPOT_COLUMNS, loadNames, regionName, thumbOf, when, type Spot } from "../spots";

type Filter = "all" | "visible" | "hidden" | "reported";
type View = "list" | "region" | "category"; // 앱 탐색처럼 지역 · 카테고리 타일로 보기 (2026-11-28)
type Rep = { spot_id: string; reason: string; reporter_id: string; created_at: string; resolved_at: string | null };

const PAGE = 60;

export default function PostsPage({ notify }: { notify: (m: string) => void }) {
  const [spots, setSpots] = useState<Spot[]>([]);
  const [reports, setReports] = useState<Rep[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<Spot | null>(null);
  const [view, setView] = useState<View>("list");
  const [regionSel, setRegionSel] = useState<string | null>(null);
  const [categorySel, setCategorySel] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [sp, rp] = await Promise.all([
      supabase.from("spots").select(SPOT_COLUMNS).order("created_at", { ascending: false }).limit(2000),
      supabase.from("reports").select("spot_id,reason,reporter_id,created_at,resolved_at").order("created_at", { ascending: false }).limit(2000),
    ]);
    if (sp.error) {
      setError(/hidden_at|area_radius_m/.test(sp.error.message)
        ? "게시물 칸이 아직 없습니다. supabase/admin_site.sql · area_pin.sql 을 SQL Editor 에서 실행하십시오."
        : `불러오지 못했습니다: ${sp.error.message}`);
      setLoading(false);
      return;
    }
    const list = (sp.data ?? []) as Spot[];
    const reps = (rp.data ?? []) as Rep[];
    setNames(await loadNames([...list.map((s) => s.user_id), ...reps.map((r) => r.reporter_id)]));
    setSpots(list);
    setReports(reps);
    setError("");
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const repBy = useMemo(() => {
    const m = new Map<string, Rep[]>();
    // 닫히지 않은 신고만 (문제 없음 · 숨김으로 처리한 신고는 '신고' 표시에서 뺌)
    for (const r of reports) if (!r.resolved_at) m.set(r.spot_id, [...(m.get(r.spot_id) ?? []), r]);
    return m;
  }, [reports]);

  const nameOf = (id: string) => names[id] || "포토그래퍼";

  // 상태 · 검색으로 거른 것 (지역 · 카테고리 타일의 개수도 이것 기준)
  const base = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return spots.filter((s) => {
      if (filter === "hidden" && !s.hidden_at) return false;
      if (filter === "visible" && s.hidden_at) return false;
      if (filter === "reported" && !repBy.has(s.id)) return false;
      if (!words.length) return true;
      const text = [s.title, s.category, regionName(s), ...(s.tags ?? []), names[s.user_id] ?? "", s.id].join(" ").toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [spots, q, filter, repBy, names]);

  const list = useMemo(
    () => base.filter((s) => (!regionSel || regionName(s) === regionSel) && (!categorySel || s.category === categorySel)),
    [base, regionSel, categorySel],
  );

  // 지역 · 카테고리 타일: 이름 · 개수 · 대표 사진(가장 최근 게시물), 게시물 많은 순
  const groups = useMemo(() => {
    if (view === "list") return [];
    const m = new Map<string, Spot[]>();
    for (const s of list) {
      const k = view === "region" ? regionName(s) : (s.category || "미분류");
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return [...m.entries()].map(([name, ss]) => ({ name, count: ss.length, img: thumbOf(ss[0]) }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ko"));
  }, [list, view]);

  const counts = {
    all: spots.length,
    visible: spots.filter((s) => !s.hidden_at).length,
    hidden: spots.filter((s) => s.hidden_at).length,
    reported: spots.filter((s) => repBy.has(s.id)).length,
  };

  return (
    <section>
      <div className="section-head">
        <h1>게시물</h1>
        <div className="actions">
          <button className="ghost" onClick={load} disabled={loading}>{loading ? "불러오는 중…" : "새로고침"}</button>
        </div>
      </div>

      <div className="toolbar">
        <input type="search" placeholder="설명 · 카테고리 · 태그 · 작성자 · id" value={q}
          onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} />
        <div className="chips" role="tablist">
          {([["all", "전체"], ["visible", "공개"], ["hidden", "숨김"], ["reported", "신고됨"]] as [Filter, string][]).map(([k, label]) => (
            <button key={k} className={filter === k ? "chip on" : "chip"} onClick={() => { setFilter(k); setShown(PAGE); }}>
              {label} <span className="muted">{counts[k]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="toolbar">
        <div className="chips" role="tablist" aria-label="보기">
          {([["list", "게시물"], ["region", "지역별"], ["category", "카테고리별"]] as [View, string][]).map(([k, label]) => (
            <button key={k} className={view === k ? "chip on" : "chip"} onClick={() => { setView(k); setShown(PAGE); }}>{label}</button>
          ))}
        </div>
        {(regionSel || categorySel) && (
          <div className="chips">
            {regionSel && <button className="chip on" onClick={() => setRegionSel(null)} title="지역 거르기 풀기">지역: {regionSel} ✕</button>}
            {categorySel && <button className="chip on" onClick={() => setCategorySel(null)} title="카테고리 거르기 풀기">카테고리: {categorySel} ✕</button>}
          </div>
        )}
      </div>

      {error && <p className="error card">{error}</p>}

      {view !== "list" && (
        <div className="group-grid">
          {groups.map((g) => (
            <button key={g.name} className="group-tile card" onClick={() => {
              if (view === "region") setRegionSel(g.name); else setCategorySel(g.name);
              setView("list");
              setShown(PAGE);
            }}>
              {g.img && <img src={g.img} alt="" loading="lazy" />}
              <span className="group-name">{g.name}</span>
              <span className="group-count">{g.count}개</span>
            </button>
          ))}
        </div>
      )}
      {view === "list" && !loading && !error && list.length === 0 && <p className="card muted empty">해당하는 게시물이 없습니다.</p>}

      {view === "list" && <div className="post-grid">
        {list.slice(0, shown).map((s) => {
          const n = repBy.get(s.id)?.length ?? 0;
          const img = thumbOf(s);
          return (
            <button key={s.id} className={s.hidden_at ? "post card is-hidden" : "post card"} onClick={() => setOpen(s)}>
              <div className="post-img">
                {img ? <img src={img} alt="" loading="lazy" /> : <span className="muted small">사진 없음</span>}
                <div className="badges">
                  {s.hidden_at && <span className="badge warning">숨김</span>}
                  {n > 0 && <span className="badge critical">신고 {n}</span>}
                </div>
              </div>
              <div className="post-meta">
                <div className="post-title">{s.title || <span className="muted">(설명 없음)</span>}</div>
                <div className="muted small">{s.category} · {regionName(s)} · {nameOf(s.user_id)}</div>
                <div className="muted small">{when(s.created_at)}</div>
              </div>
            </button>
          );
        })}
      </div>}
      {view === "list" && list.length > shown && (
        <div className="more"><button onClick={() => setShown(shown + PAGE)}>더 보기 ({list.length - shown})</button></div>
      )}

      {open && (
        <SpotDetail
          spot={open}
          author={nameOf(open.user_id)}
          reports={(repBy.get(open.id) ?? []).map((r) => ({ reason: r.reason, who: nameOf(r.reporter_id), at: r.created_at }))}
          onClose={() => setOpen(null)}
          onChanged={async (msg) => {
            notify(msg);
            await load();
            setOpen((cur) => (cur ? null : cur));
          }}
        />
      )}
    </section>
  );
}
