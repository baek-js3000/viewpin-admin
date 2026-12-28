import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase, kstDay } from "../supabase";
import { APIS, DAYS, SERVICES } from "../config";

type Row = { day: string; api: string; calls: number; errors: number };
type Plan = {
  service: string; plan: string; label: string; active: boolean;
  per_day: number | null; per_month: number | null; photo_bytes: number | null; db_bytes: number | null;
};
type Storage = { photo_bytes: number; photo_count: number; db_bytes: number };
const mb = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2)}GB` : `${(b / 1024 ** 2).toFixed(1)}MB`);

const fmt = (n: number) => n.toLocaleString("ko-KR");
const levelOf = (ratio: number) => (ratio >= 0.9 ? "critical" : ratio >= 0.7 ? "warning" : "good");

function Meter({ ratio, text }: { ratio: number; text: string }) {
  const level = levelOf(ratio);
  return (
    <>
      <div className="meter" aria-hidden>
        <div className={`meter-fill ${level}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
      </div>
      <div className="tile-sub">
        {text} {Math.round(ratio * 100)}%
        {level === "critical" && <strong className="status critical"> ▲ 한도 임박</strong>}
        {level === "warning" && <strong className="status warning"> ● 주의</strong>}
      </div>
    </>
  );
}

export default function UsagePage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [table, setTable] = useState(false);
  const [storage, setStorage] = useState<Storage | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [planError, setPlanError] = useState("");

  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => kstDay(i - DAYS + 1)), []);
  const today = days[days.length - 1];

  const readPlans = useCallback(async () => {
    const { data, error } = await supabase.from("api_plans").select("*").order("sort");
    if (error) setPlanError(`요금제를 불러오지 못했습니다: ${error.message}`);
    else setPlans(data as Plan[]);
  }, []);

  // 저장된 요금제를 먼저 보이고, 서버가 지금 요금제를 다시 알아내면(Supabase · Open-Meteo) 새로 읽음
  const checkPlans = useCallback(async () => {
    setPlanError("");
    await readPlans();
    const { data, error } = await supabase.functions.invoke("admin-users", { body: { action: "plans" } });
    if (error || data?.unknown?.length) setPlanError("지금 요금제를 확인하지 못해 마지막으로 확인한 요금제로 표시합니다.");
    if (!error) await readPlans();
  }, [readPlans]);

  const choosePlan = async (service: string, plan: string) => {
    setPlanError("");
    const { error } = await supabase.rpc("admin_set_api_plan", { p_service: service, p_plan: plan });
    if (error) setPlanError(`요금제를 바꾸지 못했습니다: ${error.message}`);
    await readPlans();
  };

  const load = useCallback(async () => {
    void checkPlans();
    setLoading(true);
    // 저장 용량 (실패해도 호출량은 그대로)
    supabase.rpc("admin_storage_usage").then(({ data }) => {
      const r = Array.isArray(data) ? data[0] : data;
      setStorage(r ? { photo_bytes: Number(r.photo_bytes), photo_count: Number(r.photo_count), db_bytes: Number(r.db_bytes) } : null);
    });
    const { data, error } = await supabase
      .from("api_usage_daily")
      .select("day,api,calls,errors")
      .gte("day", days[0])
      .order("day");
    setLoading(false);
    if (error) {
      setError(error.code === "42P01" || /does not exist/.test(error.message)
        ? "api_usage_daily 표가 아직 없습니다. supabase/admin_site.sql 을 SQL Editor 에서 실행하십시오."
        : `불러오지 못했습니다: ${error.message}`);
      return;
    }
    setError("");
    setRows((data ?? []) as Row[]);
  }, [days, checkPlans]);

  useEffect(() => { void load(); }, [load]);

  const get = (day: string, api: string) => rows.find((r) => r.day === day && r.api === api);
  const sum = (day: string, apis: string[], f: "calls" | "errors" = "calls") =>
    apis.reduce((t, a) => t + (get(day, a)?.[f] ?? 0), 0);
  const monthStart = today.slice(0, 8) + "01";
  const monthSum = (apis: string[]) =>
    rows.filter((r) => r.day >= monthStart && apis.includes(r.api)).reduce((t, r) => t + r.calls, 0);

  const active = (service: string) => plans.find((p) => p.service === service && p.active);
  const supa = active("supabase");

  return (
    <section>
      <div className="section-head">
        <h1>API 호출량</h1>
        <div className="actions">
          <span className="muted small">한국 시간 기준 · 오늘 {today}</span>
          <button className="ghost" onClick={load} disabled={loading}>{loading ? "불러오는 중…" : "새로고침"}</button>
        </div>
      </div>
      {error && <p className="error card">{error}</p>}
      {planError && <p className="error card">{planError}</p>}

      <div className="tiles">
        {SERVICES.map((g) => {
          const calls = sum(today, g.apis);
          const errs = sum(today, g.apis, "errors");
          const month = monthSum(g.apis);
          const plan = active(g.service);
          // 하루 · 한 달 한도가 둘 다 있으면 더 많이 찬 쪽
          const [quota] = [
            { per: "하루", used: calls, limit: plan?.per_day },
            { per: "한 달", used: month, limit: plan?.per_month },
          ].flatMap((q) => (q.limit ? [{ ...q, limit: q.limit, ratio: q.used / q.limit }] : [])).sort((x, y) => y.ratio - x.ratio);
          return (
            <div className="card tile" key={g.service}>
              <div className="tile-label"><span>{g.label} · 오늘</span><PlanPicker service={g.service} plans={plans} onPick={choosePlan} /></div>
              <div className="tile-value">{fmt(calls)}<span>건</span></div>
              {quota && <Meter ratio={quota.ratio} text={`${quota.per} 한도 ${fmt(quota.limit)}건의`} />}
              <div className="tile-sub muted">이번 달 {fmt(month)}건{errs ? ` · 오늘 실패 ${fmt(errs)}건` : ""}</div>
              {g.note && <div className="tile-sub muted">{g.note}</div>}
            </div>
          );
        })}
      </div>

      {storage && supa && (
        <div className="tiles">
          {([
            ["사진 저장 용량", storage.photo_bytes, "photo_bytes", `사진 ${fmt(storage.photo_count)}개 (원본 + 목록용)`],
            ["DB 크기", storage.db_bytes, "db_bytes", "게시물 · 프로필 · 알림 등"],
          ] as [string, number, "photo_bytes" | "db_bytes", string][]).map(([label, used, key, sub]) => {
            const limit = supa[key]!;
            const free = plans.find((p) => p.service === "supabase" && p.plan === "free")?.[key];
            return (
              <div className="card tile" key={key}>
                <div className="tile-label"><span>{label}</span><PlanPicker service="supabase" plans={plans} onPick={choosePlan} /></div>
                <div className="tile-value">{mb(used)}<span>/ {mb(limit)}</span></div>
                <Meter ratio={used / limit} text="Supabase 한도의" />
                {supa.plan !== "free" && free && (
                  <div className={`tile-sub ${used > free ? "status critical" : ""}`}>무료로 내리면 한도 {mb(free)}의 {Math.round((used / free) * 100)}%</div>
                )}
                <div className="tile-sub muted">{sub}</div>
              </div>
            );
          })}
        </div>
      )}

      <div className="section-head">
        <h2>최근 {DAYS}일</h2>
        <button className="ghost" onClick={() => setTable((t) => !t)}>{table ? "그래프로 보기" : "표로 보기"}</button>
      </div>

      {table ? (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr><th>날짜</th>{APIS.map((a) => <th key={a.key}>{a.vendor}<br /><span className="muted">{a.label}</span></th>)}</tr>
            </thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d}>
                  <td>{d}</td>
                  {APIS.map((a) => {
                    const r = get(d, a.key);
                    return <td key={a.key} className="num">{r ? fmt(r.calls) : "–"}{r?.errors ? <span className="muted"> (실패 {fmt(r.errors)})</span> : null}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="multiples">
          {APIS.map((a) => (
            <BarChart key={a.key} title={`${a.vendor} · ${a.label}`} days={days}
              values={days.map((d) => get(d, a.key)?.calls ?? 0)}
              errors={days.map((d) => get(d, a.key)?.errors ?? 0)} />
          ))}
        </div>
      )}

      <p className="muted small note">
        네이버 지도를 뺀 나머지는 서버 함수가 외부 API 를 부른 횟수입니다(배포한 날부터 쌓임, API 이름 · 날짜 · 횟수만 저장).
        업체의 과금 단위와 다를 수 있으니 요금은 각 업체 콘솔을 기준으로 보십시오.
        Open-Meteo 는 업체가 알려 준 호출 수입니다(핀 점수 한 번이 약 13건). 제출용 빌드(79) 전의 앱은 날씨를 직접 불러 여기에 거의 없습니다.
        <br />네이버 지도는 앱이 네이버를 직접 불러 서버에서 셀 수 없습니다. 빌드 79부터 '사용 통계 보내기'에 동의한 사용자의 앱이 지도를 연 횟수만 보내므로 실제보다 적습니다.
        정확한 사용량과 한도 알림은 네이버 클라우드 콘솔(Maps &gt; Application)에서 보십시오.
        <br />요금제: Supabase · Open-Meteo 는 이 화면을 열 때 자동으로 확인합니다(Open-Meteo 는 서버에 유료 키가 있으면 유료). Geoapify 는 업체가 알려 주지 않아 바꾸면 위에서 직접 고르십시오.
        카카오 · 네이버는 무료 몫이고, 넘으면 건당 요금입니다(네이버 주소 검색 · 좌표 → 주소는 각각 월 300만 건이 무료인데, 여기서는 둘을 더해 300만 건과 비교합니다).
      </p>
    </section>
  );
}

// 지금 요금제. 무료 · 유료를 서버가 아는 업체(Open-Meteo · Supabase)는 유료 단계가 여럿일 때만 고를 수 있음
function PlanPicker({ service, plans, onPick }: { service: string; plans: Plan[]; onPick: (service: string, plan: string) => void }) {
  const mine = plans.filter((p) => p.service === service);
  const now = mine.find((p) => p.active);
  if (!now) return null;
  const auto = service === "open-meteo" || service === "supabase";
  const choices = !auto ? mine : now.plan === "free" ? [] : mine.filter((p) => p.plan !== "free");
  if (choices.length < 2) return <span className="plan">{now.label}</span>;
  return (
    <select className="plan" aria-label="요금제" value={now.plan} onChange={(e) => onPick(service, e.target.value)}>
      {choices.map((p) => <option key={p.plan} value={p.plan}>{p.label}</option>)}
    </select>
  );
}

export function BarChart({ title, days, values, errors, unit = "건" }: { title: string; days: string[]; values: number[]; errors: number[]; unit?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 300, H = 120, PAD_B = 18, PAD_T = 8;
  const max = Math.max(1, ...values);
  const step = W / values.length;
  const bw = Math.max(2, step - 2); // 막대 사이 2px
  const total = values.reduce((a, b) => a + b, 0);
  const y = (v: number) => H - PAD_B - (v / max) * (H - PAD_B - PAD_T);

  return (
    <figure className="card chart">
      <figcaption>
        <span>{title}</span>
        <span className="muted small">{days.length}일 합계 {fmt(total)}{unit}</span>
      </figcaption>
      <div className="chart-box">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title} 최근 ${days.length}일, 최대 ${fmt(max)}${unit}`}
          onMouseLeave={() => setHover(null)}>
          <line x1={0} x2={W} y1={H - PAD_B} y2={H - PAD_B} className="axis" />
          <text x={0} y={PAD_T - 1} className="tick">{fmt(max)}</text>
          {values.map((v, i) => {
            const x = i * step + 1;
            const top = y(v);
            const h = H - PAD_B - top;
            return (
              <g key={i}>
                {v > 0 && (
                  <path className={hover === i ? "bar on" : "bar"}
                    d={`M${x},${H - PAD_B} V${top + Math.min(4, h)} Q${x},${top} ${x + Math.min(4, bw / 2)},${top} H${x + bw - Math.min(4, bw / 2)} Q${x + bw},${top} ${x + bw},${top + Math.min(4, h)} V${H - PAD_B} Z`} />
                )}
                <rect x={i * step} y={0} width={step} height={H} fill="transparent"
                  onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={-1} />
              </g>
            );
          })}
          <text x={0} y={H - 4} className="tick">{days[0].slice(5)}</text>
          <text x={W} y={H - 4} className="tick" textAnchor="end">{days[days.length - 1].slice(5)}</text>
        </svg>
        {hover != null && (
          <div className="tooltip" style={{ left: `${((hover + 0.5) / values.length) * 100}%` }}>
            <div className="muted">{days[hover]}</div>
            <strong>{fmt(values[hover])}{unit}</strong>
            {errors[hover] > 0 && <div className="muted">실패 {fmt(errors[hover])}건</div>}
          </div>
        )}
      </div>
    </figure>
  );
}
