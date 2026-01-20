"use client";

import { useState, useEffect } from "react";
import {
  NotificationSettings,
  NotificationType,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  getThresholdLabel,
} from "@/lib/notificationSettings";
import {
  requestNotificationPermission,
  getNotificationPermission,
  playPostureNudge,
  vibrateDevice,
  speak,
  sendBrowserNotification,
} from "@/lib/audioFeedback";
import { openCustomerPortal, getLicenseKey, clearLicenseKey } from "@/lib/lemonsqueezy";

// Preset options for delay (duration to trigger)
const DELAY_PRESETS = [
  { value: 10, label: "10s" },
  { value: 30, label: "30s" },
  { value: 60, label: "1m" },
  { value: 120, label: "2m" },
  { value: 300, label: "5m" },
  { value: 600, label: "10m" },
];

// Preset options for cooldown
const COOLDOWN_PRESETS = [
  { value: 60, label: "1m" },
  { value: 300, label: "5m" },
  { value: 900, label: "15m" },
  { value: 1800, label: "30m" },
  { value: 3600, label: "1hr" },
  { value: 7200, label: "2hr" },
];

interface SettingsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onSettingsChange?: (settings: NotificationSettings) => void;
  isMobile?: boolean;
  onTestVisual?: () => void;
  onLogout?: () => void;
}

/**
 * Settings panel for configuring posture notification preferences
 */
export default function SettingsPanel({
  isOpen,
  onClose,
  onSettingsChange,
  isMobile = false,
  onTestVisual,
  onLogout,
}: SettingsPanelProps) {
  const [settings, setSettings] = useState<NotificationSettings>(DEFAULT_SETTINGS);
  const [browserPermission, setBrowserPermission] = useState<
    NotificationPermission | "unsupported"
  >("default");
  const [supportsVibration, setSupportsVibration] = useState(false);
  const [supportsSpeech, setSupportsSpeech] = useState(false);
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);
  const [hasLicense, setHasLicense] = useState(false);

  // Load settings and check capabilities on mount
  useEffect(() => {
    setSettings(loadSettings());
    setBrowserPermission(getNotificationPermission());
    setSupportsVibration(typeof navigator !== "undefined" && "vibrate" in navigator);
    setSupportsSpeech(typeof window !== "undefined" && "speechSynthesis" in window);
    setHasLicense(!!getLicenseKey());
  }, []);

  // Handle opening customer portal
  const handleManageSubscription = async () => {
    setIsOpeningPortal(true);
    try {
      const opened = await openCustomerPortal();
      if (!opened) {
        alert("Unable to open subscription portal. Please try again.");
      }
    } finally {
      setIsOpeningPortal(false);
    }
  };

  // Handle logout/deactivation
  const handleLogout = () => {
    if (confirm("Are you sure you want to deactivate this device? You can reactivate with your license key.")) {
      clearLicenseKey();
      onLogout?.();
      onClose();
    }
  };

  // Update a single setting and persist
  const updateSetting = <K extends keyof NotificationSettings>(
    key: K,
    value: NotificationSettings[K]
  ) => {
    const newSettings = { ...settings, [key]: value };
    setSettings(newSettings);
    saveSettings(newSettings);
    onSettingsChange?.(newSettings);
  };

  // Test a notification type
  const testNotification = (type?: NotificationType) => {
    const notificationType = type ?? settings.notificationType;
    switch (notificationType) {
      case "audio":
        playPostureNudge();
        break;
      case "voice":
        speak("Sit up straight", 1.0);
        break;
      case "browser":
        sendBrowserNotification("PostureCoach", "Time to sit up straight! 🪑");
        break;
      case "vibration":
        vibrateDevice([150, 100, 150]);
        break;
      case "visual":
        onTestVisual?.();
        break;
    }
  };

  // Handle notification type change with permission request for browser notifications
  const handleNotificationTypeChange = async (type: NotificationType) => {
    if (type === "browser") {
      if (browserPermission === "denied") {
        return;
      }
      if (browserPermission !== "granted") {
        const granted = await requestNotificationPermission();
        setBrowserPermission(granted ? "granted" : "denied");
        if (!granted) return;
      }
    }
    updateSetting("notificationType", type);
    
    // Automatically test the selected notification type
    // Small delay to let the UI update first
    setTimeout(() => testNotification(type), 100);
  };

  // Build notification type options based on device type
  const notificationOptions: Array<{
    type: NotificationType | "smartwatch";
    label: string;
    available: boolean;
    hidden: boolean;
    comingSoon?: boolean;
  }> = [
    { 
      type: "audio", 
      label: "🔊 Sound", 
      available: true, 
      hidden: false 
    },
    { 
      type: "voice", 
      label: "🗣️ Voice", 
      available: supportsSpeech, 
      hidden: false 
    },
    { 
      type: "visual", 
      label: "✨ Flash", 
      available: true, 
      hidden: false 
    },
    {
      type: "browser",
      label: "🔔 Desktop",
      available: browserPermission !== "unsupported" && browserPermission !== "denied",
      hidden: isMobile, // Hide on mobile
    },
    {
      type: "vibration",
      label: "📳 Vibrate",
      available: supportsVibration,
      hidden: !isMobile, // Hide on desktop
    },
    {
      type: "smartwatch",
      label: "⌚ Smartwatch",
      available: false,
      hidden: false,
      comingSoon: true,
    },
  ];

  // Filter out hidden options
  const visibleOptions = notificationOptions.filter((opt) => !opt.hidden);

  // Format time display
  const formatTime = (seconds: number): string => {
    if (seconds < 60) return `${seconds}s`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
    return `${Math.floor(seconds / 3600)}hr`;
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-gray-900 border border-white/10 rounded-2xl p-5 w-full max-w-sm max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">
            Notification Settings
          </h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-white p-1 -m-1 transition-colors"
            aria-label="Close settings"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Enable/Disable toggle */}
        <div className="flex items-center justify-between py-3 border-b border-white/10">
          <div>
            <span className="text-gray-200 font-medium">Posture reminders</span>
            <p className="text-gray-500 text-xs mt-0.5">
              Get notified when you slouch
            </p>
          </div>
          <button
            onClick={() => updateSetting("enabled", !settings.enabled)}
            className={`relative w-11 h-6 rounded-full transition-colors ${
              settings.enabled ? "bg-emerald-500" : "bg-gray-600"
            }`}
            role="switch"
            aria-checked={settings.enabled}
          >
            <div
              className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                settings.enabled ? "translate-x-5" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>

        {settings.enabled && (
          <>
            {/* Notification type */}
            <div className="py-4 border-b border-white/10">
              <span className="text-gray-200 text-sm font-medium block mb-3">
                Notification type
              </span>
              <div className="grid grid-cols-2 gap-2">
                {visibleOptions.map(({ type, label, available, comingSoon }) => (
                  <button
                    key={type}
                    onClick={() => available && type !== "smartwatch" && handleNotificationTypeChange(type as NotificationType)}
                    disabled={!available}
                    className={`px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
                      settings.notificationType === type
                        ? "bg-emerald-500/20 border-emerald-500 text-emerald-400 border"
                        : available
                          ? "bg-gray-800 border-gray-700 text-gray-300 border hover:border-gray-500"
                          : "bg-gray-800/50 border-gray-800 text-gray-600 border cursor-not-allowed"
                    }`}
                  >
                    <span>{label}</span>
                    {comingSoon && (
                      <span className="block text-xs text-gray-500 mt-0.5">Coming soon</span>
                    )}
                  </button>
                ))}
              </div>

              {/* Permission denied warning */}
              {browserPermission === "denied" && !isMobile && (
                <p className="text-amber-400 text-xs mt-3 flex items-center gap-1.5">
                  <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                  Desktop notifications blocked. Check browser settings to enable.
                </p>
              )}

              {/* Test button */}
              <button
                onClick={() => testNotification()}
                className="mt-3 text-xs text-emerald-400 hover:text-emerald-300 transition-colors"
              >
                Test notification →
              </button>
            </div>

            {/* Slouching threshold */}
            <div className="py-4 border-b border-white/10">
              <div className="flex justify-between items-center mb-1">
                <span className="text-gray-200 text-sm font-medium">
                  Slouching threshold
                </span>
                <span className="text-emerald-400 text-sm font-semibold">
                  {getThresholdLabel(settings.threshold)}
                </span>
              </div>
              <p className="text-gray-500 text-xs mb-3">
                Anything beneath this will trigger alerts. This range is based on values set during calibration.
              </p>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={settings.threshold}
                onChange={(e) => updateSetting("threshold", Number(e.target.value))}
                className="w-full accent-emerald-500 h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer"
              />
              <div className="flex justify-between text-xs text-gray-500 mt-1">
                <span>0%</span>
                <span>50%</span>
                <span>100%</span>
              </div>
            </div>

            {/* Duration to trigger alert (renamed from "Delay before alert") */}
            <div className="py-4 border-b border-white/10">
              <div className="flex justify-between items-center mb-2">
                <div>
                  <span className="text-gray-200 text-sm font-medium">
                    Duration to trigger alert
                  </span>
                  <p className="text-gray-500 text-xs">
                    Length of time in bad posture before sending alert
                  </p>
                </div>
                <span className="text-emerald-400 text-sm font-semibold tabular-nums min-w-[3rem] text-right">
                  {formatTime(settings.delaySeconds)}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {DELAY_PRESETS.map(({ value, label }) => (
                  <button
                    key={value}
                    onClick={() => updateSetting("delaySeconds", value)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                      settings.delaySeconds === value
                        ? "bg-emerald-500/20 border-emerald-500 text-emerald-400 border"
                        : "bg-gray-800 border-gray-700 text-gray-400 border hover:border-gray-500 hover:text-gray-300"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Cooldown period */}
            <div className="py-4">
              <div className="flex justify-between items-center mb-2">
                <div>
                  <span className="text-gray-200 text-sm font-medium">
                    Cooldown period
                  </span>
                  <p className="text-gray-500 text-xs">
                    Minimum time between alerts
                  </p>
                </div>
                <span className="text-emerald-400 text-sm font-semibold tabular-nums min-w-[3rem] text-right">
                  {formatTime(settings.cooldownSeconds)}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {COOLDOWN_PRESETS.map(({ value, label }) => (
                  <button
                    key={value}
                    onClick={() => updateSetting("cooldownSeconds", value)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                      settings.cooldownSeconds === value
                        ? "bg-emerald-500/20 border-emerald-500 text-emerald-400 border"
                        : "bg-gray-800 border-gray-700 text-gray-400 border hover:border-gray-500 hover:text-gray-300"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Subscription Management */}
        {hasLicense && (
          <div className="pt-4 border-t border-white/10 mt-2">
            <span className="text-gray-200 text-sm font-medium block mb-3">
              Subscription
            </span>
            <div className="space-y-2">
              <button
                onClick={handleManageSubscription}
                disabled={isOpeningPortal}
                className="w-full flex items-center justify-between px-3 py-2.5 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-lg text-sm text-gray-300 transition-colors disabled:opacity-50"
              >
                <span className="flex items-center gap-2">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                  </svg>
                  {isOpeningPortal ? "Opening..." : "Manage Subscription"}
                </span>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                </svg>
              </button>
              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-gray-500 hover:text-red-400 transition-colors"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                </svg>
                Deactivate this device
              </button>
            </div>
          </div>
        )}

        {/* Reset to defaults */}
        <div className="pt-3 border-t border-white/10 mt-2">
          <button
            onClick={() => {
              setSettings(DEFAULT_SETTINGS);
              saveSettings(DEFAULT_SETTINGS);
              onSettingsChange?.(DEFAULT_SETTINGS);
            }}
            className="text-xs text-gray-500 hover:text-gray-400 transition-colors"
          >
            Reset to defaults
          </button>
        </div>
      </div>
    </div>
  );
}
