# PostureCoach

A real-time AI posture monitoring app that uses your webcam and Google MediaPipe to analyze your sitting posture and send smart reminders when you start to slouch.

## What It Does

PostureCoach runs in the browser and continuously tracks your posture using pose detection — no backend processing, no data leaving your device. It scores your posture on a 0–100 scale, shows you a live breakdown of what's off (head tilt, shoulder alignment, spine angle), and nudges you when you've been slouching for too long.

**Core features:**

- **Real-time posture scoring** — 30fps pose detection with exponential moving average smoothing for a stable, jitter-free score
- **Multi-view analysis** — detects whether you're facing forward or turned to the side, then applies the appropriate analysis model; intermediate angles (20°–70° rotation) are interpolated
- **Calibration** — capture your personal "good" and "bad" posture baselines so scoring is relative to your body, not a generic average
- **Smart notifications** — configurable reminders via audio beep, voice announcement, browser notification, device vibration, or a visual overlay; includes cooldown, snooze, and threshold controls
- **Privacy mode** — renders a body silhouette instead of the live camera feed
- **License gating** — subscription paywall via Lemon Squeezy, with a 24-hour client-side validation cache

---

## Tech Stack

### Frontend
| Technology | Role |
|---|---|
| **Next.js 14** (App Router) | Framework — SSR-disabled dynamic imports for camera/ML components |
| **React 18** + TypeScript 5 | UI with strict typing throughout |
| **Tailwind CSS 3** | Styling — responsive portrait/landscape layouts, safe-area insets for mobile |

### AI / Computer Vision
| Technology | Role |
|---|---|
| **Google MediaPipe Tasks Vision 0.10** | Pose detection — 33-landmark model running via WASM with GPU delegate + CPU fallback |
| **WebRTC `getUserMedia`** | Camera access |
| **HTML Canvas API** | Real-time skeleton / silhouette rendering at 30fps |

### Browser APIs
| API | Use |
|---|---|
| **Web Audio API** | Programmatic beep tones with frequency modulation for countdowns |
| **Web Speech API** | Voice announcements ("Sit up straight") |
| **Notifications API** | OS-level push notifications |
| **Vibration API** | Haptic nudges on mobile |
| **localStorage** | Persisted calibration data and notification preferences |

### Backend / Services
| Technology | Role |
|---|---|
| **Next.js API Routes** | Thin proxy for license validation and customer portal redirect |
| **Lemon Squeezy** | Subscription management and license key validation |
| **Vercel Analytics** | Usage tracking |

---

## Architecture Highlights

**Pose analysis pipeline** — The core logic in `lib/postureAnalysis.ts` (~1,300 lines) runs three separate analysis models depending on detected view angle. Rotation is estimated from facial landmark geometry (ear/nose/eye ratios) combined with shoulder z-coordinate spread, with a weighted confidence score to decide which signal to trust. Good and bad calibration snapshots are stored as landmark vectors; live scores are computed as a weighted distance from the good baseline, normalized against the good-to-bad range.

**Client-side ML** — MediaPipe runs entirely in the browser via WASM. On mobile, every second frame is skipped to keep the UI thread responsive. The model is loaded once on mount via a CDN-hosted `.task` file.

**Notification engine** — A React context (`NotificationSettings`) holds user preferences from localStorage and exposes them app-wide. The detection loop checks elapsed time since the last bad-posture reading and fires whichever notification channels are enabled, respecting the configured cooldown window.

**License gate** — A `LicenseGate` wrapper component validates the stored license key against the Lemon Squeezy API on load (with a 24-hour local cache). If invalid or absent, it renders the paywall instead of the app.

**No hydration issues** — Camera and ML components are imported with `next/dynamic` and `ssr: false`, preventing server/client mismatch for browser-only APIs.

---

## Project Structure

```
app/
  page.tsx                  # Entry point — wraps app in LicenseGate
  layout.tsx                # Root layout, fonts, Vercel Analytics
  api/license/              # API routes: validate key, get portal URL
components/
  PostureMonitor.tsx         # Main component — detection loop, UI, state
  LicenseGate.tsx            # License context provider + paywall logic
  PostureGauge.tsx           # Circular score display
  SettingsPanel.tsx          # Notification settings modal
  VisualNudge.tsx            # On-screen posture reminder overlay
lib/
  postureAnalysis.ts         # All pose math — scoring, rotation, calibration
  audioFeedback.ts           # Web Audio / Speech API wrappers
  notificationSettings.ts    # Settings schema and localStorage interface
  lemonsqueezy.ts            # License validation helpers
```

---

## Running Locally

```bash
npm install
```

Create `.env.local`:
```
LEMON_SQUEEZY_API_KEY=your_key
NEXT_PUBLIC_LEMON_SQUEEZY_STORE_ID=your_store_id
NEXT_PUBLIC_LEMON_SQUEEZY_PRODUCT_ID=your_product_id
```

```bash
npm run dev
```

Requires a browser with WebRTC and WASM support (Chrome or Firefox recommended). Camera permission required.
