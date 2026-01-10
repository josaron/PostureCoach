"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { PoseLandmarker, FilesetResolver, DrawingUtils } from "@mediapipe/tasks-vision";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { 
  analyzePosture, 
  smoothScore, 
  smoothMetrics,
  captureBaseline,
  type BaselinePosture,
  type PostureMetrics 
} from "@/lib/postureAnalysis";
import PostureGauge from "./PostureGauge";
import PostureOverlay from "./PostureOverlay";

type CameraState = "idle" | "requesting" | "active" | "denied" | "error";

const defaultMetrics: PostureMetrics = {
  headHeightScore: 50,
  shoulderWidthScore: 50,
  shoulderLevelScore: 50,
  headTiltScore: 50,
  spineAlignmentScore: 50,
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
  const [baseline, setBaseline] = useState<BaselinePosture | null>(null);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [calibrationCountdown, setCalibrationCountdown] = useState<number | null>(null);

  // Initialize MediaPipe PoseLandmarker
  const initializePoseLandmarker = useCallback(async () => {
    if (poseLandmarkerRef.current) return;

    // Prevent multiple simultaneous loading attempts (use ref for sync check)
    if (isLoadingRef.current) return;

    isLoadingRef.current = true;
    setIsModelLoading(true);

    try {
      const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
      );

      // Try GPU first, fall back to CPU if it fails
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

      // Store stream in ref to persist across re-renders
      streamRef.current = stream;
      video.srcObject = stream;
      video.muted = true;

      // Start playback - don't wait for it
      video.play().catch(console.error);

      // Set active immediately - detectPose already handles waiting for video readiness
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

  // Calibration function
  const startCalibration = useCallback(() => {
    if (!isDetecting) {
      setErrorMessage("Please ensure you are visible in the camera first");
      return;
    }
    
    setIsCalibrating(true);
    setCalibrationCountdown(3);
    
    // Countdown timer
    const countdownInterval = setInterval(() => {
      setCalibrationCountdown((prev) => {
        if (prev === null || prev <= 1) {
          clearInterval(countdownInterval);
          // Capture baseline after countdown
          if (landmarksRef.current) {
            const newBaseline = captureBaseline(landmarksRef.current);
            if (newBaseline) {
              setBaseline(newBaseline);
              setMessage("Calibration complete!");
            } else {
              setErrorMessage("Calibration failed - ensure you're fully visible");
            }
          }
          setIsCalibrating(false);
          return null;
        }
        return prev - 1;
      });
    }, 1000);
  }, [isDetecting]);

  // Clear calibration
  const clearCalibration = useCallback(() => {
    setBaseline(null);
  }, []);

  // Pose detection loop
  const detectPose = useCallback(() => {
    // Re-attach stream if video lost its srcObject (React reconciliation can clear it)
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

    // Set canvas size to match video
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    // Clear canvas
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Run pose detection
    const startTimeMs = performance.now();
    const results = poseLandmarkerRef.current.detectForVideo(video, startTimeMs);

    if (results.landmarks && results.landmarks.length > 0) {
      const landmarks = results.landmarks[0] as NormalizedLandmark[];
      landmarksRef.current = landmarks;
      setIsDetecting(true);

      // Analyze posture with baseline if available
      const analysis = analyzePosture(landmarks, baseline);
      const smoothedScore = smoothScore(analysis.score, lastScoreRef.current, 0.5);
      const smoothedMetrics = smoothMetrics(analysis.metrics, lastMetricsRef.current, 0.5);
      
      lastScoreRef.current = smoothedScore;
      lastMetricsRef.current = smoothedMetrics;

      setScore(smoothedScore);
      setMetrics(smoothedMetrics);
      
      // Don't override calibration message immediately
      if (!isCalibrating) {
        setMessage(analysis.message);
      }

      // Draw skeleton if enabled
      if (showSkeleton && results.landmarks[0]) {
        const drawingUtils = new DrawingUtils(ctx);
        
        // Draw connections
        drawingUtils.drawConnectors(
          results.landmarks[0],
          PoseLandmarker.POSE_CONNECTIONS,
          { color: "rgba(255, 255, 255, 0.3)", lineWidth: 2 }
        );
        
        // Draw landmarks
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
  }, [showSkeleton, baseline, isCalibrating]);

  // Start monitoring
  const startMonitoring = useCallback(async () => {
    await initializePoseLandmarker();
    await startCamera();
  }, [initializePoseLandmarker, startCamera]);

  // Start detection loop when camera is active
  useEffect(() => {
    if (cameraState === "active" && poseLandmarkerRef.current) {
      // Check if stream is still active (handles React Strict Mode remounts)
      const video = videoRef.current;
      const stream = video?.srcObject as MediaStream | null;
      const tracks = stream?.getVideoTracks() || [];
      const hasLiveTrack = tracks.some(track => track.readyState === "live");

      if (!stream || !hasLiveTrack) {
        // Stream is dead (killed by Strict Mode cleanup), restart camera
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

  return (
    <div className="flex flex-col items-center justify-center min-h-screen p-6 gap-8">
      {/* Header */}
      <header className="text-center">
        <h1 className="text-4xl font-bold bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 bg-clip-text text-transparent">
          PosturePro
        </h1>
        <p className="text-gray-400 mt-2">Real-time posture monitoring</p>
      </header>

      {/* Gauge - only show when camera is active */}
      {cameraState === "active" && (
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

        {/* Calibration overlay */}
        {isCalibrating && calibrationCountdown !== null && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm z-10">
            <div className="text-8xl font-bold text-emerald-400 animate-pulse">
              {calibrationCountdown}
            </div>
            <p className="text-white mt-4 text-lg">Hold your best posture...</p>
          </div>
        )}

        {/* Posture feedback overlay */}
        {cameraState === "active" && !isCalibrating && (
          <PostureOverlay score={score} message={message} isDetecting={isDetecting} />
        )}

        {/* Calibration indicator */}
        {baseline && cameraState === "active" && (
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

      {/* Metrics panel - collapsible */}
      {cameraState === "active" && showMetrics && (
        <div className="w-full max-w-2xl p-4 bg-gray-900/50 backdrop-blur-sm border border-white/10 rounded-xl animate-in fade-in slide-in-from-top-2 duration-300">
          <h3 className="text-sm font-medium text-gray-300 mb-3">Posture Metrics</h3>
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
      {cameraState === "active" && (
        <div className="flex flex-col items-center gap-4 animate-in fade-in slide-in-from-bottom-4 duration-500">
          {/* Primary controls */}
          <div className="flex items-center gap-4">
            {/* Calibrate button */}
            <button
              onClick={baseline ? clearCalibration : startCalibration}
              disabled={isCalibrating || !isDetecting}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-all ${
                baseline
                  ? "bg-amber-500/20 text-amber-400 hover:bg-amber-500/30 border border-amber-500/40"
                  : "bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 border border-emerald-500/40"
              } disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
              {baseline ? "Reset Calibration" : "Calibrate"}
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
          Sit facing the camera with your shoulders visible. 
          {!baseline && cameraState === "active" && " Calibrate for personalized tracking."}
        </p>
      </div>
    </div>
  );
}
