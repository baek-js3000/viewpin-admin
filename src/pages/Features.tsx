import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase, kstDay } from "../supabase";
import { BarChart } from "./Usage";

// 기능 사용 통계 (앱의 AnalyticsFeature · feature_usage.sql). 누가 썼는지는 없고 날짜 · 기능 · 횟수만
type Row = { day: string; feature: string; count: number };

const GROUPS: { title: string; items: [string, string][] }[] = [
  { title: "하단 탭", items: [["tab_explore", "탐색"], ["tab_map", "지도"], ["tab_plan", "계획"], ["tab_feed", "피드"], ["tab_profile", "프로필"]] },
  { title: "게시물", items: [["post_view", "게시물 보기"], ["post_upload", "게시물 올리기"], ["area_pin", "구역 핀으로 올림"], ["search", "검색"], ["map_search", "지도 검색"], ["route", "길찾기 (한 곳)"]] },
  { title: "소통", items: [["like", "좋아요"], ["bookmark", "북마크"], ["follow", "팔로우"]] },
  { title: "지도 · 빛 · 날씨", items: [["sun_line", "태양 방향선"], ["moon_line", "달 방향선"], ["sun_moon_position", "해 · 달 · 은하수 위치"], ["light_detail", "위치 패널 자세히(은하수 · 고도)"], ["weather", "날씨 펼치기"], ["nearby_range", "게시물 지도 3 · 5km"]] },
  { title: "촬영 조건 (프리미엄)", items: [["shoot_score_day", "점수 날짜 고르기 · 좋은 날"], ["shoot_alert_on", "좋은 날 알림 켜기"], ["shoot_alert_open", "좋은 날 알림 눌러 열기"], ["shoot_record", "점수가 맞았는지 기록"], ["first_spot_pick", "첫 실행: 자주 가는 곳 고르기"], ["first_spot_alert", "첫 실행: 알림 켜기"]] },
  { title: "출사 계획", items: [["plan_created", "계획 만들기"], ["pin_created", "핀 만들기"], ["add_to_plan", "게시물 → 계획에 추가"], ["plan_map", "계획 지도"], ["multi_route", "여러 곳 길찾기"], ["visit_record", "다녀옴 기록"], ["share_pin", "공유 핀으로 전환"]] },
];
const PERIODS = [7, 30, 90] as const;
const fmt = (n: number) => n.toLocaleString("ko-KR");

export default function FeaturesPage() {
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(30);
  const [rows, setRows] = useState<Row[]>([]);
  const [prefs, setPrefs] = useState<[string, number][]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const days = useMemo(() => Array.from({ length: period }, (_, i) => kstDay(i - period + 1)), [period]);

  const load = useCallback(async () => {
    setLoading(true);
    const [usage, pref] = await Promise.all([
      supabase.from("feature_usage_daily").select("day,feature,count").gte("day", days[0]).not("feature", "like", "pref:%").limit(20000),
      // 선호 카테고리는 기간과 상관없이 전체 합계 (고를 때 +1, 바꿀 때 예전 것 -1 → 지금 고른 사람 수에 가까움)
      supabase.from("feature_usage_daily").select("feature,count").like("feature", "pref:%").limit(20000),
    ]);
    setLoading(false);
    const err = usage.error ?? pref.error;
    if (err) {
      setError(err.code === "42P01" || /does not exist/.test(err.message)
        ? "feature_usage_daily 표가 아직 없습니다. supabase/feature_usage.sql 을 실행하십시오."
        : `불러오지 못했습니다: ${err.message}`);
      return;
    }
    setError("");
    setRows((usage.data ?? []) as Row[]);
    const sums = new Map<string, number>();
    for (const r of (pref.data ?? []) as { feature: string; count: number }[]) {
      const k = r.feature.slice(5);
      sums.set(k, (sums.get(k) ?? 0) + r.count);
    }
    setPrefs([...sums.entries()].map(([k, v]) => [k, Math.max(0, v)] as [string, number]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]));
  }, [days]);

  useEffect(() => { void load(); }, [load]);

  const total = (feature: string) => rows.filter((r) => r.feature === feature).reduce((t, r) => t + r.count, 0);
  const perDay = days.map((d) => rows.filter((r) => r.day === d).reduce((t, r) => t + r.count, 0));
  const prefMax = Math.max(1, ...prefs.map(([, v]) => v));

  return (
    <section>
      <div className="section-head">
        <h1>사용 통계</h1>
        <div className="actions">
          <div className="chips">
            {PERIODS.map((p) => (
              <button key={p} className={period === p ? "chip on" : "chip"} onClick={() => setPeriod(p)}>최근 {p}일</button>
            ))}
          </div>
          <button className="ghost" onClick={load} disabled={loading}>{loading ? "불러오는 중…" : "새로고침"}</button>
        </div>
      </div>
      {error && <p className="error card">{error}</p>}

      <div className="multiples">
        <BarChart title="전체 기능 사용 (하루 합계)" days={days} values={perDay} errors={days.map(() => 0)} unit="회" />
      </div>

      <div className="feature-groups">
        {GROUPS.map((g) => {
          const items = g.items.map(([k, label]) => [label, total(k)] as [string, number]);
          const max = Math.max(1, ...items.map(([, v]) => v));
          return (
            <div className="card" key={g.title}>
              <h2 className="small-title">{g.title}</h2>
              {items.map(([label, v]) => (
                <div className="hbar" key={label}>
                  <span className="hbar-label">{label}</span>
                  <span className="hbar-track"><span className="hbar-fill" style={{ width: `${(v / max) * 100}%` }} /></span>
                  <span className="hbar-value">{fmt(v)}</span>
                </div>
              ))}
            </div>
          );
        })}

        <div className="card">
          <h2 className="small-title">선호 카테고리 <span className="muted small">(전체 기간 · 지금 고른 사람 수 추정)</span></h2>
          {prefs.length === 0 && <p className="muted small">아직 없습니다.</p>}
          {prefs.map(([cat, v]) => (
            <div className="hbar" key={cat}>
              <span className="hbar-label">{cat}</span>
              <span className="hbar-track"><span className="hbar-fill" style={{ width: `${(v / prefMax) * 100}%` }} /></span>
              <span className="hbar-value">{fmt(v)}</span>
            </div>
          ))}
        </div>
      </div>

      <p className="muted small note">
        앱에서 '사용 통계 보내기'를 켠 사용자의 기능 사용 횟수입니다. 누가 썼는지(사용자 · 기기 · IP)는 저장하지 않고 날짜 · 기능 이름 · 횟수만 쌓입니다(400일 보관).
        앱은 횟수를 모았다가 1분 뒤 또는 앱을 나갈 때 보내므로 조금 늦게 반영됩니다. 기록은 2026-11-23 배포한 앱부터 쌓입니다.
      </p>
    </section>
  );
}
