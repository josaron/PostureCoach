"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { PoseLandmarker, FilesetResolver, DrawingUtils } from "@mediapipe/tasks-vision";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { 
  analyzePosture, 
  smoothScore, 
  smoothMetrics,
  capturePostureMeasurement,
  captureSidePostureMeasurement,
  detectViewingAngle,
  classifyPosture,
  type PostureCalibration,
  type PostureMeasurement,
  type SidePostureMeasurement,
  type PostureMetrics,
  type ViewingAngle,
  type PostureCategoryInfo
} from "@/lib/postureAnalysis";
import {
  unlockAudio,
  playCountdownTick,
  playCaptureSound,
  playSuccessSound,
  playErrorSound,
  playPhaseTransitionSound,
  announcePhase,
  triggerPostureNudge,
} from "@/lib/audioFeedback";
import {
  NotificationSettings,
  DEFAULT_SETTINGS,
  loadSettings,
  shouldNotifyForScore,
} from "@/lib/notificationSettings";
import PostureGauge from "./PostureGauge";
import PostureOverlay from "./PostureOverlay";
import TipsModal from "./TipsModal";
import RecalibrateTip from "./RecalibrateTip";
import SettingsPanel from "./SettingsPanel";
import VisualNudge from "./VisualNudge";
import { useLicense } from "./LicenseGate";

// Custom pose connections - face and shoulders only (landmarks 0-12)
// Excludes all body landmarks below shoulders to prevent hallucinated positions
const UPPER_BODY_CONNECTIONS: Array<{ start: number; end: number }> = [
  // Face connections
  { start: 0, end: 1 },   // nose to left eye inner
  { start: 1, end: 2 },   // left eye inner to left eye
  { start: 2, end: 3 },   // left eye to left eye outer
  { start: 0, end: 4 },   // nose to right eye inner
  { start: 4, end: 5 },   // right eye inner to right eye
  { start: 5, end: 6 },   // right eye to right eye outer
  { start: 3, end: 7 },   // left eye outer to left ear
  { start: 6, end: 8 },   // right eye outer to right ear
  { start: 9, end: 10 },  // mouth left to mouth right
  
  // Shoulders
  { start: 11, end: 12 }, // left shoulder to right shoulder
];

// Only landmarks 0-12: face (nose, eyes, ears, mouth) + shoulders
// drawLandmarks() ignores visibility, so we must manually draw only these indices
const VISIBLE_LANDMARK_INDICES = new Set([
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, // Face
  11, 12,                            // Shoulders
]);

type CameraState = "idle" | "requesting" | "active" | "denied" | "error";
type CalibrationStep = "idle" | "waiting" | "countdown-good" | "countdown-bad" | "complete" | "failed";

const defaultMetrics: PostureMetrics = {
  headHeightScore: 50,
  shoulderWidthScore: 50,
  shoulderLevelScore: 50,
  headTiltScore: 50,
  spineAlignmentScore: 50,
};

const CALIBRATION_MESSAGES = {
  "waiting": "Get ready to calibrate...",
  "countdown-good": "Sit up straight with your best posture",
  "countdown-good-side": "Stand/sit with your best side posture",
  "countdown-bad": "Now slouch like you normally would when tired",
  "countdown-bad-side": "Now slouch forward like you normally would",
  "complete": "Calibration complete!",
  "failed": "Calibration failed",
};

// Longer countdown for mobile to allow positioning
const COUNTDOWN_SECONDS = 7;

export default function PostureMonitor() {
  const { logout: licenseLogout } = useLicense();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const poseLandmarkerRef = useRef<PoseLandmarker | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const lastScoreRef = useRef<number>(50);
  const lastMetricsRef = useRef<PostureMetrics>(defaultMetrics);
  const isLoadingRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarksRef = useRef<NormalizedLandmark[] | null>(null);
  const hasAutoCalibrated = useRef(false);
  const frameCountRef = useRef<number>(0);
  const isMobileRef = useRef<boolean>(false);

  const [cameraState, setCameraState] = useState<CameraState>("idle");
  const [isModelLoading, setIsModelLoading] = useState(false);
  const [score, setScore] = useState(50);
  const [categoryInfo, setCategoryInfo] = useState<PostureCategoryInfo>(classifyPosture(50));
  const [metrics, setMetrics] = useState<PostureMetrics>(defaultMetrics);
  const [message, setMessage] = useState("Click to start monitoring");
  const [isDetecting, setIsDetecting] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [privacyMode, setPrivacyMode] = useState(true);  // true = silhouette, false = video feed
  const [showMetrics, setShowMetrics] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  
  // Calibration state
  const [calibration, setCalibration] = useState<PostureCalibration | null>(null);
  const [calibrationStep, setCalibrationStep] = useState<CalibrationStep>("idle");
  const [calibrationCountdown, setCalibrationCountdown] = useState<number>(0);
  const [goodPosture, setGoodPosture] = useState<PostureMeasurement | null>(null);
  const [goodSidePosture, setGoodSidePosture] = useState<SidePostureMeasurement | null>(null);
  const [detectedAngle, setDetectedAngle] = useState<ViewingAngle>("unknown");
  const [calibratingAngle, setCalibratingAngle] = useState<ViewingAngle>("front");
  const [gaugeSize, setGaugeSize] = useState<number>(160);
  const [isLandscape, setIsLandscape] = useState<boolean>(false);
  const [showTipsModal, setShowTipsModal] = useState<boolean>(false);
  const [showRecalibrateTip, setShowRecalibrateTip] = useState<boolean>(false);
  
  // Notification system state
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings>(DEFAULT_SETTINGS);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [visualNudgeTrigger, setVisualNudgeTrigger] = useState<number>(0);
  const badPostureStartRef = useRef<number | null>(null);
  const lastNudgeTimeRef = useRef<number>(0);
  const snoozeUntilRef = useRef<number>(0);

  // Handle visual nudge dismiss
  const handleVisualNudgeDismiss = useCallback(() => {
    setVisualNudgeTrigger(0);
  }, []);

  // Handle visual nudge snooze
  const handleVisualNudgeSnooze = useCallback((durationSeconds: number) => {
    setVisualNudgeTrigger(0);
    snoozeUntilRef.current = Date.now() + durationSeconds * 1000;
  }, []);

  // Load notification settings on mount
  useEffect(() => {
    setNotificationSettings(loadSettings());
  }, []);

  // Check posture and trigger notifications if needed
  const checkPostureNotification = useCallback(
    (rawPercent: number) => {
      if (!notificationSettings.enabled) {
        badPostureStartRef.current = null;
        return;
      }

      const now = Date.now();
      
      // Check if currently snoozed
      if (now < snoozeUntilRef.current) {
        return;
      }
      
      const isBadPosture = shouldNotifyForScore(rawPercent, notificationSettings.threshold);

      if (isBadPosture) {
        // Start tracking if not already
        if (!badPostureStartRef.current) {
          badPostureStartRef.current = now;
        } else {
          const elapsed = now - badPostureStartRef.current;
          const sinceLast = now - lastNudgeTimeRef.current;

          // Check if we should trigger a notification
          if (
            elapsed > notificationSettings.delaySeconds * 1000 &&
            sinceLast > notificationSettings.cooldownSeconds * 1000
          ) {
            const result = triggerPostureNudge(notificationSettings);
            lastNudgeTimeRef.current = now;

            // Handle visual notification (requires React state)
            if (result.shouldShowVisual) {
              setVisualNudgeTrigger(now);
            }
          }
        }
      } else {
        // Reset timer when posture improves
        badPostureStartRef.current = null;
      }
    },
    [notificationSettings]
  );

  // Detect orientation and responsive sizing
  useEffect(() => {
    if (typeof window !== "undefined") {
      const updateResponsiveSettings = () => {
        const width = window.innerWidth;
        const height = window.innerHeight;
        const landscape = width > height;
        
        isMobileRef.current = width <= 768;
        setIsLandscape(landscape);
        
        // Set gauge size based on layout and screen size
        if (landscape) {
          // In landscape, gauge is in sidebar - size based on available width
          if (height < 400) {
            setGaugeSize(80);
          } else if (height < 500) {
            setGaugeSize(100);
          } else if (height < 700) {
            setGaugeSize(120);
          } else {
            setGaugeSize(140);
          }
        } else {
          // Portrait mode - original sizing
          if (width < 380) {
            setGaugeSize(100);
          } else if (width < 480) {
            setGaugeSize(120);
          } else {
            setGaugeSize(140);
          }
        }
      };

      updateResponsiveSettings();
      window.addEventListener("resize", updateResponsiveSettings);
      window.addEventListener("orientationchange", updateResponsiveSettings);
      return () => {
        window.removeEventListener("resize", updateResponsiveSettings);
        window.removeEventListener("orientationchange", updateResponsiveSettings);
      };
    }
  }, []);

  // Initialize MediaPipe PoseLandmarker
  const initializePoseLandmarker = useCallback(async () => {
    if (poseLandmarkerRef.current) return;

    if (isLoadingRef.current) return;

    isLoadingRef.current = true;
    setIsModelLoading(true);

    try {
      const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
      );

      try {
        poseLandmarkerRef.current = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
            delegate: "GPU",
          },
          runningMode: "VIDEO",
          numPoses: 1,
        });
      } catch (gpuError) {
        console.warn("GPU delegate failed, falling back to CPU:", gpuError);
        poseLandmarkerRef.current = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
            delegate: "CPU",
          },
          runningMode: "VIDEO",
          numPoses: 1,
        });
      }
    } catch (error) {
      console.error("Failed to initialize PoseLandmarker:", error);
      setErrorMessage("Failed to load pose detection model");
    } finally {
      isLoadingRef.current = false;
      setIsModelLoading(false);
    }
  }, []);

  // Start webcam
  const startCamera = useCallback(async () => {
    if (!videoRef.current) return;

    setCameraState("requesting");
    setErrorMessage(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280, min: 480 },
          height: { ideal: 720, min: 360 },
          facingMode: "user",
          frameRate: { ideal: 30, max: 30 },
        },
      });

      const video = videoRef.current;
      streamRef.current = stream;
      video.srcObject = stream;
      video.muted = true;
      video.play().catch(console.error);
      setCameraState("active");
    } catch (error) {
      console.error("Camera access error:", error);
      if ((error as Error).name === "NotAllowedError") {
        setCameraState("denied");
        setErrorMessage("Camera access denied. Please allow camera access to use PostureCoach.");
      } else {
        setCameraState("error");
        setErrorMessage("Failed to access camera. Please ensure a camera is connected.");
      }
    }
  }, []);

  // Run calibration flow
  const runCalibration = useCallback(() => {
    setErrorMessage(null);
    setGoodPosture(null);
    setGoodSidePosture(null);
    
    // Detect current angle to determine calibration type
    const currentAngle = landmarksRef.current 
      ? detectViewingAngle(landmarksRef.current) 
      : "front";
    const isSideView = currentAngle === "left-side" || currentAngle === "right-side";
    setCalibratingAngle(currentAngle);
    
    setCalibrationStep("countdown-good");
    setCalibrationCountdown(COUNTDOWN_SECONDS);
    
    // Announce the start of good posture phase
    announcePhase("good");
    
    // Step 1: Capture good posture
    const step1Interval = setInterval(() => {
      setCalibrationCountdown((prev) => {
        // Play countdown tick for current second
        if (prev > 1) {
          playCountdownTick(prev - 1, COUNTDOWN_SECONDS);
        } else if (prev === 1) {
          // About to capture - play capture sound
          playCaptureSound();
        }
        
        if (prev <= 1) {
          clearInterval(step1Interval);
          
          // Capture good posture measurement based on angle
          if (landmarksRef.current) {
            if (isSideView) {
              // Side view calibration
              const sideMeasurement = captureSidePostureMeasurement(
                landmarksRef.current, 
                currentAngle as "left-side" | "right-side"
              );
              if (sideMeasurement) {
                setGoodSidePosture(sideMeasurement);
                
                // Start step 2 after a brief pause
                setTimeout(() => {
                  setCalibrationStep("countdown-bad");
                  setCalibrationCountdown(COUNTDOWN_SECONDS);
                  
                  // Announce transition to bad posture phase
                  playPhaseTransitionSound();
                  setTimeout(() => announcePhase("bad"), 200);
                  
                  // Step 2: Capture bad side posture
                  const step2Interval = setInterval(() => {
                    setCalibrationCountdown((prev2) => {
                      // Play countdown tick for current second
                      if (prev2 > 1) {
                        playCountdownTick(prev2 - 1, COUNTDOWN_SECONDS);
                      } else if (prev2 === 1) {
                        playCaptureSound();
                      }
                      
                      if (prev2 <= 1) {
                        clearInterval(step2Interval);
                        
                        if (landmarksRef.current) {
                          const badSideMeasurement = captureSidePostureMeasurement(
                            landmarksRef.current,
                            currentAngle as "left-side" | "right-side"
                          );
                          if (badSideMeasurement && sideMeasurement) {
                            // Validate: good posture should have less forward head offset
                            const goodOffset = Math.abs(sideMeasurement.forwardHeadOffset);
                            const badOffset = Math.abs(badSideMeasurement.forwardHeadOffset);
                            
                            if (badOffset > goodOffset + 0.02 || sideMeasurement.spineAngle < badSideMeasurement.spineAngle) {
                              // Valid side calibration
                              setCalibration((prev) => ({
                                ...prev,
                                side: {
                                  good: sideMeasurement,
                                  bad: badSideMeasurement,
                                },
                              }));
                              setCalibrationStep("complete");
                              setMessage("Side calibration complete!");
                              playSuccessSound();
                              setTimeout(() => announcePhase("complete"), 300);
                              
                              setTimeout(() => {
                                setCalibrationStep("idle");
                                // Show recalibrate tip after calibration
                                setTimeout(() => setShowRecalibrateTip(true), 500);
                              }, 1500);
                            } else {
                              setErrorMessage("Make sure to stand straight for good posture, then slouch forward for bad posture.");
                              setCalibrationStep("failed");
                              setGoodSidePosture(null);
                              playErrorSound();
                              setTimeout(() => announcePhase("failed"), 300);
                            }
                          } else {
                            setErrorMessage("Ensure your shoulder and ear are visible from the side.");
                            setCalibrationStep("failed");
                            setGoodSidePosture(null);
                            playErrorSound();
                            setTimeout(() => announcePhase("failed"), 300);
                          }
                        }
                        return 0;
                      }
                      return prev2 - 1;
                    });
                  }, 1000);
                }, 500);
              } else {
                setErrorMessage("Ensure your shoulder and ear are visible from the side.");
                setCalibrationStep("failed");
                playErrorSound();
                setTimeout(() => announcePhase("failed"), 300);
              }
            } else {
              // Front view calibration (existing logic)
              const measurement = capturePostureMeasurement(landmarksRef.current);
              if (measurement) {
                setGoodPosture(measurement);
                
                // Start step 2 after a brief pause
                setTimeout(() => {
                  setCalibrationStep("countdown-bad");
                  setCalibrationCountdown(COUNTDOWN_SECONDS);
                  
                  // Announce transition to bad posture phase
                  playPhaseTransitionSound();
                  setTimeout(() => announcePhase("bad"), 200);
                  
                  // Step 2: Capture bad posture
                  const step2Interval = setInterval(() => {
                    setCalibrationCountdown((prev2) => {
                      // Play countdown tick for current second
                      if (prev2 > 1) {
                        playCountdownTick(prev2 - 1, COUNTDOWN_SECONDS);
                      } else if (prev2 === 1) {
                        playCaptureSound();
                      }
                      
                      if (prev2 <= 1) {
                        clearInterval(step2Interval);
                        
                        if (landmarksRef.current) {
                          const badMeasurement = capturePostureMeasurement(landmarksRef.current);
                          if (badMeasurement && measurement) {
                            // Validate that good posture is actually "better" than bad
                            const goodNorm = measurement.headHeight / measurement.shoulderWidth;
                            const badNorm = badMeasurement.headHeight / badMeasurement.shoulderWidth;
                            
                            if (goodNorm > badNorm + 0.02) {
                              // Valid front calibration
                              setCalibration((prev) => ({
                                ...prev,
                                front: {
                                  good: measurement,
                                  bad: badMeasurement,
                                },
                              }));
                              setCalibrationStep("complete");
                              setMessage("Front calibration complete!");
                              playSuccessSound();
                              setTimeout(() => announcePhase("complete"), 300);
                              
                              setTimeout(() => {
                                setCalibrationStep("idle");
                                // Show recalibrate tip after calibration
                                setTimeout(() => setShowRecalibrateTip(true), 500);
                              }, 1500);
                            } else {
                              setErrorMessage("Make sure to sit up straight for good posture, then slouch for bad posture. The difference must be noticeable.");
                              setCalibrationStep("failed");
                              setGoodPosture(null);
                              playErrorSound();
                              setTimeout(() => announcePhase("failed"), 300);
                            }
                          } else {
                            setErrorMessage("Ensure your face and shoulders are fully visible in the camera.");
                            setCalibrationStep("failed");
                            setGoodPosture(null);
                            playErrorSound();
                            setTimeout(() => announcePhase("failed"), 300);
                          }
                        }
                        return 0;
                      }
                      return prev2 - 1;
                    });
                  }, 1000);
                }, 500);
              } else {
                setErrorMessage("Ensure your face and shoulders are fully visible in the camera.");
                setCalibrationStep("failed");
                playErrorSound();
                setTimeout(() => announcePhase("failed"), 300);
              }
            }
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, []);

  // Start calibration (called from button)
  const startCalibration = useCallback(() => {
    if (!isDetecting) {
      setErrorMessage("Please ensure you are visible in the camera first");
      return;
    }
    // Unlock audio on user gesture (required for mobile) - don't await to preserve gesture context
    unlockAudio();
    runCalibration();
  }, [isDetecting, runCalibration]);

  // Dismiss failed state and go back to idle
  const dismissFailure = useCallback(() => {
    setCalibrationStep("idle");
    setErrorMessage(null);
  }, []);

  // Pose detection loop
  const detectPose = useCallback(() => {
    if (videoRef.current && streamRef.current && !videoRef.current.srcObject) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.muted = true;
      videoRef.current.play().catch(console.error);
    }

    if (
      !videoRef.current ||
      !canvasRef.current ||
      !poseLandmarkerRef.current ||
      videoRef.current.readyState < 2
    ) {
      animationFrameRef.current = requestAnimationFrame(detectPose);
      return;
    }

    // Frame throttling for mobile performance (process every 2nd frame)
    frameCountRef.current++;
    const frameSkip = isMobileRef.current ? 2 : 1;
    if (frameCountRef.current % frameSkip !== 0) {
      animationFrameRef.current = requestAnimationFrame(detectPose);
      return;
    }

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");

    if (!ctx) {
      animationFrameRef.current = requestAnimationFrame(detectPose);
      return;
    }

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    
    if (privacyMode) {
      // Privacy mode: Draw dark background with subtle grid
      ctx.fillStyle = "#0a0a0f";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      
      ctx.strokeStyle = "rgba(255, 255, 255, 0.03)";
      ctx.lineWidth = 1;
      const gridSize = 40;
      for (let x = 0; x <= canvas.width; x += gridSize) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
        ctx.stroke();
      }
      for (let y = 0; y <= canvas.height; y += gridSize) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
        ctx.stroke();
      }
    } else {
      // Video mode: Clear canvas to transparent for overlay
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }

    const startTimeMs = performance.now();
    const results = poseLandmarkerRef.current.detectForVideo(video, startTimeMs);

    if (results.landmarks && results.landmarks.length > 0) {
      const landmarks = results.landmarks[0] as NormalizedLandmark[];
      landmarksRef.current = landmarks;
      setIsDetecting(true);

      // Detect and track viewing angle
      const currentAngle = detectViewingAngle(landmarks);
      setDetectedAngle(currentAngle);

      // Analyze posture with calibration if available
      const analysis = analyzePosture(landmarks, calibration);
      const smoothedScore = smoothScore(analysis.score, lastScoreRef.current, 0.5);
      const smoothedMetrics = smoothMetrics(analysis.metrics, lastMetricsRef.current, 0.5);
      
      lastScoreRef.current = smoothedScore;
      lastMetricsRef.current = smoothedMetrics;

      setScore(smoothedScore);
      setCategoryInfo(analysis.categoryInfo);
      setMetrics(smoothedMetrics);
      
      // Don't override calibration messages
      if (calibrationStep === "idle") {
        setMessage(analysis.message);
        
        // Check if we should trigger a posture notification
        checkPostureNotification(analysis.rawPercent);
      }

      // Draw visualization when enabled
      if (showSkeleton && results.landmarks[0]) {
        // Color based on posture score
        const primaryColor = score >= 70 
          ? "rgba(52, 211, 153, 0.9)"   // emerald for good posture
          : score >= 40 
            ? "rgba(251, 191, 36, 0.9)"  // amber for moderate
            : "rgba(239, 68, 68, 0.9)";   // red for poor
        
        const fillColor = score >= 70 
          ? "rgba(52, 211, 153, 0.3)"
          : score >= 40 
            ? "rgba(251, 191, 36, 0.3)"
            : "rgba(239, 68, 68, 0.3)";

        if (privacyMode) {
          // Privacy mode: Draw human silhouette
          const w = canvas.width;
          const h = canvas.height;
          const lm = landmarks;

          ctx.lineCap = "round";
          ctx.lineJoin = "round";

          // Helper to get pixel coords
          const px = (idx: number) => lm[idx].x * w;
          const py = (idx: number) => lm[idx].y * h;

          // Helper to draw a thick limb segment
          const drawLimb = (from: number, to: number, thickness: number) => {
            ctx.beginPath();
            ctx.moveTo(px(from), py(from));
            ctx.lineTo(px(to), py(to));
            ctx.lineWidth = thickness;
            ctx.strokeStyle = primaryColor;
            ctx.stroke();
          };

          // Helper to draw joint circle
          const drawJoint = (idx: number, radius: number) => {
            ctx.beginPath();
            ctx.arc(px(idx), py(idx), radius, 0, Math.PI * 2);
            ctx.fillStyle = primaryColor;
            ctx.fill();
          };

          // === HEAD ===
          const leftEar = lm[7];
          const rightEar = lm[8];
          const headWidth = Math.abs(leftEar.x - rightEar.x) * w;
          const headRadius = Math.max(headWidth * 0.7, 25);
          const headCenterY = py(0) - headRadius * 0.2;
          
          ctx.beginPath();
          ctx.arc(px(0), headCenterY, headRadius, 0, Math.PI * 2);
          ctx.fillStyle = fillColor;
          ctx.fill();
          ctx.strokeStyle = primaryColor;
          ctx.lineWidth = 3;
          ctx.stroke();

          // === NECK ===
          const shoulderMidX = (px(11) + px(12)) / 2;
          const shoulderMidY = (py(11) + py(12)) / 2;
          ctx.beginPath();
          ctx.moveTo(px(0), headCenterY + headRadius * 0.8);
          ctx.lineTo(shoulderMidX, shoulderMidY);
          ctx.lineWidth = 10;
          ctx.strokeStyle = primaryColor;
          ctx.stroke();

          // === SHOULDERS LINE ===
          ctx.beginPath();
          ctx.moveTo(px(11), py(11));
          ctx.lineTo(px(12), py(12));
          ctx.lineWidth = 8;
          ctx.strokeStyle = primaryColor;
          ctx.stroke();

          // === JOINTS (shoulders only) ===
          drawJoint(11, 10); // left shoulder
          drawJoint(12, 10); // right shoulder
        } else {
          // Video mode: Draw skeleton overlay (upper body only)
          const drawingUtils = new DrawingUtils(ctx);
          const landmarks = results.landmarks[0];
          
          // Draw custom connections (upper body only - no arms below elbow, no legs below knee)
          drawingUtils.drawConnectors(
            landmarks,
            UPPER_BODY_CONNECTIONS,
            { color: primaryColor, lineWidth: 3 }
          );
          
          // Manually draw landmarks for only the indices we want
          // (drawLandmarks() ignores visibility, so we must draw circles ourselves)
          ctx.fillStyle = primaryColor;
          for (const idx of Array.from(VISIBLE_LANDMARK_INDICES)) {
            const lm = landmarks[idx];
            if (lm && (lm.visibility ?? 0) > 0.3) {
              const x = lm.x * ctx.canvas.width;
              const y = lm.y * ctx.canvas.height;
              ctx.beginPath();
              ctx.arc(x, y, 5, 0, 2 * Math.PI);
              ctx.fill();
            }
          }
        }
      }
    } else {
      setIsDetecting(false);
      landmarksRef.current = null;
      setMessage("Position yourself in the camera view");
    }

    animationFrameRef.current = requestAnimationFrame(detectPose);
  }, [showSkeleton, privacyMode, calibration, calibrationStep, checkPostureNotification]);

// Start monitoring
  const startMonitoring = useCallback(() => {
    // Unlock audio on user gesture (required for mobile) - call sync first to preserve gesture context
    unlockAudio();
    // Show tips modal first, then continue with monitoring on dismiss
    setShowTipsModal(true);
  }, []);

  // Dismiss tips modal and start monitoring
  const dismissTipsModal = useCallback(async () => {
    setShowTipsModal(false);
    // Continue with monitoring after dismissing tips
    unlockAudio();
    await initializePoseLandmarker();
    await startCamera();
  }, [initializePoseLandmarker, startCamera]);

  // Auto-start calibration when detection begins
  useEffect(() => {
    if (isDetecting && !calibration && !hasAutoCalibrated.current && calibrationStep === "idle") {
      hasAutoCalibrated.current = true;
      // Small delay to let the user get positioned
      const timer = setTimeout(() => {
        runCalibration();
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [isDetecting, calibration, calibrationStep, runCalibration]);

  // Start detection loop when camera is active
  useEffect(() => {
    if (cameraState === "active" && poseLandmarkerRef.current) {
      const video = videoRef.current;
      const stream = video?.srcObject as MediaStream | null;
      const tracks = stream?.getVideoTracks() || [];
      const hasLiveTrack = tracks.some(track => track.readyState === "live");

      if (!stream || !hasLiveTrack) {
        startCamera();
        return;
      }

      animationFrameRef.current = requestAnimationFrame(detectPose);
    }

    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [cameraState, detectPose, startCamera]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      if (videoRef.current?.srcObject) {
        const tracks = (videoRef.current.srcObject as MediaStream).getTracks();
        tracks.forEach((track) => track.stop());
      }
      poseLandmarkerRef.current?.close();
      poseLandmarkerRef.current = null;
      streamRef.current = null;
    };
  }, []);

  // Metric bar component
  const MetricBar = ({ label, value }: { label: string; value: number }) => (
    <div className="flex items-center gap-2">
      <span className="text-xs text-gray-400 w-24 truncate">{label}</span>
      <div className="flex-1 h-1.5 bg-gray-800 rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${value}%`,
            backgroundColor: `hsl(${(value / 100) * 120}, 70%, 50%)`,
          }}
        />
      </div>
      <span className="text-xs text-gray-400 w-6 text-right">{value}</span>
    </div>
  );

  const isCalibrating = calibrationStep !== "idle" && calibrationStep !== "complete" && calibrationStep !== "failed";

  // Video container with overlays (shared between layouts)
  const videoContainer = (
    <div className="relative w-full h-full rounded-2xl overflow-hidden bg-gray-900 border border-white/10">
      {/* Video element - visible in video mode, hidden in privacy mode */}
      <video
        ref={videoRef}
        className={`absolute inset-0 w-full h-full object-cover transform scale-x-[-1] ${
          privacyMode ? "opacity-0 pointer-events-none" : ""
        }`}
        autoPlay
        playsInline
        muted
      />

      {/* Canvas - shows silhouette in privacy mode, skeleton overlay in video mode */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full object-cover transform scale-x-[-1]"
      />

      {/* Calibration overlay - Step 1: Good posture */}
      {calibrationStep === "countdown-good" && (
        <div className={`absolute inset-0 flex flex-col items-center justify-center z-10 p-4 ${
          privacyMode ? "bg-black/40" : "bg-black/80 backdrop-blur-sm"
        }`}>
          <div className="mb-2 px-3 py-1 bg-violet-500/20 border border-violet-500/40 rounded-full">
            <span className="text-violet-400 text-xs font-medium">
              {calibratingAngle === "front" ? "📷 Front View" : 
               calibratingAngle === "left-side" ? "👈 Left Side View" : 
               calibratingAngle === "right-side" ? "👉 Right Side View" : "📷 Calibrating"}
            </span>
          </div>
          <div className="flex items-center gap-2 mb-2">
            <div className="w-8 h-8 rounded-full bg-emerald-500 flex items-center justify-center text-white text-sm font-bold">1</div>
            <div className="w-6 h-1 bg-gray-600 rounded" />
            <div className="w-8 h-8 rounded-full bg-gray-600 flex items-center justify-center text-gray-400 text-sm font-bold">2</div>
          </div>
          <div className="text-5xl sm:text-7xl font-bold text-emerald-400 animate-pulse mb-2">
            {calibrationCountdown}
          </div>
          <p className="text-white text-sm sm:text-lg font-semibold text-center px-2">
            {calibratingAngle === "front" || calibratingAngle === "unknown" 
              ? CALIBRATION_MESSAGES["countdown-good"]
              : CALIBRATION_MESSAGES["countdown-good-side"]}
          </p>
          <p className="text-emerald-400 text-sm mt-1">✓ Good posture</p>
        </div>
      )}

      {/* Calibration overlay - Step 2: Bad posture */}
      {calibrationStep === "countdown-bad" && (
        <div className={`absolute inset-0 flex flex-col items-center justify-center z-10 p-4 ${
          privacyMode ? "bg-black/40" : "bg-black/80 backdrop-blur-sm"
        }`}>
          <div className="mb-2 px-3 py-1 bg-violet-500/20 border border-violet-500/40 rounded-full">
            <span className="text-violet-400 text-xs font-medium">
              {calibratingAngle === "front" ? "📷 Front View" : 
               calibratingAngle === "left-side" ? "👈 Left Side View" : 
               calibratingAngle === "right-side" ? "👉 Right Side View" : "📷 Calibrating"}
            </span>
          </div>
          <div className="flex items-center gap-2 mb-2">
            <div className="w-8 h-8 rounded-full bg-emerald-500 flex items-center justify-center text-white font-bold">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <div className="w-6 h-1 bg-emerald-500 rounded" />
            <div className="w-8 h-8 rounded-full bg-amber-500 flex items-center justify-center text-white text-sm font-bold">2</div>
          </div>
          <div className="text-5xl sm:text-7xl font-bold text-amber-400 animate-pulse mb-2">
            {calibrationCountdown}
          </div>
          <p className="text-white text-sm sm:text-lg font-semibold text-center px-2">
            {calibratingAngle === "front" || calibratingAngle === "unknown" 
              ? CALIBRATION_MESSAGES["countdown-bad"]
              : CALIBRATION_MESSAGES["countdown-bad-side"]}
          </p>
          <p className="text-amber-400 text-sm mt-1">😴 Slouched posture</p>
        </div>
      )}

      {/* Calibration complete overlay */}
      {calibrationStep === "complete" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 backdrop-blur-sm z-10">
          <div className="w-16 h-16 rounded-full bg-emerald-500/20 flex items-center justify-center mb-4 animate-in zoom-in duration-300">
            <svg className="w-10 h-10 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <p className="text-emerald-400 text-xl font-semibold">
            {CALIBRATION_MESSAGES["complete"]}
          </p>
        </div>
      )}

      {/* Calibration failed overlay */}
      {calibrationStep === "failed" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/85 backdrop-blur-sm z-10 p-4">
          <div className="w-16 h-16 rounded-full bg-red-500/20 flex items-center justify-center mb-4">
            <svg className="w-10 h-10 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </div>
          <p className="text-red-400 text-xl font-semibold mb-2">
            {CALIBRATION_MESSAGES["failed"]}
          </p>
          <p className="text-gray-300 text-sm text-center max-w-xs mb-4">
            {errorMessage}
          </p>
          <button
            onClick={dismissFailure}
            className="px-4 py-2 bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 rounded-lg text-red-400 text-sm font-medium transition-all"
          >
            Try Again
          </button>
        </div>
      )}

      {/* Corner pill group - Privacy toggle + Skeleton toggle */}
      {cameraState === "active" && calibrationStep === "idle" && (
        <div className="absolute top-2 left-2 flex items-center gap-0.5 p-0.5 bg-gray-900/80 backdrop-blur-sm border border-white/10 rounded-full">
          {/* Privacy/Video toggle */}
          <button
            onClick={() => setPrivacyMode(!privacyMode)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full transition-all ${
              privacyMode 
                ? "bg-emerald-500/30 text-emerald-400" 
                : "text-gray-400 hover:text-gray-300"
            }`}
            title={privacyMode ? "Privacy mode (silhouette)" : "Video mode"}
          >
            {privacyMode ? (
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            ) : (
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
              </svg>
            )}
            <span className="text-xs font-medium">{privacyMode ? "Privacy" : "Video"}</span>
          </button>

          {/* Divider */}
          <div className="w-px h-4 bg-white/10" />

          {/* Skeleton toggle (icon-only) */}
          <button
            onClick={() => setShowSkeleton(!showSkeleton)}
            className={`flex items-center justify-center w-7 h-7 rounded-full transition-all ${
              showSkeleton 
                ? "bg-emerald-500/30 text-emerald-400" 
                : "text-gray-400 hover:text-gray-300"
            }`}
            title={showSkeleton ? "Hide body overlay" : "Show body overlay"}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
          </button>
        </div>
      )}

      {/* Posture feedback overlay */}
      {cameraState === "active" && calibrationStep === "idle" && (
        <PostureOverlay score={score} />
      )}

      {/* Start prompt - shown when idle */}
      {cameraState === "idle" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm">
          {/* Header + Tagline */}
          <div className="text-center mb-8 px-4">
            <h1 className="text-2xl font-bold bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 bg-clip-text text-transparent mb-3">
              PostureCoach
            </h1>
            <p className="text-gray-300 text-sm">
              Sit straighter at your desk.
            </p>
          </div>

          <button
            onClick={startMonitoring}
            disabled={isModelLoading}
            className="group relative px-5 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-500 rounded-xl font-semibold text-white text-sm shadow-lg shadow-emerald-500/25 hover:shadow-emerald-500/40 hover:scale-105 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isModelLoading ? (
              <span className="flex items-center gap-2">
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Loading...
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
                Start Monitoring
              </span>
            )}
          </button>
          <p className="text-gray-400 text-xs mt-2">Enable camera for posture analysis</p>
          <div className="flex items-center gap-1.5 mt-3 text-gray-500 text-xs">
            <svg className="w-3.5 h-3.5 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
            <span>100% on-device · no data leaves your device</span>
          </div>
        </div>
      )}

      {/* Loading state */}
      {cameraState === "requesting" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="w-8 h-8 border-3 border-emerald-500/30 border-t-emerald-500 rounded-full animate-spin" />
          <p className="text-gray-300 text-sm mt-2">Accessing camera...</p>
        </div>
      )}

      {/* Error states */}
      {(cameraState === "denied" || cameraState === "error") && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-10 h-10 rounded-full bg-red-500/20 flex items-center justify-center mb-2">
            <svg className="w-5 h-5 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <p className="text-red-400 text-xs text-center max-w-xs">{errorMessage}</p>
          <button onClick={startMonitoring} className="mt-2 px-3 py-1.5 bg-white/10 hover:bg-white/20 rounded-lg text-white text-xs transition-colors">
            Try Again
          </button>
        </div>
      )}
    </div>
  );

  // Sidebar content (gauge, indicators, metrics, controls)
  const sidebarContent = (
    <div className={`flex flex-col items-center gap-2 ${isLandscape ? 'h-full justify-center' : ''}`}>
      {/* Angle and calibration status indicator */}
      {cameraState === "active" && calibrationStep === "idle" && (() => {
        const angleLabel = detectedAngle === "front" ? "Front" : 
                          detectedAngle === "left-side" ? "L Side" : 
                          detectedAngle === "right-side" ? "R Side" : "...";
        const isSideView = detectedAngle === "left-side" || detectedAngle === "right-side";
        const hasFrontCal = !!calibration?.front;
        const hasSideCal = !!calibration?.side;
        const hasMatchingCal = (detectedAngle === "front" && hasFrontCal) || 
                               (isSideView && hasSideCal);
        const hasAnyCal = hasFrontCal || hasSideCal;
        
        return (
          <div className="flex flex-col items-center gap-1.5">
            {/* Combined angle + calibration status */}
            <div className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border ${
              hasMatchingCal 
                ? "bg-emerald-500/10 border-emerald-500/30" 
                : hasAnyCal 
                  ? "bg-amber-500/10 border-amber-500/30"
                  : "bg-gray-500/10 border-gray-500/30"
            }`}>
              {/* Detected angle */}
              <div className="flex items-center gap-1.5">
                <span className="text-gray-400 text-xs">Viewing:</span>
                <span className={`text-xs font-semibold ${
                  hasMatchingCal ? "text-emerald-400" : 
                  hasAnyCal ? "text-amber-400" : "text-gray-300"
                }`}>
                  {angleLabel}
                </span>
              </div>
              
              {/* Divider */}
              <div className="w-px h-3 bg-white/20" />
              
              {/* Calibration status */}
              <div className="flex items-center gap-1.5">
                {hasMatchingCal ? (
                  <>
                    <div className="w-1.5 h-1.5 bg-emerald-400 rounded-full" />
                    <span className="text-emerald-400 text-xs font-medium">Calibrated</span>
                  </>
                ) : hasAnyCal ? (
                  <>
                    <svg className="w-3 h-3 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                    </svg>
                    <span className="text-amber-400 text-xs font-medium">
                      {hasFrontCal ? "Front only" : "Side only"}
                    </span>
                  </>
                ) : (
                  <>
                    <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-pulse" />
                    <span className="text-gray-400 text-xs font-medium">Not calibrated</span>
                  </>
                )}
              </div>
            </div>
            
            {/* Mismatch hint */}
            {hasAnyCal && !hasMatchingCal && (
              <span className="text-amber-400/80 text-[10px]">
                {isSideView ? "Turn to face camera or calibrate side view" : "Face camera directly or calibrate front view"}
              </span>
            )}
          </div>
        );
      })()}

      {/* Gauge */}
      {cameraState === "active" && !isCalibrating && calibrationStep !== "failed" && (
        <PostureGauge score={score} size={gaugeSize} categoryInfo={categoryInfo} />
      )}

      {/* Metrics panel */}
      {cameraState === "active" && showMetrics && calibrationStep === "idle" && (
        <div className="w-full px-2 py-2 bg-gray-900/50 backdrop-blur-sm border border-white/10 rounded-xl">
          <div className="space-y-1">
            <MetricBar label="Head Height" value={metrics.headHeightScore} />
            <MetricBar label="Shoulder Width" value={metrics.shoulderWidthScore} />
            <MetricBar label="Shoulder Level" value={metrics.shoulderLevelScore} />
            <MetricBar label="Head Tilt" value={metrics.headTiltScore} />
            <MetricBar label="Spine" value={metrics.spineAlignmentScore} />
          </div>
        </div>
      )}

      {/* Controls */}
      {cameraState === "active" && calibrationStep === "idle" && (
        <div className={`flex items-center gap-2 ${isLandscape ? 'flex-col w-full' : 'flex-row'}`}>
          <button
            onClick={startCalibration}
            disabled={!isDetecting}
            className="touch-target flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-all bg-gray-700/50 text-gray-300 hover:bg-gray-700 border border-gray-600/50 disabled:opacity-50 disabled:cursor-not-allowed flex-1"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            Recalibrate
          </button>

          <button
            onClick={() => setShowMetrics(!showMetrics)}
            className={`touch-target flex items-center justify-center gap-1 px-3 py-2 rounded-lg text-xs transition-all flex-1 ${
              showMetrics 
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40' 
                : 'bg-gray-700/50 text-gray-400 border border-gray-600/50 hover:text-gray-300'
            }`}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
            {!isLandscape && "Metrics"}
          </button>

          <button
            onClick={() => setShowSettings(true)}
            className="touch-target flex items-center justify-center w-10 h-10 rounded-lg bg-gray-700/50 text-gray-400 hover:text-gray-300 border border-gray-600/50 transition-all"
            title="Notification settings"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );

  // Determine if mobile based on screen size
  const isMobileLandscape = isLandscape && isMobileRef.current;

  // Landscape layout: Video left, controls right
  if (isLandscape) {
    return (
      <>
        <div className="flex h-screen-safe w-full overflow-hidden items-center justify-center gap-6 p-4">
          {/* Left side - Video: 3:4 on mobile landscape (side view), 4:3 on desktop (front view) */}
          <div className={`h-full shrink-0 ${isMobileLandscape ? 'aspect-[3/4] max-h-[350px]' : 'aspect-[4/3] max-h-[480px]'}`}>
            {videoContainer}
          </div>

          {/* Right side - Sidebar */}
          <div className="h-full flex flex-col items-center justify-center max-w-[320px]">
            {/* Header - hidden when idle (shown in video overlay instead) */}
            {cameraState !== "idle" && (
              <header className="text-center shrink-0 mb-3">
                <h1 className="text-xl font-bold bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 bg-clip-text text-transparent">
                  PostureCoach
                </h1>
              </header>
            )}
            
            <div className="flex-1 min-h-0 flex items-center">
              {sidebarContent}
            </div>
          </div>
        </div>

        {/* Tips modal (first-use) */}
        {showTipsModal && <TipsModal onDismiss={dismissTipsModal} />}
        
        {/* Recalibrate reminder tip */}
        <RecalibrateTip 
          show={showRecalibrateTip} 
          onDismiss={() => setShowRecalibrateTip(false)} 
        />

        {/* Settings panel */}
        <SettingsPanel
          isOpen={showSettings}
          onClose={() => setShowSettings(false)}
          onSettingsChange={setNotificationSettings}
          isMobile={isMobileRef.current}
          onTestVisual={() => setVisualNudgeTrigger(Date.now())}
          onLogout={licenseLogout}
        />

        {/* Visual nudge overlay */}
        <VisualNudge 
          trigger={visualNudgeTrigger} 
          onDismiss={handleVisualNudgeDismiss}
          onSnooze={handleVisualNudgeSnooze}
        />
      </>
    );
  }

  // Portrait layout: Vertical stack
  return (
    <>
      <div className="flex flex-col h-screen-safe w-full p-3 gap-3 overflow-hidden items-center">
        {/* Header - hidden when idle (shown in video overlay instead) */}
        {cameraState !== "idle" && (
          <header className="text-center shrink-0">
            <h1 className="text-xl font-bold bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 bg-clip-text text-transparent">
              PostureCoach
            </h1>
          </header>
        )}

        {/* Video container - 75% width, 3:4 aspect for portrait */}
        <div className="w-3/4 aspect-[3/4] shrink-0">
          {videoContainer}
        </div>

        {/* Bottom section with gauge and controls */}
        <div className="shrink-0 flex-1 flex items-center">
          {sidebarContent}
        </div>
      </div>

      {/* Tips modal (first-use) */}
      {showTipsModal && <TipsModal onDismiss={dismissTipsModal} />}
      
      {/* Recalibrate reminder tip */}
      <RecalibrateTip 
        show={showRecalibrateTip} 
        onDismiss={() => setShowRecalibrateTip(false)} 
      />

      {/* Settings panel */}
      <SettingsPanel
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        onSettingsChange={setNotificationSettings}
        isMobile={isMobileRef.current}
        onTestVisual={() => setVisualNudgeTrigger(Date.now())}
        onLogout={licenseLogout}
      />

      {/* Visual nudge overlay */}
      <VisualNudge
        trigger={visualNudgeTrigger}
        onDismiss={handleVisualNudgeDismiss}
        onSnooze={handleVisualNudgeSnooze}
      />
    </>
  );
}
