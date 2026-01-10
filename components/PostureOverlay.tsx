"use client";

import { getScoreColor, getGlowIntensity } from "@/lib/postureAnalysis";

interface PostureOverlayProps {
  score: number;
  message: string;
  isDetecting: boolean;
}

export default function PostureOverlay({
  score,
  message,
  isDetecting,
}: PostureOverlayProps) {
  const color = getScoreColor(score);
  const glowIntensity = getGlowIntensity(score);
  const shouldPulse = score < 30;

  return (
    <>
      {/* Border glow overlay */}
      <div
        className={`absolute inset-0 rounded-2xl pointer-events-none posture-transition ${
          shouldPulse ? "pulse-glow" : ""
        }`}
        style={{
          boxShadow: glowIntensity > 0
            ? `inset 0 0 0 3px ${color}, 0 0 ${20 + glowIntensity * 30}px ${glowIntensity * 10}px ${color}40`
            : `inset 0 0 0 2px ${color}40`,
          ["--glow-color" as string]: `${color}80`,
        }}
      />
      
      {/* Status message */}
      <div className="absolute bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-black/80 to-transparent rounded-b-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            {/* Status indicator dot */}
            <div
              className={`w-3 h-3 rounded-full posture-transition ${
                shouldPulse ? "animate-pulse" : ""
              }`}
              style={{ backgroundColor: color }}
            />
            <span className="text-white font-medium">{message}</span>
          </div>
          
          {/* Detection status */}
          {!isDetecting && (
            <span className="text-gray-400 text-sm">
              Waiting for pose...
            </span>
          )}
        </div>
      </div>
    </>
  );
}

