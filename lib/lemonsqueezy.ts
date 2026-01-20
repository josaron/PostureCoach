/**
 * Lemon Squeezy license key management utilities
 * 
 * This module provides client-side helpers for managing license keys
 * and communicating with the license validation API.
 */

const LICENSE_KEY_STORAGE_KEY = "posturecoach_license_key";
const LICENSE_VALIDATED_AT_KEY = "posturecoach_license_validated_at";
const VALIDATION_CACHE_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface LicenseValidationResult {
  valid: boolean;
  error?: string;
  licenseKey?: {
    key: string;
    status: string;
    activationLimit: number;
    activationsCount: number;
    expiresAt: string | null;
  };
  subscription?: {
    status: string;
    renewsAt: string | null;
    endsAt: string | null;
    productName: string;
    variantName: string;
  };
  customer?: {
    email: string;
    name: string;
  };
}

export interface CustomerPortalResult {
  url: string;
  error?: string;
}

/**
 * Get the stored license key from localStorage
 */
export function getLicenseKey(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(LICENSE_KEY_STORAGE_KEY);
}

/**
 * Save a license key to localStorage
 */
export function saveLicenseKey(key: string): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(LICENSE_KEY_STORAGE_KEY, key);
}

/**
 * Clear the stored license key from localStorage
 */
export function clearLicenseKey(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(LICENSE_KEY_STORAGE_KEY);
  localStorage.removeItem(LICENSE_VALIDATED_AT_KEY);
}

/**
 * Get the timestamp of last successful validation
 */
export function getLastValidationTime(): number | null {
  if (typeof window === "undefined") return null;
  const timestamp = localStorage.getItem(LICENSE_VALIDATED_AT_KEY);
  return timestamp ? parseInt(timestamp, 10) : null;
}

/**
 * Update the last validation timestamp
 */
export function setLastValidationTime(): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(LICENSE_VALIDATED_AT_KEY, Date.now().toString());
}

/**
 * Check if cached validation is still valid
 */
export function isCachedValidationValid(): boolean {
  const lastValidation = getLastValidationTime();
  if (!lastValidation) return false;
  return Date.now() - lastValidation < VALIDATION_CACHE_DURATION_MS;
}

/**
 * Validate a license key via the API
 * This calls our server-side endpoint which securely communicates with Lemon Squeezy
 */
export async function validateLicense(
  licenseKey: string,
  options: { skipCache?: boolean } = {}
): Promise<LicenseValidationResult> {
  // Check cache first (unless explicitly skipped)
  if (!options.skipCache && isCachedValidationValid()) {
    const storedKey = getLicenseKey();
    if (storedKey === licenseKey) {
      return {
        valid: true,
        licenseKey: {
          key: licenseKey,
          status: "active",
          activationLimit: 0,
          activationsCount: 0,
          expiresAt: null,
        },
      };
    }
  }

  try {
    const response = await fetch("/api/license/validate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ licenseKey }),
    });

    const data = await response.json();

    if (data.valid) {
      setLastValidationTime();
    }

    return data;
  } catch (error) {
    console.error("License validation error:", error);
    return {
      valid: false,
      error: "Failed to validate license. Please check your connection and try again.",
    };
  }
}

/**
 * Get the customer portal URL for managing subscription
 */
export async function getCustomerPortalUrl(
  licenseKey: string
): Promise<CustomerPortalResult> {
  try {
    const response = await fetch("/api/license/portal", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ licenseKey }),
    });

    const data = await response.json();
    return data;
  } catch (error) {
    console.error("Customer portal error:", error);
    return {
      url: "",
      error: "Failed to get customer portal URL. Please try again.",
    };
  }
}

/**
 * Open the customer portal in a new tab
 */
export async function openCustomerPortal(licenseKey?: string): Promise<boolean> {
  const key = licenseKey || getLicenseKey();
  if (!key) {
    console.error("No license key available");
    return false;
  }

  const result = await getCustomerPortalUrl(key);
  if (result.url) {
    window.open(result.url, "_blank", "noopener,noreferrer");
    return true;
  }

  return false;
}

/**
 * Get the checkout URL from environment
 */
export function getCheckoutUrl(): string {
  return process.env.NEXT_PUBLIC_LEMONSQUEEZY_CHECKOUT_URL || "";
}

/**
 * Open checkout in a new tab
 */
export function openCheckout(): void {
  const url = getCheckoutUrl();
  if (url) {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
