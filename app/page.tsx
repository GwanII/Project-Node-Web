"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";

export default function Home() {
  const router = useRouter();

  useEffect(() => {
    const checkLoginStatus = async () => {
      try {
        const supabase = createBrowserClient(
          process.env.NEXT_PUBLIC_SUPABASE_URL!,
          process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
        );

        const {
          data: { user },
          error,
        } = await supabase.auth.getUser();

        // 유효한 로그인 상태가 아닌 경우
        if (error || !user) {
          router.replace("/login");
          return;
        }

        // 유효한 로그인 상태인 경우
        router.replace("/mainpage");
      } catch (error) {
        console.error("로그인 상태 확인 실패:", error);
        router.replace("/login");
      }
    };

    void checkLoginStatus();
  }, [router]);

  return null;
}