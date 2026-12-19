import { Suspense } from "react";
import { LoginScreen } from "@/components/LoginScreen";

export default function Home() {
  return (
    <div className="fixed inset-0 h-dvh touch-pinch-zoom overflow-clip overscroll-none bg-white">
      <Suspense fallback={null}>
        <LoginScreen />
      </Suspense>
    </div>
  );
}
