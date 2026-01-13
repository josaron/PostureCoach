/**
 * Audio feedback utilities for calibration countdown
 * Uses Web Audio API for beeps and Web Speech API for announcements
 */

let audioContext: AudioContext | null = null;
let isAudioUnlocked = false;

// Lazily initialize AudioContext (must be triggered by user interaction)
const getAudioContext = (): AudioContext | null => {
  if (typeof window === "undefined") return null;
  
  if (!audioContext) {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioContextClass) {
      audioContext = new AudioContextClass();
    }
  }
  
  return audioContext;
};

/**
 * Unlock audio for mobile browsers - MUST be called during a user gesture (click/tap)
 * Uses the iOS-compatible buffer source pattern to unlock AudioContext
 * 
 * IMPORTANT: Call this synchronously (don't await) to preserve the user gesture context
 */
export const unlockAudio = (): void => {
  const ctx = getAudioContext();
  if (!ctx) return;
  
  // Already unlocked
  if (isAudioUnlocked && ctx.state === "running") return;
  
  try {
    // iOS unlock pattern: Play an empty buffer source FIRST
    // This synchronously unlocks the AudioContext during the gesture
    // Oscillators don't work for unlocking on iOS - must use buffer source
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
    
    // Resume if suspended - call after buffer source to ensure unlock
    if (ctx.state === "suspended") {
      ctx.resume().catch((e) => console.warn("AudioContext resume failed:", e));
    }
    
    // Now play an audible "ready" beep as feedback
    // This should work now that the context is unlocked
    setTimeout(() => {
      playBeep(660, 80, 0.15);
    }, 10);
    
    isAudioUnlocked = true;
  } catch (error) {
    console.warn("Failed to unlock audio:", error);
  }
};

/**
 * Play a simple beep tone
 */
export const playBeep = (
  frequency: number = 440,
  duration: number = 100,
  volume: number = 0.3
): void => {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);

    oscillator.frequency.value = frequency;
    oscillator.type = "sine";

    const now = ctx.currentTime;
    gainNode.gain.setValueAtTime(volume, now);
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + duration / 1000);

    oscillator.start(now);
    oscillator.stop(now + duration / 1000);
  } catch (error) {
    console.warn("Audio playback failed:", error);
  }
};

/**
 * Play countdown tick - pitch progressively increases as countdown approaches zero
 */
export const playCountdownTick = (secondsRemaining: number, totalSeconds: number = 7): void => {
  if (secondsRemaining <= 0) return;
  
  // Calculate progress (0 = just started, 1 = about to finish)
  const progress = 1 - (secondsRemaining / totalSeconds);
  
  // Frequency ramps from 400Hz to 880Hz as countdown progresses
  const baseFreq = 400;
  const maxFreq = 880;
  const frequency = baseFreq + (maxFreq - baseFreq) * progress;
  
  // Volume and duration slightly increase for final 3 seconds
  const isFinal = secondsRemaining <= 3;
  const volume = isFinal ? 0.4 : 0.3;
  const duration = isFinal ? 120 : 100;
  
  playBeep(frequency, duration, volume);
};

/**
 * Play capture sound (when posture is captured)
 */
export const playCaptureSound = (): void => {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    // Two-tone "capture" sound
    const now = ctx.currentTime;
    
    // First tone
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.frequency.value = 880;
    osc1.type = "sine";
    gain1.gain.setValueAtTime(0.3, now);
    gain1.gain.exponentialRampToValueAtTime(0.01, now + 0.15);
    osc1.start(now);
    osc1.stop(now + 0.15);

    // Second tone (higher)
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.frequency.value = 1100;
    osc2.type = "sine";
    gain2.gain.setValueAtTime(0.3, now + 0.1);
    gain2.gain.exponentialRampToValueAtTime(0.01, now + 0.25);
    osc2.start(now + 0.1);
    osc2.stop(now + 0.25);
  } catch (error) {
    console.warn("Audio playback failed:", error);
  }
};

/**
 * Play success chime (calibration complete)
 */
export const playSuccessSound = (): void => {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99]; // C5, E5, G5 - major chord arpeggio

    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = freq;
      osc.type = "sine";
      
      const startTime = now + i * 0.1;
      gain.gain.setValueAtTime(0.25, startTime);
      gain.gain.exponentialRampToValueAtTime(0.01, startTime + 0.3);
      osc.start(startTime);
      osc.stop(startTime + 0.3);
    });
  } catch (error) {
    console.warn("Audio playback failed:", error);
  }
};

/**
 * Play error/failure sound
 */
export const playErrorSound = (): void => {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    
    // Descending two-tone
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.frequency.value = 440;
    osc1.type = "sine";
    gain1.gain.setValueAtTime(0.3, now);
    gain1.gain.exponentialRampToValueAtTime(0.01, now + 0.2);
    osc1.start(now);
    osc1.stop(now + 0.2);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.frequency.value = 330;
    osc2.type = "sine";
    gain2.gain.setValueAtTime(0.3, now + 0.15);
    gain2.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
    osc2.start(now + 0.15);
    osc2.stop(now + 0.35);
  } catch (error) {
    console.warn("Audio playback failed:", error);
  }
};

/**
 * Play phase transition sound (switching from good to bad posture phase)
 */
export const playPhaseTransitionSound = (): void => {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    
    // Distinct "attention" double-beep
    [0, 0.15].forEach((delay) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = 600;
      osc.type = "sine";
      gain.gain.setValueAtTime(0.35, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.01, now + delay + 0.1);
      osc.start(now + delay);
      osc.stop(now + delay + 0.1);
    });
  } catch (error) {
    console.warn("Audio playback failed:", error);
  }
};

/**
 * Speak text using Web Speech API
 */
export const speak = (text: string, rate: number = 1.1): void => {
  if (typeof window === "undefined" || !window.speechSynthesis) return;

  try {
    // Cancel any ongoing speech
    speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = rate;
    utterance.volume = 0.9;
    utterance.pitch = 1.0;

    speechSynthesis.speak(utterance);
  } catch (error) {
    console.warn("Speech synthesis failed:", error);
  }
};

/**
 * Announce calibration phase with speech
 */
export const announcePhase = (phase: "good" | "bad" | "complete" | "failed"): void => {
  const messages: Record<string, string> = {
    good: "Hold your best posture",
    bad: "Now slouch",
    complete: "Calibration complete",
    failed: "Calibration failed, please try again",
  };

  speak(messages[phase]);
};

// ============================================
// POSTURE NOTIFICATION SYSTEM
// ============================================

import type { NotificationSettings } from "./notificationSettings";

/**
 * Result of triggering a posture nudge
 * Used to coordinate visual notifications which require React state
 */
export interface NudgeResult {
  playedAudio: boolean;
  sentBrowserNotification: boolean;
  vibratedDevice: boolean;
  shouldShowVisual: boolean;
}

/**
 * Play a gentle posture nudge sound
 * Two-tone chime that's attention-getting but not jarring
 */
export const playPostureNudge = (): void => {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;

    // First tone: C5 (soft)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.frequency.value = 523;
    osc1.type = "sine";
    gain1.gain.setValueAtTime(0.15, now);
    gain1.gain.exponentialRampToValueAtTime(0.01, now + 0.12);
    osc1.start(now);
    osc1.stop(now + 0.12);

    // Second tone: E5 (softer, slightly delayed)
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.frequency.value = 659;
    osc2.type = "sine";
    gain2.gain.setValueAtTime(0.12, now + 0.12);
    gain2.gain.exponentialRampToValueAtTime(0.01, now + 0.27);
    osc2.start(now + 0.12);
    osc2.stop(now + 0.27);
  } catch (error) {
    console.warn("Posture nudge sound failed:", error);
  }
};

/**
 * Trigger device vibration (mobile only)
 * Returns true if vibration was supported and triggered
 * 
 * Note: Not supported on iOS Safari
 */
export const vibrateDevice = (pattern: number | number[] = 200): boolean => {
  if (typeof navigator === "undefined" || !("vibrate" in navigator)) {
    return false;
  }

  try {
    navigator.vibrate(pattern);
    return true;
  } catch {
    return false;
  }
};

/**
 * Check if browser notifications are supported
 */
export const isBrowserNotificationSupported = (): boolean => {
  return typeof window !== "undefined" && "Notification" in window;
};

/**
 * Request permission for browser notifications
 * Must be called during a user gesture (click/tap)
 */
export const requestNotificationPermission = async (): Promise<boolean> => {
  if (!isBrowserNotificationSupported()) return false;

  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;

  try {
    const permission = await Notification.requestPermission();
    return permission === "granted";
  } catch {
    return false;
  }
};

/**
 * Get current browser notification permission status
 */
export const getNotificationPermission = (): NotificationPermission | "unsupported" => {
  if (!isBrowserNotificationSupported()) return "unsupported";
  return Notification.permission;
};

/**
 * Send a browser notification
 * Only works if permission has been granted
 */
export const sendBrowserNotification = (title: string, body: string): boolean => {
  if (!isBrowserNotificationSupported()) return false;
  if (Notification.permission !== "granted") return false;

  try {
    new Notification(title, {
      body,
      icon: "/icon-192.png",
      tag: "posture-nudge", // Prevents duplicate notifications
      silent: false,
    });
    return true;
  } catch {
    return false;
  }
};

/**
 * Trigger a posture nudge based on user settings
 * Dispatches to the appropriate notification type
 */
export const triggerPostureNudge = (settings: NotificationSettings): NudgeResult => {
  const result: NudgeResult = {
    playedAudio: false,
    sentBrowserNotification: false,
    vibratedDevice: false,
    shouldShowVisual: false,
  };

  switch (settings.notificationType) {
    case "audio":
      playPostureNudge();
      result.playedAudio = true;
      break;

    case "voice":
      speak("Sit up straight", 1.0);
      break;

    case "browser":
      result.sentBrowserNotification = sendBrowserNotification(
        "PostureCoach",
        "Time to sit up straight! 🪑"
      );
      break;

    case "vibration":
      // Double-buzz pattern for gentle notification
      result.vibratedDevice = vibrateDevice([150, 100, 150]);
      break;

    case "visual":
      result.shouldShowVisual = true;
      break;
  }

  return result;
};
