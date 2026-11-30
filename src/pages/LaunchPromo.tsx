import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabase";

// 출시 기념 프리미엄 1개월 (supabase/launch_promo.sql)
//  · '지금 출시 혜택 시작'을 누르는 순간 = 출시일. 그때 있던 계정 전부 1개월, 이후 3개월 안에 새로 가입한 계정은 가입 뒤 앱이 받아 감
//  · 탈퇴 후 다시 가입한 계정은 로그인 이메일 · 회원번호 해시로 막음(가입은 됨, 혜택만 없음). 한 번만 누를 수 있음
type Status = {
  launch_at: string | null; signup_until: string | null; grant_length: string;
  existing: number; new: number; active: number; claims: number;
};
const fmt = (s: string | null) => (s ? new Date(s).toLocaleString("ko-KR", { dateStyle: "long", timeStyle: "short" }) : "—");

export default function LaunchPromoPage({ notify }: { notify: (m: string) => void }) {
  const [st, setSt] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_launch_promo_status");
    if (error) return setError(/does not exist|42883/.test(error.message) ? "supabase/launch_promo.sql 을 먼저 실행하십시오." : `불러오지 못했습니다: ${error.message}`);
    setError("");
    setSt(data as Status);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const start = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc("admin_start_launch_promo", { p_launch_at: new Date().toISOString() });
    setBusy(false);
    setConfirm(false);
    if (error) return notify(`시작하지 못했습니다: ${error.message}`);
    notify(`출시 혜택을 시작했습니다 — 기존 계정 ${data}명에게 1개월`);
    void load();
  };

  const now = Date.now();
  const running = st?.launch_at && st.signup_until && now < new Date(st.signup_until).getTime();
  return (
    <section>
      <div className="section-head"><h1>출시 혜택</h1></div>
      {error && <p className="error card">{error}</p>}
      {st && (
        <div className="card">
          <p><b>상태</b>: {!st.launch_at ? "출시 전 (아직 아무에게도 주지 않음)" : running ? "새 가입 혜택 진행 중" : "새 가입 혜택 기간 끝"}</p>
          <p><b>출시일</b>: {fmt(st.launch_at)}</p>
          <p><b>새 가입 혜택 마감</b>: {fmt(st.signup_until)} (출시일부터 3개월)</p>
          <p><b>혜택 기간</b>: 1개월 (기존 계정은 출시일부터, 새 계정은 가입한 때부터)</p>
          <p><b>받은 계정</b>: 출시 때 있던 계정 {st.existing}명 · 새로 가입한 계정 {st.new}명 · 지금 혜택 중 {st.active}명</p>
          <p className="muted small">중복 방지 기록(해시) {st.claims}개 — 새 가입 혜택 마감 30일 뒤 서버가 자동으로 지웁니다.</p>
        </div>
      )}
      {st && !st.launch_at && (
        <div className="card">
          <p>정식 출시하는 순간에 누르십시오. 누른 시각이 출시일이 되며, <b>되돌릴 수 없고 한 번만</b> 누를 수 있습니다.</p>
          {!confirm ? (
            <button className="primary" onClick={() => setConfirm(true)}>지금 출시 혜택 시작</button>
          ) : (
            <div className="actions">
              <span>지금 있는 모든 계정에 프리미엄 1개월을 주고, 앞으로 3개월간 새로 가입하는 계정에도 1개월을 줍니다. 시작할까요?</span>
              <button className="danger" disabled={busy} onClick={start}>{busy ? "시작하는 중…" : "시작"}</button>
              <button className="ghost" disabled={busy} onClick={() => setConfirm(false)}>취소</button>
            </div>
          )}
        </div>
      )}
      <p className="muted small note">
        탈퇴 후 다시 가입한 계정은 같은 이메일(gmail 은 점 · +뒤 무시)이나 같은 구글 · 애플 · 네이버 회원번호면 혜택을 받지 않습니다. 가입과 이용은 그대로 됩니다.
        베타 테스터 추가 혜택(게시물 10개당 2개월)은 사용자 탭의 '혜택'으로 따로 줍니다 — 출시 혜택과 겹치지 않으니 출시 혜택이 끝나는 날부터 이어지게 기간을 잡으십시오.
      </p>
    </section>
  );
}
