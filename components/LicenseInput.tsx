"use client";

import { useState } from "react";
import { validateLicense, saveLicenseKey } from "@/lib/lemonsqueezy";

interface LicenseInputProps {
  onSuccess: () => void;
  onCancel?: () => void;
  compact?: boolean;
}

/**
 * License key input component
 * Allows users to enter and validate their license key
 */
export default function LicenseInput({
  onSuccess,
  onCancel,
  compact = false,
}: LicenseInputProps) {
  const [licenseKey, setLicenseKey] = useState("");
  const [isValidating, setIsValidating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    const trimmedKey = licenseKey.trim();
    if (!trimmedKey) {
      setError("Please enter a license key");
      return;
    }

    setIsValidating(true);
    setError(null);

    try {
      const result = await validateLicense(trimmedKey, { skipCache: true });

      if (result.valid) {
        saveLicenseKey(trimmedKey);
        onSuccess();
      } else {
        setError(result.error || "Invalid license key");
      }
    } catch {
      setError("Failed to validate license. Please try again.");
    } finally {
      setIsValidating(false);
    }
  };

  if (compact) {
    return (
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex gap-2">
          <input
            type="text"
            value={licenseKey}
            onChange={(e) => setLicenseKey(e.target.value)}
            placeholder="Enter license key"
            className="flex-1 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-white text-sm placeholder-gray-500 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
            disabled={isValidating}
          />
          <button
            type="submit"
            disabled={isValidating || !licenseKey.trim()}
            className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:bg-gray-600 disabled:cursor-not-allowed text-white text-sm font-medium rounded-lg transition-colors"
          >
            {isValidating ? "..." : "Activate"}
          </button>
        </div>
        {error && (
          <p className="text-red-400 text-xs">{error}</p>
        )}
      </form>
    );
  }

  return (
    <div className="w-full max-w-md mx-auto">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="license-key"
            className="block text-sm font-medium text-gray-300 mb-2"
          >
            License Key
          </label>
          <input
            id="license-key"
            type="text"
            value={licenseKey}
            onChange={(e) => setLicenseKey(e.target.value)}
            placeholder="XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX"
            className="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-all font-mono text-sm"
            disabled={isValidating}
            autoComplete="off"
            spellCheck={false}
          />
          <p className="text-gray-500 text-xs mt-2">
            You received this key via email after purchase
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
            <svg
              className="w-5 h-5 text-red-400 shrink-0 mt-0.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <p className="text-red-400 text-sm">{error}</p>
          </div>
        )}

        <div className="flex gap-3">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 px-4 py-3 bg-gray-800 hover:bg-gray-700 text-gray-300 font-medium rounded-xl transition-colors"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={isValidating || !licenseKey.trim()}
            className={`${onCancel ? "flex-1" : "w-full"} px-4 py-3 bg-white/10 hover:bg-white/15 border border-white/20 hover:border-white/30 disabled:bg-white/5 disabled:border-white/10 disabled:text-gray-500 disabled:cursor-not-allowed text-white font-medium rounded-xl transition-colors flex items-center justify-center gap-2`}
          >
            {isValidating ? (
              <>
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Validating...
              </>
            ) : (
              "Activate License"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
