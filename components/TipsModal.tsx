"use client";

interface TipsModalProps {
  onDismiss: () => void;
}

export default function TipsModal({ onDismiss }: TipsModalProps) {
  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onDismiss}
    >
      <div 
        className="w-full max-w-xs bg-gray-900/95 backdrop-blur-md border border-white/10 rounded-xl p-5 shadow-lg animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <h2 className="text-lg md:text-xl font-bold text-white text-center mb-4">Quick Tips</h2>

        {/* Tips */}
        <div className="space-y-3 mb-5">
          {/* Tip 1 */}
          <div className="flex items-center gap-3">
            <span className="text-lg">📷</span>
            <p className="text-white text-sm md:text-base font-medium">
              Face camera directly
            </p>
          </div>

          {/* Tip 2 */}
          <div className="flex items-center gap-3">
            <span className="text-lg">🔄</span>
            <p className="text-white text-sm md:text-base font-medium">
              Tap <strong className="text-amber-400 font-semibold">Recalibrate</strong> if you move
            </p>
          </div>

          {/* Tip 3 - Privacy */}
          <div className="flex items-center gap-3">
            <span className="text-lg">🔒</span>
            <p className="text-white text-sm md:text-base font-medium">
              <strong className="text-emerald-400">100% private</strong> — video never leaves your device
            </p>
          </div>
        </div>

        {/* Action button */}
        <button
          onClick={onDismiss}
          className="w-full py-2.5 bg-emerald-500 hover:bg-emerald-400 rounded-lg font-semibold text-white text-sm transition-colors active:scale-[0.98]"
        >
          Got it
        </button>
      </div>
    </div>
  );
}
