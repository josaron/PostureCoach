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
  type PostureCalibration,
  type PostureMeasurement,
  type SidePostureMeasurement,
  type PostureMetrics,
  type ViewingAngle
} from "@/lib/postureAnalysis";
import PostureGauge from "./PostureGauge";
import PostureOverlay from "./PostureOverlay";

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
  
  // Dynamic zoom refs for smooth transitions
  const lastZoomRef = useRef({ scale: 1, originX: 50, originY: 50 });

  const [cameraState, setCameraState] = useState<CameraState>("idle");
  const [isModelLoading, setIsModelLoading] = useState(false);
  const [score, setScore] = useState(50);
  const [metrics, setMetrics] = useState<PostureMetrics>(defaultMetrics);
  const [message, setMessage] = useState("Click to start monitoring");
  const [isDetecting, setIsDetecting] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(true);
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
  
  // Dynamic zoom state for framing the user's torso
  const [videoZoom, setVideoZoom] = useState({ scale: 1, originX: 50, originY: 50 });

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

  // Calculate dynamic zoom to frame head and shoulders (angle-aware)
  const calculateZoom = useCallback((landmarks: NormalizedLandmark[], angle: ViewingAngle) => {
    // Key landmarks for framing (head and shoulders only)
    const nose = landmarks[0];
    const leftEar = landmarks[7];
    const rightEar = landmarks[8];
    const leftShoulder = landmarks[11];
    const rightShoulder = landmarks[12];

    // Check if we have enough visible landmarks
    const leftShoulderVis = leftShoulder.visibility ?? 0;
    const rightShoulderVis = rightShoulder.visibility ?? 0;
    
    if (leftShoulderVis < 0.2 && rightShoulderVis < 0.2) {
      // Not enough visibility, use default zoom
      return null;
    }

    const isSideView = angle === "left-side" || angle === "right-side";

    // Calculate bounding box from head and shoulders
    const points = [nose];
    
    // Always include visible shoulders
    if (leftShoulderVis > 0.2) points.push(leftShoulder);
    if (rightShoulderVis > 0.2) points.push(rightShoulder);
    
    // Include ears if visible (especially important for side view)
    if ((leftEar.visibility ?? 0) > 0.2) points.push(leftEar);
    if ((rightEar.visibility ?? 0) > 0.2) points.push(rightEar);

    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);
    
    let minX = Math.min(...xs);
    let maxX = Math.max(...xs);
    let minY = Math.min(...ys);
    let maxY = Math.max(...ys);

    // Calculate the region dimensions
    const regionHeight = maxY - minY;
    const regionWidth = maxX - minX;

    if (isSideView) {
      // SIDE VIEW: Taller framing, less horizontal padding needed
      // Body is narrow from side, prioritize vertical space for spine alignment
      const paddingX = regionWidth * 0.50;  // More padding since body is narrow
      const paddingTop = regionHeight * 0.25;
      const paddingBottom = regionHeight * 0.60; // Extra space for torso
      
      minX = Math.max(0, minX - paddingX);
      maxX = Math.min(1, maxX + paddingX);
      minY = Math.max(0, minY - paddingTop);
      maxY = Math.min(1, maxY + paddingBottom);
    } else {
      // FRONT VIEW: Wide framing to capture full shoulder width
      // Prioritize horizontal space - never crop shoulders
      const paddingX = regionWidth * 0.20;  // Modest padding, shoulders should fill width
      const paddingTop = regionHeight * 0.15;
      const paddingBottom = regionHeight * 0.40; // Space for chest
      
      minX = Math.max(0, minX - paddingX);
      maxX = Math.min(1, maxX + paddingX);
      minY = Math.max(0, minY - paddingTop);
      maxY = Math.min(1, maxY + paddingBottom);
    }

    // Calculate center point (as percentage)
    const centerX = (minX + maxX) / 2 * 100;
    const centerY = (minY + maxY) / 2 * 100;

    // Calculate scale (how much to zoom in)
    const bodyWidth = maxX - minX;
    const bodyHeight = maxY - minY;
    
    // Different target fill based on view angle
    // Front view: less zoom to ensure full shoulder width
    // Side view: can zoom more since body is narrower
    const targetFill = isSideView ? 0.60 : 0.50;
    
    const scaleX = targetFill / bodyWidth;
    const scaleY = targetFill / bodyHeight;
    
    // PRIORITIZE not cropping horizontally (shoulders)
    // Use horizontal scale as the limit, allow more vertical zoom
    let scale: number;
    if (isSideView) {
      // Side view: can use smaller of the two
      scale = Math.min(scaleX, scaleY);
    } else {
      // Front view: prioritize horizontal fit (never crop shoulders)
      scale = Math.min(scaleX, scaleY, scaleX); // scaleX is the hard limit
    }
    
    // Clamp scale: min 1x, max based on view
    const maxScale = isSideView ? 1.6 : 1.3; // Less zoom for front view
    scale = Math.max(1, Math.min(maxScale, scale));

    return { scale, originX: centerX, originY: centerY };
  }, []);

  // Smooth zoom values to avoid jitter
  const smoothZoom = useCallback((
    current: { scale: number; originX: number; originY: number },
    previous: { scale: number; originX: number; originY: number },
    alpha: number = 0.15
  ) => {
    return {
      scale: alpha * current.scale + (1 - alpha) * previous.scale,
      originX: alpha * current.originX + (1 - alpha) * previous.originX,
      originY: alpha * current.originY + (1 - alpha) * previous.originY,
    };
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
    
    // Step 1: Capture good posture
    const step1Interval = setInterval(() => {
      setCalibrationCountdown((prev) => {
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
                  
                  // Step 2: Capture bad side posture
                  const step2Interval = setInterval(() => {
                    setCalibrationCountdown((prev2) => {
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
                              
                              setTimeout(() => {
                                setCalibrationStep("idle");
                              }, 1500);
                            } else {
                              setErrorMessage("Make sure to stand straight for good posture, then slouch forward for bad posture.");
                              setCalibrationStep("failed");
                              setGoodSidePosture(null);
                            }
                          } else {
                            setErrorMessage("Ensure your shoulder and ear are visible from the side.");
                            setCalibrationStep("failed");
                            setGoodSidePosture(null);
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
                  
                  // Step 2: Capture bad posture
                  const step2Interval = setInterval(() => {
                    setCalibrationCountdown((prev2) => {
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
                              
                              setTimeout(() => {
                                setCalibrationStep("idle");
                              }, 1500);
                            } else {
                              setErrorMessage("Make sure to sit up straight for good posture, then slouch for bad posture. The difference must be noticeable.");
                              setCalibrationStep("failed");
                              setGoodPosture(null);
                            }
                          } else {
                            setErrorMessage("Ensure your face and shoulders are fully visible in the camera.");
                            setCalibrationStep("failed");
                            setGoodPosture(null);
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
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const startTimeMs = performance.now();
    const results = poseLandmarkerRef.current.detectForVideo(video, startTimeMs);

    if (results.landmarks && results.landmarks.length > 0) {
      const landmarks = results.landmarks[0] as NormalizedLandmark[];
      landmarksRef.current = landmarks;
      setIsDetecting(true);

      // Detect and track viewing angle
      const currentAngle = detectViewingAngle(landmarks);
      setDetectedAngle(currentAngle);

      // Calculate dynamic zoom to frame the torso (angle-aware)
      const newZoom = calculateZoom(landmarks, currentAngle);
      if (newZoom) {
        const smoothedZoom = smoothZoom(newZoom, lastZoomRef.current, 0.15);
        lastZoomRef.current = smoothedZoom;
        setVideoZoom(smoothedZoom);
      }

      // Analyze posture with calibration if available
      const analysis = analyzePosture(landmarks, calibration);
      const smoothedScore = smoothScore(analysis.score, lastScoreRef.current, 0.5);
      const smoothedMetrics = smoothMetrics(analysis.metrics, lastMetricsRef.current, 0.5);
      
      lastScoreRef.current = smoothedScore;
      lastMetricsRef.current = smoothedMetrics;

      setScore(smoothedScore);
      setMetrics(smoothedMetrics);
      
      // Don't override calibration messages
      if (calibrationStep === "idle") {
        setMessage(analysis.message);
      }

      // Draw skeleton if enabled
      if (showSkeleton && results.landmarks[0]) {
        const drawingUtils = new DrawingUtils(ctx);
        
        drawingUtils.drawConnectors(
          results.landmarks[0],
          PoseLandmarker.POSE_CONNECTIONS,
          { color: "rgba(255, 255, 255, 0.3)", lineWidth: 2 }
        );
        
        drawingUtils.drawLandmarks(results.landmarks[0], {
          color: "rgba(139, 92, 246, 0.8)",
          lineWidth: 1,
          radius: 4,
        });
      }
    } else {
      setIsDetecting(false);
      landmarksRef.current = null;
      setMessage("Position yourself in the camera view");
      
      // Reset zoom when no detection
      const resetZoom = { scale: 1, originX: 50, originY: 50 };
      const smoothedReset = smoothZoom(resetZoom, lastZoomRef.current, 0.1);
      lastZoomRef.current = smoothedReset;
      setVideoZoom(smoothedReset);
    }

    animationFrameRef.current = requestAnimationFrame(detectPose);
  }, [showSkeleton, calibration, calibrationStep, calculateZoom, smoothZoom]);

  // Start monitoring
  const startMonitoring = useCallback(async () => {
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

  // Video zoom transform style
  const zoomStyle = {
    transform: `scaleX(-1) scale(${videoZoom.scale})`,
    transformOrigin: `${videoZoom.originX}% ${videoZoom.originY}%`,
    transition: 'transform 0.1s ease-out, transform-origin 0.1s ease-out',
  };

  // Video container with overlays (shared between layouts)
  const videoContainer = (
    <div className="relative w-full h-full rounded-2xl overflow-hidden bg-gray-900/50 backdrop-blur-sm border border-white/10">
      {/* Video element with dynamic zoom */}
      <video
        ref={videoRef}
        className="absolute inset-0 w-full h-full object-cover"
        style={zoomStyle}
        autoPlay
        playsInline
        muted
      />

      {/* Canvas overlay for skeleton with matching zoom */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        style={zoomStyle}
      />

      {/* Calibration overlay - Step 1: Good posture */}
      {calibrationStep === "countdown-good" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 backdrop-blur-sm z-10 p-4">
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
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 backdrop-blur-sm z-10 p-4">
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

      {/* Posture feedback overlay */}
      {cameraState === "active" && calibrationStep === "idle" && (
        <PostureOverlay score={score} message={message} isDetecting={isDetecting} />
      )}

      {/* Start prompt - shown when idle */}
      {cameraState === "idle" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm">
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
      {/* Angle and calibration indicators */}
      {cameraState === "active" && calibrationStep === "idle" && (
        <div className="flex gap-2">
          <div className="flex items-center gap-1.5 px-2 py-1 bg-violet-500/20 border border-violet-500/40 rounded-full">
            <span className="text-violet-400 text-xs font-medium">
              {detectedAngle === "front" ? "Front" : 
               detectedAngle === "left-side" ? "L Side" : 
               detectedAngle === "right-side" ? "R Side" : "..."}
            </span>
          </div>
          {(calibration?.front || calibration?.side) && (
            <div className="flex items-center gap-1.5 px-2 py-1 bg-emerald-500/20 border border-emerald-500/40 rounded-full">
              <div className="w-1.5 h-1.5 bg-emerald-400 rounded-full" />
              <span className="text-emerald-400 text-xs font-medium">
                {calibration.front && calibration.side ? "Full" :
                 calibration.front ? "Front" : "Side"}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Gauge */}
      {cameraState === "active" && !isCalibrating && calibrationStep !== "failed" && (
        <PostureGauge score={score} size={gaugeSize} />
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
            className="touch-target flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-all bg-gray-700/50 text-gray-300 hover:bg-gray-700 border border-gray-600/50 disabled:opacity-50 disabled:cursor-not-allowed w-full"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            Recalibrate
          </button>

          <div className={`flex gap-2 ${isLandscape ? 'w-full' : ''}`}>
            <button
              onClick={() => setShowSkeleton(!showSkeleton)}
              className={`touch-target flex-1 flex items-center justify-center gap-1 px-2 py-2 rounded-lg text-xs transition-all ${
                showSkeleton 
                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40' 
                  : 'bg-gray-700/50 text-gray-400 border border-gray-600/50 hover:text-gray-300'
              }`}
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
              {!isLandscape && "Skeleton"}
            </button>

            <button
              onClick={() => setShowMetrics(!showMetrics)}
              className={`touch-target flex-1 flex items-center justify-center gap-1 px-2 py-2 rounded-lg text-xs transition-all ${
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
          </div>
        </div>
      )}
    </div>
  );

  // Determine if mobile based on screen size
  const isMobileLandscape = isLandscape && isMobileRef.current;

  // Landscape layout: Video left, controls right
  if (isLandscape) {
    return (
      <div className="flex h-screen-safe w-full overflow-hidden items-center justify-center gap-6 p-4">
        {/* Left side - Video: 3:4 on mobile landscape (side view), 4:3 on desktop (front view) */}
        <div className={`h-full shrink-0 ${isMobileLandscape ? 'aspect-[3/4] max-h-[350px]' : 'aspect-[4/3] max-h-[480px]'}`}>
          {videoContainer}
        </div>

        {/* Right side - Sidebar */}
        <div className="h-full flex flex-col items-center justify-center max-w-[320px]">
          {/* Header */}
          <header className="text-center shrink-0 mb-3">
            <h1 className="text-xl font-bold bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 bg-clip-text text-transparent">
              PostureCoach
            </h1>
          </header>
          
          <div className="flex-1 min-h-0 flex items-center">
            {sidebarContent}
          </div>
        </div>
      </div>
    );
  }

  // Portrait layout: Vertical stack
  return (
    <div className="flex flex-col h-screen-safe w-full p-3 gap-3 overflow-hidden items-center">
      {/* Header */}
      <header className="text-center shrink-0">
        <h1 className="text-xl font-bold bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 bg-clip-text text-transparent">
          PostureCoach
        </h1>
      </header>

      {/* Video container - 75% width, 3:4 aspect for portrait */}
      <div className="w-3/4 aspect-[3/4] shrink-0">
        {videoContainer}
      </div>

      {/* Bottom section with gauge and controls */}
      <div className="shrink-0 flex-1 flex items-center">
        {sidebarContent}
      </div>
    </div>
  );
}
