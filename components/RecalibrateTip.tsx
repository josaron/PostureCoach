"use client";

import { useEffect, useState } from "react";

interface RecalibrateTipProps {
  show: boolean;
  onDismiss: () => void;
  autoDismissMs?: number;
}

export default function RecalibrateTip({ 
  show, 
  onDismiss, 
  autoDismissMs = 6000 
}: RecalibrateTipProps) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (show) {
      // Small delay before showing for a smoother feel
      const showTimer = setTimeout(() => setIsVisible(true), 100);
      
      // Auto-dismiss after specified time
      const dismissTimer = setTimeout(() => {
        setIsVisible(false);
        setTimeout(onDismiss, 300); // Wait for exit animation
      }, autoDismissMs);

      return () => {
        clearTimeout(showTimer);
        clearTimeout(dismissTimer);
      };
    } else {
      setIsVisible(false);
    }
  }, [show, autoDismissMs, onDismiss]);

  if (!show) return null;

  return (
    <div 
      className={`fixed bottom-4 left-4 right-4 z-50 transition-all duration-300 ${
        isVisible 
          ? "opacity-100 translate-y-0" 
          : "opacity-0 translate-y-4"
      }`}
    >
      <div className="max-w-sm mx-auto bg-gray-800/95 border border-white/10 rounded-xl p-3 backdrop-blur-sm shadow-xl">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 shrink-0 rounded-lg bg-amber-500/20 flex items-center justify-center">
            <span className="text-base">💡</span>
          </div>
          <p className="text-gray-300 text-xs flex-1 leading-relaxed">
            Moved your device? Tap <strong className="text-emerald-400">Recalibrate</strong> to update.
          </p>
          <button 
            onClick={() => {
              setIsVisible(false);
              setTimeout(onDismiss, 300);
            }}
            className="text-gray-500 hover:text-gray-300 transition-colors p-1"
            aria-label="Dismiss tip"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
