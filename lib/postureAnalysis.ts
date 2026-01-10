import type { NormalizedLandmark } from "@mediapipe/tasks-vision";

// MediaPipe Pose landmark indices
const LANDMARKS = {
  NOSE: 0,
  LEFT_EYE_INNER: 1,
  LEFT_EYE: 2,
  LEFT_EYE_OUTER: 3,
  RIGHT_EYE_INNER: 4,
  RIGHT_EYE: 5,
  RIGHT_EYE_OUTER: 6,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  MOUTH_LEFT: 9,
  MOUTH_RIGHT: 10,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
} as const;

export interface PostureMetrics {
  headHeightScore: number;      // Primary: vertical head position
  shoulderWidthScore: number;   // Shoulder narrowing (rolling forward)
  shoulderLevelScore: number;   // Shoulder tilt
  headTiltScore: number;        // Lateral head lean
  spineAlignmentScore: number;  // Overall vertical alignment
}

export interface PostureAnalysisResult {
  score: number;
  metrics: PostureMetrics;
  message: string;
  details: {
    headHeight: number;           // Normalized nose-to-shoulder height
    headHeightRatio: number;      // Current vs baseline ratio
    shoulderWidthRatio: number;   // Current vs baseline ratio
    shoulderTilt: number;
    headTilt: number;
    spineDeviation: number;
  };
  issues: string[];
}

export interface BaselinePosture {
  // Primary measurements (normalized by shoulder width)
  headHeight: number;           // Vertical distance: shoulderMidY - nose.y
  shoulderWidth: number;        // Raw shoulder width
  noseToShoulderDist: number;   // 2D distance from nose to shoulder midpoint
  
  // Secondary measurements
  earHeight: number;            // Vertical distance: shoulderMidY - earMidY
  eyeToShoulderDist: number;    // Eye midpoint to shoulder midpoint
  
  timestamp: number;
}

/**
 * Get a score color based on the posture score (0-100)
 */
export function getScoreColor(score: number): string {
  const clampedScore = Math.max(0, Math.min(100, score));
  const hue = (clampedScore / 100) * 120;
  return `hsl(${hue}, 70%, 50%)`;
}

/**
 * Get a message based on the posture score
 */
export function getPostureMessage(score: number, issues: string[]): string {
  if (score >= 85) return "Excellent posture!";
  if (score >= 70) return "Good posture";
  if (score >= 50) {
    if (issues.length > 0) return issues[0];
    return "Minor adjustments needed";
  }
  if (score >= 30) {
    if (issues.length > 0) return issues[0];
    return "Check your posture";
  }
  if (issues.length > 0) return issues[0];
  return "Poor posture - sit up straight!";
}

/**
 * Get border glow intensity based on score
 */
export function getGlowIntensity(score: number): number {
  if (score >= 70) return 0;
  return 1 - score / 70;
}

/**
 * Check if landmark has sufficient visibility
 */
function isVisible(landmark: NormalizedLandmark, threshold = 0.5): boolean {
  return (landmark.visibility ?? 0) > threshold;
}

/**
 * Capture baseline posture for calibration
 * User should be sitting in their BEST posture when this is called
 */
export function captureBaseline(
  landmarks: NormalizedLandmark[]
): BaselinePosture | null {
  if (!landmarks || landmarks.length < 25) return null;

  const nose = landmarks[LANDMARKS.NOSE];
  const leftEye = landmarks[LANDMARKS.LEFT_EYE];
  const rightEye = landmarks[LANDMARKS.RIGHT_EYE];
  const leftEar = landmarks[LANDMARKS.LEFT_EAR];
  const rightEar = landmarks[LANDMARKS.RIGHT_EAR];
  const leftShoulder = landmarks[LANDMARKS.LEFT_SHOULDER];
  const rightShoulder = landmarks[LANDMARKS.RIGHT_SHOULDER];

  // Check visibility of essential landmarks
  if (!isVisible(nose) || !isVisible(leftShoulder) || !isVisible(rightShoulder)) {
    return null;
  }

  const shoulderMidX = (leftShoulder.x + rightShoulder.x) / 2;
  const shoulderMidY = (leftShoulder.y + rightShoulder.y) / 2;
  const shoulderWidth = Math.abs(leftShoulder.x - rightShoulder.x);

  // HEAD HEIGHT: How far above the shoulder line is the nose?
  // In screen coords, Y increases downward, so shoulderMidY - nose.y is positive when nose is above
  const headHeight = shoulderMidY - nose.y;

  // Nose to shoulder midpoint distance (2D)
  const noseToShoulderDist = Math.sqrt(
    Math.pow(nose.x - shoulderMidX, 2) + Math.pow(nose.y - shoulderMidY, 2)
  );

  // Ear height
  const earMidY = (leftEar.y + rightEar.y) / 2;
  const earHeight = shoulderMidY - earMidY;

  // Eye to shoulder distance
  const eyeMidX = (leftEye.x + rightEye.x) / 2;
  const eyeMidY = (leftEye.y + rightEye.y) / 2;
  const eyeToShoulderDist = Math.sqrt(
    Math.pow(eyeMidX - shoulderMidX, 2) + Math.pow(eyeMidY - shoulderMidY, 2)
  );

  return {
    headHeight,
    shoulderWidth,
    noseToShoulderDist,
    earHeight,
    eyeToShoulderDist,
    timestamp: Date.now(),
  };
}

/**
 * Analyze posture from MediaPipe pose landmarks
 * 
 * PRIMARY METRIC: Head height (vertical drop when slouching)
 * When you slouch, your head DROPS DOWN toward your shoulders.
 * This is the most reliable indicator from a front-facing camera.
 */
export function analyzePosture(
  landmarks: NormalizedLandmark[],
  baseline?: BaselinePosture | null
): PostureAnalysisResult {
  const defaultResult: PostureAnalysisResult = {
    score: 0,
    metrics: {
      headHeightScore: 0,
      shoulderWidthScore: 0,
      shoulderLevelScore: 0,
      headTiltScore: 0,
      spineAlignmentScore: 0,
    },
    message: "No pose detected",
    details: {
      headHeight: 0,
      headHeightRatio: 1,
      shoulderWidthRatio: 1,
      shoulderTilt: 0,
      headTilt: 0,
      spineDeviation: 0,
    },
    issues: [],
  };

  if (!landmarks || landmarks.length < 25) {
    return defaultResult;
  }

  const nose = landmarks[LANDMARKS.NOSE];
  const leftEye = landmarks[LANDMARKS.LEFT_EYE];
  const rightEye = landmarks[LANDMARKS.RIGHT_EYE];
  const leftEar = landmarks[LANDMARKS.LEFT_EAR];
  const rightEar = landmarks[LANDMARKS.RIGHT_EAR];
  const leftShoulder = landmarks[LANDMARKS.LEFT_SHOULDER];
  const rightShoulder = landmarks[LANDMARKS.RIGHT_SHOULDER];
  const leftHip = landmarks[LANDMARKS.LEFT_HIP];
  const rightHip = landmarks[LANDMARKS.RIGHT_HIP];

  // Check visibility
  if (!isVisible(nose) || !isVisible(leftShoulder) || !isVisible(rightShoulder)) {
    return {
      ...defaultResult,
      score: 50,
      metrics: {
        headHeightScore: 50,
        shoulderWidthScore: 50,
        shoulderLevelScore: 50,
        headTiltScore: 50,
        spineAlignmentScore: 50,
      },
      message: "Position yourself in view",
    };
  }

  const issues: string[] = [];

  // Calculate measurements
  const shoulderMidX = (leftShoulder.x + rightShoulder.x) / 2;
  const shoulderMidY = (leftShoulder.y + rightShoulder.y) / 2;
  const shoulderWidth = Math.abs(leftShoulder.x - rightShoulder.x);

  const earMidY = (leftEar.y + rightEar.y) / 2;
  const eyeMidY = (leftEye.y + rightEye.y) / 2;

  // ============================================
  // METRIC 1: HEAD HEIGHT (Primary - 40% weight)
  // ============================================
  // This is THE key metric for detecting slouching from the front
  // When you slouch, your head drops down toward your shoulders
  
  const currentHeadHeight = shoulderMidY - nose.y;
  
  // Normalize by shoulder width for scale independence
  const normalizedHeadHeight = currentHeadHeight / Math.max(0.01, shoulderWidth);
  
  let headHeightScore: number;
  let headHeightRatio = 1;
  
  if (baseline) {
    // Compare to calibrated baseline
    const baselineNormalizedHeight = baseline.headHeight / Math.max(0.01, baseline.shoulderWidth);
    headHeightRatio = normalizedHeadHeight / Math.max(0.01, baselineNormalizedHeight);
    
    // Score based on how close to baseline
    // ratio < 1 means head has dropped (slouching)
    // ratio = 1 means perfect match to baseline
    // ratio > 1 means head is higher than baseline (possible but uncommon)
    
    if (headHeightRatio >= 0.95) {
      headHeightScore = 100;
    } else if (headHeightRatio >= 0.85) {
      // 85-95% of baseline: score 70-100
      headHeightScore = 70 + (headHeightRatio - 0.85) * 300;
    } else if (headHeightRatio >= 0.70) {
      // 70-85% of baseline: score 30-70
      headHeightScore = 30 + (headHeightRatio - 0.70) * 267;
    } else {
      // Below 70% of baseline: score 0-30
      headHeightScore = Math.max(0, headHeightRatio * 43);
    }
  } else {
    // No baseline - use absolute thresholds
    // Expected: head should be at least 0.4 shoulder-widths above shoulder line
    // (typical range: 0.3-0.6 depending on camera angle and body proportions)
    const expectedMinHeight = 0.25;
    
    if (normalizedHeadHeight >= 0.45) {
      headHeightScore = 100;
    } else if (normalizedHeadHeight >= 0.35) {
      headHeightScore = 70 + (normalizedHeadHeight - 0.35) * 300;
    } else if (normalizedHeadHeight >= expectedMinHeight) {
      headHeightScore = 40 + (normalizedHeadHeight - expectedMinHeight) * 300;
    } else if (normalizedHeadHeight >= 0.1) {
      headHeightScore = (normalizedHeadHeight - 0.1) * 267;
    } else {
      headHeightScore = 0;
    }
  }

  headHeightScore = Math.round(Math.max(0, Math.min(100, headHeightScore)));

  if (headHeightScore < 50) {
    issues.push("Sit up straighter - head dropping");
  } else if (headHeightScore < 70) {
    issues.push("Lift your head up");
  }

  // ============================================
  // METRIC 2: SHOULDER WIDTH (20% weight)
  // ============================================
  // When you slouch forward, shoulders tend to roll inward (narrower)
  
  let shoulderWidthScore = 100;
  let shoulderWidthRatio = 1;
  
  if (baseline) {
    shoulderWidthRatio = shoulderWidth / Math.max(0.01, baseline.shoulderWidth);
    
    if (shoulderWidthRatio >= 0.95) {
      shoulderWidthScore = 100;
    } else if (shoulderWidthRatio >= 0.88) {
      // 88-95%: score 60-100
      shoulderWidthScore = 60 + (shoulderWidthRatio - 0.88) * 571;
    } else if (shoulderWidthRatio >= 0.80) {
      // 80-88%: score 20-60
      shoulderWidthScore = 20 + (shoulderWidthRatio - 0.80) * 500;
    } else {
      shoulderWidthScore = Math.max(0, shoulderWidthRatio * 25);
    }
    
    if (shoulderWidthScore < 60) {
      issues.push("Shoulders rolling forward");
    }
  }

  shoulderWidthScore = Math.round(Math.max(0, Math.min(100, shoulderWidthScore)));

  // ============================================
  // METRIC 3: SHOULDER LEVEL (15% weight)
  // ============================================
  const shoulderTilt = Math.abs(leftShoulder.y - rightShoulder.y);
  const normalizedShoulderTilt = shoulderTilt / Math.max(0.01, shoulderWidth);
  
  // Threshold: 5% of shoulder width is acceptable, 15% is bad
  let shoulderLevelScore: number;
  if (normalizedShoulderTilt <= 0.05) {
    shoulderLevelScore = 100;
  } else if (normalizedShoulderTilt <= 0.10) {
    shoulderLevelScore = 60 + (0.10 - normalizedShoulderTilt) * 800;
  } else if (normalizedShoulderTilt <= 0.15) {
    shoulderLevelScore = 20 + (0.15 - normalizedShoulderTilt) * 800;
  } else {
    shoulderLevelScore = Math.max(0, 20 - (normalizedShoulderTilt - 0.15) * 200);
  }

  shoulderLevelScore = Math.round(Math.max(0, Math.min(100, shoulderLevelScore)));

  if (shoulderLevelScore < 60) {
    const lowerShoulder = leftShoulder.y > rightShoulder.y ? "Left" : "Right";
    issues.push(`${lowerShoulder} shoulder dropping`);
  }

  // ============================================
  // METRIC 4: HEAD TILT (10% weight)
  // ============================================
  const eyeTilt = Math.abs(leftEye.y - rightEye.y);
  const earTilt = Math.abs(leftEar.y - rightEar.y);
  const headTilt = (eyeTilt + earTilt) / 2;
  const normalizedHeadTilt = headTilt / Math.max(0.01, shoulderWidth);
  
  let headTiltScore: number;
  if (normalizedHeadTilt <= 0.03) {
    headTiltScore = 100;
  } else if (normalizedHeadTilt <= 0.08) {
    headTiltScore = 50 + (0.08 - normalizedHeadTilt) * 1000;
  } else {
    headTiltScore = Math.max(0, 50 - (normalizedHeadTilt - 0.08) * 500);
  }

  headTiltScore = Math.round(Math.max(0, Math.min(100, headTiltScore)));

  if (headTiltScore < 50) {
    issues.push("Head tilting to side");
  }

  // ============================================
  // METRIC 5: SPINE ALIGNMENT (15% weight)
  // ============================================
  // Check vertical alignment: nose -> shoulders -> hips should be roughly vertical
  let spineAlignmentScore = 100;
  let spineDeviation = 0;
  
  // Nose should be roughly centered above shoulders
  const noseCenterOffset = Math.abs(nose.x - shoulderMidX) / Math.max(0.01, shoulderWidth);
  
  if (isVisible(leftHip, 0.3) && isVisible(rightHip, 0.3)) {
    const hipMidX = (leftHip.x + rightHip.x) / 2;
    const shoulderHipOffset = Math.abs(shoulderMidX - hipMidX) / Math.max(0.01, shoulderWidth);
    spineDeviation = (noseCenterOffset + shoulderHipOffset) / 2;
  } else {
    spineDeviation = noseCenterOffset;
  }

  if (spineDeviation <= 0.05) {
    spineAlignmentScore = 100;
  } else if (spineDeviation <= 0.12) {
    spineAlignmentScore = 50 + (0.12 - spineDeviation) * 714;
  } else {
    spineAlignmentScore = Math.max(0, 50 - (spineDeviation - 0.12) * 400);
  }

  spineAlignmentScore = Math.round(Math.max(0, Math.min(100, spineAlignmentScore)));

  if (spineAlignmentScore < 50) {
    issues.push("Leaning to the side");
  }

  // ============================================
  // COMBINED SCORE
  // ============================================
  // Head height is PRIMARY - it's the most reliable slouch indicator
  const weights = {
    headHeight: 0.40,      // Primary metric
    shoulderWidth: 0.20,   // Good secondary indicator
    shoulderLevel: 0.15,   // Posture quality indicator
    headTilt: 0.10,        // Minor indicator
    spineAlignment: 0.15,  // Overall alignment
  };

  const weightedScore =
    headHeightScore * weights.headHeight +
    shoulderWidthScore * weights.shoulderWidth +
    shoulderLevelScore * weights.shoulderLevel +
    headTiltScore * weights.headTilt +
    spineAlignmentScore * weights.spineAlignment;

  const finalScore = Math.round(Math.max(0, Math.min(100, weightedScore)));

  return {
    score: finalScore,
    metrics: {
      headHeightScore,
      shoulderWidthScore,
      shoulderLevelScore,
      headTiltScore,
      spineAlignmentScore,
    },
    message: getPostureMessage(finalScore, issues),
    details: {
      headHeight: normalizedHeadHeight,
      headHeightRatio,
      shoulderWidthRatio,
      shoulderTilt: normalizedShoulderTilt,
      headTilt: normalizedHeadTilt,
      spineDeviation,
    },
    issues,
  };
}

/**
 * Smooth posture score with FASTER response
 * Alpha of 0.5 means equal weight to current and previous
 */
export function smoothScore(
  currentScore: number,
  previousScore: number,
  alpha: number = 0.5
): number {
  return Math.round(alpha * currentScore + (1 - alpha) * previousScore);
}

/**
 * Smooth metrics object
 */
export function smoothMetrics(
  current: PostureMetrics,
  previous: PostureMetrics,
  alpha: number = 0.5
): PostureMetrics {
  return {
    headHeightScore: smoothScore(current.headHeightScore, previous.headHeightScore, alpha),
    shoulderWidthScore: smoothScore(current.shoulderWidthScore, previous.shoulderWidthScore, alpha),
    shoulderLevelScore: smoothScore(current.shoulderLevelScore, previous.shoulderLevelScore, alpha),
    headTiltScore: smoothScore(current.headTiltScore, previous.headTiltScore, alpha),
    spineAlignmentScore: smoothScore(current.spineAlignmentScore, previous.spineAlignmentScore, alpha),
  };
}
