"use client";

import { useState } from "react";
import LicenseInput from "./LicenseInput";
import { getCheckoutUrl } from "@/lib/lemonsqueezy";

interface PaywallProps {
  onLicenseActivated: () => void;
}

/**
 * Paywall component shown to users without a valid license
 * Single hero section landing page
 */
export default function Paywall({ onLicenseActivated }: PaywallProps) {
  const [showLicenseInput, setShowLicenseInput] = useState(false);

  const checkoutUrl = getCheckoutUrl();

  return (
    <div className="h-screen bg-gradient-to-br from-[#0a0a0f] via-[#0f0f18] to-[#0a0a0f] relative overflow-hidden flex flex-col">
      {/* Background decoration */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-emerald-500/5 rounded-full blur-3xl" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-violet-500/5 rounded-full blur-3xl" />
      </div>

      {/* Main content - centered */}
      <div className="relative z-10 flex-1 flex items-center justify-center px-6">
        <div className="text-center max-w-lg">
          {/* Title & tagline */}
          <h1 className="text-4xl md:text-5xl font-bold text-white mb-3">
            PostureCoach
          </h1>
          <p className="text-lg text-gray-400 mb-8">
            AI-powered posture feedback to help you sit better and feel great.
          </p>

          {/* Primary CTA */}
          {checkoutUrl ? (
            <a
              href={checkoutUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-8 py-4 bg-emerald-500 hover:bg-emerald-600 text-white font-semibold rounded-xl transition-colors shadow-lg shadow-emerald-500/20"
            >
              <span>Get Started</span>
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M17 8l4 4m0 0l-4 4m4-4H3"
                />
              </svg>
            </a>
          ) : (
            <p className="text-amber-400 text-sm">
              Checkout not configured. Set NEXT_PUBLIC_LEMONSQUEEZY_CHECKOUT_URL.
            </p>
          )}

          {/* License activation */}
          <div className="mt-8">
            <button
              onClick={() => setShowLicenseInput(!showLicenseInput)}
              className="inline-flex items-center gap-2 text-gray-400 hover:text-white text-sm transition-colors"
            >
              <span>Already have a license key?</span>
              <svg
                className={`w-4 h-4 transition-transform duration-200 ${showLicenseInput ? "rotate-180" : ""}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 9l-7 7-7-7"
                />
              </svg>
            </button>

            <div
              className={`grid transition-all duration-300 ease-in-out ${
                showLicenseInput ? "grid-rows-[1fr] opacity-100 mt-4" : "grid-rows-[0fr] opacity-0"
              }`}
            >
              <div className="overflow-hidden">
                <div className="max-w-sm mx-auto">
                  <LicenseInput onSuccess={onLicenseActivated} compact />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="relative z-10 pb-6 text-center text-gray-500 text-sm">
        <a
          href="mailto:posturecoach@gmail.com"
          className="hover:text-gray-400 transition-colors"
        >
          Contact Support
        </a>
      </div>
    </div>
  );
}
