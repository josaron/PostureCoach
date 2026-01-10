"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { PoseLandmarker, FilesetResolver, DrawingUtils } from "@mediapipe/tasks-vision";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { 
  analyzePosture, 
  smoothScore, 
  smoothMetrics,
  capturePostureMeasurement,
  type PostureCalibration,
  type PostureMeasurement,
  type PostureMetrics 
} from "@/lib/postureAnalysis";
import PostureGauge from "./PostureGauge";
import PostureOverlay from "./PostureOverlay";

type CameraState = "idle" | "requesting" | "active" | "denied" | "error";
type CalibrationStep = "idle" | "countdown-good" | "countdown-bad" | "complete";

const defaultMetrics: PostureMetrics = {
  headHeightScore: 50,
  shoulderWidthScore: 50,
  shoulderLevelScore: 50,
  headTiltScore: 50,
  spineAlignmentScore: 50,
};

const CALIBRATION_MESSAGES = {
  "countdown-good": "Sit up straight with your best posture...",
  "countdown-bad": "Now slouch like you normally would when tired...",
  "complete": "Calibration complete!",
};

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
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: "user",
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
        setErrorMessage("Camera access denied. Please allow camera access to use PosturePro.");
      } else {
        setCameraState("error");
        setErrorMessage("Failed to access camera. Please ensure a camera is connected.");
      }
    }
  }, []);

  // Two-step calibration flow
  const startCalibration = useCallback(() => {
    if (!isDetecting) {
      setErrorMessage("Please ensure you are visible in the camera first");
      return;
    }
    
    setErrorMessage(null);
    setGoodPosture(null);
    setCalibrationStep("countdown-good");
    setCalibrationCountdown(3);
    
    // Step 1: Capture good posture
    const step1Interval = setInterval(() => {
      setCalibrationCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(step1Interval);
          
          // Capture good posture measurement
          if (landmarksRef.current) {
            const measurement = capturePostureMeasurement(landmarksRef.current);
            if (measurement) {
              setGoodPosture(measurement);
              
              // Start step 2 after a brief pause
              setTimeout(() => {
                setCalibrationStep("countdown-bad");
                setCalibrationCountdown(3);
                
                // Step 2: Capture bad posture
                const step2Interval = setInterval(() => {
                  setCalibrationCountdown((prev2) => {
                    if (prev2 <= 1) {
                      clearInterval(step2Interval);
                      
                      // Capture bad posture measurement
                      if (landmarksRef.current) {
                        const badMeasurement = capturePostureMeasurement(landmarksRef.current);
                        if (badMeasurement && measurement) {
                          // Validate that good posture is actually "better" than bad
                          // Good posture should have higher head height
                          const goodNorm = measurement.headHeight / measurement.shoulderWidth;
                          const badNorm = badMeasurement.headHeight / badMeasurement.shoulderWidth;
                          
                          if (goodNorm > badNorm + 0.02) {
                            // Valid calibration
                            setCalibration({
                              good: measurement,
                              bad: badMeasurement,
                            });
                            setCalibrationStep("complete");
                            setMessage("Calibration complete!");
                            
                            // Reset after showing success
                            setTimeout(() => {
                              setCalibrationStep("idle");
                            }, 1500);
                          } else {
                            // Invalid - good posture wasn't better than bad
                            setErrorMessage("Calibration failed: Make sure to sit up straight for good posture and slouch for bad posture");
                            setCalibrationStep("idle");
                            setGoodPosture(null);
                          }
                        } else {
                          setErrorMessage("Calibration failed - ensure you're fully visible");
                          setCalibrationStep("idle");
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
              setErrorMessage("Calibration failed - ensure you're fully visible");
              setCalibrationStep("idle");
            }
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, [isDetecting]);

  // Clear calibration
  const clearCalibration = useCallback(() => {
    setCalibration(null);
    setGoodPosture(null);
    setCalibrationStep("idle");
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
    }

    animationFrameRef.current = requestAnimationFrame(detectPose);
  }, [showSkeleton, calibration, calibrationStep]);

  // Start monitoring
  const startMonitoring = useCallback(async () => {
    await initializePoseLandmarker();
    await startCamera();
  }, [initializePoseLandmarker, startCamera]);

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
      <div className="flex-1 h-2 bg-gray-800 rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${value}%`,
            backgroundColor: `hsl(${(value / 100) * 120}, 70%, 50%)`,
          }}
        />
      </div>
      <span className="text-xs text-gray-400 w-8 text-right">{value}</span>
    </div>
  );

  const isCalibrating = calibrationStep !== "idle" && calibrationStep !== "complete";

  return (
    <div className="flex flex-col items-center justify-center min-h-screen p-6 gap-8">
      {/* Header */}
      <header className="text-center">
        <h1 className="text-4xl font-bold bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 bg-clip-text text-transparent">
          PosturePro
        </h1>
        <p className="text-gray-400 mt-2">Real-time posture monitoring</p>
      </header>

      {/* Gauge - only show when camera is active and not calibrating */}
      {cameraState === "active" && !isCalibrating && (
        <div className="animate-in fade-in slide-in-from-top-4 duration-500">
          <PostureGauge score={score} size={220} />
        </div>
      )}

      {/* Video container */}
      <div className="relative w-full max-w-2xl aspect-[4/3] rounded-2xl overflow-hidden bg-gray-900/50 backdrop-blur-sm border border-white/10">
        {/* Video element */}
        <video
          ref={videoRef}
          className="absolute inset-0 w-full h-full object-cover transform scale-x-[-1]"
          autoPlay
          playsInline
          muted
        />

        {/* Canvas overlay for skeleton */}
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full object-cover transform scale-x-[-1] pointer-events-none"
        />

        {/* Calibration overlay - Step 1: Good posture */}
        {calibrationStep === "countdown-good" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 backdrop-blur-sm z-10">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-8 h-8 rounded-full bg-emerald-500 flex items-center justify-center text-white font-bold">1</div>
              <div className="w-8 h-1 bg-gray-600 rounded" />
              <div className="w-8 h-8 rounded-full bg-gray-600 flex items-center justify-center text-gray-400 font-bold">2</div>
            </div>
            <div className="text-8xl font-bold text-emerald-400 animate-pulse mb-4">
              {calibrationCountdown}
            </div>
            <p className="text-white text-lg font-medium text-center px-4">
              {CALIBRATION_MESSAGES["countdown-good"]}
            </p>
            <p className="text-emerald-400 text-sm mt-2">✓ Good posture</p>
          </div>
        )}

        {/* Calibration overlay - Step 2: Bad posture */}
        {calibrationStep === "countdown-bad" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 backdrop-blur-sm z-10">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-8 h-8 rounded-full bg-emerald-500 flex items-center justify-center text-white font-bold">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <div className="w-8 h-1 bg-emerald-500 rounded" />
              <div className="w-8 h-8 rounded-full bg-amber-500 flex items-center justify-center text-white font-bold">2</div>
            </div>
            <div className="text-8xl font-bold text-amber-400 animate-pulse mb-4">
              {calibrationCountdown}
            </div>
            <p className="text-white text-lg font-medium text-center px-4">
              {CALIBRATION_MESSAGES["countdown-bad"]}
            </p>
            <p className="text-amber-400 text-sm mt-2">😴 Slouched posture</p>
          </div>
        )}

        {/* Calibration complete overlay */}
        {calibrationStep === "complete" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 backdrop-blur-sm z-10">
            <div className="w-20 h-20 rounded-full bg-emerald-500/20 flex items-center justify-center mb-4 animate-in zoom-in duration-300">
              <svg className="w-12 h-12 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <p className="text-emerald-400 text-xl font-medium">
              {CALIBRATION_MESSAGES["complete"]}
            </p>
            <p className="text-gray-400 text-sm mt-2">Your posture range has been recorded</p>
          </div>
        )}

        {/* Posture feedback overlay */}
        {cameraState === "active" && calibrationStep === "idle" && (
          <PostureOverlay score={score} message={message} isDetecting={isDetecting} />
        )}

        {/* Calibration indicator */}
        {calibration && cameraState === "active" && calibrationStep === "idle" && (
          <div className="absolute top-4 right-4 flex items-center gap-2 px-3 py-1.5 bg-emerald-500/20 border border-emerald-500/40 rounded-full">
            <div className="w-2 h-2 bg-emerald-400 rounded-full" />
            <span className="text-emerald-400 text-xs font-medium">Calibrated</span>
          </div>
        )}

        {/* Start prompt - shown when idle */}
        {cameraState === "idle" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm">
            <button
              onClick={startMonitoring}
              disabled={isModelLoading}
              className="group relative px-8 py-4 bg-gradient-to-r from-emerald-500 to-teal-500 rounded-xl font-semibold text-white shadow-lg shadow-emerald-500/25 hover:shadow-emerald-500/40 hover:scale-105 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isModelLoading ? (
                <span className="flex items-center gap-3">
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Loading AI Model...
                </span>
              ) : (
                <span className="flex items-center gap-3">
                  <svg
                    className="w-6 h-6"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
                    />
                  </svg>
                  Start Monitoring
                </span>
              )}
            </button>
            <p className="text-gray-400 text-sm mt-4 max-w-xs text-center">
              Enable your camera to begin real-time posture analysis
            </p>
          </div>
        )}

        {/* Loading state */}
        {cameraState === "requesting" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm">
            <div className="w-12 h-12 border-4 border-emerald-500/30 border-t-emerald-500 rounded-full animate-spin" />
            <p className="text-gray-300 mt-4">Accessing camera...</p>
          </div>
        )}

        {/* Error states */}
        {(cameraState === "denied" || cameraState === "error") && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm p-6">
            <div className="w-16 h-16 rounded-full bg-red-500/20 flex items-center justify-center mb-4">
              <svg
                className="w-8 h-8 text-red-400"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                />
              </svg>
            </div>
            <p className="text-red-400 text-center max-w-sm">{errorMessage}</p>
            <button
              onClick={startMonitoring}
              className="mt-4 px-6 py-2 bg-white/10 hover:bg-white/20 rounded-lg text-white transition-colors"
            >
              Try Again
            </button>
          </div>
        )}
      </div>

      {/* Error message toast */}
      {errorMessage && cameraState === "active" && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 px-4 py-3 bg-red-500/20 border border-red-500/40 rounded-lg text-red-400 text-sm max-w-md text-center animate-in slide-in-from-bottom-4 duration-300">
          {errorMessage}
          <button 
            onClick={() => setErrorMessage(null)}
            className="ml-3 text-red-300 hover:text-red-200"
          >
            ✕
          </button>
        </div>
      )}

      {/* Metrics panel - collapsible */}
      {cameraState === "active" && showMetrics && calibrationStep === "idle" && (
        <div className="w-full max-w-2xl p-4 bg-gray-900/50 backdrop-blur-sm border border-white/10 rounded-xl animate-in fade-in slide-in-from-top-2 duration-300">
          <h3 className="text-sm font-medium text-gray-300 mb-3">
            Posture Metrics
            {calibration && <span className="text-emerald-400 ml-2 text-xs">(calibrated)</span>}
          </h3>
          <div className="space-y-2">
            <MetricBar label="Head Height" value={metrics.headHeightScore} />
            <MetricBar label="Shoulder Width" value={metrics.shoulderWidthScore} />
            <MetricBar label="Shoulder Level" value={metrics.shoulderLevelScore} />
            <MetricBar label="Head Tilt" value={metrics.headTiltScore} />
            <MetricBar label="Spine Alignment" value={metrics.spineAlignmentScore} />
          </div>
        </div>
      )}

      {/* Controls */}
      {cameraState === "active" && calibrationStep === "idle" && (
        <div className="flex flex-col items-center gap-4 animate-in fade-in slide-in-from-bottom-4 duration-500">
          {/* Primary controls */}
          <div className="flex items-center gap-4">
            {/* Calibrate button */}
            <button
              onClick={calibration ? clearCalibration : startCalibration}
              disabled={!isDetecting}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-all ${
                calibration
                  ? "bg-amber-500/20 text-amber-400 hover:bg-amber-500/30 border border-amber-500/40"
                  : "bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 border border-emerald-500/40"
              } disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                {calibration ? (
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                  />
                ) : (
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                )}
              </svg>
              {calibration ? "Recalibrate" : "Calibrate"}
            </button>
          </div>

          {/* Toggle controls */}
          <div className="flex items-center gap-6">
            {/* Skeleton toggle */}
            <button
              onClick={() => setShowSkeleton(!showSkeleton)}
              className="flex items-center gap-3 cursor-pointer select-none group"
            >
              <div 
                className={`relative w-11 h-6 rounded-full transition-colors ${
                  showSkeleton ? 'bg-emerald-500' : 'bg-gray-700'
                }`}
              >
                <div 
                  className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow-md transition-transform ${
                    showSkeleton ? 'translate-x-5' : 'translate-x-0'
                  }`} 
                />
              </div>
              <span className="text-gray-400 text-sm group-hover:text-gray-300 transition-colors">Skeleton</span>
            </button>

            {/* Metrics toggle */}
            <button
              onClick={() => setShowMetrics(!showMetrics)}
              className="flex items-center gap-3 cursor-pointer select-none group"
            >
              <div 
                className={`relative w-11 h-6 rounded-full transition-colors ${
                  showMetrics ? 'bg-emerald-500' : 'bg-gray-700'
                }`}
              >
                <div 
                  className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow-md transition-transform ${
                    showMetrics ? 'translate-x-5' : 'translate-x-0'
                  }`} 
                />
              </div>
              <span className="text-gray-400 text-sm group-hover:text-gray-300 transition-colors">Metrics</span>
            </button>
          </div>
        </div>
      )}

      {/* Tips */}
      <div className="text-center text-gray-500 text-sm max-w-md">
        <p>
          {!calibration && cameraState === "active" 
            ? "Calibrate for accurate, personalized posture tracking."
            : "Sit facing the camera with your shoulders visible."
          }
        </p>
      </div>
    </div>
  );
}
