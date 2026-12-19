"use client";

import { useEffect, useState } from "react";
import styles from "./LoginScreen.module.css";
import { useRouter, useSearchParams } from "next/navigation";
import { API_URL, fetchCurrentUser } from "@/lib/auth";
import { FormaLogoBadge } from "@/components/FormaLogo";
import { APP_NAME } from "@/lib/brand";

const ERROR_MESSAGES: Record<string, string> = {
  oauth_not_configured:
    "Google sign-in is unavailable. Please try again later.",
  invalid_oauth_state:
    "Your sign-in session expired. Please try signing in with Google again.",
  token_exchange_failed:
    "Could not verify your Google account. Please try again.",
  userinfo_failed:
    "Could not retrieve your Google profile. Please try again.",
  access_denied: "Google sign-in was canceled.",
  auth_failed: "Something went wrong during sign-in. Please try again.",
};

function GoogleIcon() {
  return (
    <svg className="h-[16px] w-[16px]" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </svg>
  );
}

export function LoginScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [checkingSession, setCheckingSession] = useState(true);
  const [redirecting, setRedirecting] = useState(false);

  const errorCode = searchParams.get("error");
  const errorMessage = errorCode
    ? ERROR_MESSAGES[errorCode] || ERROR_MESSAGES.auth_failed
    : null;

  useEffect(() => {
    let active = true;
    fetchCurrentUser().then((user) => {
      if (!active) return;
      if (user) {
        router.replace("/chat");
      } else {
        setCheckingSession(false);
      }
    });
    return () => {
      active = false;
    };
  }, [router]);

  const handleGoogleSignIn = () => {
    setRedirecting(true);
    window.location.href = `${API_URL}/api/auth/google`;
  };

  return (
    <main className={styles.landing}>
      <div aria-hidden="true" className="matte-grain pointer-events-none absolute inset-0" />
      {checkingSession ? (
        <div className="motion-safe:animate-pulse" role="status">
          <FormaLogoBadge />
          <span className="sr-only">Checking session</span>
        </div>
      ) : (
        <div className={styles.intro}>
          <div className={styles.logo}>
            <FormaLogoBadge />
          </div>
          <h1>
            Describe what you need.
            <br />
            Let {APP_NAME} build it.
          </h1>
          {errorMessage ? (
            <p role="alert">{errorMessage}</p>
          ) : (
            <p>
              Ask {APP_NAME} to turn a spreadsheet into a live dashboard, compare
              prices across the web, or build an app you can share with a link.
            </p>
          )}
          <button type="button" onClick={handleGoogleSignIn} disabled={redirecting}>
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-white">
              <GoogleIcon />
            </span>
            {redirecting ? "Redirecting to Google…" : "Continue with Google"}
          </button>
        </div>
      )}
    </main>
  );
}
