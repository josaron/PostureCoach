"use client";

import { useEffect, useState, useCallback } from "react";

interface VisualNudgeProps {
  /** Timestamp of last trigger (0 = no active trigger) */
  trigger: number;
  /** Callback when user dismisses the nudge */
  onDismiss: () => void;
  /** Callback when user snoozes - receives snooze duration in seconds */
  onSnooze: (durationSeconds: number) => void;
}

/**
 * Prominent visual notification for posture reminders
 * Full-screen pulsing overlay with action buttons
 */
export default function VisualNudge({ trigger, onDismiss, onSnooze }: VisualNudgeProps) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (trigger === 0) {
      setIsVisible(false);
      return;
    }
    setIsVisible(true);
  }, [trigger]);

  const handleDismiss = useCallback(() => {
    setIsVisible(false);
    onDismiss();
  }, [onDismiss]);

  const handleSnooze = useCallback((seconds: number) => {
    setIsVisible(false);
    onSnooze(seconds);
  }, [onSnooze]);

  if (!isVisible) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center animate-pulse-bg">
      {/* Pulsing background overlay */}
      <div className="absolute inset-0 bg-gradient-to-br from-red-600/95 via-orange-500/90 to-red-700/95" />
      
      {/* Content panel */}
      <div className="relative z-10 flex flex-col items-center justify-center text-center px-6 py-12 max-w-md mx-4">
        {/* Warning icon */}
        <div className="w-20 h-20 mb-6 rounded-full bg-white/20 flex items-center justify-center animate-bounce-slow">
          <svg 
            className="w-12 h-12 text-white" 
            fill="none" 
            stroke="currentColor" 
            viewBox="0 0 24 24"
          >
            <path 
              strokeLinecap="round" 
              strokeLinejoin="round" 
              strokeWidth={2} 
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" 
            />
          </svg>
        </div>

        {/* Main message */}
        <h1 className="text-4xl sm:text-5xl font-bold text-white mb-3 drop-shadow-lg">
          Sit up straight!
        </h1>
        <p className="text-white/80 text-lg mb-10">
          Your posture needs attention
        </p>

        {/* Action buttons */}
        <div className="flex flex-col gap-3 w-full max-w-xs">
          {/* Primary dismiss button */}
          <button
            onClick={handleDismiss}
            className="w-full py-4 px-6 bg-white text-red-600 font-bold text-lg rounded-xl shadow-lg hover:bg-gray-100 active:scale-95 transition-all"
          >
            Got it!
          </button>

          {/* Snooze options */}
          <div className="flex gap-3">
            <button
              onClick={() => handleSnooze(60)}
              className="flex-1 py-3 px-4 bg-white/20 text-white font-medium rounded-xl border border-white/30 hover:bg-white/30 active:scale-95 transition-all"
            >
              Snooze 1 min
            </button>
            <button
              onClick={() => handleSnooze(600)}
              className="flex-1 py-3 px-4 bg-white/20 text-white font-medium rounded-xl border border-white/30 hover:bg-white/30 active:scale-95 transition-all"
            >
              Snooze 10 min
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
