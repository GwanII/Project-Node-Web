"use client";

import React, { useEffect, useRef, useState } from "react";
import { X, ArrowLeft, Sparkles, CalendarDays, CalendarPlus } from "lucide-react";
import { supabase } from "@/src/lib/supabase";

interface AssistantEvent {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  color: string;
  sortOrder?: number;
}

interface TeamMember {
  id: string;
  name: string;
}

interface AvailabilityRow {
  id: string;
  user_id: string;
  date_str: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  calendarId: string;
  currentUserId?: string;
  events: AssistantEvent[];
  colorOptions: string[];
  teamMembers: TeamMember[];
  allAvailabilities: AvailabilityRow[];
  canEdit: boolean;
  initialDate?: string | null;
  viewYear: number;
  viewMonth: number;
  onEventsCreated: (added: AssistantEvent[]) => void;
}

type View = "home" | "summary-scope" | "summary-result" | "create-input" | "create-result";
type ScopeMode = "month" | "date";
type EventStatus = "oneday" | "start" | "end" | "ongoing" | "all" | "before" | "after" | "within";

type MonthGroup = "upcoming" | "longterm" | "ended";

interface SummaryEvent {
  no: number;
  title: string;
  startDate: string;
  endDate: string;
  status: EventStatus;
  group: MonthGroup | null;
  dday: number | null;
  note: string | null;
}

type SummaryAvailability =
  | { kind: "date"; totalMembers: number; allAvailable: boolean; availableMembers: string[] }
  | { kind: "period"; totalMembers: number; count: number; datesText: string }
  | null;

interface SummaryResult {
  scope: ScopeMode;
  overview: string;
  events: SummaryEvent[];
  totalEvents: number;
  memos: { items: { text: string; eventTitle: string | null }[]; moreCount: number };
  availability: SummaryAvailability;
  aiFailed: boolean;
  title: string;
}

interface ParsedEvent {
  title: string;
  startDate: string;
  endDate: string;
  colorIndex: number;
}

interface MemoRow {
  title: string;
  content: string;
  date_str: string;
}

interface EventRow {
  id: string;
  title: string;
  start_date: string;
  end_date: string;
  color: string;
  sort_order: number | null;
}


const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
// 묶음별로 처음에 보여 줄 개수 (장기 일정은 제한 없이 항상 전부 표시)
const MAX_VISIBLE_EVENTS = 5;
const MAX_UPCOMING_VISIBLE = 5;
const MAX_ENDED_VISIBLE = 3;

const pad = (n: number) => String(n).padStart(2, "0");

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const parseYMD = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return { y, m, d };
};

const weekdayLabel = (s: string) => {
  const { y, m, d } = parseYMD(s);
  return WEEKDAYS[new Date(y, m - 1, d).getDay()];
};

const shortDate = (s: string) => {
  const { m, d } = parseYMD(s);
  return `${m}/${d}`;
};

const periodLabel = (start: string, end: string) =>
  start === end ? shortDate(start) : `${shortDate(start)}~${shortDate(end)}`;

const MONTH_STATUS_LABEL: Partial<Record<EventStatus, string>> = {
  all: "월 전체 진행",
  before: "이전부터 이어짐",
  after: "다음 달로 이어짐",
};

type DateGroup = "oneday" | "end" | "start" | "ongoing";

const dateGroupOf = (status: EventStatus): DateGroup => {
  if (status === "end") return "end";
  if (status === "start") return "start";
  if (status === "ongoing") return "ongoing";
  return "oneday";
};

// 날짜별 요약 순서: 하루 일정 -> 이 날 종료 -> 이 날 시작 -> 진행 중
const DATE_GROUP_LABEL: Record<DateGroup, string> = {
  oneday: "하루 일정",
  end: "이 날 종료",
  start: "이 날 시작",
  ongoing: "진행 중",
};

// 월간 요약
const MONTH_GROUP_LABEL: Record<MonthGroup, string> = {
  upcoming: "마감 임박순",
  longterm: "장기 일정",
  ended: "마감 지난 일정",
};

const ddayLabel = (dday: number) =>
  dday < 0 ? `마감 ${-dday}일 지남` : dday === 0 ? "오늘 마감" : `D-${dday}`;

// API 호출
async function callApi<T>(body: object): Promise<{ data?: T; error?: string }> {
  try {
    const res = await fetch("/api/calendar-ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    const raw = await res.text();
    let json: { error?: string } & Record<string, unknown> = {};

    try {
      json = raw ? JSON.parse(raw) : {};
    } catch {
      return { error: `서버 응답이 JSON이 아닙니다 (상태 코드: ${res.status})` };
    }

    if (!res.ok) {
      return { error: json.error || `요청에 실패했습니다. (상태 코드: ${res.status})` };
    }
    return { data: json as unknown as T };
  } catch (err) {
    console.error("calendar-ai 요청 실패:", err);
    return { error: "네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요." };
  }
}

export default function AiScheduleAssistant({
  open,
  onClose,
  calendarId,
  currentUserId,
  events,
  colorOptions,
  teamMembers,
  allAvailabilities,
  canEdit,
  initialDate,
  viewYear,
  viewMonth,
  onEventsCreated,
}: Props) {
  const [view, setView] = useState<View>("home");

  // 일정 요약
  const [scopeMode, setScopeMode] = useState<ScopeMode>("month");
  const [pickYear, setPickYear] = useState<number>(viewYear);
  const [pickMonth, setPickMonth] = useState<number>(viewMonth + 1);
  const [pickDate, setPickDate] = useState<string>(todayStr());
  const [summary, setSummary] = useState<SummaryResult | null>(null);
  const [showAllEvents, setShowAllEvents] = useState<boolean>(false);
  const [showAllUpcoming, setShowAllUpcoming] = useState<boolean>(false);
  const [showAllEnded, setShowAllEnded] = useState<boolean>(false);

  // 일정 자동 생성
  const [createText, setCreateText] = useState<string>("");
  const [parsed, setParsed] = useState<ParsedEvent[]>([]);
  const [notice, setNotice] = useState<string>("");
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // 공통
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>("");

  // 화면을 이동한 뒤 늦게 도착한 응답이 화면을 덮어쓰지 않도록 요청 번호로 구분
  const reqRef = useRef<number>(0);

  // AI 응답이 오래 걸리면 안내 문구를 보여 줌 (8초 이상)
  const [isSlow, setIsSlow] = useState<boolean>(false);
  useEffect(() => {
    if (!isLoading) return;
    const timer = setTimeout(() => setIsSlow(true), 8000);
    return () => {
      clearTimeout(timer);
      setIsSlow(false);
    };
  }, [isLoading]);

  // 비서를 열 때마다 처음 화면(카드 2개)으로 초기화
  useEffect(() => {
    if (!open) return;
    reqRef.current += 1;
    setView("home");
    setScopeMode("month");
    setPickYear(viewYear);
    setPickMonth(viewMonth + 1);
    setPickDate(initialDate || todayStr());
    setSummary(null);
    setShowAllEvents(false);
    setShowAllUpcoming(false);
    setShowAllEnded(false);
    setCreateText("");
    setParsed([]);
    setNotice("");
    setIsLoading(false);
    setIsSaving(false);
    setErrorMsg("");
  }, [open]);

  if (!open) return null;

  const moveTo = (next: View) => {
    reqRef.current += 1; // 진행 중이던 요청 결과는 버림
    setIsLoading(false);
    setErrorMsg("");
    setView(next);
  };

  const handleBack = () => {
    if (view === "summary-scope" || view === "create-input") moveTo("home");
    else if (view === "summary-result") moveTo("summary-scope");
    else if (view === "create-result") moveTo("create-input");
  };

  // 일정 요약
  const isAllAvail = (dateStr: string) =>
    teamMembers.length > 0 &&
    teamMembers.every((mem) =>
      allAvailabilities.some((a) => a.date_str === dateStr && a.user_id === mem.id)
    );

  const handleGenerateSummary = async () => {
    if (isLoading) return;

    let rangeStart: string;
    let rangeEnd: string;
    let title: string;
    const monthDates: string[] = [];

    if (scopeMode === "month") {
      const lastDay = new Date(pickYear, pickMonth, 0).getDate();
      rangeStart = `${pickYear}-${pad(pickMonth)}-01`;
      rangeEnd = `${pickYear}-${pad(pickMonth)}-${pad(lastDay)}`;
      title = `${pickYear}년 ${pickMonth}월 일정`;
      for (let d = 1; d <= lastDay; d++) {
        monthDates.push(`${pickYear}-${pad(pickMonth)}-${pad(d)}`);
      }
    } else {
      if (!pickDate) {
        setErrorMsg("날짜를 선택해 주세요.");
        return;
      }
      rangeStart = pickDate;
      rangeEnd = pickDate;
      const { m, d } = parseYMD(pickDate);
      title = `${m}월 ${d}일 (${weekdayLabel(pickDate)}) 일정`;
    }

    const myReq = ++reqRef.current;
    setIsLoading(true);
    setErrorMsg("");

    try {
      // 범위와 겹치는 일정을 모두 포함 (시작일/종료일만 보지 않음)
      const targetEvents = events
        .filter((evt) => evt.startDate <= rangeEnd && evt.endDate >= rangeStart)
        .map((evt) => ({
          title: evt.title,
          startDate: evt.startDate,
          endDate: evt.endDate,
        }));

      // 범위 안의 메모 조회
      const { data: memoRows, error: memoError } = await supabase
        .from("cal_memos")
        .select("title, content, date_str")
        .eq("calendar_id", calendarId)
        .gte("date_str", rangeStart)
        .lte("date_str", rangeEnd)
        .order("date_str", { ascending: true })
        .order("created_at", { ascending: true });

      if (memoError) {
        console.error("AI 요약용 메모 조회 실패:", memoError);
        if (myReq === reqRef.current) setErrorMsg("메모를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
        return;
      }

      const memos = ((memoRows || []) as MemoRow[]).map((m) => ({
        title: m.title,
        content: m.content,
        dateStr: m.date_str,
      }));

      // 참여 가능 정보 (날짜별: 가능한 사람 + 전원 여부 / 월간: 전원 참여 가능한 날짜 목록)
      const availability =
        scopeMode === "date"
          ? {
              totalMembers: teamMembers.length,
              availableMembers: teamMembers
                .filter((mem) =>
                  allAvailabilities.some(
                    (a) => a.date_str === rangeStart && a.user_id === mem.id
                  )
                )
                .map((mem) => mem.name),
              allAvailable: isAllAvail(rangeStart),
            }
          : {
              totalMembers: teamMembers.length,
              allAvailableDates: monthDates.filter(isAllAvail),
            };

      const result = await callApi<Omit<SummaryResult, "title">>({
        action: "summarize",
        scope: scopeMode,
        targetLabel: title,
        rangeStart,
        rangeEnd,
        events: targetEvents,
        memos,
        availability,
        today: todayStr(), // 월간 요약에서 마감 임박순으로 정렬
      });

      if (myReq !== reqRef.current) return;

      if (result.error || !result.data) {
        setErrorMsg(result.error ?? "일정 요약에 실패했습니다.");
        return;
      }

      setSummary({ ...result.data, title });
      setShowAllEvents(false);
      setShowAllUpcoming(false);
      setShowAllEnded(false);
      setView("summary-result");
    } finally {
      if (myReq === reqRef.current) setIsLoading(false);
    }
  };

  // 일정 자동 생성
  const handleGenerateEvents = async () => {
    const text = createText.trim();
    if (!text || isLoading) return;

    const myReq = ++reqRef.current;
    setIsLoading(true);
    setErrorMsg("");

    try {
      // 오늘 날짜는 브라우저 기준으로 보내서 "내일", "다음 주 금요일" 같은 표현을 정확히 해석
      const result = await callApi<{ events?: ParsedEvent[]; notice?: string }>({
        action: "assist",
        forceIntent: "create",
        text,
        today: todayStr(),
      });

      if (myReq !== reqRef.current) return;

      if (result.error || !result.data?.events?.length) {
        setErrorMsg(result.error ?? "일정으로 등록할 내용을 찾지 못했어요.");
        return;
      }

      setParsed(result.data.events);
      setNotice(result.data.notice ?? "");
      setView("create-result");
    } finally {
      if (myReq === reqRef.current) setIsLoading(false);
    }
  };

  const updateParsed = (index: number, patch: Partial<ParsedEvent>) => {
    setParsed((prev) => prev.map((evt, i) => (i === index ? { ...evt, ...patch } : evt)));
  };

  const removeParsed = (index: number) => {
    setParsed((prev) => prev.filter((_, i) => i !== index));
  };

  const handleRegisterEvents = async () => {
    if (!canEdit || isSaving || parsed.length === 0) return;

    for (const evt of parsed) {
      if (!evt.title.trim()) {
        setErrorMsg("일정 이름을 입력해 주세요.");
        return;
      }
      if (!evt.startDate || !evt.endDate || evt.startDate > evt.endDate) {
        setErrorMsg("날짜를 확인해 주세요. 종료일은 시작일 이후여야 합니다.");
        return;
      }
    }

    const maxSortOrder = events.reduce(
      (max, evt, idx) => Math.max(max, evt.sortOrder ?? idx),
      -1
    );

    setIsSaving(true);
    setErrorMsg("");

    try {
      const rows = parsed.map((evt, i) => ({
        calendar_id: calendarId,
        title: evt.title.trim(),
        start_date: evt.startDate,
        end_date: evt.endDate,
        color: colorOptions[evt.colorIndex] ?? colorOptions[0],
        sort_order: maxSortOrder + 1 + i,
        user_id: currentUserId,
      }));

      const { data, error } = await supabase.from("cal_events").insert(rows).select();

      if (error) {
        console.error("AI 일정 등록 실패:", error);
        setErrorMsg("일정 등록에 실패했습니다. 잠시 후 다시 시도해 주세요.");
        return;
      }

      const added: AssistantEvent[] = ((data || []) as EventRow[]).map((row, index) => ({
        id: row.id,
        title: row.title,
        startDate: row.start_date,
        endDate: row.end_date,
        color: row.color,
        sortOrder: row.sort_order ?? maxSortOrder + 1 + index,
      }));

      onEventsCreated(added);
      onClose();
    } catch (err) {
      console.error("AI 일정 등록 중 예외 발생:", err);
      setErrorMsg("일정 등록 중 오류가 발생했습니다.");
    } finally {
      setIsSaving(false);
    }
  };

  const headerTitle =
    view === "home"
      ? "AI 일정 비서"
      : view === "summary-scope"
        ? "일정 요약"
        : view === "summary-result"
          ? (summary?.title ?? "")
          : view === "create-input"
            ? "일정 자동 생성"
            : "생성된 일정 확인";

  const errorBox = errorMsg ? (
    <p className="text-xs font-bold text-red-500 bg-red-50 rounded-lg px-3 py-2 whitespace-pre-wrap">
      {errorMsg}
    </p>
  ) : null;

  const slowHint =
    isLoading && isSlow ? (
      <p className="text-xs font-bold text-amber-600 bg-amber-50 rounded-lg px-3 py-2">
        응답이 평소보다 오래 걸리고 있어요. AI 서버가 혼잡하면 최대 30초 정도 걸릴 수 있어요.
      </p>
    ) : null;

  const primaryBtn =
    "bg-[#8CA5FF] hover:bg-blue-600 text-white px-4 py-2 rounded-lg font-bold text-sm shadow-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed";
  const ghostBtn =
    "px-3 py-2 rounded-lg text-gray-600 font-bold text-sm hover:bg-gray-100 transition-colors";

  // 첫 화면: 기능 카드 2개
  const renderHome = () => (
    <div className="space-y-3">
      <p className="text-xs text-gray-500 font-medium">원하는 기능을 선택해 주세요.</p>

      <button
        type="button"
        onClick={() => moveTo("summary-scope")}
        className="w-full text-left flex items-start gap-3 p-4 rounded-2xl border border-gray-200 hover:border-[#8CA5FF] hover:bg-[#8CA5FF]/5 transition-colors"
      >
        <span className="w-10 h-10 rounded-xl bg-[#8CA5FF]/15 flex items-center justify-center shrink-0">
          <CalendarDays className="w-5 h-5 text-[#5b78e8]" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-extrabold text-gray-900">일정 요약</span>
          <span className="block text-xs text-gray-500 mt-0.5 leading-relaxed">
            월간 또는 날짜별 일정과 메모, 참여 가능 정보를 AI가 정리해 드려요.
          </span>
        </span>
      </button>

      <button
        type="button"
        disabled={!canEdit}
        onClick={() => moveTo("create-input")}
        className="w-full text-left flex items-start gap-3 p-4 rounded-2xl border border-gray-200 hover:border-[#8CA5FF] hover:bg-[#8CA5FF]/5 transition-colors disabled:opacity-50 disabled:hover:border-gray-200 disabled:hover:bg-transparent disabled:cursor-not-allowed"
      >
        <span className="w-10 h-10 rounded-xl bg-[#49CAA4]/20 flex items-center justify-center shrink-0">
          <CalendarPlus className="w-5 h-5 text-[#2a9d7c]" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-extrabold text-gray-900">일정 자동 생성</span>
          <span className="block text-xs text-gray-500 mt-0.5 leading-relaxed">
            문장으로 입력하면 제목, 날짜, 색상을 자동으로 채워 일정을 만들어 드려요.
          </span>
          {!canEdit && (
            <span className="block text-[11px] font-bold text-red-400 mt-1">
              수정 권한이 없거나 잠금 상태에서는 사용할 수 없어요.
            </span>
          )}
        </span>
      </button>
    </div>
  );

  // 일정 요약: 분석 범위 선택
  const yearOptions = Array.from({ length: 5 }, (_, i) => viewYear - 2 + i);

  const scopeCardClass = (selected: boolean) =>
    `w-full text-left p-3.5 rounded-2xl border transition-colors ${
      selected
        ? "border-[#8CA5FF] bg-[#8CA5FF]/10"
        : "border-gray-200 hover:border-[#8CA5FF]/60 hover:bg-gray-50"
    }`;

  const inputClass =
    "px-3 py-2 rounded-lg border border-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-400 text-sm bg-white";

  const renderSummaryScope = () => (
    <div className="space-y-3">
      <p className="text-xs text-gray-500 font-medium">분석할 범위를 선택해 주세요.</p>

      <button
        type="button"
        onClick={() => setScopeMode("month")}
        className={scopeCardClass(scopeMode === "month")}
      >
        <span className="block text-sm font-extrabold text-gray-900">월간 일정 요약</span>
        <span className="block text-xs text-gray-500 mt-0.5">
          한 달 전체의 일정 흐름을 시간순으로 정리해요.
        </span>
      </button>
      {scopeMode === "month" && (
        <div className="flex items-center gap-2 pl-1">
          <select
            value={pickYear}
            onChange={(e) => setPickYear(Number(e.target.value))}
            className={inputClass}
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}년
              </option>
            ))}
          </select>
          <select
            value={pickMonth}
            onChange={(e) => setPickMonth(Number(e.target.value))}
            className={inputClass}
          >
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                {m}월
              </option>
            ))}
          </select>
        </div>
      )}

      <button
        type="button"
        onClick={() => setScopeMode("date")}
        className={scopeCardClass(scopeMode === "date")}
      >
        <span className="block text-sm font-extrabold text-gray-900">날짜별 일정 요약</span>
        <span className="block text-xs text-gray-500 mt-0.5">
          선택한 하루에 시작, 종료, 진행되는 일정을 정리해요.
        </span>
      </button>
      {scopeMode === "date" && (
        <div className="pl-1">
          <input
            type="date"
            value={pickDate}
            onChange={(e) => setPickDate(e.target.value)}
            className={inputClass}
          />
        </div>
      )}

      {slowHint}
      {errorBox}

      <div className="pt-1 flex justify-end gap-2">
        <button type="button" onClick={handleBack} className={ghostBtn}>
          이전
        </button>
        <button
          type="button"
          onClick={handleGenerateSummary}
          disabled={isLoading || (scopeMode === "date" && !pickDate)}
          className={primaryBtn}
        >
          {isLoading ? "요약 생성 중..." : "요약 생성"}
        </button>
      </div>
    </div>
  );

  // 일정 요약: 결과

  // 월간 일정 카드 하나
  const renderMonthCard = (e: SummaryEvent) => {
    const group = e.group;
    const chip = MONTH_STATUS_LABEL[e.status];
    const isLongterm = group === "longterm";
    const isEnded = group === "ended";
    // 마감이 3일 이내(오늘 포함)면 빨간색으로 강조
    const isUrgent = group === "upcoming" && e.dday !== null && e.dday <= 3;

    const rowClass = isEnded
      ? "border-gray-200 bg-gray-50 opacity-70"
      : isLongterm
        ? "border-[#8CA5FF] bg-[#8CA5FF]/10"
        : isUrgent
          ? "border-rose-200 bg-rose-50"
          : "border-gray-200 bg-white";

    return (
      <div className={`rounded-xl border p-3 ${rowClass}`}>
        <div className="flex items-start gap-2">
          <span className="shrink-0 mt-0.5 text-[11px] font-bold px-2 py-0.5 rounded-md bg-gray-100 text-gray-700">
            {periodLabel(e.startDate, e.endDate)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-gray-900 break-words">{e.title}</p>
            <div className="flex flex-wrap items-center gap-1 mt-1">
              {e.dday !== null && (
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                    isEnded
                      ? "bg-gray-200 text-gray-500"
                      : isUrgent
                        ? "bg-rose-500 text-white"
                        : "bg-gray-100 text-gray-600"
                  }`}
                >
                  {ddayLabel(e.dday)}
                </span>
              )}
              {chip && (
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                    isLongterm ? "bg-[#8CA5FF] text-white" : "bg-gray-100 text-gray-600"
                  }`}
                >
                  {chip}
                </span>
              )}
            </div>
            {e.note && <p className="text-xs text-gray-500 mt-1 break-words">{e.note}</p>}
          </div>
        </div>
      </div>
    );
  };

  // 묶음 정보가 없을 때(오늘 날짜를 못 받은 경우)의 단순 목록
  const renderMonthEvents = (list: SummaryEvent[]) => (
    <div className="space-y-2">
      {list.map((e) => (
        <React.Fragment key={e.no}>{renderMonthCard(e)}</React.Fragment>
      ))}
    </div>
  );

  // 월간: 마감 임박순 / 장기 일정 / 마감 지난 일정을 각각 따로 보여 줌
  // 장기 일정은 개수 제한이 없어서 더 보기를 누르지 않아도 항상 보임
  const renderMonthSections = (all: SummaryEvent[]) => {
    const renderSection = (
      group: MonthGroup,
      limit: number | null,
      expanded: boolean,
      expand: () => void
    ) => {
      const items = all.filter((e) => e.group === group);
      if (items.length === 0) return null;

      const visible = limit === null || expanded ? items : items.slice(0, limit);
      const hiddenCount = items.length - visible.length;

      return (
        <div className="space-y-2">
          <p className="text-[11px] font-bold text-gray-500">
            {MONTH_GROUP_LABEL[group]} · {items.length}건
          </p>
          {visible.map((e) => (
            <React.Fragment key={e.no}>{renderMonthCard(e)}</React.Fragment>
          ))}
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={expand}
              className="text-xs font-bold text-[#5b78e8] hover:underline"
            >
              나머지 {hiddenCount}건 더 보기
            </button>
          )}
        </div>
      );
    };

    return (
      <div className="space-y-4">
        {renderSection("upcoming", MAX_UPCOMING_VISIBLE, showAllUpcoming, () =>
          setShowAllUpcoming(true)
        )}
        {renderSection("longterm", null, true, () => {})}
        {renderSection("ended", MAX_ENDED_VISIBLE, showAllEnded, () => setShowAllEnded(true))}
      </div>
    );
  };

  const renderDateEvents = (list: SummaryEvent[]) => {
    // 날짜별: 하루 일정 -> 이 날 종료 -> 이 날 시작 -> 진행 중 순서로 묶고, 종료(마감)를 따로 강조
    let lastGroup: DateGroup | "" = "";
    return (
      <div className="space-y-2">
        {list.map((e) => {
          const group = dateGroupOf(e.status);
          const showHeading = group !== lastGroup;
          lastGroup = group;

          const rowClass =
            group === "end"
              ? "border-rose-200 bg-rose-50"
              : group === "oneday" || group === "start"
                ? "border-[#8CA5FF] bg-[#8CA5FF]/10"
                : "border-gray-200 bg-white";

          const badge =
            e.status === "oneday"
              ? { text: "하루 일정", cls: "bg-[#8CA5FF] text-white" }
              : e.status === "start"
                ? { text: "시작", cls: "bg-[#8CA5FF] text-white" }
                : e.status === "end"
                  ? { text: "종료", cls: "bg-rose-500 text-white" }
                  : { text: "진행 중", cls: "bg-gray-200 text-gray-700" };

          return (
            <React.Fragment key={e.no}>
              {showHeading && (
                <p className="text-[11px] font-bold text-gray-500 pt-1">
                  {DATE_GROUP_LABEL[group]}
                </p>
              )}
              <div className={`rounded-xl border p-3 ${rowClass}`}>
                <div className="flex items-start gap-2">
                  <span
                    className={`shrink-0 mt-0.5 text-[11px] font-bold px-2 py-0.5 rounded-full ${badge.cls}`}
                  >
                    {badge.text}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-gray-900 break-words">{e.title}</p>
                    {e.status !== "oneday" && (
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        {periodLabel(e.startDate, e.endDate)}
                      </p>
                    )}
                    {e.note && <p className="text-xs text-gray-500 mt-1 break-words">{e.note}</p>}
                  </div>
                </div>
              </div>
            </React.Fragment>
          );
        })}
      </div>
    );
  };

  const renderAvailability = (a: NonNullable<SummaryAvailability>) => {
    if (a.kind === "date") {
      if (a.allAvailable) {
        return (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-xs font-bold text-emerald-700">
            팀원 전원이 참여 가능한 날이에요.
          </div>
        );
      }
      return (
        <div className="rounded-xl bg-gray-50 border border-gray-200 px-3 py-2.5 text-xs text-gray-700">
          {a.availableMembers.length > 0 ? (
            <>
              <span className="font-bold">
                참여 가능 {a.availableMembers.length}명 / 전체 {a.totalMembers}명
              </span>
              <span className="block mt-0.5 break-words">{a.availableMembers.join(", ")}</span>
            </>
          ) : (
            <span className="font-bold">
              참여 가능으로 등록한 인원이 없어요. (전체 {a.totalMembers}명)
            </span>
          )}
        </div>
      );
    }

    return (
      <div className="rounded-xl bg-gray-50 border border-gray-200 px-3 py-2.5 space-y-1.5">
        <p className="text-xs font-bold text-gray-700">
          팀원 전원 참여 가능일{a.count > 0 ? ` (${a.count}일)` : ""}
        </p>
        {a.count > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {a.datesText.split(", ").map((chip) => (
              <span
                key={chip}
                className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700"
              >
                {chip}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-xs text-gray-500">전원이 참여 가능한 날이 없어요.</p>
        )}
      </div>
    );
  };

  const renderSummaryResult = () => {
    if (!summary) return null;

    const visibleEvents = showAllEvents
      ? summary.events
      : summary.events.slice(0, MAX_VISIBLE_EVENTS);
    const hiddenCount = summary.events.length - visibleEvents.length;
    const isDate = summary.scope === "date";
    // 월간 요약이고 오늘 기준 묶음 정보가 있으면 묶음별로 따로 보여 줌
    const isMonthGrouped = !isDate && summary.events.some((e) => e.group !== null);

    const eventsSection =
      summary.events.length === 0 ? (
        <p className="text-xs text-gray-500 bg-gray-50 rounded-xl px-3 py-3">
          {isDate ? "이 날에 해당하는 일정이 없어요." : "이 달에 해당하는 일정이 없어요."}
        </p>
      ) : isMonthGrouped ? (
        renderMonthSections(summary.events)
      ) : (
        <div className="space-y-2">
          {isDate ? renderDateEvents(visibleEvents) : renderMonthEvents(visibleEvents)}
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setShowAllEvents(true)}
              className="text-xs font-bold text-[#5b78e8] hover:underline"
            >
              나머지 일정 {hiddenCount}건 더 보기
            </button>
          )}
        </div>
      );

    const hasMemos = summary.memos.items.length > 0;
    const memosSection = hasMemos ? (
      <div className="space-y-1.5">
        <p className="text-xs font-bold text-gray-700">메모</p>
        <ul className="space-y-1">
          {summary.memos.items.map((memo, i) => (
            <li key={i} className="text-xs text-gray-700 bg-gray-50 rounded-lg px-3 py-2 break-words">
              {memo.eventTitle && (
                <span className="font-bold text-[#5b78e8]">[{memo.eventTitle}] </span>
              )}
              {memo.text}
            </li>
          ))}
        </ul>
      </div>
    ) : null;

    const availabilitySection = summary.availability
      ? renderAvailability(summary.availability)
      : null;

    return (
      <div className="space-y-4">
        {summary.aiFailed && (
          <p className="text-xs font-bold text-amber-600 bg-amber-50 rounded-lg px-3 py-2">
            AI 분석 결과를 불러오지 못해 일정만 표시했어요.
          </p>
        )}

        {summary.overview && (
          <div className="flex items-start gap-2 rounded-xl bg-[#8CA5FF]/10 px-3 py-3">
            <Sparkles className="w-4 h-4 text-[#5b78e8] shrink-0 mt-0.5" />
            <p className="text-sm text-gray-800 leading-relaxed whitespace-pre-wrap break-words">
              {summary.overview}
            </p>
          </div>
        )}

        {isDate ? (
          // 날짜별: 참여 가능 여부를 가장 먼저 강조
          <>
            {availabilitySection}
            {eventsSection}
            {memosSection}
          </>
        ) : (
          // 월간: 일정 타임라인을 먼저, 전원 참여 가능일은 마지막
          <>
            {eventsSection}
            {memosSection}
            {availabilitySection}
          </>
        )}

        <div className="pt-1 flex justify-end gap-2">
          <button type="button" onClick={handleBack} className={ghostBtn}>
            범위 다시 선택
          </button>
          <button type="button" onClick={onClose} className={primaryBtn}>
            확인
          </button>
        </div>
      </div>
    );
  };

  // 일정 자동 생성: 입력
  const EXAMPLES = [
    "다음 주 금요일 오후 3시 팀 회의",
    "12/3~12/5 부산 출장",
    "내일 스터디, 모레 발표 준비",
  ];

  const renderCreateInput = () => (
    <div className="space-y-3">
      <p className="text-xs text-gray-500 font-medium leading-relaxed">
        등록할 일정을 문장으로 입력해 주세요. 제목, 날짜, 색상은 AI가 채워 드려요.
      </p>

      <textarea
        value={createText}
        onChange={(e) => setCreateText(e.target.value)}
        onKeyDown={(e) => {
          // 한글 입력 중(조합 중)의 Enter는 무시
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            handleGenerateEvents();
          }
        }}
        maxLength={500}
        rows={4}
        placeholder="예) 다음 주 금요일 오후 3시 팀 회의"
        className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-400 text-sm resize-none"
      />

      <div className="flex flex-wrap gap-1.5">
        {EXAMPLES.map((ex) => (
          <button
            key={ex}
            type="button"
            onClick={() => setCreateText(ex)}
            className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors"
          >
            {ex}
          </button>
        ))}
      </div>

      {slowHint}
      {errorBox}

      <div className="pt-1 flex justify-end gap-2">
        <button type="button" onClick={handleBack} className={ghostBtn}>
          이전
        </button>
        <button
          type="button"
          onClick={handleGenerateEvents}
          disabled={isLoading || !createText.trim()}
          className={primaryBtn}
        >
          {isLoading ? "일정 생성 중..." : "일정 생성"}
        </button>
      </div>
    </div>
  );

  // 일정 자동 생성: 결과 확인 (수정 후 등록)
  const renderCreateResult = () => (
    <div className="space-y-3">
      <p className="text-xs text-gray-500 font-medium">
        내용을 확인하고, 필요하면 수정한 뒤 등록해 주세요.
      </p>

      {notice && (
        <p className="text-xs font-bold text-amber-600 bg-amber-50 rounded-lg px-3 py-2">
          {notice}
        </p>
      )}

      {parsed.length === 0 ? (
        <p className="text-xs text-gray-500 bg-gray-50 rounded-xl px-3 py-3">
          등록할 일정이 없어요. 이전으로 돌아가 다시 입력해 주세요.
        </p>
      ) : (
        <div className="space-y-2">
          {parsed.map((evt, index) => (
            <div key={index} className="border border-gray-200 rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  title="클릭하면 색상이 바뀝니다"
                  onClick={() =>
                    updateParsed(index, {
                      colorIndex: (evt.colorIndex + 1) % colorOptions.length,
                    })
                  }
                  style={{ backgroundColor: colorOptions[evt.colorIndex] ?? colorOptions[0] }}
                  className="w-5 h-5 rounded-full shrink-0"
                />
                <input
                  type="text"
                  value={evt.title}
                  onChange={(e) => updateParsed(index, { title: e.target.value })}
                  className={`flex-1 min-w-0 ${inputClass}`}
                />
                <button
                  type="button"
                  onClick={() => removeParsed(index)}
                  className="p-1 rounded-lg hover:bg-gray-100 text-gray-400"
                  title="이 일정 빼기"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={evt.startDate}
                  onChange={(e) => updateParsed(index, { startDate: e.target.value })}
                  className={`w-full text-xs ${inputClass}`}
                />
                <input
                  type="date"
                  value={evt.endDate}
                  onChange={(e) => updateParsed(index, { endDate: e.target.value })}
                  className={`w-full text-xs ${inputClass}`}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {slowHint}
      {errorBox}

      <div className="pt-1 flex justify-end gap-2">
        <button type="button" onClick={handleBack} className={ghostBtn}>
          다시 입력
        </button>
        <button
          type="button"
          onClick={handleRegisterEvents}
          disabled={isSaving || parsed.length === 0 || !canEdit}
          className={primaryBtn}
        >
          {isSaving ? "등록 중..." : `${parsed.length || ""}개 등록`}
        </button>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl p-5 max-w-lg w-full shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center gap-2 border-b border-gray-100 pb-2.5">
          {view !== "home" && (
            <button
              type="button"
              onClick={handleBack}
              className="p-1 rounded-lg hover:bg-gray-100 text-gray-500"
              title="이전"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <h3 className="flex-1 min-w-0 text-base font-extrabold text-gray-900 break-words">
            {headerTitle}
          </h3>
          {view === "summary-result" && summary && (
            <span className="shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#8CA5FF]/15 text-[#5b78e8]">
              {summary.scope === "date" ? "날짜별" : "월간"}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-gray-100 text-gray-500"
            title="닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {view === "home" && renderHome()}
        {view === "summary-scope" && renderSummaryScope()}
        {view === "summary-result" && renderSummaryResult()}
        {view === "create-input" && renderCreateInput()}
        {view === "create-result" && renderCreateResult()}
      </div>
    </div>
  );
}