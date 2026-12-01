"""
MediaPipe Pose Estimation Wrapper.
Supports both modern MediaPipe Tasks API (PoseLandmarker with Lite model)
and legacy MediaPipe solutions.pose.
Converts landmarks into lightweight JSON serializable dictionaries.
"""
import os
import logging
from typing import Optional, List, Dict, Any
import config

logger = logging.getLogger(__name__)

# Ensure matplotlib and cache directories don't complain on read-only environments
os.environ.setdefault('MPLCONFIGDIR', '/tmp')

try:
    import cv2
    import mediapipe as mp
    MEDIAPIPE_AVAILABLE = True
except ImportError:
    cv2 = None
    mp = None
    MEDIAPIPE_AVAILABLE = False
    logger.warning("MediaPipe or OpenCV not installed in current Python environment.")


# Standard MediaPipe skeleton connections for the body
POSE_CONNECTIONS = [
    # Torso
    (11, 12), (11, 23), (12, 24), (23, 24),
    # Left Arm
    (11, 13), (13, 15),
    # Right Arm
    (12, 14), (14, 16),
    # Left Leg
    (23, 25), (25, 27),
    # Right Leg
    (24, 26), (26, 28)
]


class PoseDetector:
    def __init__(self):
        self.mode = None
        self.detector = None
        self.prev_landmarks = None  # Cache for adaptive moving average filter

        if not MEDIAPIPE_AVAILABLE:
            logger.warning("Running without MediaPipe. Live skeleton tracking disabled.")
            return

        # Check for modern MediaPipe Tasks API
        model_filename = "pose_landmarker_lite.task"
        current_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        model_path = os.path.join(current_dir, model_filename)

        if hasattr(mp, 'tasks') and os.path.exists(model_path):
            try:
                from mediapipe.tasks import python
                from mediapipe.tasks.python import vision
                base_options = python.BaseOptions(model_asset_path=model_path)
                options = vision.PoseLandmarkerOptions(
                    base_options=base_options,
                    output_segmentation_masks=False,
                    min_pose_detection_confidence=config.MIN_DETECTION_CONFIDENCE,
                    min_tracking_confidence=config.MIN_TRACKING_CONFIDENCE
                )
                self.detector = vision.PoseLandmarker.create_from_options(options)
                self.mode = "tasks"
                logger.info("MediaPipe PoseLandmarker (Lite Tasks API) initialized successfully.")
                return
            except Exception as e:
                logger.warning(f"Failed to initialize MediaPipe Tasks API: {e}")

        # Fallback to legacy MediaPipe Solutions API if available
        if hasattr(mp, 'solutions') and hasattr(mp.solutions, 'pose'):
            try:
                mp_pose = mp.solutions.pose
                self.detector = mp_pose.Pose(
                    static_image_mode=False,
                    model_complexity=config.MODEL_COMPLEXITY,
                    smooth_landmarks=True,
                    min_detection_confidence=config.MIN_DETECTION_CONFIDENCE,
                    min_tracking_confidence=config.MIN_TRACKING_CONFIDENCE
                )
                self.mode = "solutions"
                logger.info("MediaPipe Solutions Pose (Legacy API) initialized successfully.")
                return
            except Exception as e:
                logger.warning(f"Failed to initialize MediaPipe Solutions API: {e}")

        logger.warning("No viable MediaPipe Pose detector could be initialized.")

    def detect(self, frame_bgr) -> Optional[List[Dict[str, float]]]:
        """
        Process a BGR frame and extract 33 pose landmarks.
        Returns:
            List of 33 dicts with {'x', 'y', 'z', 'v'} or None if no person detected.
        """
        if self.detector is None or frame_bgr is None:
            return None

        # 1. Processing with Modern Tasks API
        if self.mode == "tasks":
            try:
                frame_rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
                mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=frame_rgb)
                results = self.detector.detect(mp_image)

                if not results.pose_landmarks or len(results.pose_landmarks) == 0:
                    return None

                # First detected person
                person_landmarks = results.pose_landmarks[0]
                landmarks = []
                for lm in person_landmarks:
                    visibility = getattr(lm, 'visibility', 1.0)
                    landmarks.append({
                        "x": round(float(lm.x), 4),
                        "y": round(float(lm.y), 4),
                        "z": round(float(lm.z), 4),
                        "v": round(float(visibility) if visibility is not None else 1.0, 3)
                    })
                return self._smooth_landmarks(landmarks)
            except Exception as e:
                logger.debug(f"Tasks detection error: {e}")
                return None

        # 2. Processing with Legacy Solutions API
        elif self.mode == "solutions":
            try:
                frame_rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
                frame_rgb.flags.writeable = False
                results = self.detector.process(frame_rgb)

                if not results.pose_landmarks:
                    return None

                landmarks = []
                for lm in results.pose_landmarks.landmark:
                    landmarks.append({
                        "x": round(float(lm.x), 4),
                        "y": round(float(lm.y), 4),
                        "z": round(float(lm.z), 4),
                        "v": round(float(lm.visibility), 3)
                    })
                return self._smooth_landmarks(landmarks)
            except Exception as e:
                logger.debug(f"Solutions detection error: {e}")
                return None

        return None

    def _smooth_landmarks(self, raw_landmarks: List[Dict[str, float]]) -> List[Dict[str, float]]:
        """
        Adaptive Exponential Moving Average (EMA) filter with biomechanical validation.
        Rejects CNN hallucinations (e.g. lost hands jumping to screen top) and eliminates
        unstable wrist waving while maintaining zero lag during fast lifts.
        """
        if not self.prev_landmarks or len(self.prev_landmarks) != len(raw_landmarks):
            self.prev_landmarks = raw_landmarks
            return raw_landmarks

        # Biomechanical Arm Sanity Check:
        # Detect and reject MediaPipe prior hallucinations where lost wrists jump to y ~ 0.0 - 0.15
        arm_triplets = [(11, 13, 15), (12, 14, 16)]
        for sh_idx, el_idx, wr_idx in arm_triplets:
            if wr_idx < len(raw_landmarks) and el_idx < len(raw_landmarks) and sh_idx < len(raw_landmarks):
                sh = raw_landmarks[sh_idx]
                el = raw_landmarks[el_idx]
                wr = raw_landmarks[wr_idx]

                upper_dx = el['x'] - sh['x']
                upper_dy = el['y'] - sh['y']
                upper_len = (upper_dx**2 + upper_dy**2) ** 0.5
                upper_len = max(upper_len, 0.08)

                fore_dx = wr['x'] - el['x']
                fore_dy = wr['y'] - el['y']
                fore_len = (fore_dx**2 + fore_dy**2) ** 0.5

                # Ceiling jump hallucination:
                # MediaPipe often outputs y ~ 0.0 to 0.10 when hand is out of frame or lost.
                # If elbow is clearly down in frame (el.y > 0.35 and el.y >= sh.y - 0.05),
                # but wrist suddenly leaps to top of screen (wr.y < 0.18), it is physically impossible.
                is_ceiling_jump = (wr['y'] < 0.18 and el['y'] > 0.35 and el['y'] >= sh['y'] - 0.05)
                # Impossible forearm stretching (> 1.45x upper arm length)
                is_hyper_stretched = (fore_len > 1.45 * upper_len and fore_len > 0.32)
                is_low_conf = (wr.get('v', 1.0) < 0.38)

                if is_ceiling_jump or (is_hyper_stretched and is_low_conf):
                    # Reject hallucination: retain last known valid wrist coordinate
                    if self.prev_landmarks and len(self.prev_landmarks) > wr_idx:
                        prev_wr = self.prev_landmarks[wr_idx]
                        raw_landmarks[wr_idx] = {
                            'x': prev_wr['x'],
                            'y': prev_wr['y'],
                            'z': prev_wr.get('z', wr.get('z', 0.0)),
                            'v': 0.15
                        }
                    else:
                        # Fallback synthesis: project naturally downward along gravity
                        raw_landmarks[wr_idx] = {
                            'x': round(el['x'], 4),
                            'y': round(min(0.98, el['y'] + upper_len * 0.95), 4),
                            'z': round(el.get('z', 0.0), 4),
                            'v': 0.15
                        }
                elif fore_len > 0.02 and self.prev_landmarks and len(self.prev_landmarks) > wr_idx:
                    # Biological forearm proportion preservation:
                    # At standstill / resting pose, human forearm length is ~0.82-1.02x humerus length.
                    # Prevent MediaPipe noise from stretching or shrinking the forearm like an accordion.
                    prev_el = self.prev_landmarks[el_idx]
                    prev_wr = self.prev_landmarks[wr_idx]
                    el_speed = ((el['x'] - prev_el['x'])**2 + (el['y'] - prev_el['y'])**2)**0.5
                    wr_speed = ((wr['x'] - prev_wr['x'])**2 + (wr['y'] - prev_wr['y'])**2)**0.5
                    arm_speed = max(el_speed, wr_speed)
                    ratio = fore_len / upper_len

                    if arm_speed < 0.035 and (ratio < 0.80 or ratio > 1.08):
                        clamped_fore_len = max(0.82 * upper_len, min(1.02 * upper_len, fore_len))
                        scale = clamped_fore_len / fore_len
                        raw_landmarks[wr_idx] = {
                            'x': round(el['x'] + fore_dx * scale, 4),
                            'y': round(el['y'] + fore_dy * scale, 4),
                            'z': wr.get('z', 0.0),
                            'v': wr.get('v', 1.0)
                        }
                    elif ratio > 1.20:
                        clamped_fore_len = 1.10 * upper_len
                        scale = clamped_fore_len / fore_len
                        raw_landmarks[wr_idx] = {
                            'x': round(el['x'] + fore_dx * scale, 4),
                            'y': round(el['y'] + fore_dy * scale, 4),
                            'z': wr.get('z', 0.0),
                            'v': wr.get('v', 1.0)
                        }

        # Coupled Standstill Detection for Arms:
        # Prevents asynchronous dampening where one joint moves while the other is frozen
        arm_standstill = {}
        if self.prev_landmarks:
            for el_idx, wr_idx in [(13, 15), (14, 16)]:
                if el_idx < len(raw_landmarks) and wr_idx < len(raw_landmarks):
                    el_d = ((raw_landmarks[el_idx]['x'] - self.prev_landmarks[el_idx]['x'])**2 +
                            (raw_landmarks[el_idx]['y'] - self.prev_landmarks[el_idx]['y'])**2)**0.5
                    wr_d = ((raw_landmarks[wr_idx]['x'] - self.prev_landmarks[wr_idx]['x'])**2 +
                            (raw_landmarks[wr_idx]['y'] - self.prev_landmarks[wr_idx]['y'])**2)**0.5
                    if el_d < 0.016 and wr_d < 0.018:
                        arm_standstill[el_idx] = True
                        arm_standstill[wr_idx] = True

        smoothed = []
        for i, new_lm in enumerate(raw_landmarks):
            prev_lm = self.prev_landmarks[i]

            dx = new_lm['x'] - prev_lm['x']
            dy = new_lm['y'] - prev_lm['y']
            dist = (dx**2 + dy**2) ** 0.5

            is_elbow = (i == 13 or i == 14)
            is_wrist = (i == 15 or i == 16)

            # Harmonic coupled dampening for arm joints at standstill:
            # Both elbow and wrist update with identical alpha (0.04), keeping the bone length constant
            if arm_standstill.get(i, False):
                alpha = 0.04
            # If sudden large jump (>25% of screen):
            elif dist > 0.25:
                # NEVER snap instantly (alpha=1.0) for wrists or low-confidence joints
                if is_wrist or new_lm.get('v', 0.0) < 0.40:
                    alpha = 0.25
                else:
                    alpha = 1.0
            elif is_wrist and dist < 0.014:
                # Heavy dampening for wrists in rest position
                alpha = 0.04
            elif is_elbow and dist < 0.012:
                # Heavy dampening for elbows in rest position
                alpha = 0.05
            elif dist < 0.006:
                # Heavy dampening for all joints in rest position
                alpha = 0.06
            else:
                # Dynamic alpha: 0.18 when moving gently up to 0.85 when moving rapidly
                alpha = max(0.18, min(0.85, 0.18 + dist * 3.8))

            sx = prev_lm['x'] + alpha * (new_lm['x'] - prev_lm['x'])
            sy = prev_lm['y'] + alpha * (new_lm['y'] - prev_lm['y'])
            sz = prev_lm['z'] + alpha * (new_lm['z'] - prev_lm['z'])
            sv = prev_lm['v'] + alpha * (new_lm['v'] - prev_lm['v'])

            smoothed.append({
                'x': round(sx, 4),
                'y': round(sy, 4),
                'z': round(sz, 4),
                'v': round(sv, 3)
            })

        self.prev_landmarks = smoothed
        return smoothed

    def close(self):
        """Release MediaPipe resources."""
        if self.detector and hasattr(self.detector, 'close'):
            self.detector.close()
        self.detector = None
