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
 * Plays an audible "ready" beep to fully unlock AudioContext on iOS
 * 
 * IMPORTANT: Call this synchronously (don't await) to preserve the user gesture context
 */
export const unlockAudio = (): void => {
  const ctx = getAudioContext();
  if (!ctx) return;
  
  // Already unlocked
  if (isAudioUnlocked && ctx.state === "running") return;
  
  try {
    // Resume if suspended - this returns a promise but we don't await
    // The resume will happen async but the gesture context is preserved
    if (ctx.state === "suspended") {
      ctx.resume().catch((e) => console.warn("AudioContext resume failed:", e));
    }
    
    // Play an audible "ready" beep to fully unlock on iOS Safari
    // Nearly-silent sounds don't properly unlock on all iOS versions
    // This serves as audio feedback that the app is responding
    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();
    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);
    
    oscillator.frequency.value = 660; // Pleasant tone
    oscillator.type = "sine";
    
    const now = ctx.currentTime;
    // Short audible beep with quick fade out
    gainNode.gain.setValueAtTime(0.15, now);
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.08);
    
    oscillator.start(now);
    oscillator.stop(now + 0.08);
    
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
