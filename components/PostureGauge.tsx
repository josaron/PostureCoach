"use client";

import { getScoreColor } from "@/lib/postureAnalysis";

interface PostureGaugeProps {
  score: number;
  size?: number;
}

export default function PostureGauge({ score, size = 200 }: PostureGaugeProps) {
  const strokeWidth = 12;
  const radius = (size - strokeWidth) / 2;
  const circumference = Math.PI * radius; // Half circle
  const progress = (score / 100) * circumference;
  const center = size / 2;
  
  // Create gradient stops for the arc
  const gradientId = "posture-gradient";
  
  return (
    <div className="relative flex flex-col items-center">
      <svg
        width={size}
        height={size / 2 + 20}
        className="transform -rotate-0"
        style={{ overflow: "visible" }}
      >
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="hsl(0, 70%, 50%)" />
            <stop offset="33%" stopColor="hsl(30, 70%, 50%)" />
            <stop offset="66%" stopColor="hsl(60, 70%, 50%)" />
            <stop offset="100%" stopColor="hsl(120, 70%, 50%)" />
          </linearGradient>
          <filter id="glow">
            <feGaussianBlur stdDeviation="3" result="coloredBlur" />
            <feMerge>
              <feMergeNode in="coloredBlur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        
        {/* Background arc */}
        <path
          d={`M ${strokeWidth / 2} ${center} A ${radius} ${radius} 0 0 1 ${size - strokeWidth / 2} ${center}`}
          fill="none"
          stroke="rgba(255, 255, 255, 0.1)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
        
        {/* Progress arc with gradient */}
        <path
          d={`M ${strokeWidth / 2} ${center} A ${radius} ${radius} 0 0 1 ${size - strokeWidth / 2} ${center}`}
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${circumference}`}
          strokeDashoffset={circumference - progress}
          className="posture-transition"
          filter="url(#glow)"
        />
        
        {/* Score indicator dot */}
        <circle
          cx={center + radius * Math.cos(Math.PI - (score / 100) * Math.PI)}
          cy={center - radius * Math.sin((score / 100) * Math.PI)}
          r={8}
          fill={getScoreColor(score)}
          className="posture-transition"
          filter="url(#glow)"
        />
      </svg>
      
      {/* Score display */}
      <div className="absolute bottom-0 flex flex-col items-center">
        <span 
          className="text-5xl font-bold tabular-nums posture-transition"
          style={{ color: getScoreColor(score) }}
        >
          {score}
        </span>
        <span className="text-gray-400 text-sm font-medium tracking-wide">
          POSTURE SCORE
        </span>
      </div>
    </div>
  );
}

