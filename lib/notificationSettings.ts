/**
 * Notification settings for posture reminders
 * Supports multiple notification types with configurable thresholds and timing
 */

export type NotificationType = "audio" | "voice" | "browser" | "vibration" | "visual";

export interface NotificationSettings {
  enabled: boolean;
  threshold: number;           // 0-50: posture score at or below this triggers alerts
  delaySeconds: number;        // How long bad posture must persist before nudge (up to 600s / 10 min)
  cooldownSeconds: number;     // Minimum gap between nudges (up to 7200s / 120 min)
  notificationType: NotificationType;
}

export const DEFAULT_SETTINGS: NotificationSettings = {
  enabled: true,
  threshold: 25,               // Default to "Slouching" level
  delaySeconds: 10,
  cooldownSeconds: 60,
  notificationType: "audio",
};

const STORAGE_KEY = "postureNotificationSettings";

/**
 * Get the label for a threshold value
 * Matches the posture classification ranges:
 * - Below 15%: Poor
 * - 15-35%: Slouching
 * - 36-60%: Okay
 * - 61-75%: Solid
 * - 76-100%: Excellent
 */
export const getThresholdLabel = (threshold: number): string => {
  if (threshold < 15) return "Poor";
  if (threshold <= 35) return "Slouching";
  if (threshold <= 60) return "Okay";
  if (threshold <= 75) return "Solid";
  return "Excellent";
};

/**
 * Load notification settings from localStorage
 * Falls back to defaults if not found or invalid
 */
export const loadSettings = (): NotificationSettings => {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;

  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return DEFAULT_SETTINGS;

    const parsed = JSON.parse(stored);
    
    // Migration: convert old string threshold to number
    if (typeof parsed.threshold === "string") {
      switch (parsed.threshold) {
        case "poor":
          parsed.threshold = 5;
          break;
        case "slouching":
          parsed.threshold = 25;
          break;
        case "okay":
          parsed.threshold = 50;
          break;
        default:
          parsed.threshold = 25;
      }
    }
    
    // Merge with defaults to handle any missing fields from older versions
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_SETTINGS;
  }
};

/**
 * Save notification settings to localStorage
 */
export const saveSettings = (settings: NotificationSettings): void => {
  if (typeof window === "undefined") return;

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (error) {
    console.warn("Failed to save notification settings:", error);
  }
};

/**
 * Check if a posture score should trigger a notification
 * Triggers when the raw posture percent is at or below the threshold
 */
export const shouldNotifyForScore = (
  rawPercent: number,
  threshold: number
): boolean => {
  return rawPercent <= threshold;
};
