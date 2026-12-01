import { NextResponse } from "next/server";

import {
  recordLoginHistory,
} from "@/src/lib/login-history";

import {
  authenticateDeviceRequest,
  getDeviceSessions,
} from "@/src/lib/device-sessions";

export const dynamic = "force-dynamic";

// 내 로그인 기록 조회
export async function GET(request: Request) {
  try {
    const { userId, sessionId } =
      await authenticateDeviceRequest(request);

    const devices = await getDeviceSessions(
      userId,
      sessionId
    );

    return NextResponse.json(
      { devices },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    console.error("로그인 기록 조회 오류:", error);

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
      { error: "Failed to load login history" },
      { status: 500 }
    );
  }
}

// 기존 로그인 기록 저장 기능
export async function POST(request: Request) {
  const authorization =
    request.headers.get("authorization") ?? "";

  const token = authorization.startsWith("Bearer ")
    ? authorization.slice(7).trim()
    : "";

  if (!token) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    );
  }

  try {
    await recordLoginHistory({
      accessToken: token,
      loginMethod: "password",
      headers: request.headers,
    });

    return NextResponse.json({
      success: true,
    });
  } catch (error) {
    console.error("로그인 기록 저장 오류:", error);

    return NextResponse.json(
      { error: "Failed to save login history" },
      { status: 500 }
    );
  }
}
