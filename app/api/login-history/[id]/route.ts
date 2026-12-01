// 로그인 기록 개별 삭제 및 기기 이름 변경 API
import { NextResponse } from "next/server";

import { supabaseAdmin } from "@/src/lib/supabase-admin";

import {
  authenticateDeviceRequest,
  getExistingAuthSessionIds,
} from "@/src/lib/device-sessions";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 로그인 기록별 사용자 지정 기기 이름 변경
export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { userId } = await authenticateDeviceRequest(request);
    const { id } = await context.params;

    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: "Invalid history ID" }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    if (!body || typeof body !== "object" || !("device_name" in body)) {
      return NextResponse.json({ error: "Missing device_name" }, { status: 400 });
    }

    const value = (body as { device_name: unknown }).device_name;
    if (typeof value !== "string") {
      return NextResponse.json({ error: "Invalid device_name" }, { status: 400 });
    }

    const name = value.trim();
    if (Array.from(name).length > 30 || name.length > 30) {
      return NextResponse.json({ error: "Device name too long" }, { status: 400 });
    }

    // 본인 기록만 수정. 빈 문자열이면 사용자 지정 이름 해제
    const { data, error } = await supabaseAdmin
      .from("login_history")
      .update({ device_name: name || null })
      .eq("id", id)
      .eq("user_id", userId)
      .select("id, device_name")
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return NextResponse.json({ error: "History not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, device: data });
  } catch (error) {
    console.error("기기 이름 변경 오류:", error);

    if (error instanceof Error &&
        (error.message === "UNAUTHORIZED" || error.message === "INVALID_SESSION")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    return NextResponse.json({ error: "Failed to update device name" }, { status: 500 });
  }
}

// 세션 행이 존재하지 않는 로그인 기록만 삭제
export async function DELETE(
  request: Request,
  context: RouteContext
) {
  try {
    const { userId, sessionId } =
      await authenticateDeviceRequest(request);

    const { id } = await context.params;

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        id
      )
    ) {
      return NextResponse.json(
        { error: "Invalid history ID" },
        { status: 400 }
      );
    }

    // 본인 기록만 조회
    const { data: history, error: historyError } =
      await supabaseAdmin
        .from("login_history")
        .select("id, auth_session_id")
        .eq("id", id)
        .eq("user_id", userId)
        .maybeSingle();

    if (historyError) {
      throw historyError;
    }

    if (!history) {
      return NextResponse.json(
        { error: "History not found" },
        { status: 404 }
      );
    }

    // 현재 브라우저 삭제 방지
    if (history.auth_session_id === sessionId) {
      return NextResponse.json(
        { error: "Cannot delete current session" },
        { status: 403 }
      );
    }

    // 세션 ID가 없는 기록은 안전하게 판단할 수 없음
    if (!history.auth_session_id) {
      return NextResponse.json(
        { error: "Session status cannot be verified" },
        { status: 409 }
      );
    }

    // 실제 Auth 세션 행 확인
    const existingSessionIds =
      await getExistingAuthSessionIds(userId);

    if (
      existingSessionIds.has(history.auth_session_id)
    ) {
      return NextResponse.json(
        { error: "Auth session still exists" },
        { status: 409 }
      );
    }

    // 종료 확인된 기록만 삭제
    const { data: deleted, error: deleteError } =
      await supabaseAdmin
        .from("login_history")
        .delete()
        .eq("id", id)
        .eq("user_id", userId)
        .eq("auth_session_id", history.auth_session_id)
        .select("id");

    if (deleteError) {
      throw deleteError;
    }

    if (!deleted || deleted.length === 0) {
      return NextResponse.json(
        { error: "History was not deleted" },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      deletedId: id,
    });
  } catch (error) {
    console.error("로그인 기록 삭제 오류:", error);

    if (
      error instanceof Error &&
      (
        error.message === "UNAUTHORIZED" ||
        error.message === "INVALID_SESSION"
      )
    ) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    return NextResponse.json(
      { error: "Failed to delete login history" },
      { status: 500 }
    );
  }
}
