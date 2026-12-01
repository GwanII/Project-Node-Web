//로그아웃된 기록을 일괄 삭제하는 API
import { NextResponse } from "next/server";

import { supabaseAdmin } from "@/src/lib/supabase-admin";

import {
  authenticateDeviceRequest,
  getExistingAuthSessionIds,
} from "@/src/lib/device-sessions";

export const dynamic = "force-dynamic";

type HistoryRow = {
  id: string;
  auth_session_id: string | null;
};

export async function DELETE(request: Request) {
  try {
    const { userId, sessionId } =
      await authenticateDeviceRequest(request);

    const { data, error } = await supabaseAdmin
      .from("login_history")
      .select("id, auth_session_id")
      .eq("user_id", userId);

    if (error) {
      throw error;
    }

    const rows = (data ?? []) as HistoryRow[];

    const existingSessionIds =
      await getExistingAuthSessionIds(userId);

    const deletableIds = rows
      .filter((row) => {
        const targetSessionId = row.auth_session_id;

        return (
          targetSessionId !== null &&
          targetSessionId !== sessionId &&
          !existingSessionIds.has(targetSessionId)
        );
      })
      .map((row) => row.id);

    if (deletableIds.length === 0) {
      return NextResponse.json({
        success: true,
        deletedCount: 0,
      });
    }

    const { data: deleted, error: deleteError } =
      await supabaseAdmin
        .from("login_history")
        .delete()
        .eq("user_id", userId)
        .in("id", deletableIds)
        .select("id");

    if (deleteError) {
      throw deleteError;
    }

    return NextResponse.json({
      success: true,
      deletedCount: deleted?.length ?? 0,
    });
  } catch (error) {
    console.error("로그인 기록 일괄 삭제 오류:", error);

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
      {
        error: "Failed to clean up login history",
      },
      { status: 500 }
    );
  }
}
