
import "server-only";

import { supabaseAdmin } from "@/src/lib/supabase-admin";

export type DeviceStatus =
  | "current"
  | "session_exists"
  | "session_missing";

export type DeviceSession = {
  id: string;
  auth_session_id: string | null;
  logged_in_at: string;
  login_method: string;
  device_name: string | null;
  device_type: string;
  os_name: string | null;
  browser_name: string | null;
  is_logged_out: boolean;
  is_current_session: boolean;
  status: DeviceStatus;
  can_delete: boolean;
};

type LoginHistoryRow = {
  id: string;
  auth_session_id: string | null;
  logged_in_at: string;
  login_method: string;
  device_name: string | null;
  device_type: string;
  os_name: string | null;
  browser_name: string | null;
  is_logged_out: boolean;
};

type AuthSessionRow = {
  session_id: string;
};

// JWT에서 Supabase 세션 ID 추출
export function getSessionIdFromToken(
  accessToken: string
): string | null {
  try {
    const parts = accessToken.split(".");

    if (parts.length !== 3) {
      return null;
    }

    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8")
    );

    const sessionId = payload.session_id;

    if (typeof sessionId !== "string") {
      return null;
    }

    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!uuidRegex.test(sessionId)) {
      return null;
    }

    return sessionId;
  } catch {
    return null;
  }
}

// API 요청 사용자 인증
export async function authenticateDeviceRequest(
  request: Request
) {
  const authorization =
    request.headers.get("authorization") ?? "";

  const match = /^Bearer\s+(.+)$/i.exec(authorization);

  if (!match) {
    throw new Error("UNAUTHORIZED");
  }

  const accessToken = match[1].trim();

  const {
    data: { user },
    error,
  } = await supabaseAdmin.auth.getUser(accessToken);

  if (error || !user) {
    throw new Error("UNAUTHORIZED");
  }

  const sessionId = getSessionIdFromToken(accessToken);

  if (!sessionId) {
    throw new Error("INVALID_SESSION");
  }

  return {
    userId: user.id,
    sessionId,
  };
}

// Supabase Auth 세션 행 조회
export async function getExistingAuthSessionIds(
  userId: string
): Promise<Set<string>> {
  const { data, error } = await supabaseAdmin.rpc(
    "admin_list_auth_session_ids",
    {
      p_user_id: userId,
    }
  );

  if (error) {
    console.error(
      "Auth 세션 조회 실패:",
      error
    );

    throw new Error("SESSION_LOOKUP_FAILED");
  }

  const rows = (data ?? []) as AuthSessionRow[];

  return new Set(
    rows.map((row) => row.session_id)
  );
}

// 로그인 기록과 Supabase Auth 세션 비교
export async function getDeviceSessions(
  userId: string,
  currentSessionId: string
): Promise<DeviceSession[]> {
  // 1. 사용자 로그인 기록 조회
  const { data, error } = await supabaseAdmin
    .from("login_history")
    .select(
      [
        "id",
        "auth_session_id",
        "logged_in_at",
        "login_method",
        "device_name",
        "device_type",
        "os_name",
        "browser_name",
        "is_logged_out",
      ].join(",")
    )
    .eq("user_id", userId)
    .order("logged_in_at", {
      ascending: false,
    });

  if (error) {
    console.error(
      "로그인 기록 조회 실패:",
      error
    );

    throw new Error("HISTORY_LOOKUP_FAILED");
  }

  // 2. Supabase Auth 세션 ID 목록 조회
  const existingSessionIds =
    await getExistingAuthSessionIds(userId);

  const rows =
    (data ?? []) as unknown as LoginHistoryRow[];

  // 3. 로그인 기록과 세션 정보 비교
  return rows.map((row) => {
    const isCurrent =
      row.auth_session_id === currentSessionId;

    const sessionExists =
      row.auth_session_id !== null &&
      existingSessionIds.has(row.auth_session_id);

    // 4. 기기 상태 결정
    const status: DeviceStatus = isCurrent
      ? "current"
      : sessionExists
        ? "session_exists"
        : "session_missing";

    return {
      ...row,
      is_current_session: isCurrent,
      status,

      // 현재 세션이 아니고,
      // Auth 세션 행이 존재하지 않는 기록만 삭제 허용
      can_delete:
        !isCurrent &&
        row.auth_session_id !== null &&
        !sessionExists,
    };
  });
}
