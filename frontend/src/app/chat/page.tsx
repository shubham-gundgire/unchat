"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthUser, fetchCurrentUser, logoutUser } from "@/lib/auth";
import { FormaLogoBadge } from "@/components/FormaLogo";
import { ChatWorkspace } from "@/components/chat/ChatWorkspace";
import { APP_NAME } from "@/lib/brand";

export default function ChatPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const checkSession = async () => {
      const currentUser = await fetchCurrentUser();
      if (!active) return;
      if (!currentUser) {
        router.replace("/");
      } else {
        setUser(currentUser);
        setLoading(false);
      }
    };

    checkSession();

    const onVisible = () => {
      if (document.visibilityState === "visible") checkSession();
    };
    document.addEventListener("visibilitychange", onVisible);
    const interval = window.setInterval(checkSession, 5 * 60 * 1000);

    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(interval);
    };
  }, [router]);

  const handleLogout = async () => {
    await logoutUser();
    router.replace("/");
  };

  if (loading || !user) {
    return (
      <main className="flex h-screen items-center justify-center bg-white">
        <div className="flex flex-col items-center gap-3 text-sm text-[#6B707A]">
          <div className="animate-pulse">
            <FormaLogoBadge size="md" />
          </div>
          <span>Loading your {APP_NAME} workspace...</span>
        </div>
      </main>
    );
  }

  return <ChatWorkspace user={user} onLogout={handleLogout} />;
}
