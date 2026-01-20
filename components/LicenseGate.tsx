"use client";

import { useState, useEffect, useCallback, createContext, useContext } from "react";
import {
  getLicenseKey,
  validateLicense,
  clearLicenseKey,
  isCachedValidationValid,
} from "@/lib/lemonsqueezy";
import Paywall from "./Paywall";

type LicenseStatus = "loading" | "valid" | "invalid" | "expired";

interface LicenseContextValue {
  status: LicenseStatus;
  revalidate: () => Promise<void>;
  logout: () => void;
}

const LicenseContext = createContext<LicenseContextValue | null>(null);

/**
 * Hook to access license context
 */
export function useLicense() {
  const context = useContext(LicenseContext);
  if (!context) {
    throw new Error("useLicense must be used within a LicenseGate");
  }
  return context;
}

interface LicenseGateProps {
  children: React.ReactNode;
}

/**
 * License gate component
 * Wraps the main application and shows a paywall if the user doesn't have a valid license
 */
export default function LicenseGate({ children }: LicenseGateProps) {
  const [status, setStatus] = useState<LicenseStatus>("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const checkLicense = useCallback(async (skipCache = false) => {
    const licenseKey = getLicenseKey();

    // No license key stored
    if (!licenseKey) {
      setStatus("invalid");
      return;
    }

    // If we have a cached validation and it's still valid, trust it
    if (!skipCache && isCachedValidationValid()) {
      setStatus("valid");
      return;
    }

    // Validate with the server
    setStatus("loading");
    const result = await validateLicense(licenseKey, { skipCache: true });

    if (result.valid) {
      setStatus("valid");
      setErrorMessage(null);
    } else {
      // Check if the license expired vs just invalid
      if (
        result.error?.toLowerCase().includes("expired") ||
        result.error?.toLowerCase().includes("cancelled")
      ) {
        setStatus("expired");
        setErrorMessage(
          "Your subscription has expired. Please renew to continue using PostureCoach."
        );
      } else {
        setStatus("invalid");
        setErrorMessage(result.error || null);
      }
      // Clear the invalid license key
      clearLicenseKey();
    }
  }, []);

  // Check license on mount
  useEffect(() => {
    checkLicense();
  }, [checkLicense]);

  // Revalidate function for manual refresh
  const revalidate = useCallback(async () => {
    await checkLicense(true);
  }, [checkLicense]);

  // Logout function to clear license
  const logout = useCallback(() => {
    clearLicenseKey();
    setStatus("invalid");
  }, []);

  // Handle successful license activation
  const handleLicenseActivated = useCallback(() => {
    setStatus("valid");
    setErrorMessage(null);
  }, []);

  // Loading state
  if (status === "loading") {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#0a0a0f] via-[#0f0f18] to-[#0a0a0f] flex items-center justify-center">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-emerald-500/30 border-t-emerald-500 rounded-full animate-spin mx-auto mb-4" />
          <p className="text-gray-400">Checking license...</p>
        </div>
      </div>
    );
  }

  // Invalid or expired license - show paywall
  if (status === "invalid" || status === "expired") {
    return (
      <div>
        {errorMessage && status === "expired" && (
          <div className="fixed top-0 left-0 right-0 z-50 bg-amber-500/10 border-b border-amber-500/20 px-4 py-3">
            <p className="text-center text-amber-400 text-sm">
              {errorMessage}
            </p>
          </div>
        )}
        <Paywall onLicenseActivated={handleLicenseActivated} />
      </div>
    );
  }

  // Valid license - render the app
  return (
    <LicenseContext.Provider value={{ status, revalidate, logout }}>
      {children}
    </LicenseContext.Provider>
  );
}
