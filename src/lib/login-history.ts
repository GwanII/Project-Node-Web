
import "server-only";

import { supabaseAdmin } from "@/src/lib/supabase-admin";

// 지원하는 로그인 방식
type LoginMethod = "password" | "google";

// JWT에서 Supabase 세션 ID 추출
function getSessionId(accessToken: string): string | null {
  try {
    const payload = accessToken.split(".")[1];

    if (!payload) return null;

    const claims = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    );

    const sessionId = claims.session_id;

    const isValidSessionId =
      typeof sessionId === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId);

    return isValidSessionId ? sessionId : null;
  } catch {
    return null;
  }
}

// User-Agent에서 브라우저 이름 판별
function detectBrowser(userAgent: string): string {
  const ua = userAgent.toLowerCase();

  // 국내 브라우저
  if (/whale\//.test(ua)) return "Naver Whale";
  if (/samsungbrowser\//.test(ua)) return "Samsung Internet";

  // 특수 브라우저
  if (/duckduckgo|ddg\//.test(ua)) return "DuckDuckGo";
  if (/vivaldi\//.test(ua)) return "Vivaldi";
  if (/yabrowser\//.test(ua)) return "Yandex Browser";
  if (/brave\//.test(ua)) return "Brave";
  if (/arc\//.test(ua)) return "Arc";
  if (/ucbrowser|ucweb/.test(ua)) return "UC Browser";
  if (/puffin\//.test(ua)) return "Puffin";
  if (/silk\//.test(ua)) return "Amazon Silk";

  // Opera 계열
  if (/opera gx|oprgx\//.test(ua)) return "Opera GX";
  if (/opios\//.test(ua)) return "Opera iOS";
  if (/opera mini/.test(ua)) return "Opera Mini";
  if (/opera mobi/.test(ua)) return "Opera Mobile";
  if (/opr\/|opera\//.test(ua)) return "Opera";

  // Edge 계열
  if (/edgios\//.test(ua)) return "Edge iOS";
  if (/edga\//.test(ua)) return "Edge Android";
  if (/edg\//.test(ua)) return "Edge";
  if (/edge\//.test(ua)) return "Edge Legacy";

  // Firefox 계열
  if (/focus\//.test(ua)) return "Firefox Focus";
  if (/fxios\//.test(ua)) return "Firefox iOS";
  if (/fennec\//.test(ua)) return "Firefox Android";
  if (/firefox\//.test(ua)) return "Firefox";

  // Chrome 및 Safari
  if (/crios\//.test(ua)) return "Chrome iOS";
  if (/chromium\//.test(ua)) return "Chromium";
  if (/chrome\//.test(ua)) return "Chrome";
  if (/safari\//.test(ua)) return "Safari";

  return "Unknown";
}

// User-Agent를 분석하여 접속 환경 확인
function detectDevice(userAgent: string) {
  const ua = userAgent.toLowerCase();

  // 태블릿 여부 확인
  const tablet =
    /ipad|tablet|kindle|silk|playbook/.test(ua) ||
    (/android/.test(ua) && !/mobile/.test(ua));

  // 모바일 여부 확인
  const mobile =
    !tablet &&
    /iphone|ipod|android|mobile/.test(ua);

  // 기기 종류 구분
  const device_type = tablet
    ? "tablet"
    : mobile
      ? "mobile"
      : ua
        ? "desktop"
        : "unknown";

  // 운영체제 구분
  let os_name = "Unknown";

  if (/ipad/.test(ua)) os_name = "iPadOS";
  else if (/iphone|ipod/.test(ua)) os_name = "iOS";
  else if (/android/.test(ua)) os_name = "Android";
  else if (/windows/.test(ua)) os_name = "Windows";
  else if (/mac os|macintosh/.test(ua)) os_name = "macOS";
  else if (/linux/.test(ua)) os_name = "Linux";

  // 브라우저 구분
  const browser_name = detectBrowser(userAgent);

  return {
    device_type,
    os_name,
    browser_name,
  };
}

// HTTP 요청 헤더에서 클라이언트 IP 추출
function getClientIp(headers: Headers): string | null {
  // 프록시가 전달한 IP 목록
  const forwarded = headers.get("x-forwarded-for");

  // 여러 IP가 있다면 첫 번째 값을 사용
  const ip = (
    forwarded?.split(",")[0] ??
    headers.get("x-real-ip") ??
    ""
  ).trim();

  if (
    !ip ||
    ip.length > 45 ||
    !/^[0-9a-fA-F:.]+$/.test(ip)
  ) {
    return null;
  }

  return ip;
}

// 로그인 성공 기록을 Supabase DB에 저장
export async function recordLoginHistory({
  accessToken,
  loginMethod,
  headers,
}: {
  accessToken: string;
  loginMethod: LoginMethod;
  headers: Headers;
}) {
  // 1. Supabase Auth에서 실제 사용자 인증
  const {
    data: { user },
    error: authError,
  } = await supabaseAdmin.auth.getUser(accessToken);

  if (authError || !user) {
    throw new Error("Unauthorized");
  }

  // 2. 인증 토큰에서 세션 ID 추출
  const auth_session_id = getSessionId(accessToken);

  if (!auth_session_id) {
    throw new Error("Missing session_id claim");
  }

  // 3. 브라우저 User-Agent 가져오기
  const user_agent = (
    headers.get("user-agent") ?? ""
  ).slice(0, 2048);

  // 기기 종류, OS, 브라우저 분석
  const device = detectDevice(user_agent);

  // 4~5. IP 및 로그인 정보를 DB에 저장
  const { error } = await supabaseAdmin
    .from("login_history")
    .insert({
      user_id: user.id,
      login_method: loginMethod,
      auth_session_id,
      user_agent,
      ip_address: getClientIp(headers),

      // device_type, os_name, browser_name
      ...device,
    });

  // 23505: PostgreSQL UNIQUE 제약 조건 위반
  // 같은 세션이 이미 기록된 경우에는 무시
  if (error && error.code !== "23505") {
    throw error;
  }
}
