"use client";

import dynamic from "next/dynamic";
import LicenseGate from "@/components/LicenseGate";

// Dynamic import to avoid SSR issues with MediaPipe
const PostureMonitor = dynamic(() => import("@/components/PostureMonitor"), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center min-h-screen">
      <div className="text-center">
        <div className="w-16 h-16 border-4 border-emerald-500/30 border-t-emerald-500 rounded-full animate-spin mx-auto mb-4" />
        <p className="text-gray-400">Loading PostureCoach...</p>
      </div>
    </div>
  ),
});

export default function Home() {
  return (
    <LicenseGate>
      <main className="min-h-screen bg-gradient-to-br from-[#0a0a0f] via-[#0f0f18] to-[#0a0a0f] relative overflow-hidden">
        {/* Background decoration */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute top-0 left-1/4 w-96 h-96 bg-emerald-500/5 rounded-full blur-3xl" />
          <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-violet-500/5 rounded-full blur-3xl" />
          <div 
            className="absolute inset-0 opacity-[0.02]"
            style={{
              backgroundImage: `radial-gradient(circle at 1px 1px, white 1px, transparent 0)`,
              backgroundSize: '40px 40px',
            }}
          />
        </div>
        
        <div className="relative z-10">
          <PostureMonitor />
        </div>
      </main>
    </LicenseGate>
  );
}

