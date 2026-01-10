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
    headHeight: number;           // Current normalized head height
    headHeightPercent: number;    // 0-100% between bad and good posture
    shoulderWidthPercent: number; // 0-100% between bad and good posture
    shoulderTilt: number;
    headTilt: number;
    spineDeviation: number;
  };
  issues: string[];
}

// Raw posture measurements (captured during calibration)
export interface PostureMeasurement {
  headHeight: number;           // Vertical distance: shoulderMidY - nose.y
  shoulderWidth: number;        // Raw shoulder width
  noseToShoulderDist: number;   // 2D distance from nose to shoulder midpoint
  earHeight: number;            // Vertical distance: shoulderMidY - earMidY
  timestamp: number;
}

// Full calibration with both good and bad posture
export interface PostureCalibration {
  good: PostureMeasurement;     // Best posture (sitting up straight)
  bad: PostureMeasurement;      // Slouched posture (typical bad habit)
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
 * Capture current posture measurements from landmarks
 * Used for both good and bad posture calibration
 */
export function capturePostureMeasurement(
  landmarks: NormalizedLandmark[]
): PostureMeasurement | null {
  if (!landmarks || landmarks.length < 25) return null;

  const nose = landmarks[LANDMARKS.NOSE];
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
  const headHeight = shoulderMidY - nose.y;

  // Nose to shoulder midpoint distance (2D)
  const noseToShoulderDist = Math.sqrt(
    Math.pow(nose.x - shoulderMidX, 2) + Math.pow(nose.y - shoulderMidY, 2)
  );

  // Ear height
  const earMidY = (leftEar.y + rightEar.y) / 2;
  const earHeight = shoulderMidY - earMidY;

  return {
    headHeight,
    shoulderWidth,
    noseToShoulderDist,
    earHeight,
    timestamp: Date.now(),
  };
}

/**
 * Map a value to a percentage between bad (0%) and good (100%)
 */
function mapToPercent(current: number, bad: number, good: number): number {
  // Ensure good > bad (good posture = higher head, wider shoulders)
  const range = good - bad;
  if (Math.abs(range) < 0.001) return 50; // No meaningful range
  
  const percent = ((current - bad) / range) * 100;
  return Math.max(0, Math.min(100, percent));
}

/**
 * Analyze posture from MediaPipe pose landmarks
 * 
 * With calibration: Score is based on where you are between your
 * calibrated "bad" posture (0%) and "good" posture (100%)
 * 
 * Without calibration: Uses default thresholds (less accurate)
 */
export function analyzePosture(
  landmarks: NormalizedLandmark[],
  calibration?: PostureCalibration | null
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
      headHeightPercent: 50,
      shoulderWidthPercent: 50,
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

  // Calculate current measurements
  const shoulderMidX = (leftShoulder.x + rightShoulder.x) / 2;
  const shoulderMidY = (leftShoulder.y + rightShoulder.y) / 2;
  const shoulderWidth = Math.abs(leftShoulder.x - rightShoulder.x);
  const currentHeadHeight = shoulderMidY - nose.y;

  // Normalize measurements by shoulder width for scale independence
  const normalizedHeadHeight = currentHeadHeight / Math.max(0.01, shoulderWidth);

  // ============================================
  // METRIC 1: HEAD HEIGHT (Primary - 45% weight)
  // ============================================
  let headHeightScore: number;
  let headHeightPercent: number;
  
  if (calibration) {
    // DUAL CALIBRATION: Map between bad and good posture
    const goodNormalized = calibration.good.headHeight / Math.max(0.01, calibration.good.shoulderWidth);
    const badNormalized = calibration.bad.headHeight / Math.max(0.01, calibration.bad.shoulderWidth);
    
    headHeightPercent = mapToPercent(normalizedHeadHeight, badNormalized, goodNormalized);
    headHeightScore = Math.round(headHeightPercent);
  } else {
    // No calibration - use absolute thresholds (less accurate)
    const expectedGood = 0.45;
    const expectedBad = 0.15;
    
    headHeightPercent = mapToPercent(normalizedHeadHeight, expectedBad, expectedGood);
    headHeightScore = Math.round(headHeightPercent);
  }

  if (headHeightScore < 40) {
    issues.push("Sit up straighter - head dropping");
  } else if (headHeightScore < 60) {
    issues.push("Lift your head up");
  }

  // ============================================
  // METRIC 2: SHOULDER WIDTH (20% weight)
  // ============================================
  let shoulderWidthScore: number;
  let shoulderWidthPercent: number;
  
  if (calibration) {
    // When slouching, shoulders narrow. Map between bad (narrow) and good (wide)
    shoulderWidthPercent = mapToPercent(
      shoulderWidth, 
      calibration.bad.shoulderWidth, 
      calibration.good.shoulderWidth
    );
    shoulderWidthScore = Math.round(shoulderWidthPercent);
    
    if (shoulderWidthScore < 50) {
      issues.push("Shoulders rolling forward");
    }
  } else {
    // No baseline to compare against
    shoulderWidthScore = 100;
    shoulderWidthPercent = 100;
  }

  // ============================================
  // METRIC 3: SHOULDER LEVEL (15% weight)
  // ============================================
  const shoulderTilt = Math.abs(leftShoulder.y - rightShoulder.y);
  const normalizedShoulderTilt = shoulderTilt / Math.max(0.01, shoulderWidth);
  
  let shoulderLevelScore: number;
  if (normalizedShoulderTilt <= 0.04) {
    shoulderLevelScore = 100;
  } else if (normalizedShoulderTilt <= 0.08) {
    shoulderLevelScore = 60 + (0.08 - normalizedShoulderTilt) * 1000;
  } else if (normalizedShoulderTilt <= 0.12) {
    shoulderLevelScore = 20 + (0.12 - normalizedShoulderTilt) * 1000;
  } else {
    shoulderLevelScore = Math.max(0, 20 - (normalizedShoulderTilt - 0.12) * 200);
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
  } else if (normalizedHeadTilt <= 0.07) {
    headTiltScore = 50 + (0.07 - normalizedHeadTilt) * 1250;
  } else {
    headTiltScore = Math.max(0, 50 - (normalizedHeadTilt - 0.07) * 600);
  }

  headTiltScore = Math.round(Math.max(0, Math.min(100, headTiltScore)));

  if (headTiltScore < 50) {
    issues.push("Head tilting to side");
  }

  // ============================================
  // METRIC 5: SPINE ALIGNMENT (10% weight)
  // ============================================
  let spineAlignmentScore = 100;
  let spineDeviation = 0;
  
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
  } else if (spineDeviation <= 0.10) {
    spineAlignmentScore = 50 + (0.10 - spineDeviation) * 1000;
  } else {
    spineAlignmentScore = Math.max(0, 50 - (spineDeviation - 0.10) * 500);
  }

  spineAlignmentScore = Math.round(Math.max(0, Math.min(100, spineAlignmentScore)));

  if (spineAlignmentScore < 50) {
    issues.push("Leaning to the side");
  }

  // ============================================
  // COMBINED SCORE
  // ============================================
  // Head height is PRIMARY - it's the most reliable slouch indicator
  // With dual calibration, this is extremely accurate
  const weights = {
    headHeight: 0.45,      // Primary metric (boosted with calibration)
    shoulderWidth: 0.20,   // Secondary indicator
    shoulderLevel: 0.15,   // Posture quality
    headTilt: 0.10,        // Minor indicator
    spineAlignment: 0.10,  // Overall alignment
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
      headHeightPercent,
      shoulderWidthPercent,
      shoulderTilt: normalizedShoulderTilt,
      headTilt: normalizedHeadTilt,
      spineDeviation,
    },
    issues,
  };
}

/**
 * Smooth posture score with fast response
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
