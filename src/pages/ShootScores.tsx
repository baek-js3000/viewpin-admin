import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase, kstDay } from "../supabase";
import { BarChart } from "./Usage";

// 점수 기록 (앱 supabase/score_votes.sql 의 admin_score_votes): 사용자가 '점수 보정에 보태기'를 켠 답을 모아 봄. 누가 적었는지는 오지 않음
type Gap = { gap: number | null; days: number };
type Kind = { kind: string; votes: number; people: number; places: number; days: number; gap: number | null; a0: number; a1: number; a2: number; a3: number; a4: number; s0: number; s1: number; s2: number; s3: number; s4: number; better: number; worse: number; by_forecast: number; by_formula: number; by_unknown: number };
type Band = { kind: string; band: number; votes: number; hits: number; gap: number | null };
type Weather = { kind: string; a: number; b: number; votes: number; hits: number; days: number; gap: number | null };
type Spot = { spot_id: string; title: string | null; region: string | null; votes: number; people: number; hits: number; days: number; last: string; gaps: Record<string, Gap> };
type Data = { votes: number; people: number; places: number; loose: number; daily: Record<string, number>; kinds: Kind[]; bands: Band[]; weather: Weather[]; spots: Spot[] };

const KINDS: [string, string][] = [["sunrise", "일출"], ["sunset", "일몰"], ["stars", "은하수 · 별"], ["cloudSea", "운해"]];
const ANSWERS = ["매우 안 맞음", "안 맞음", "보통", "맞음", "매우 맞음"];
const SKIES = ["매우 나쁨", "나쁨", "보통", "좋음", "매우 좋음"];
const BANDS = ["0~19점", "20~39점", "40~59점", "60~79점", "80~100점"];
// 비슷한 날씨 칸 이름 (score_votes.sql 의 a · b 와 같은 순서)
const LOW = ["낮은 구름 0~20%", "낮은 구름 30~40%", "낮은 구름 50% 이상"];
const UPPER = ["중 · 상층 구름 30% 미만", "중 · 상층 구름 30~70%", "중 · 상층 구름 70% 초과"];
const WEATHER: Record<string, [string[], string[]]> = {
  sunrise: [LOW, UPPER],
  sunset: [LOW, UPPER],
  stars: [["구름 0~20%", "구름 30~50%", "구름 60% 이상"], ["달빛 거의 없음", "달빛 50% 미만", "달빛 50% 이상"]],
  cloudSea: [["안개 가능성 낮음", "안개 가능성 보통", "안개 가능성 높음"], ["위쪽 하늘 맑음", "위쪽 하늘 구름"]],
};
const weatherName = (w: Weather) => (w.a === 3 ? "비 예보" : `${WEATHER[w.kind][0][w.a]} · ${WEATHER[w.kind][1][w.b]}`);
const PERIODS = [30, 90, 365] as const;
const ENOUGH = 30; // 보정을 정할 만하다고 보는 날 수 (어림 기준)

const fmt = (n: number) => n.toLocaleString("ko-KR");
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "-");
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
// 적을 때는 약하게: 날 수가 적으면 0 쪽으로 (5일치면 절반), 앱 보정 한도 ±15
const suggest = (g?: Gap | null) => (g?.gap == null ? "-" : signed(Math.max(-15, Math.min(15, Math.round((g.gap * g.days) / (g.days + 5))))));

export default function ShootScoresPage() {
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(90);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc("admin_score_votes", { p_days: period });
    setLoading(false);
    if (error) {
      setError(/admin_score_votes/.test(error.message)
        ? "서버 함수가 아직 없습니다. supabase/score_votes.sql 을 실행하십시오."
        : `불러오지 못했습니다: ${error.message}`);
      return;
    }
    setError("");
    setData(data as Data);
  }, [period]);

  useEffect(() => { void load(); }, [load]);

  const days = useMemo(() => Array.from({ length: Math.min(period, 90) }, (_, i) => kstDay(i - Math.min(period, 90) + 1)), [period]);
  const kinds = KINDS.map(([k, label]) => ({ k, label, row: data?.kinds.find((x) => x.kind === k) }));
  const hits = data?.kinds.reduce((t, k) => t + k.a3 + k.a4, 0) ?? 0;

  return (
    <section>
      <div className="section-head">
        <h1>점수 기록</h1>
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

      {data && (
        <>
          <div className="tiles">
            {([["기록", fmt(data.votes), `맞음 ${pct(hits, data.votes)}`], ["기록한 사람", fmt(data.people), "탈퇴한 사람은 빠짐"], ["게시물", fmt(data.places), `그 밖의 핀에서 ${fmt(data.loose)}번`]] as const).map(([label, value, sub]) => (
              <div className="card" key={label}>
                <div className="tile-label">{label}</div>
                <div className="tile-value">{value}</div>
                <div className="tile-sub">{sub}</div>
              </div>
            ))}
          </div>

          <div className="section-head"><h2>종류별</h2></div>
          <div className="card table-wrap" style={{ marginBottom: 28 }}>
            <table>
              <thead>
                <tr>
                  <th>종류</th><th className="num">기록</th><th className="num">사람</th><th className="num">게시물</th><th className="num">날 수</th>
                  {ANSWERS.map((a) => <th className="num" key={a}>{a}</th>)}
                  <th className="num">좋았음 / 나빴음</th><th className="num">예보 탓 / 계산식 탓</th><th className="num">평균 차이</th><th className="num">보정 제안</th>
                </tr>
              </thead>
              <tbody>
                {kinds.map(({ k, label, row: r }) => (
                  <tr key={k}>
                    <td>{label}</td>
                    {r ? (
                      <>
                        <td className="num">{fmt(r.votes)}</td><td className="num">{fmt(r.people)}</td><td className="num">{fmt(r.places)}</td><td className="num">{fmt(r.days)}</td>
                        {[r.a0, r.a1, r.a2, r.a3, r.a4].map((n, i) => <td className="num" key={i}>{fmt(n)} <span className="muted">{pct(n, r.votes)}</span></td>)}
                        <td className="num">{fmt(r.better)} / {fmt(r.worse)}</td>
                        <td className="num">{fmt(r.by_forecast)} / {fmt(r.by_formula)}{r.by_unknown > 0 && <span className="muted"> 모름 {fmt(r.by_unknown)}</span>}</td>
                        <td className="num">{r.gap == null ? "-" : `${signed(r.gap)}점`}</td>
                        <td className="num"><strong>{suggest(r)}</strong> {r.days < ENOUGH && <span className="muted">기록 적음</span>}</td>
                      </>
                    ) : <td className="muted" colSpan={13}>아직 없습니다</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="section-head"><h2>실제로 어땠는지</h2></div>
          <div className="card table-wrap" style={{ marginBottom: 28 }}>
            <table>
              <thead><tr><th>종류</th>{SKIES.map((a) => <th className="num" key={a}>{a}</th>)}</tr></thead>
              <tbody>
                {kinds.map(({ k, label, row: r }) => {
                  const sky = r ? [r.s0, r.s1, r.s2, r.s3, r.s4] : [0, 0, 0, 0, 0];
                  const total = sky.reduce((a, b) => a + b, 0);
                  return <tr key={k}><td>{label}</td>{sky.map((n, i) => <td className="num" key={i}>{fmt(n)} <span className="muted">{pct(n, total)}</span></td>)}</tr>;
                })}
              </tbody>
            </table>
          </div>

          <div className="section-head"><h2>점수대별 (보정 전 점수)</h2></div>
          <div className="card table-wrap" style={{ marginBottom: 28 }}>
            <table>
              <thead><tr><th>종류</th>{BANDS.map((b) => <th className="num" key={b}>{b}</th>)}</tr></thead>
              <tbody>
                {kinds.map(({ k, label }) => (
                  <tr key={k}>
                    <td>{label}</td>
                    {BANDS.map((_, i) => {
                      const b = data.bands.find((x) => x.kind === k && x.band === i);
                      return <td className="num" key={i}>{b ? <>{fmt(b.votes)}번 · 맞음 {pct(b.hits, b.votes)} <span className="muted">{b.gap == null ? "" : `${signed(b.gap)}점`}</span></> : <span className="muted">-</span>}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="section-head"><h2>비슷한 날씨별 <span className="muted small">(점수를 낸 날씨 값 기준)</span></h2></div>
          <div className="card table-wrap" style={{ marginBottom: 28 }}>
            <table>
              <thead><tr><th>종류</th><th>날씨</th><th className="num">기록</th><th className="num">날 수</th><th className="num">맞음</th><th className="num">평균 차이</th><th className="num">보정 제안</th></tr></thead>
              <tbody>
                {data.weather.length === 0 && <tr><td className="muted" colSpan={7}>아직 없습니다</td></tr>}
                {KINDS.flatMap(([k, label]) => data.weather.filter((x) => x.kind === k).sort((x, y) => x.a - y.a || x.b - y.b).map((x) => (
                  <tr key={`${k}${x.a}${x.b}`}>
                    <td>{label}</td><td>{weatherName(x)}</td>
                    <td className="num">{fmt(x.votes)}</td><td className="num">{fmt(x.days)}</td><td className="num">{pct(x.hits, x.votes)}</td>
                    <td className="num">{x.gap == null ? "-" : `${signed(x.gap)}점`}</td>
                    <td className="num"><strong>{suggest(x)}</strong> {x.days < ENOUGH && <span className="muted">기록 적음</span>}</td>
                  </tr>
                )))}
              </tbody>
            </table>
          </div>

          <div className="section-head"><h2>장소별 <span className="muted small">(기록 많은 순 50곳)</span></h2></div>
          <div className="card table-wrap" style={{ marginBottom: 28 }}>
            <table>
              <thead>
                <tr>
                  <th>장소</th><th>지역</th><th className="num">기록</th><th className="num">사람</th><th className="num">날 수</th><th className="num">맞음</th>
                  {KINDS.map(([k, label]) => <th className="num" key={k}>{label} 차이</th>)}<th>마지막 기록</th>
                </tr>
              </thead>
              <tbody>
                {data.spots.length === 0 && <tr><td className="muted" colSpan={11}>아직 없습니다</td></tr>}
                {data.spots.map((s) => (
                  <tr key={s.spot_id}>
                    <td title={s.title ?? undefined}>{s.title == null ? <span className="muted">지워진 게시물</span> : s.title.split("\n")[0].slice(0, 30) || "제목 없음"}</td>
                    <td>{s.region ?? "-"}</td>
                    <td className="num">{fmt(s.votes)}</td><td className="num">{fmt(s.people)}</td><td className="num">{fmt(s.days)}</td><td className="num">{pct(s.hits, s.votes)}</td>
                    {KINDS.map(([k]) => {
                      const g = s.gaps?.[k];
                      return <td className="num" key={k}>{g?.gap == null ? <span className="muted">-</span> : <>{signed(g.gap)}점 <span className="muted">{g.days}일</span></>}</td>;
                    })}
                    <td>{s.last}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="multiples">
            <BarChart title="하루 기록 수" days={days} values={days.map((d) => data.daily[d] ?? 0)} errors={days.map(() => 0)} unit="번" />
          </div>
        </>
      )}

      <p className="muted small note">
        앱에서 점수를 적으며 '점수 보정에 보태기'를 켠 기록입니다(프리미엄). 누가 적었는지는 여기에도 보이지 않습니다. 게시물과 이어지지 않은 핀은 자리 없이 시 · 도 이름과 날씨 값만 옵니다.
        사용자는 실제로 어땠는지(매우 나쁨 ~ 매우 좋음)를 고르고, 맞음 정도는 앱이 그때 보인 점수와 비교해 정합니다(매우 나쁨 0~19 · 나쁨 20~39 · 보통 40~69 · 좋음 70~84 · 매우 좋음 85~100점, 벗어난 만큼 10점마다 한 단계씩 내려감). 버전 81까지의 기록은 맞음 정도를 직접 고른 것이라 '실제로 어땠는지'에는 없습니다.
        차이는 실제가 보정 전 점수보다 얼마나 높았는지의 어림값입니다(안 맞음 4점 · 매우 안 맞음 8점). 같은 날 여러 명이 틀렸다고 해도 그날 예보가 한 번 틀린 것이라 자리(게시물, 없으면 시 · 도)와 날짜로 먼저 평균을 냅니다.
        예보 탓은 그날 날씨로 다시 계산하니 점수가 답한 쪽으로 10점 넘게 움직인 것입니다. 계산식을 고칠 일이 아니라서 평균 차이와 보정 제안에서 뺍니다.
        보정 제안은 기록한 날이 적을수록 0에 가깝게 줄인 값이며, {ENOUGH}일치가 모이기 전에는 참고만 하십시오. 지금은 보기만 하고, 앱 점수에는 아직 들어가지 않습니다.
        기기에만 적은 기록은 여기에 없으며, 점수를 적은 전체 횟수는 '사용 통계'의 '점수가 맞았는지 기록'에서 볼 수 있습니다(통계에 동의한 사용자만).
      </p>
    </section>
  );
}
