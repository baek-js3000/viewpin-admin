import { supabase } from "./supabase";

export type Spot = {
  id: string; user_id: string; title: string; category: string; tags: string[];
  image_urls: string[]; thumb_urls: string[]; lat: number; lng: number;
  created_at: string; hidden_at: string | null; hidden_reason: string | null;
  area_radius_m?: number | null; // 구역 핀 반경(m), 없으면 정확한 위치
  region?: string | null; // 앱이 정한 지역 (국내 시 · 군 이름 / 해외 'osaka@jp')
  place?: { key?: string; en?: string; ko?: string } | null; // 해외 도시 이름
};

export const SPOT_COLUMNS = "id,user_id,title,category,tags,image_urls,thumb_urls,lat,lng,area_radius_m,region,place,created_at,hidden_at,hidden_reason";

/** 지역 이름 (앱 탐색 탭과 같은 단위): 국내는 시 · 군, 해외는 도시(한국어 이름 → 영어) */
export function regionName(s: Pick<Spot, "region" | "place">): string {
  const p = s.place;
  if (p?.ko) return p.ko;
  if (p?.en) return p.en;
  const r = (s.region ?? "").trim();
  if (!r) return "미분류";
  if (r.includes("@")) {
    const city = r.split("@")[0];
    return city.charAt(0).toUpperCase() + city.slice(1);
  }
  return r;
}

// 앱의 신고 사유와 같은 목록 (post_detail.dart _reportReasons)
export const REASONS = ["스팸·광고", "부적절한 사진", "잘못된 위치·정보", "위험한 장소 안내", "저작권 침해", "기타"];

export const thumbOf = (s: Pick<Spot, "thumb_urls" | "image_urls">) => s.thumb_urls?.[0] || s.image_urls?.[0] || "";

/** 날짜만 (예: 2027. 1. 11.) — when(...).slice 로 자르면 두 자리 날짜가 잘렸음 */
export const day = (iso: string) =>
  new Date(iso).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric" });

export const when = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" });

/** 공개 URL → Storage 경로 (앱 storagePathOf 와 같음) */
export function storagePathOf(url: string): string | null {
  const marker = "/spot-photos/";
  const i = url.indexOf(marker);
  if (i < 0) return null;
  return decodeURIComponent(url.slice(i + marker.length).split("?")[0]);
}

export type Action = "hidden" | "unhidden" | "deleted";
export const REASON_MAX = 500;

/** 숨기기 · 숨김 풀기 · 삭제 + 작성자에게 사유 안내 (서버 함수 admin_moderate_spot 이 한 번에 처리) */
async function moderate(spotId: string, action: Action, reason: string) {
  const { error } = await supabase.rpc("admin_moderate_spot", { p_spot_id: spotId, p_action: action, p_reason: reason });
  if (error) throw new Error(/admin_moderate_spot/.test(error.message)
    ? "서버 함수가 아직 없습니다. supabase/admin_site.sql 을 SQL Editor 에서 다시 실행하십시오."
    : error.message);
}

export const hideSpot = (s: Spot, reason: string) => moderate(s.id, "hidden", reason);
export const unhideSpot = (s: Spot, message: string) => moderate(s.id, "unhidden", message);

/** 게시물 삭제: 서버에서 행 삭제 + 안내 → 사진 삭제. 사진 삭제가 실패해도 게시물은 지워진 상태 (메시지로 알림) */
export async function deleteSpot(s: Spot, reason: string): Promise<string> {
  await moderate(s.id, "deleted", reason);
  const paths = [...new Set([...(s.image_urls ?? []), ...(s.thumb_urls ?? [])].map(storagePathOf).filter((p): p is string => !!p))];
  if (!paths.length) return "";
  const { error } = await supabase.storage.from("spot-photos").remove(paths);
  return error ? `게시물은 지웠지만 사진 일부를 지우지 못했습니다: ${error.message}` : "";
}

export async function loadNames(ids: string[]): Promise<Record<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (!uniq.length) return {};
  const { data } = await supabase.from("profiles").select("id,display_name").in("id", uniq);
  return Object.fromEntries((data ?? []).map((p: { id: string; display_name: string }) => [p.id, p.display_name]));
}
