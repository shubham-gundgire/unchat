import { Suspense } from "react";
import { LoginScreen } from "@/components/LoginScreen";

export default function Home() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-white" />}>
      <LoginScreen />
    </Suspense>
  );
}
