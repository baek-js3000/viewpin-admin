// 공개용 값만 (앱 lib/src/app_state.dart 와 같음). secret · service_role 키는 절대 넣지 않음
// 데이터는 Supabase RLS 가 운영자(app_metadata.role = admin)에게만 내줌
export const SUPABASE_URL = "https://uglnrulhjplmkmemlriq.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_1LMLOWcbDSkI0TM-ffEt7Q_HrPqYLM0";

// 서버 함수가 세는 API (api_usage_daily.api). navermap 만 앱이 셈(지도는 앱이 네이버를 직접 부름)
export const APIS: { key: string; label: string; vendor: string }[] = [
  { key: "geoapify-search", label: "해외 장소 검색", vendor: "Geoapify" },
  { key: "geoapify-reverse", label: "해외 좌표 → 주소", vendor: "Geoapify" },
  { key: "kakao-search", label: "국내 장소 검색", vendor: "카카오" },
  { key: "naver-geocode", label: "국내 주소 검색", vendor: "네이버 클라우드" },
  { key: "naver-reverse", label: "국내 좌표 → 주소", vendor: "네이버 클라우드" },
  { key: "navermap", label: "지도 연 횟수", vendor: "네이버 지도" },
  { key: "open-meteo", label: "날씨 · 물때", vendor: "Open-Meteo" },
];

// 호출량 칸 (service = api_plans.service). 한도 · 요금제는 여기가 아니라 서버 표 api_plans(../photo_spot_map/supabase/api_plans.sql) 한 곳
export const SERVICES: { service: string; label: string; apis: string[]; note?: string }[] = [
  { service: "geoapify", label: "Geoapify", apis: ["geoapify-search", "geoapify-reverse"] },
  { service: "kakao", label: "카카오", apis: ["kakao-search"] },
  { service: "naver", label: "네이버 주소", apis: ["naver-geocode", "naver-reverse"] },
  { service: "navermap", label: "네이버 지도", apis: ["navermap"], note: "빌드 79부터 · 통계에 동의한 사용자만" },
  { service: "open-meteo", label: "Open-Meteo", apis: ["open-meteo"] },
];

export const DAYS = 31; // 이번 달 합계가 1일부터 다 들어가게
