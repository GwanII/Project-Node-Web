"use client";

import { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Eye,
  EyeOff,
  FileText,
  CalendarDays,
  Sparkles,
  Check,
} from "lucide-react";
import { supabase } from "@/src/lib/supabase";
const REMEMBERED_EMAIL_KEY = "cobalthub_remembered_email";


// 함께 작업 중인 사람의 커서 (장식용 — 이름은 표시하지 않음)
function MiniCursor({ className, color }: { className?: string; color: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-[22px] w-[22px] drop-shadow-[0_2px_5px_rgba(0,0,0,0.25)] ${className ?? ""}`}
      fill={color}
      aria-hidden
    >
      <path d="M5 2l14 9-6 1.5L10 20z" stroke="#fff" strokeWidth="1.4" />
    </svg>
  );
}

function LoginPageInner() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberEmail, setRememberEmail] = useState(false);

  // 비밀번호 표시 여부
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);

  // 휴대폰 인증 화면 표시 여부
  const [showPhoneVerification, setShowPhoneVerification] = useState(false);

  // 휴대폰 인증 관련 state
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [phoneLoading, setPhoneLoading] = useState(false);

  // 왼쪽 소개 패널에 표시할 가입자 수 (RPC 로 숫자만 가져옴)
  const [userCount, setUserCount] = useState<number | null>(null);

  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const fetchUserCount = async () => {
      const { data, error } = await supabase.rpc("user_count");
      if (error) {
        console.warn("가입자 수 불러오기 실패:", error.message);
        return;
      }
      if (typeof data === "number") setUserCount(data);
    };

    fetchUserCount();
  }, []);

  const isLoginDisabled =
    loading || email.trim() === "" || password.trim() === "";

  // 이전에 저장한 이메일 불러오기 (브라우저에서만 실행)
  useEffect(() => {
    try {
      const savedEmail = window.localStorage.getItem(REMEMBERED_EMAIL_KEY);
      if (savedEmail) {
        setEmail(savedEmail);
        setRememberEmail(true);
      }
    } catch (error) {
      console.warn("저장된 이메일을 불러오지 못했습니다:", error);
    }
  }, []);

  // 체크 해제하면 저장된 이메일을 즉시 삭제
  const handleRememberEmailChange = (checked: boolean) => {
    setRememberEmail(checked);
    if (!checked) {
      try {
        window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
      } catch (error) {
        console.warn("저장된 이메일을 삭제하지 못했습니다:", error);
      }
    }
  };

  // 휴대폰 번호 자동 하이픈
  const formatPhoneNumber = (value: string) => {
    const numbers = value.replace(/\D/g, "").slice(0, 11);

    if (numbers.length <= 3) {
      return numbers;
    }

    if (numbers.length <= 7) {
      return `${numbers.slice(0, 3)}-${numbers.slice(3)}`;
    }

    return `${numbers.slice(0, 3)}-${numbers.slice(
      3,
      7
    )}-${numbers.slice(7)}`;
  };

  // Google OAuth callback에서 /login?oauth=success 로 돌아온 경우
  // 현재 로그인된 사용자의 휴대폰 인증 여부 확인
  useEffect(() => {
    const oauthResult = searchParams.get("oauth");

    if (oauthResult !== "success") {
      return;
    }

    const checkOAuthUser = async () => {
      const {
        data: { user },
        error,
      } = await supabase.auth.getUser();

      if (error) {
        console.error("Google 로그인 사용자 확인 오류:", error);
        return;
      }

      if (!user) {
        return;
      }

      console.log("Google 로그인 사용자:", user);

      // URL에서 ?oauth=success 제거
      window.history.replaceState({}, "", "/login");

      // 이미 휴대폰 인증이 완료된 사용자
      if (user.phone) {
        router.push("/mainpage");
        return;
      }

      // 휴대폰 번호가 없는 사용자
      setShowPhoneVerification(true);
    };

    checkOAuthUser();
  }, [searchParams, router]);

  // 010-1234-5678 → +821012345678
  const convertToE164 = (phoneNumber: string) => {
    const numbersOnly = phoneNumber.replace(/[^0-9]/g, "");

    if (!/^010\d{8}$/.test(numbersOnly)) {
      return null;
    }

    return `+82${numbersOnly.slice(1)}`;
  };

  // 이메일 + 비밀번호 로그인

  // 이메일 + 비밀번호 로그인
  const handleLogin = async () => {
    if (isLoginDisabled) return;

    setLoading(true);

    try {
      const { data, error } =
        await supabase.auth.signInWithPassword({
          email,
          password,
        });

      if (error) {
        console.error("Supabase 로그인 오류:", {
          message: error.message,
          code: error.code,
          status: error.status,
        });

        if (error.code === "invalid_credentials") {
          alert("이메일 또는 비밀번호가 올바르지 않습니다.");
        } else if (error.code === "email_not_confirmed") {
          alert("이메일 인증을 완료해주세요.");
        } else if (
          error.code === "over_request_rate_limit"
        ) {
          alert(
            "로그인 요청이 너무 많습니다. 잠시 후 다시 시도해주세요."
          );
        } else {
          alert("로그인 중 오류가 발생했습니다.");
        }

        return;
      }

      if (!data.user) {
        alert("로그인 사용자 정보를 확인할 수 없습니다.");
        return;
      }

      // 로그인 성공 시 체크 상태에 따라 이메일만 저장 (비밀번호는 저장하지 않음)
      try {
        if (rememberEmail) {
          window.localStorage.setItem(REMEMBERED_EMAIL_KEY, email.trim());
        } else {
          window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
        }
      } catch (storageError) {
        // 저장소 접근이 차단되어도 로그인은 정상적으로 계속 진행
        console.warn("이메일 기억하기 저장 실패:", storageError);
      }

      // 로그인 이력 저장 실패가 실제 로그인 성공을 방해하지 않도록 분리
      if (data.session?.access_token) {
        try {
          const response = await fetch("/api/login-history", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${data.session.access_token}`,
            },
          });
          if (!response.ok) {
            console.warn("로그인 기록 저장 실패:", response.status);
          }
        } catch (historyError) {
          console.warn("로그인 기록 API 호출 실패:", historyError);
        }
      }

      console.log("로그인 성공:", data);

      // 이미 휴대폰 인증이 완료된 사용자
      if (data.user.phone) {
        router.push("/mainpage");
        return;
      }

      // 휴대폰 인증이 안 된 사용자
      setShowPhoneVerification(true);
    } catch (error) {
      console.error("로그인 요청 중 예외 발생:", error);
      alert("로그인 중 오류가 발생했습니다. 다시 시도해주세요.");
    } finally {
      setLoading(false);
    }
  };


  // 휴대폰 OTP 전송
  const handleSendOtp = async () => {
    if (phoneLoading) return;

    const formattedPhone = convertToE164(phone);

    if (!formattedPhone) {
      alert("올바른 휴대폰 번호를 입력해 주세요.");
      return;
    }

    setPhoneLoading(true);

    const { error } = await supabase.auth.updateUser({
      phone: formattedPhone,
    });

    setPhoneLoading(false);

    if (error) {
      console.error("인증번호 전송 오류:", error);
      alert(`인증번호 전송 실패: ${error.message}`);
      return;
    }

    setOtpSent(true);
    alert("인증번호가 전송되었습니다.");
  };

  // OTP 검증
  const handleVerifyOtp = async () => {
    if (phoneLoading) return;

    const formattedPhone = convertToE164(phone);

    if (!formattedPhone) {
      alert("올바른 휴대폰 번호를 입력해 주세요.");
      return;
    }

    if (!/^\d{6}$/.test(otp)) {
      alert("6자리 인증번호를 입력해 주세요.");
      return;
    }

    setPhoneLoading(true);

    // 전화번호 변경 OTP 인증
    const { data, error } = await supabase.auth.verifyOtp({
      phone: formattedPhone,
      token: otp,
      type: "phone_change",
    });

    if (error) {
      setPhoneLoading(false);

      console.error("휴대폰 인증 오류:", error);
      alert("인증번호가 올바르지 않거나 만료되었습니다.");
      return;
    }

    console.log("OTP 인증 성공:", data);
    alert("휴대폰 인증이 완료되었습니다.");

    router.push("/mainpage");
  };

  // Google OAuth
  const handleGoogleLogin = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });

    if (error) {
      console.log("Google 로그인 오류:", error);
      alert("Google 로그인 중 오류가 발생했습니다.");
    }
  };

  return (
    <main className="flex min-h-screen">
      {/* 왼쪽 소개 영역 */}
      <section className="relative hidden w-3/5 overflow-hidden bg-gradient-to-br from-[#8E9BFF] via-[#7388FF] to-[#5566D8] lg:block">
        {/* 애니메이션 정의 */}
        <style
          dangerouslySetInnerHTML={{
            __html: `
@keyframes ch-bob1 {0%,100%{transform:translateY(0) rotate(-4deg)}50%{transform:translateY(-14px) rotate(-4deg)}}
@keyframes ch-bob2 {0%,100%{transform:translateY(0) rotate(3deg)}50%{transform:translateY(12px) rotate(3deg)}}
@keyframes ch-bob3 {0%,100%{transform:translateY(0) rotate(-2deg)}50%{transform:translateY(-10px) rotate(-2deg)}}
@keyframes ch-drift1{0%,100%{transform:translate(0,0)}33%{transform:translate(22px,-16px)}66%{transform:translate(-14px,12px)}}
@keyframes ch-drift2{0%,100%{transform:translate(0,0)}33%{transform:translate(-18px,14px)}66%{transform:translate(16px,-10px)}}
@keyframes ch-blink {50%{opacity:0}}
@keyframes ch-pulse {70%{box-shadow:0 0 0 7px rgba(74,222,128,0)}100%{box-shadow:0 0 0 0 rgba(74,222,128,0)}}
.ch-f1{animation:ch-bob1 7s ease-in-out infinite}
.ch-f2{animation:ch-bob2 8s ease-in-out infinite}
.ch-f3{animation:ch-bob3 9s ease-in-out infinite}
.ch-c1{animation:ch-drift1 11s ease-in-out infinite}
.ch-c2{animation:ch-drift2 13s ease-in-out infinite}
.ch-caret{animation:ch-blink 1.1s steps(1) infinite}
.ch-live{box-shadow:0 0 0 0 rgba(74,222,128,.7);animation:ch-pulse 2s infinite}
@media (prefers-reduced-motion: reduce){
  .ch-f1,.ch-f2,.ch-f3,.ch-c1,.ch-c2,.ch-caret,.ch-live{animation:none}
}`,
          }}
        />

        {/* 배경 — 빛 번짐 */}
        <div aria-hidden className="pointer-events-none absolute -left-28 -top-28 h-[26rem] w-[26rem] rounded-full bg-white/20 blur-[70px]" />
        <div aria-hidden className="pointer-events-none absolute -bottom-36 -right-20 h-[30rem] w-[30rem] rounded-full bg-[#C7D2FE]/30 blur-[70px]" />

        {/* 배경 — 점 격자 */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.18]"
          style={{
            backgroundImage: "radial-gradient(rgba(255,255,255,.9) 1px, transparent 1px)",
            backgroundSize: "26px 26px",
            WebkitMaskImage: "radial-gradient(120% 90% at 20% 40%, #000 25%, transparent 75%)",
            maskImage: "radial-gradient(120% 90% at 20% 40%, #000 25%, transparent 75%)",
          }}
        />

        {/* 떠다니는 카드 */}
        <div aria-hidden className="pointer-events-none absolute inset-0 z-[2]">
          {/* 회의록 */}
          <div className="ch-f1 absolute right-[6%] top-[13%] w-[296px] rounded-[18px] border border-white/30 bg-white/[0.16] p-5 shadow-[0_18px_40px_rgba(40,50,130,0.22)] backdrop-blur-md">
            <p className="mb-3.5 flex items-center gap-2 text-[13px] font-bold text-white/95">
              <FileText size={16} /> 3주차 회의록
            </p>
            <div className="mb-[9px] h-[9px] w-full rounded bg-white/40" />
            <div className="mb-[9px] h-[9px] w-[88%] rounded bg-white/40" />
            <div className="inline-block h-[9px] w-[62%] rounded bg-white/40" />
            <span className="ch-caret ml-1 inline-block h-[14px] w-[2px] align-[-2px] bg-white" />
          </div>

          {/* 할 일 */}
          <div className="ch-f2 absolute right-[19%] top-[59%] w-[268px] rounded-[18px] border border-white/30 bg-white/[0.16] p-5 shadow-[0_18px_40px_rgba(40,50,130,0.22)] backdrop-blur-md">
            <p className="mb-3.5 flex items-center gap-2 text-[13px] font-bold text-white/95">
              <CalendarDays size={16} /> 이번 주 할 일
            </p>
            <div className="mb-3 flex items-center gap-2.5 text-sm text-white">
              <span className="flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-[5px] border-2 border-white bg-white">
                <Check size={12} strokeWidth={3} className="text-[#5566D8]" />
              </span>
              <span className="text-white/60 line-through">프로토타입 시연</span>
            </div>
            <div className="flex items-center gap-2.5 text-sm text-white">
              <span className="h-[17px] w-[17px] shrink-0 rounded-[5px] border-2 border-white/70" />
              <span>기획서 최종 검토</span>
            </div>
          </div>

          {/* AI 리포트 */}
          <div className="ch-f3 absolute bottom-[11%] right-[7%] w-[240px] rounded-[18px] border border-white/30 bg-white/[0.16] p-5 shadow-[0_18px_40px_rgba(40,50,130,0.22)] backdrop-blur-md">
            <p className="mb-3.5 flex items-center gap-2 text-[13px] font-bold text-white/95">
              <Sparkles size={16} /> AI 성과 리포트
            </p>
            <div className="flex items-center gap-3.5">
              <div
                className="flex h-[66px] w-[66px] shrink-0 items-center justify-center rounded-full"
                style={{ background: "conic-gradient(#fff 0% 72%, rgba(255,255,255,.25) 72% 100%)" }}
              >
                <span className="flex h-[48px] w-[48px] items-center justify-center rounded-full bg-[#6E7FE8] text-sm font-bold text-white">
                  72%
                </span>
              </div>
              <p className="text-[13px] leading-relaxed text-white/85">
                기여도
                <br />
                산출 완료
              </p>
            </div>
          </div>

          {/* 함께 보고 있는 커서 */}
          <MiniCursor className="ch-c1 absolute right-[31%] top-[29%]" color="#8B5CF6" />
          <MiniCursor className="ch-c2 absolute bottom-[26%] right-[35%]" color="#EC4899" />
        </div>

        {/* 본문 */}
        <div className="relative z-[3] flex h-full flex-col p-10 xl:p-14">
          <div className="flex flex-1 flex-col justify-center">
            <img
              src="/logo/cobalt-hub-logo.svg"
              alt="cobalt-hub-logo"
              className="mb-7 h-auto w-[240px]"
            />

            <h1 className="text-[3rem] font-bold leading-[1.28] tracking-[-0.02em] text-white xl:text-[3.4rem]">
              흩어진 팀 프로젝트를
              <br />
              <span className="text-[#EEF2FF]">한곳에서.</span>
            </h1>

            {/* 가입자 수 — 불러오기 전에는 표시하지 않음 */}
            {userCount !== null && userCount > 0 && (
              <div className="mt-6 flex items-center gap-3">
                <div className="flex">
                  <span className="h-[34px] w-[34px] rounded-full border-2 border-white/85 bg-[#6366F1]" />
                  <span className="-ml-2.5 h-[34px] w-[34px] rounded-full border-2 border-white/85 bg-[#8B5CF6]" />
                  <span className="-ml-2.5 h-[34px] w-[34px] rounded-full border-2 border-white/85 bg-[#EC4899]" />
                </div>
                <p className="text-sm text-white/80">
                  <span className="ch-live mr-1.5 inline-block h-[7px] w-[7px] rounded-full bg-[#4ADE80]" />
                  {userCount.toLocaleString()}명이 함께 쓰고 있어요
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 오른쪽 로그인 영역 */}
      <section className="relative flex w-full items-center justify-center bg-gray-100 lg:w-2/5">
        <div className="flex h-[60vh] w-[80%] max-w-[570px] flex-col rounded-[28px] border border-gray-300 bg-white px-10 py-10">
          {!showPhoneVerification ? (
            <>
              {/* 로그인 화면 */}
              <h2 className="mb-12 text-center text-3xl font-bold text-gray-800">
                로그인
              </h2>

              {/* 입력 영역 */}
              <div>
                <input
                  type="email"
                  placeholder="이메일을 입력해 주세요"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mb-3 w-full rounded border border-gray-300 px-4 py-3 text-gray-800 outline-none placeholder:text-gray-400 focus:border-gray-500"
                />

                {/* 비밀번호 */}
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    placeholder="비밀번호를 입력해 주세요"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded border border-gray-300 px-4 py-3 pr-12 text-gray-800 outline-none placeholder:text-gray-400 focus:border-gray-500"
                  />

                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    aria-label={
                      showPassword ? "비밀번호 숨기기" : "비밀번호 보기"
                    }
                  >
                    {showPassword ? (
                      <EyeOff size={20} />
                    ) : (
                      <Eye size={20} />
                    )}
                  </button>
                </div>
              </div>

              {/* 이메일 기억하기 */}
              <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-gray-600">
                <input
                  type="checkbox"
                  checked={rememberEmail}
                  onChange={(e) => handleRememberEmailChange(e.target.checked)}
                  className="h-4 w-4 cursor-pointer accent-blue-600"
                />
                이메일 기억하기
              </label>

              {/* 버튼 영역 */}
              <div className="mt-7">
                <button
                  type="button"
                  onClick={handleLogin}
                  disabled={isLoginDisabled}
                  className="mb-2 w-full rounded bg-gray-900 py-3 text-lg font-bold text-white transition disabled:cursor-not-allowed disabled:bg-gray-500 disabled:text-gray-100 disabled:opacity-60"
                >
                  {loading ? "로그인 중..." : "로그인하기"}
                </button>

                <Link
                  href="/signup"
                  className="flex w-full items-center justify-center rounded border border-gray-300 bg-white py-3 text-lg font-bold text-gray-700 hover:border-gray-500"
                >
                  이메일 회원가입
                </Link>
              </div>

              {/* SNS 영역 */}
              <div className="mt-6">
                {/* 구분선 + 설명 */}
                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-gray-200" />

                  <p className="shrink-0 text-sm text-gray-400">
                    SNS 계정으로 간편하게 시작하기
                  </p>

                  <div className="h-px flex-1 bg-gray-200" />
                </div>

                {/* SNS 버튼 */}
                <div className="mt-3 flex justify-center gap-4">
                  {/* Google */}
                  <button
                    type="button"
                    onClick={handleGoogleLogin}
                    className="flex h-14 w-14 items-center justify-center rounded-4xl border border-transparent transition duration-200 hover:border-gray-200 hover:bg-gray-50 hover:shadow-sm"
                    aria-label="Google 로그인"
                  >
                    <img
                      src="/login/icon/Google.svg"
                      alt="Google"
                      className="h-13 w-13 object-contain"
                    />
                  </button>

                  {/* GitHub */}
                  <button
                    type="button"
                    className="flex h-14 w-14 items-center justify-center rounded-4xl border border-transparent transition duration-200 hover:border-gray-200 hover:bg-gray-50 hover:shadow-sm"
                    aria-label="GitHub 로그인"
                  >
                    <img
                      src="/login/icon/Github.svg"
                      alt="GitHub"
                      className="h-15 w-15 scale-120 object-contain"
                    />
                  </button>

                  {/* Facebook */}
                  <button
                    type="button"
                    className="flex h-14 w-14 items-center justify-center rounded-4xl border border-transparent transition duration-200 hover:border-gray-200 hover:bg-gray-50 hover:shadow-sm"
                    aria-label="Facebook 로그인"
                  >
                    <img
                      src="/login/icon/Facebook.png"
                      alt="Facebook"
                      className="h-12.5 w-12.5 object-contain"
                    />
                  </button>

                  {/* Naver */}
                  <button
                    type="button"
                    className="flex h-14 w-14 items-center justify-center rounded-4xl border border-transparent transition duration-200 hover:border-gray-200 hover:bg-gray-50 hover:shadow-sm"
                    aria-label="Naver 로그인"
                  >
                    <img
                      src="/login/icon/Naver.png"
                      alt="Naver"
                      className="h-13 w-13 object-contain"
                    />
                  </button>
                </div>
              </div>

              {/* 카드 아래쪽 */}
              <div className="mt-4 flex justify-end gap-1 text-sm text-gray-400">
                <Link
                  href="/find-account"
                  className="hover:text-gray-600"
                >
                  계정 찾기
                </Link>

                <span>/</span>

                <Link
                  href="/forgot-password"
                  className="hover:text-gray-600"
                >
                  비밀번호 찾기
                </Link>
              </div>
            </>
          ) : (
            <>
              {/* 휴대폰 인증 화면 */}
              <h2 className="mb-4 text-center text-3xl font-bold text-gray-800">
                휴대폰 인증
              </h2>

              <p className="mb-8 text-center text-sm text-gray-500">
                서비스 이용을 위해 휴대폰 인증을 완료해 주세요.
              </p>

              {/* 휴대폰 번호 */}
              <div>
                <label className="mb-2 block text-sm font-bold text-gray-700">
                  휴대폰 번호
                </label>

                <div className="flex gap-2">
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={phone}
                    onChange={(e) =>
                      setPhone(formatPhoneNumber(e.target.value))
                    }
                    disabled={otpSent}
                    placeholder="010-1234-5678"
                    maxLength={13}
                    className="min-w-0 flex-1 rounded border border-gray-300 px-4 py-3 text-gray-800 outline-none placeholder:text-gray-400 focus:border-gray-500 disabled:bg-gray-100"
                  />

                  <button
                    type="button"
                    onClick={handleSendOtp}
                    disabled={
                      phoneLoading ||
                      otpSent ||
                      phone.trim() === ""
                    }
                    className="shrink-0 rounded border border-blue-500 px-4 text-sm font-bold text-blue-500 disabled:cursor-not-allowed disabled:border-gray-300 disabled:text-gray-400"
                  >
                    {phoneLoading && !otpSent
                      ? "전송 중..."
                      : otpSent
                        ? "전송 완료"
                        : "인증하기"}
                  </button>
                </div>
              </div>

              {/* OTP 입력 */}
              {otpSent && (
                <div className="mt-5">
                  <label className="mb-2 block text-sm font-bold text-gray-700">
                    인증번호
                  </label>

                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otp}
                    onChange={(e) =>
                      setOtp(e.target.value.replace(/\D/g, ""))
                    }
                    placeholder="6자리 인증번호를 입력해 주세요"
                    className="w-full rounded border border-gray-300 px-4 py-3 text-gray-800 outline-none placeholder:text-gray-400 focus:border-gray-500"
                  />

                  <button
                    type="button"
                    onClick={handleVerifyOtp}
                    disabled={phoneLoading || otp.length !== 6}
                    className="mt-4 w-full rounded bg-gray-900 py-3 text-lg font-bold text-white disabled:cursor-not-allowed disabled:bg-gray-500 disabled:opacity-60"
                  >
                    {phoneLoading ? "인증 중..." : "인증 완료"}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* 페이지 하단 */}
        <div className="absolute bottom-5 flex gap-2 text-base text-gray-400">
          <Link href="/terms" className="hover:text-gray-600">
            이용약관
          </Link>

          <span>|</span>

          <Link href="/privacy" className="hover:text-gray-600">
            개인정보 처리방침
          </Link>

          <span>|</span>

          <Link href="/faq" className="hover:text-gray-600">
            FAQ/문의
          </Link>
        </div>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginPageInner />
    </Suspense>
  );
}
