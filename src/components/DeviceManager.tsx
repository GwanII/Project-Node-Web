
"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { supabase } from "@/src/lib/supabase";

type DeviceStatus = "current" | "session_exists" | "session_missing";
type ConfirmAction = "logout" | "delete-one" | "delete-all";

type DeviceSession = {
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

type ConfirmDialog = {
  action: ConfirmAction;
  historyId?: string;
  title: string;
  description: string;
  confirmText: string;
};

type ToastMessage = {
  id: number;
  title: string;
  description?: string;
};

export default function DeviceManager() {
  const [devices, setDevices] = useState<DeviceSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<ConfirmDialog | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState("");

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);

  // 토스트 알림 표시
  const showToast = useCallback((title: string, description?: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);

    setToast({
      id: Date.now(),
      title,
      description,
    });

    toastTimer.current = setTimeout(() => {
      setToast(null);
      toastTimer.current = null;
    }, 4000);
  }, []);

  // 컴포넌트 종료 시 타이머 정리
  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  // 모달이 열리면 확인 버튼에 포커스
  useEffect(() => {
    if (!dialog) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const timer = setTimeout(() => {
      confirmButtonRef.current?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        setDialog(null);
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      clearTimeout(timer);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [dialog, busy]);

  // Access Token 조회
  const getAccessToken = async () => {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError || !session?.access_token) {
      throw new Error("로그인 세션을 확인할 수 없습니다.");
    }

    return session.access_token;
  };

  // 기기 목록 조회
  const loadDevices = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const token = await getAccessToken();

      const response = await fetch("/api/login-history", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error("기기 목록 조회에 실패했습니다.");
      }

      const result = await response.json();
      setDevices(result.devices ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "알 수 없는 오류가 발생했습니다."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  // 기기 종류 기본 이름 (노트북은 브라우저만으로 자동 판별 불가)
  const defaultDeviceName = (type: string) => {
    if (type === "mobile") return "Phone";
    if (type === "tablet") return "Tablet";
    if (type === "desktop") return "Desktop";
    return "Unknown Device";
  };

  // 기기 이름 편집 시작
  const startEditing = (device: DeviceSession) => {
    setEditingId(device.id);
    setNameDraft(device.device_name ?? "");
    setError(null);
  };

  // 기기 이름 저장 (공백 입력 시 자동 분류 이름으로 복원)
  const saveDeviceName = async (historyId: string) => {
    const name = nameDraft.trim();
    if (name.length > 30) {
      setError("기기 이름은 30자 이내로 입력해 주세요.");
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const token = await getAccessToken();
      const response = await fetch(`/api/login-history/${historyId}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ device_name: name }),
      });

      if (!response.ok) {
        if (response.status === 404) {
          throw new Error("해당 로그인 기록을 찾을 수 없습니다.");
        }
        throw new Error("기기 이름 저장에 실패했습니다.");
      }

      const result = await response.json();
      setDevices((prev) => prev.map((device) =>
        device.id === historyId
          ? { ...device, device_name: result.device.device_name }
          : device
      ));
      setEditingId(null);
      showToast("기기 이름을 저장했습니다.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "기기 이름 저장 중 오류가 발생했습니다.");
    } finally {
      setBusy(false);
    }
  };

  // 다른 기기 모두 로그아웃 확인 모달
  const requestLogout = () => {
    setDialog({
      action: "logout",
      title: "다른 기기 모두 로그아웃",
      description:
        "현재 브라우저를 제외한 모든 기기에서 로그아웃할까요?\n" +
        "다른 기기에서는 다시 로그인해야 할 수 있습니다.",
      confirmText: "로그아웃",
    });
  };

  // 개별 기록 삭제 확인 모달
  const requestDeleteDevice = (historyId: string) => {
    setDialog({
      action: "delete-one",
      historyId,
      title: "로그인 기록 삭제",
      description:
        "선택한 로그인 기록을 영구 삭제할까요?\n" +
        "삭제한 기록은 복구할 수 없습니다.",
      confirmText: "기록 삭제",
    });
  };

  // 종료된 기록 전체 삭제 확인 모달
  const requestDeleteAll = () => {
    setDialog({
      action: "delete-all",
      title: "종료된 기록 전체 삭제",
      description:
        "세션 종료가 확인된 로그인 기록을 모두 삭제할까요?\n" +
        "삭제한 기록은 복구할 수 없습니다.",
      confirmText: "전체 삭제",
    });
  };

  // 다른 기기 모두 로그아웃 실행
  const logoutOtherDevices = async () => {
    const { error: signOutError } = await supabase.auth.signOut({
      scope: "others",
    });

    if (signOutError) throw signOutError;

    await loadDevices();

    showToast(
      "다른 기기 로그아웃 요청이 완료되었습니다.",
      "이미 발급된 Access Token은 만료 전까지 유효할 수 있습니다."
    );
  };

  // 개별 기록 삭제 실행
  const deleteDevice = async (historyId: string) => {
    const token = await getAccessToken();

    const response = await fetch(
      `/api/login-history/${historyId}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    if (!response.ok) {
      if (response.status === 409) {
        throw new Error(
          "세션 종료가 확인되지 않아 삭제할 수 없습니다."
        );
      }

      throw new Error("로그인 기록 삭제에 실패했습니다.");
    }

    await loadDevices();
    showToast("로그인 기록을 삭제했습니다.");
  };

  // 종료된 기록 전체 삭제 실행
  const deleteAllLoggedOut = async () => {
    const token = await getAccessToken();

    const response = await fetch(
      "/api/login-history/cleanup",
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    if (!response.ok) {
      throw new Error("기록 일괄 삭제에 실패했습니다.");
    }

    const result = await response.json();

    await loadDevices();
    showToast(`${result.deletedCount}건의 기록을 삭제했습니다.`);
  };

  // 모달 확인 버튼 처리
  const handleConfirm = async () => {
    if (!dialog || busy) return;

    const selectedAction = dialog;

    setBusy(true);
    setError(null);

    try {
      if (selectedAction.action === "logout") {
        await logoutOtherDevices();
      } else if (
        selectedAction.action === "delete-one" &&
        selectedAction.historyId
      ) {
        await deleteDevice(selectedAction.historyId);
      } else if (selectedAction.action === "delete-all") {
        await deleteAllLoggedOut();
      }

      setDialog(null);
    } catch (err) {
      setDialog(null);
      setError(
        err instanceof Error
          ? err.message
          : "요청 처리 중 오류가 발생했습니다."
      );
    } finally {
      setBusy(false);
    }
  };

  const formatDate = (value: string) => {
    return new Date(value).toLocaleString("ko-KR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const statusLabel = (status: DeviceStatus) => {
    switch (status) {
      case "current":
        return "현재 브라우저";
      case "session_exists":
        return "세션 기록 존재";
      case "session_missing":
        return "세션 행 없음";
    }
  };

  const hasDeletableDevices = devices.some(
    (device) => device.can_delete
  );

  return (
    <>
      <section
        className="rounded-2xl border bg-white p-5 shadow-sm"
        style={{ borderColor: "#A5B8FF" }}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">
              내 기기 관리
            </h2>

            <p className="mt-1 text-sm text-gray-500">
              로그인한 브라우저와 세션 기록을 관리합니다.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadDevices()}
            disabled={loading || busy}
            className="rounded-lg border px-3 py-2 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50"
          >
            새로고침
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-600"
          >
            {error}
          </div>
        )}

        {loading ? (
          <p className="py-6 text-center text-sm text-gray-500">
            기기 정보를 불러오는 중입니다.
          </p>
        ) : devices.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">
            저장된 로그인 기록이 없습니다.
          </p>
        ) : (
          <div className="divide-y divide-gray-100">
            {devices.map((device) => (
              <div
                key={device.id}
                className="flex flex-wrap items-center justify-between gap-3 py-4"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-xl">
                    {device.device_type === "mobile"
                      ? "📱"
                      : device.device_type === "tablet"
                        ? "▣"
                        : "💻"}
                  </div>

                  <div className="min-w-0">
                    {editingId === device.id ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          maxLength={30}
                          value={nameDraft}
                          onChange={(event) => setNameDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") void saveDeviceName(device.id);
                            if (event.key === "Escape") setEditingId(null);
                          }}
                          placeholder={defaultDeviceName(device.device_type)}
                          aria-label="기기 이름"
                          disabled={busy}
                          className="w-48 rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-900 focus:border-indigo-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void saveDeviceName(device.id)}
                          disabled={busy}
                          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs text-white hover:bg-indigo-700 disabled:opacity-50"
                        >
                          저장
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          disabled={busy}
                          className="rounded-lg border px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                        >
                          취소
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-gray-900">
                          {device.device_name || defaultDeviceName(device.device_type)}
                        </p>
                        <button
                          type="button"
                          onClick={() => startEditing(device)}
                          disabled={busy}
                          aria-label="기기 이름 수정"
                          title="기기 이름 수정"
                          className="rounded-md px-1.5 py-1 text-xs text-gray-500 hover:bg-gray-100 hover:text-indigo-600 disabled:opacity-50"
                        >
                          ✎
                        </button>
                      </div>
                    )}

                    <p className="mt-1 text-xs text-gray-500">
                      {defaultDeviceName(device.device_type)} · {device.os_name ?? "알 수 없는 OS"} · {device.browser_name ?? "알 수 없는 브라우저"}
                    </p>

                    <p className="mt-1 text-xs text-gray-400">
                      로그인: {formatDate(device.logged_in_at)}
                    </p>

                    <span
                      className={
                        "mt-2 inline-block rounded-full px-2 py-1 text-xs " +
                        (device.status === "current"
                          ? "bg-green-50 text-green-700"
                          : device.status === "session_missing"
                            ? "bg-gray-100 text-gray-600"
                            : "bg-indigo-50 text-indigo-700")
                      }
                    >
                      {statusLabel(device.status)}
                    </span>
                  </div>
                </div>

                {device.can_delete && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => requestDeleteDevice(device.id)}
                    className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-600 hover:bg-red-50 disabled:opacity-50"
                  >
                    기록 삭제
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
          <button
            type="button"
            onClick={requestLogout}
            disabled={busy || loading}
            className="rounded-lg border border-indigo-300 px-4 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
          >
            다른 기기 모두 로그아웃
          </button>

          <button
            type="button"
            onClick={requestDeleteAll}
            disabled={busy || loading || !hasDeletableDevices}
            className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50"
          >
            종료된 기록 전체 삭제
          </button>
        </div>

        <p className="mt-4 text-xs leading-5 text-gray-400">
          세션 행 존재 여부는 실제 온라인 상태와 다를 수 있습니다.
          로그아웃 요청 후에도 세션 정보가 남아 있으면 기록 삭제가
          제한될 수 있습니다.
        </p>
      </section>

      {/* 실행 전 확인 모달 */}
      {dialog && (
        <div
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) {
              setDialog(null);
            }
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="device-dialog-title"
            aria-describedby="device-dialog-description"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-indigo-50 text-xl text-indigo-600">
              {dialog.action === "logout" ? "↪" : "!"}
            </div>

            <h3
              id="device-dialog-title"
              className="text-lg font-semibold text-gray-900"
            >
              {dialog.title}
            </h3>

            <p
              id="device-dialog-description"
              className="mt-3 whitespace-pre-line text-sm leading-6 text-gray-600"
            >
              {dialog.description}
            </p>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDialog(null)}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50"
              >
                취소
              </button>

              <button
                ref={confirmButtonRef}
                type="button"
                disabled={busy}
                onClick={() => void handleConfirm()}
                className={
                  "rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50 " +
                  (dialog.action === "logout"
                    ? "bg-indigo-600 hover:bg-indigo-700"
                    : "bg-red-600 hover:bg-red-700")
                }
              >
                {busy ? "처리 중..." : dialog.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 실행 완료 토스트 */}
      {toast && (
        <div
          key={toast.id}
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-[1100] w-[calc(100%-3rem)] max-w-sm rounded-xl border border-gray-200 bg-white p-4 shadow-xl"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-600">
              ✓
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-gray-900">
                {toast.title}
              </p>

              {toast.description && (
                <p className="mt-1 text-xs leading-5 text-gray-500">
                  {toast.description}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="알림 닫기"
              className="text-lg leading-none text-gray-400 hover:text-gray-700"
            >
              ×
            </button>
          </div>
        </div>
      )}
    </>
  );
}
