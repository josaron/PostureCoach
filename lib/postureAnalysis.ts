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
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
} as const;

// Viewing angle types for multi-angle support
export type ViewingAngle = "front" | "left-side" | "right-side" | "unknown";

// Posture classification categories
export type PostureCategory = 
  | "poor"        // Below calibration range (< 0%)
  | "slouching"   // Bottom 25% (0-25%)
  | "okay"        // 26-50%
  | "solid"       // 51-75%
  | "excellent"   // Top 25% (76-100%)
  | "impeccable"; // Above calibration range (> 100%)

export interface PostureCategoryInfo {
  category: PostureCategory;
  label: string;
  color: string;
}

/**
 * Classify a raw (unclamped) percentage into a posture category
 * Thresholds:
 * - Below 15%: Poor
 * - 15-35%: Slouching
 * - 36-60%: Okay
 * - 61-75%: Solid
 * - 76-100%: Excellent
 * - Above 100%: Impeccable
 */
export function classifyPosture(score: number): PostureCategoryInfo {
  if (score < 15) {
    return { category: "poor", label: "Poor", color: "hsl(0, 70%, 50%)" };
  }
  if (score <= 35) {
    return { category: "slouching", label: "Slouching", color: "hsl(15, 70%, 50%)" };
  }
  if (score <= 60) {
    return { category: "okay", label: "Okay", color: "hsl(40, 70%, 50%)" };
  }
  if (score <= 75) {
    return { category: "solid", label: "Solid", color: "hsl(75, 70%, 50%)" };
  }
  if (score <= 100) {
    return { category: "excellent", label: "Excellent", color: "hsl(100, 70%, 50%)" };
  }
  return { category: "impeccable", label: "Impeccable", color: "hsl(180, 70%, 50%)" };
}

// Extended viewing angle info with continuous rotation
export interface ViewingAngleInfo {
  category: ViewingAngle;
  rotationAngle: number;      // Rotation in radians (0 = front, ±π/2 = side)
  rotationDegrees: number;    // Rotation in degrees for convenience
  confidence: number;         // 0-1 confidence in the detection
  isIntermediate: boolean;    // True if between front and side (20°-70°)
}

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
  angle: ViewingAngle;
  categoryInfo: PostureCategoryInfo;  // Posture classification
  rawPercent: number;                  // Unclamped percentage (can be <0 or >100)
  details: {
    headHeight: number;           // Current normalized head height
    headHeightPercent: number;    // 0-100% between bad and good posture
    shoulderWidthPercent: number; // 0-100% between bad and good posture
    shoulderTilt: number;
    headTilt: number;
    spineDeviation: number;
    forwardHeadOffset?: number;   // Side view: ear-shoulder horizontal offset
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

// Side view posture measurements
export interface SidePostureMeasurement {
  forwardHeadOffset: number;    // Horizontal distance: ear.x - shoulder.x (normalized)
  torsoLength: number;          // Vertical distance: shoulder to hip
  spineAngle: number;           // Angle of spine from vertical
  timestamp: number;
}

// Full calibration with both good and bad posture (supports front and side views)
export interface PostureCalibration {
  front?: {
    good: PostureMeasurement;     // Best front posture
    bad: PostureMeasurement;      // Slouched front posture
  };
  side?: {
    good: SidePostureMeasurement; // Best side posture
    bad: SidePostureMeasurement;  // Slouched side posture
  };
  // Angle-aware calibration: store the rotation angle during calibration
  calibratedAngle?: {
    rotationAngle: number;        // Rotation in radians at calibration time
    rotationDegrees: number;      // Rotation in degrees
  };
  // Legacy support for existing calibrations
  good?: PostureMeasurement;
  bad?: PostureMeasurement;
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
 * Estimate face rotation angle using facial landmarks
 * 
 * Uses GEOMETRIC signals (landmark positions) rather than visibility scores,
 * because MediaPipe often reports high visibility for inferred/occluded landmarks.
 * 
 * Key geometric signals:
 * - Eye width: Wide in front view, narrow in side view
 * - Nose position relative to eyes: Centered in front, beyond eyes in side
 * - Mouth width: Wide in front, narrow in side
 * - Face asymmetry: Symmetric in front, asymmetric in side
 * 
 * @returns Rotation angle in radians. 0 = facing camera, positive = turned right, negative = turned left
 */
function estimateRotationFromFace(landmarks: NormalizedLandmark[]): { angle: number; confidence: number } {
  const nose = landmarks[LANDMARKS.NOSE];
  const leftEye = landmarks[LANDMARKS.LEFT_EYE];
  const rightEye = landmarks[LANDMARKS.RIGHT_EYE];
  const leftEyeOuter = landmarks[LANDMARKS.LEFT_EYE_OUTER];
  const rightEyeOuter = landmarks[LANDMARKS.RIGHT_EYE_OUTER];
  const leftEar = landmarks[LANDMARKS.LEFT_EAR];
  const rightEar = landmarks[LANDMARKS.RIGHT_EAR];
  const mouthLeft = landmarks[LANDMARKS.MOUTH_LEFT];
  const mouthRight = landmarks[LANDMARKS.MOUTH_RIGHT];
  
  const noseVis = nose.visibility ?? 0;
  const leftEyeVis = leftEye.visibility ?? 0;
  const rightEyeVis = rightEye.visibility ?? 0;
  
  // Need nose visible
  if (noseVis < 0.2) {
    return { angle: 0, confidence: 0 };
  }
  
  let rotationSignals: { angle: number; weight: number }[] = [];
  
  // Get ear visibility
  const leftEarVis = leftEar.visibility ?? 0;
  const rightEarVis = rightEar.visibility ?? 0;
  
  // ===========================================
  // SIGNAL 1: NOSE POSITION RELATIVE TO EARS (PRIMARY - Most reliable)
  // ===========================================
  // This uses POSITION, not distance. The key insight:
  // - In FRONT view: nose.x is BETWEEN leftEar.x and rightEar.x
  // - In LEFT SIDE view: nose.x < leftEar.x (nose is to the LEFT of the left ear)
  // - In RIGHT SIDE view: nose.x > rightEar.x (nose is to the RIGHT of the right ear)
  //
  // When showing left profile, the subject's left ear is visible but appears
  // on the RIGHT side of the image, while the nose is on the LEFT side.
  
  if (leftEarVis > 0.15 || rightEarVis > 0.15) {
    // Get ear positions (use whichever ear(s) are visible)
    // In front view: leftEar.x < nose.x < rightEar.x
    // In left side view: nose.x < leftEar.x (and rightEar.x)
    // In right side view: nose.x > rightEar.x (and leftEar.x)
    
    const noseX = nose.x;
    const leftEarX = leftEar.x;
    const rightEarX = rightEar.x;
    
    // Calculate the ear span (distance between ears, or estimate if one is hidden)
    let earSpan: number;
    if (leftEarVis > 0.3 && rightEarVis > 0.3) {
      earSpan = Math.abs(rightEarX - leftEarX);
    } else {
      // Estimate ear span as ~0.15-0.20 in normalized coords for a front-facing head
      earSpan = 0.15;
    }
    
    // Check if nose is OUTSIDE the ear range (clear side view indicator)
    if (noseX < leftEarX && noseX < rightEarX) {
      // Nose is to the LEFT of both ears → showing LEFT SIDE
      const overshoot = Math.min(leftEarX, rightEarX) - noseX;
      const normalizedOvershoot = overshoot / Math.max(0.01, earSpan);
      
      // Map overshoot to angle: 0 = at ear, 1+ = full side view
      const angleFromPosition = -Math.min(Math.PI/2, normalizedOvershoot * (Math.PI/2));
      
      // Strong weight - this is very reliable
      const weight = 5.0 + Math.min(2.0, normalizedOvershoot * 2);
      
      rotationSignals.push({
        angle: angleFromPosition,
        weight: weight
      });
    } else if (noseX > rightEarX && noseX > leftEarX) {
      // Nose is to the RIGHT of both ears → showing RIGHT SIDE
      const overshoot = noseX - Math.max(leftEarX, rightEarX);
      const normalizedOvershoot = overshoot / Math.max(0.01, earSpan);
      
      const angleFromPosition = Math.min(Math.PI/2, normalizedOvershoot * (Math.PI/2));
      const weight = 5.0 + Math.min(2.0, normalizedOvershoot * 2);
      
      rotationSignals.push({
        angle: angleFromPosition,
        weight: weight
      });
    } else {
      // Nose is BETWEEN the ears → likely front view (or slight angle)
      // Calculate where the nose is in the ear-to-ear range
      const earMidX = (leftEarX + rightEarX) / 2;
      const noseOffset = noseX - earMidX;
      
      if (earSpan > 0.02) {
        // Normalize by ear span
        const normalizedOffset = noseOffset / earSpan;
        // Map to small angle (since nose is between ears, it's close to front)
        const angleFromPosition = normalizedOffset * (Math.PI / 4); // Max ±45° when between ears
        
        rotationSignals.push({
          angle: Math.max(-Math.PI/4, Math.min(Math.PI/4, angleFromPosition)),
          weight: 3.0
        });
      }
    }
  }
  
  // ===========================================
  // SIGNAL 2: SINGLE EAR VISIBILITY (Supporting signal)
  // ===========================================
  // If only one ear is visible with good confidence, that supports side detection
  if (leftEarVis > 0.5 && rightEarVis < 0.25) {
    // Only left ear clearly visible - supports left side
    rotationSignals.push({
      angle: -Math.PI / 3, // -60°
      weight: 2.0
    });
  } else if (rightEarVis > 0.5 && leftEarVis < 0.25) {
    // Only right ear clearly visible - supports right side
    rotationSignals.push({
      angle: Math.PI / 3, // +60°
      weight: 2.0
    });
  }
  
  // ===========================================
  // SIGNAL 3: NOSE-TO-EYE OFFSET (Secondary - less reliable)
  // ===========================================
  // MediaPipe often infers hidden eye positions, making this less reliable
  // But it can still provide some signal, especially for intermediate angles
  {
    const eyeMidX = (leftEye.x + rightEye.x) / 2;
    const noseOffset = nose.x - eyeMidX;
    const eyeWidth = Math.abs(leftEye.x - rightEye.x);
    
    if (eyeWidth > 0.02) {
      // Normalize by eye width
      const normalizedOffset = noseOffset / eyeWidth;
      
      // Only use if there's significant offset (>0.3 eye widths)
      if (Math.abs(normalizedOffset) > 0.3) {
        const angleFromNose = Math.asin(Math.max(-1, Math.min(1, normalizedOffset / 2)));
        rotationSignals.push({
          angle: -angleFromNose,
          weight: 1.0 // Low weight - not very reliable
        });
      }
    }
  }
  
  // ===========================================
  // SIGNAL 4: EYE VISIBILITY ASYMMETRY (Backup)
  // ===========================================
  const eyeVisDiff = leftEyeVis - rightEyeVis;
  if (Math.abs(eyeVisDiff) > 0.2) {
    const maxDiff = 0.6;
    const angleFromEyes = (eyeVisDiff / maxDiff) * (Math.PI / 2);
    rotationSignals.push({
      angle: Math.max(-Math.PI/2, Math.min(Math.PI/2, angleFromEyes)),
      weight: 0.5 // Very low weight - backup only
    });
  }
  
  // Combine signals with weighted average
  if (rotationSignals.length === 0) {
    return { angle: 0, confidence: 0 };
  }
  
  let totalWeight = 0;
  let weightedSum = 0;
  for (const signal of rotationSignals) {
    weightedSum += signal.angle * signal.weight;
    totalWeight += signal.weight;
  }
  
  const finalAngle = weightedSum / totalWeight;
  const confidence = Math.min(1, totalWeight / 4); // Need ~4 weight to be fully confident
  
  return { angle: finalAngle, confidence };
}

/**
 * Estimate body rotation angle using z-coordinates from MediaPipe
 * 
 * MediaPipe provides z-coordinates relative to hip midpoint depth.
 * When facing the camera, both shoulders have similar z-values.
 * When rotated, one shoulder is closer (lower z) and one is farther (higher z).
 * 
 * @returns Rotation angle in radians. 0 = facing camera, positive = turned right, negative = turned left
 */
function estimateRotationFromZ(landmarks: NormalizedLandmark[]): { angle: number; confidence: number } {
  const leftShoulder = landmarks[LANDMARKS.LEFT_SHOULDER];
  const rightShoulder = landmarks[LANDMARKS.RIGHT_SHOULDER];
  
  const leftVis = leftShoulder.visibility ?? 0;
  const rightVis = rightShoulder.visibility ?? 0;
  
  // Need at least one shoulder with decent visibility
  if (leftVis < 0.3 && rightVis < 0.3) {
    return { angle: 0, confidence: 0 };
  }
  
  // Z-coordinate difference between shoulders
  // Positive z = further from camera, negative z = closer
  const zDiff = (rightShoulder.z ?? 0) - (leftShoulder.z ?? 0);
  
  // Shoulder width in x (used to normalize the z difference)
  const shoulderWidthX = Math.abs(leftShoulder.x - rightShoulder.x);
  
  // Estimate actual shoulder width (when facing camera, width is maximal)
  // Typical shoulder width is ~0.25 in normalized coords when facing camera
  const estimatedFullWidth = 0.25;
  
  // Calculate rotation angle using the relationship:
  // apparent_width = actual_width * cos(angle)
  // z_diff = actual_width * sin(angle)
  // Therefore: tan(angle) = z_diff / apparent_width
  
  let rotationAngle: number;
  let confidence: number;
  
  if (shoulderWidthX > 0.05) {
    // Use both x-width and z-difference for robust estimation
    // The z-difference normalized by estimated full width gives sin(angle)
    const sinAngle = zDiff / estimatedFullWidth;
    const clampedSin = Math.max(-1, Math.min(1, sinAngle));
    rotationAngle = Math.asin(clampedSin);
    
    // Cross-validate with x-width: cos(angle) ≈ shoulderWidthX / estimatedFullWidth
    const cosFromWidth = shoulderWidthX / estimatedFullWidth;
    const angleFromWidth = Math.acos(Math.min(1, cosFromWidth));
    
    // Average the two estimates, weighted by reliability
    const zWeight = Math.min(leftVis, rightVis); // z is reliable when both visible
    const xWeight = 0.5; // x-width is always somewhat reliable
    
    const totalWeight = zWeight + xWeight;
    const signedAngleFromWidth = zDiff >= 0 ? angleFromWidth : -angleFromWidth;
    rotationAngle = (rotationAngle * zWeight + signedAngleFromWidth * xWeight) / totalWeight;
    
    confidence = Math.min(1, (leftVis + rightVis) / 1.5);
  } else {
    // Very narrow shoulder width - definitely side view
    // Use visibility to determine which side
    rotationAngle = leftVis > rightVis ? -Math.PI / 2 : Math.PI / 2;
    confidence = Math.abs(leftVis - rightVis) > 0.3 ? 0.8 : 0.5;
  }
  
  return { angle: rotationAngle, confidence };
}

/**
 * Get detailed viewing angle information including continuous rotation
 * 
 * Uses multiple signals for robust detection:
 * 1. Face-based rotation (most reliable when face is visible)
 * 2. Shoulder z-coordinates (good for body rotation)
 * 3. Visibility-based fallback (legacy method)
 */
export function detectViewingAngleDetailed(landmarks: NormalizedLandmark[]): ViewingAngleInfo {
  const defaultResult: ViewingAngleInfo = {
    category: "unknown",
    rotationAngle: 0,
    rotationDegrees: 0,
    confidence: 0,
    isIntermediate: false,
  };
  
  if (!landmarks || landmarks.length < 25) return defaultResult;
  
  // Get rotation estimates from both face and shoulders
  const faceEstimate = estimateRotationFromFace(landmarks);
  const shoulderEstimate = estimateRotationFromZ(landmarks);
  
  // Combine estimates with weighted average based on confidence
  // Face-based detection is generally more reliable for side views
  let finalAngle: number;
  let finalConfidence: number;
  
  if (faceEstimate.confidence > 0.3 && shoulderEstimate.confidence > 0.3) {
    // Both available - weight by confidence, but favor face for large rotations
    const faceWeight = faceEstimate.confidence * 1.5; // Boost face weight
    const shoulderWeight = shoulderEstimate.confidence;
    const totalWeight = faceWeight + shoulderWeight;
    
    finalAngle = (faceEstimate.angle * faceWeight + shoulderEstimate.angle * shoulderWeight) / totalWeight;
    finalConfidence = Math.min(1, (faceEstimate.confidence + shoulderEstimate.confidence) / 1.5);
  } else if (faceEstimate.confidence > 0.3) {
    // Only face available
    finalAngle = faceEstimate.angle;
    finalConfidence = faceEstimate.confidence;
  } else if (shoulderEstimate.confidence > 0.3) {
    // Only shoulder available
    finalAngle = shoulderEstimate.angle;
    finalConfidence = shoulderEstimate.confidence;
  } else {
    // Neither reliable - fall back to visibility-based detection
    const legacyAngle = detectViewingAngle(landmarks);
    return {
      category: legacyAngle,
      rotationAngle: legacyAngle === "front" ? 0 : 
                     legacyAngle === "left-side" ? -Math.PI / 2 : 
                     legacyAngle === "right-side" ? Math.PI / 2 : 0,
      rotationDegrees: legacyAngle === "front" ? 0 :
                       legacyAngle === "left-side" ? -90 :
                       legacyAngle === "right-side" ? 90 : 0,
      confidence: 0.3,
      isIntermediate: false,
    };
  }
  
  const rotationDegrees = (finalAngle * 180) / Math.PI;
  const absRotation = Math.abs(rotationDegrees);
  
  // Categorize based on rotation angle
  let category: ViewingAngle;
  let isIntermediate = false;
  
  if (absRotation < 25) {
    category = "front";
  } else if (absRotation > 60) {
    category = finalAngle > 0 ? "right-side" : "left-side";
  } else {
    // Intermediate angle (25°-60°)
    isIntermediate = true;
    // Lean towards the closer category for the label
    if (absRotation < 42) {
      category = "front";
    } else {
      category = finalAngle > 0 ? "right-side" : "left-side";
    }
  }
  
  return {
    category,
    rotationAngle: finalAngle,
    rotationDegrees,
    confidence: finalConfidence,
    isIntermediate,
  };
}

/**
 * Detect the viewing angle based on landmark visibility patterns
 * 
 * - Front view: Both shoulders clearly visible, both ears roughly equal visibility
 * - Left side: User's right side facing camera (right shoulder, right ear more visible)
 * - Right side: User's left side facing camera (left shoulder, left ear more visible)
 */
export function detectViewingAngle(landmarks: NormalizedLandmark[]): ViewingAngle {
  if (!landmarks || landmarks.length < 25) return "unknown";

  const leftShoulder = landmarks[LANDMARKS.LEFT_SHOULDER];
  const rightShoulder = landmarks[LANDMARKS.RIGHT_SHOULDER];
  const leftEar = landmarks[LANDMARKS.LEFT_EAR];
  const rightEar = landmarks[LANDMARKS.RIGHT_EAR];

  const leftShoulderVis = leftShoulder.visibility ?? 0;
  const rightShoulderVis = rightShoulder.visibility ?? 0;
  const leftEarVis = leftEar.visibility ?? 0;
  const rightEarVis = rightEar.visibility ?? 0;

  // Calculate shoulder width (in front view this is substantial)
  const shoulderWidth = Math.abs(leftShoulder.x - rightShoulder.x);

  // Front view: Both shoulders visible with good visibility, and substantial width
  const bothShouldersVisible = leftShoulderVis > 0.5 && rightShoulderVis > 0.5;
  const shoulderVisibilityRatio = Math.min(leftShoulderVis, rightShoulderVis) / 
                                   Math.max(leftShoulderVis, rightShoulderVis, 0.01);
  
  if (bothShouldersVisible && shoulderVisibilityRatio > 0.6 && shoulderWidth > 0.15) {
    return "front";
  }

  // Side view detection: One shoulder much more visible than the other
  const shoulderVisDiff = Math.abs(leftShoulderVis - rightShoulderVis);
  const earVisDiff = Math.abs(leftEarVis - rightEarVis);

  // Side view: significant visibility difference and narrow shoulder width
  if (shoulderVisDiff > 0.25 || (shoulderWidth < 0.12 && (leftShoulderVis > 0.3 || rightShoulderVis > 0.3))) {
    // Left side view: User's left side is facing camera (their left shoulder/ear more visible)
    if (leftShoulderVis > rightShoulderVis && leftEarVis > rightEarVis) {
      return "left-side";
    }
    // Right side view: User's right side is facing camera (their right shoulder/ear more visible)
    if (rightShoulderVis > leftShoulderVis && rightEarVis > leftEarVis) {
      return "right-side";
    }
    // Partial side view - use shoulder visibility as tiebreaker
    if (leftShoulderVis > rightShoulderVis + 0.2) {
      return "left-side";
    }
    if (rightShoulderVis > leftShoulderVis + 0.2) {
      return "right-side";
    }
  }

  // If we have at least one shoulder visible but can't determine angle
  if (leftShoulderVis > 0.3 || rightShoulderVis > 0.3) {
    // Default to front if we can't determine - let analysis handle it
    return "front";
  }

  return "unknown";
}

/**
 * Capture side-view posture measurements from landmarks
 */
export function captureSidePostureMeasurement(
  landmarks: NormalizedLandmark[],
  side: "left-side" | "right-side"
): SidePostureMeasurement | null {
  if (!landmarks || landmarks.length < 25) return null;

  // Use the visible side's landmarks
  const earIdx = side === "left-side" ? LANDMARKS.LEFT_EAR : LANDMARKS.RIGHT_EAR;
  const shoulderIdx = side === "left-side" ? LANDMARKS.LEFT_SHOULDER : LANDMARKS.RIGHT_SHOULDER;
  const hipIdx = side === "left-side" ? LANDMARKS.LEFT_HIP : LANDMARKS.RIGHT_HIP;

  const ear = landmarks[earIdx];
  const shoulder = landmarks[shoulderIdx];
  const hip = landmarks[hipIdx];

  // Check visibility
  if (!isVisible(shoulder, 0.3)) return null;

  // Forward head offset: how far forward is the ear from the shoulder
  // In good posture, ear should be roughly above shoulder (offset near 0)
  // Positive = head forward, Negative = head back
  const forwardHeadOffset = ear.x - shoulder.x;

  // Torso length for normalization
  const torsoLength = isVisible(hip, 0.3) 
    ? Math.abs(hip.y - shoulder.y)
    : 0.3; // Default if hip not visible

  // Spine angle (deviation from vertical)
  let spineAngle = 0;
  if (isVisible(hip, 0.3)) {
    const dx = hip.x - shoulder.x;
    const dy = hip.y - shoulder.y;
    spineAngle = Math.atan2(dx, dy); // Angle from vertical
  }

  return {
    forwardHeadOffset: forwardHeadOffset / torsoLength, // Normalize by torso
    torsoLength,
    spineAngle,
    timestamp: Date.now(),
  };
}

/**
 * Analyze posture from side view
 * Primary focus: Forward head posture (tech neck)
 */
function analyzePostureSide(
  landmarks: NormalizedLandmark[],
  side: "left-side" | "right-side",
  calibration?: PostureCalibration | null
): PostureAnalysisResult {
  const defaultResult: PostureAnalysisResult = {
    score: 50,
    metrics: {
      headHeightScore: 50,
      shoulderWidthScore: 50,
      shoulderLevelScore: 50,
      headTiltScore: 50,
      spineAlignmentScore: 50,
    },
    message: "Position yourself in side view",
    angle: side,
    categoryInfo: classifyPosture(50),
    rawPercent: 50,
    details: {
      headHeight: 0,
      headHeightPercent: 50,
      shoulderWidthPercent: 50,
      shoulderTilt: 0,
      headTilt: 0,
      spineDeviation: 0,
      forwardHeadOffset: 0,
    },
    issues: [],
  };

  if (!landmarks || landmarks.length < 25) return defaultResult;

  // Get visible side landmarks
  const earIdx = side === "left-side" ? LANDMARKS.LEFT_EAR : LANDMARKS.RIGHT_EAR;
  const shoulderIdx = side === "left-side" ? LANDMARKS.LEFT_SHOULDER : LANDMARKS.RIGHT_SHOULDER;
  const hipIdx = side === "left-side" ? LANDMARKS.LEFT_HIP : LANDMARKS.RIGHT_HIP;

  const ear = landmarks[earIdx];
  const shoulder = landmarks[shoulderIdx];
  const hip = landmarks[hipIdx];
  const nose = landmarks[LANDMARKS.NOSE];

  if (!isVisible(shoulder, 0.3)) {
    return { ...defaultResult, message: "Turn to show your side profile" };
  }

  const issues: string[] = [];

  // Calculate torso length for normalization
  const torsoLength = isVisible(hip, 0.3) 
    ? Math.abs(hip.y - shoulder.y)
    : 0.3;

  // ============================================
  // METRIC 1: FORWARD HEAD POSTURE (Primary - 50% weight)
  // ============================================
  // In side view, ear should be above shoulder
  // Camera sees user's side, so x-position indicates forward/back
  const rawForwardOffset = ear.x - shoulder.x;
  const normalizedForwardOffset = rawForwardOffset / torsoLength;

  let forwardHeadScore: number;
  
  if (calibration?.side) {
    // Use calibration: map between bad (forward) and good (aligned)
    const goodOffset = calibration.side.good.forwardHeadOffset;
    const badOffset = calibration.side.bad.forwardHeadOffset;
    forwardHeadScore = mapToPercent(normalizedForwardOffset, badOffset, goodOffset);
  } else {
    // Default thresholds (without calibration)
    // Good: offset < 0.05 (ear nearly above shoulder)
    // Bad: offset > 0.25 (significant forward head)
    if (Math.abs(normalizedForwardOffset) < 0.05) {
      forwardHeadScore = 100;
    } else if (Math.abs(normalizedForwardOffset) < 0.15) {
      forwardHeadScore = 70 - (Math.abs(normalizedForwardOffset) - 0.05) * 300;
    } else {
      forwardHeadScore = Math.max(0, 40 - (Math.abs(normalizedForwardOffset) - 0.15) * 200);
    }
  }

  forwardHeadScore = Math.round(Math.max(0, Math.min(100, forwardHeadScore)));

  if (forwardHeadScore < 50) {
    issues.push("Head forward - pull chin back");
  } else if (forwardHeadScore < 70) {
    issues.push("Slight forward head posture");
  }

  // ============================================
  // METRIC 2: SPINE ALIGNMENT (30% weight)
  // ============================================
  let spineScore = 100;
  let spineDeviation = 0;

  if (isVisible(hip, 0.3)) {
    const dx = hip.x - shoulder.x;
    const dy = hip.y - shoulder.y;
    spineDeviation = Math.abs(Math.atan2(dx, dy));

    // Good: nearly vertical (< 0.1 rad ≈ 6°)
    // Bad: significant lean (> 0.3 rad ≈ 17°)
    if (spineDeviation < 0.1) {
      spineScore = 100;
    } else if (spineDeviation < 0.2) {
      spineScore = 70 + (0.2 - spineDeviation) * 300;
    } else {
      spineScore = Math.max(0, 70 - (spineDeviation - 0.2) * 350);
    }

    if (spineScore < 60) {
      issues.push("Spine not vertical - sit upright");
    }
  }

  spineScore = Math.round(Math.max(0, Math.min(100, spineScore)));

  // ============================================
  // METRIC 3: SHOULDER-EAR VERTICAL (20% weight)
  // ============================================
  // Check if ear is above shoulder vertically
  const earShoulderVertical = shoulder.y - ear.y; // Should be positive (ear above)
  const normalizedVertical = earShoulderVertical / torsoLength;

  let verticalScore: number;
  if (normalizedVertical > 0.2) {
    verticalScore = 100;
  } else if (normalizedVertical > 0.1) {
    verticalScore = 60 + (normalizedVertical - 0.1) * 400;
  } else {
    verticalScore = Math.max(0, 60 - (0.1 - normalizedVertical) * 400);
  }

  verticalScore = Math.round(Math.max(0, Math.min(100, verticalScore)));

  if (verticalScore < 50) {
    issues.push("Head dropping - lift up");
  }

  // ============================================
  // COMBINED SCORE (Side view weighted)
  // ============================================
  const weightedScore = 
    forwardHeadScore * 0.50 +     // Primary: forward head
    spineScore * 0.30 +           // Secondary: spine alignment
    verticalScore * 0.20;         // Tertiary: vertical position

  const finalScore = Math.round(Math.max(0, Math.min(100, weightedScore)));
  // For side view, use the weighted score as raw percent (already represents position in range)
  const rawPercent = weightedScore;

  return {
    score: finalScore,
    metrics: {
      headHeightScore: verticalScore,
      shoulderWidthScore: 50, // Not applicable in side view
      shoulderLevelScore: 50, // Not applicable in side view
      headTiltScore: forwardHeadScore, // Repurpose for forward head
      spineAlignmentScore: spineScore,
    },
    message: getPostureMessage(finalScore, issues),
    angle: side,
    categoryInfo: classifyPosture(finalScore),
    rawPercent,
    details: {
      headHeight: normalizedVertical,
      headHeightPercent: verticalScore,
      shoulderWidthPercent: 50,
      shoulderTilt: 0,
      headTilt: 0,
      spineDeviation,
      forwardHeadOffset: normalizedForwardOffset,
    },
    issues,
  };
}

/**
 * Analyze posture at an intermediate angle (between front and side)
 * Interpolates between front and side analysis based on rotation angle
 * 
 * @param landmarks - MediaPipe pose landmarks
 * @param angleInfo - Detailed viewing angle information
 * @param calibration - Optional calibration data
 */
function analyzePostureIntermediate(
  landmarks: NormalizedLandmark[],
  angleInfo: ViewingAngleInfo,
  calibration?: PostureCalibration | null
): PostureAnalysisResult {
  const absRotation = Math.abs(angleInfo.rotationDegrees);
  
  // Calculate interpolation weight: 0 = full front, 1 = full side
  // Map 20°-70° to 0-1 range
  const sideWeight = Math.max(0, Math.min(1, (absRotation - 20) / 50));
  const frontWeight = 1 - sideWeight;
  
  // Get front analysis (always available)
  const frontResult = analyzePostureFrontOnly(landmarks, calibration);
  
  // Determine which side to analyze
  const side = angleInfo.rotationAngle > 0 ? "right-side" : "left-side";
  const sideResult = analyzePostureSide(landmarks, side, calibration);
  
  // Interpolate scores
  const interpolatedScore = Math.round(
    frontResult.score * frontWeight + sideResult.score * sideWeight
  );
  
  // Interpolate individual metrics
  const interpolatedMetrics: PostureMetrics = {
    headHeightScore: Math.round(
      frontResult.metrics.headHeightScore * frontWeight + 
      sideResult.metrics.headHeightScore * sideWeight
    ),
    shoulderWidthScore: Math.round(
      frontResult.metrics.shoulderWidthScore * frontWeight + 
      sideResult.metrics.shoulderWidthScore * sideWeight
    ),
    shoulderLevelScore: Math.round(
      frontResult.metrics.shoulderLevelScore * frontWeight + 
      sideResult.metrics.shoulderLevelScore * sideWeight
    ),
    headTiltScore: Math.round(
      frontResult.metrics.headTiltScore * frontWeight + 
      sideResult.metrics.headTiltScore * sideWeight
    ),
    spineAlignmentScore: Math.round(
      frontResult.metrics.spineAlignmentScore * frontWeight + 
      sideResult.metrics.spineAlignmentScore * sideWeight
    ),
  };
  
  // Combine issues from both analyses, prioritizing by weight
  const allIssues: string[] = [];
  if (frontWeight >= 0.5) {
    allIssues.push(...frontResult.issues);
    // Add side issues if they're severe
    sideResult.issues.forEach(issue => {
      if (!allIssues.includes(issue) && sideResult.score < 50) {
        allIssues.push(issue);
      }
    });
  } else {
    allIssues.push(...sideResult.issues);
    frontResult.issues.forEach(issue => {
      if (!allIssues.includes(issue) && frontResult.score < 50) {
        allIssues.push(issue);
      }
    });
  }
  
  // Interpolate details
  const interpolatedDetails = {
    headHeight: frontResult.details.headHeight * frontWeight + 
                sideResult.details.headHeight * sideWeight,
    headHeightPercent: frontResult.details.headHeightPercent * frontWeight + 
                       sideResult.details.headHeightPercent * sideWeight,
    shoulderWidthPercent: frontResult.details.shoulderWidthPercent * frontWeight + 
                          sideResult.details.shoulderWidthPercent * sideWeight,
    shoulderTilt: frontResult.details.shoulderTilt * frontWeight + 
                  sideResult.details.shoulderTilt * sideWeight,
    headTilt: frontResult.details.headTilt * frontWeight + 
              sideResult.details.headTilt * sideWeight,
    spineDeviation: frontResult.details.spineDeviation * frontWeight + 
                    sideResult.details.spineDeviation * sideWeight,
    forwardHeadOffset: sideResult.details.forwardHeadOffset, // From side analysis
  };
  
  // Interpolate raw percent for category classification
  const interpolatedRawPercent = 
    frontResult.rawPercent * frontWeight + sideResult.rawPercent * sideWeight;
  
  return {
    score: interpolatedScore,
    metrics: interpolatedMetrics,
    message: getPostureMessage(interpolatedScore, allIssues),
    angle: angleInfo.category,
    categoryInfo: classifyPosture(interpolatedScore),
    rawPercent: interpolatedRawPercent,
    details: interpolatedDetails,
    issues: allIssues.slice(0, 2), // Limit to top 2 issues
  };
}

/**
 * Front-only analysis (extracted for use in interpolation)
 * This is the original front view analysis logic
 */
function analyzePostureFrontOnly(
  landmarks: NormalizedLandmark[],
  calibration?: PostureCalibration | null
): PostureAnalysisResult {
  const defaultResult: PostureAnalysisResult = {
    score: 50,
    metrics: {
      headHeightScore: 50,
      shoulderWidthScore: 50,
      shoulderLevelScore: 50,
      headTiltScore: 50,
      spineAlignmentScore: 50,
    },
    message: "Position yourself in view",
    angle: "front",
    categoryInfo: classifyPosture(50),
    rawPercent: 50,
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

  if (!landmarks || landmarks.length < 25) return defaultResult;

  const nose = landmarks[LANDMARKS.NOSE];
  const leftEye = landmarks[LANDMARKS.LEFT_EYE];
  const rightEye = landmarks[LANDMARKS.RIGHT_EYE];
  const leftEar = landmarks[LANDMARKS.LEFT_EAR];
  const rightEar = landmarks[LANDMARKS.RIGHT_EAR];
  const leftShoulder = landmarks[LANDMARKS.LEFT_SHOULDER];
  const rightShoulder = landmarks[LANDMARKS.RIGHT_SHOULDER];
  const leftHip = landmarks[LANDMARKS.LEFT_HIP];
  const rightHip = landmarks[LANDMARKS.RIGHT_HIP];

  // Check visibility for front view
  if (!isVisible(nose) || !isVisible(leftShoulder, 0.3) || !isVisible(rightShoulder, 0.3)) {
    return defaultResult;
  }

  const issues: string[] = [];

  // Calculate current measurements
  const shoulderMidX = (leftShoulder.x + rightShoulder.x) / 2;
  const shoulderMidY = (leftShoulder.y + rightShoulder.y) / 2;
  const shoulderWidth = Math.abs(leftShoulder.x - rightShoulder.x);
  const currentHeadHeight = shoulderMidY - nose.y;

  // Normalize measurements by shoulder width for scale independence
  const normalizedHeadHeight = currentHeadHeight / Math.max(0.01, shoulderWidth);

  // Get front calibration (support both new and legacy formats)
  const frontCalibration = calibration?.front || 
    (calibration?.good && calibration?.bad ? { good: calibration.good, bad: calibration.bad } : null);

  // ============================================
  // METRIC 1: HEAD HEIGHT (Primary - 45% weight)
  // ============================================
  let headHeightScore: number;
  let headHeightPercent: number;
  let headHeightRawPercent: number; // Unclamped for category classification

  if (frontCalibration) {
    const goodNormalized = frontCalibration.good.headHeight / Math.max(0.01, frontCalibration.good.shoulderWidth);
    const badNormalized = frontCalibration.bad.headHeight / Math.max(0.01, frontCalibration.bad.shoulderWidth);
    headHeightRawPercent = mapToPercentRaw(normalizedHeadHeight, badNormalized, goodNormalized);
    headHeightPercent = Math.max(0, Math.min(100, headHeightRawPercent));
    headHeightScore = Math.round(headHeightPercent);
  } else {
    const expectedGood = 0.45;
    const expectedBad = 0.15;
    headHeightRawPercent = mapToPercentRaw(normalizedHeadHeight, expectedBad, expectedGood);
    headHeightPercent = Math.max(0, Math.min(100, headHeightRawPercent));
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

  if (frontCalibration) {
    shoulderWidthPercent = mapToPercent(
      shoulderWidth,
      frontCalibration.bad.shoulderWidth,
      frontCalibration.good.shoulderWidth
    );
    shoulderWidthScore = Math.round(shoulderWidthPercent);

    if (shoulderWidthScore < 50) {
      issues.push("Shoulders rolling forward");
    }
  } else {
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
  const weights = {
    headHeight: 0.45,
    shoulderWidth: 0.20,
    shoulderLevel: 0.15,
    headTilt: 0.10,
    spineAlignment: 0.10,
  };

  const weightedScore =
    headHeightScore * weights.headHeight +
    shoulderWidthScore * weights.shoulderWidth +
    shoulderLevelScore * weights.shoulderLevel +
    headTiltScore * weights.headTilt +
    spineAlignmentScore * weights.spineAlignment;

  const finalScore = Math.round(Math.max(0, Math.min(100, weightedScore)));
  
  // Use headHeightRawPercent for category since it's the primary calibrated metric
  const rawPercent = headHeightRawPercent;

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
    angle: "front" as ViewingAngle,
    categoryInfo: classifyPosture(finalScore),
    rawPercent,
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
 * Map a value to a raw percentage between bad (0%) and good (100%)
 * Returns unclamped value (can be <0 or >100)
 */
function mapToPercentRaw(current: number, bad: number, good: number): number {
  const range = good - bad;
  if (Math.abs(range) < 0.001) return 50; // No meaningful range
  
  return ((current - bad) / range) * 100;
}

/**
 * Map a value to a percentage between bad (0%) and good (100%)
 * Returns clamped value (0-100)
 */
function mapToPercent(current: number, bad: number, good: number): number {
  const raw = mapToPercentRaw(current, bad, good);
  return Math.max(0, Math.min(100, raw));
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
    angle: "unknown",
    categoryInfo: classifyPosture(0),
    rawPercent: 0,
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

  // Detect viewing angle with rotation estimation (uses z-coordinates)
  const angleInfo = detectViewingAngleDetailed(landmarks);

  // Route based on detected angle
  if (angleInfo.isIntermediate) {
    // Intermediate angle (20°-70°): Use interpolated analysis
    return analyzePostureIntermediate(landmarks, angleInfo, calibration);
  }
  
  if (angleInfo.category === "left-side" || angleInfo.category === "right-side") {
    // Pure side view (>70°): Use side analysis
    return analyzePostureSide(landmarks, angleInfo.category, calibration);
  }

  // Front view analysis (<20° rotation) - use extracted function
  return analyzePostureFrontOnly(landmarks, calibration);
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
