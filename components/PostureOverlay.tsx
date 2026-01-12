"use client";

import { getScoreColor, getGlowIntensity } from "@/lib/postureAnalysis";

interface PostureOverlayProps {
  score: number;
}

export default function PostureOverlay({ score }: PostureOverlayProps) {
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
      
    </>
  );
}

