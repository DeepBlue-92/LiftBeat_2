"""
Kettlebell Repetition & Hand Switch State Machine for Snatch and Jerk.
Tracks overhead lockout with 3D joint angle tolerances and counts only upon full descent below shoulder line.
Includes smart torso fallback when standing close to the camera (hips cut off).
Robust against both dict and object landmark formats.
"""
from typing import Dict, Any, Optional, Tuple
import config
from engine.kinematics import calculate_angle_3d, euclidean_distance_3d

# MediaPipe Pose landmark indices
NOSE = 0
LEFT_SHOULDER = 11
RIGHT_SHOULDER = 12
LEFT_ELBOW = 13
RIGHT_ELBOW = 14
LEFT_WRIST = 15
RIGHT_WRIST = 16
LEFT_HIP = 23
RIGHT_HIP = 24


class Point:
    __slots__ = ('x', 'y', 'z', 'v')

    def __init__(self, x=0.0, y=0.0, z=0.0, v=1.0):
        self.x = float(x)
        self.y = float(y)
        self.z = float(z)
        self.v = float(v)


def to_point(p: Any) -> Point:
    """Normalize any point structure (dict, object, tuple) to a Point instance."""
    if isinstance(p, Point):
        return p
    if isinstance(p, dict):
        return Point(p.get('x', 0.0), p.get('y', 0.0), p.get('z', 0.0), p.get('v', 1.0))
    if isinstance(p, (list, tuple)):
        x = float(p[0])
        y = float(p[1]) if len(p) > 1 else 0.0
        z = float(p[2]) if len(p) > 2 else 0.0
        v = float(p[3]) if len(p) > 3 else 1.0
        return Point(x, y, z, v)
    return Point(getattr(p, 'x', 0.0), getattr(p, 'y', 0.0), getattr(p, 'z', 0.0), getattr(p, 'v', 1.0))


class KettlebellRepCounter:
    def __init__(self):
        self.reset()

    def reset(self):
        """Reset all counters and state tracking."""
        self.total_reps = 0
        self.left_reps = 0
        self.right_reps = 0
        self.hand_switches = 0
        self.active_arm: Optional[str] = None  # 'left' or 'right'
        self.last_scored_arm: Optional[str] = None  # Tracks previous rep arm for simple hand switches
        self.state = "BOTTOM"                  # "BOTTOM", "ASCENDING", "LOCKOUT", "DESCENDING"
        self.locked_arm: Optional[str] = None  # Arm currently locked out waiting for descent reset
        self.switch_candidate = False

        # Current live metrics for HUD/telemetry
        self.metrics = {
            "elbow_l": 0.0,
            "elbow_r": 0.0,
            "shoulder_l": 0.0,
            "shoulder_r": 0.0,
            "wrist_dist": 0.0,
            "active_arm": None,
            "locked_arm": None,
            "state": self.state,
            "hint": "Bereit"
        }

    def process(self, landmarks: Any) -> Tuple[Optional[str], Dict[str, Any]]:
        """
        Process a single frame of landmarks.
        Returns:
            event: 'rep' (rep incremented), 'switch' (hand switch), or None
            stats: current dictionary of counts and angles
        """
        if not landmarks or len(landmarks) < 25:
            return None, self.get_stats()

        # Extract & normalize landmarks
        l_sh = to_point(landmarks[LEFT_SHOULDER])
        r_sh = to_point(landmarks[RIGHT_SHOULDER])
        l_el = to_point(landmarks[LEFT_ELBOW])
        r_el = to_point(landmarks[RIGHT_ELBOW])
        l_wr = to_point(landmarks[LEFT_WRIST])
        r_wr = to_point(landmarks[RIGHT_WRIST])
        l_hip = to_point(landmarks[LEFT_HIP])
        r_hip = to_point(landmarks[RIGHT_HIP])

        # Close-up camera fallback: If athlete stands close and hips are cut off at bottom of camera,
        # synthesize a vertical spine anchor directly below shoulders
        anchor_hip_l = l_hip
        if l_hip.y > 0.90 or l_hip.v < 0.35:
            anchor_hip_l = Point(l_sh.x, l_sh.y + 0.35, l_sh.z, 1.0)

        anchor_hip_r = r_hip
        if r_hip.y > 0.90 or r_hip.v < 0.35:
            anchor_hip_r = Point(r_sh.x, r_sh.y + 0.35, r_sh.z, 1.0)

        # Calculate 3D angles
        elbow_l = calculate_angle_3d(l_sh, l_el, l_wr)
        shoulder_l = calculate_angle_3d(anchor_hip_l, l_sh, l_el)

        elbow_r = calculate_angle_3d(r_sh, r_el, r_wr)
        shoulder_r = calculate_angle_3d(anchor_hip_r, r_sh, r_el)

        wrist_dist = euclidean_distance_3d(l_wr, r_wr)

        # Robust Overhead criteria:
        # Handles perspective distortion, camera angles from below/above, and forearms cut off at frame top
        def is_arm_overhead(shoulder_pt, elbow_pt, wrist_pt, shoulder_angle, elbow_angle):
            # 1. Upper arm must be elevated overhead
            upper_arm_overhead = (elbow_pt.y < shoulder_pt.y) and (shoulder_angle >= config.SHOULDER_LOCKOUT_ANGLE)
            if not upper_arm_overhead:
                return False

            # 2. Forearm criteria:
            # Case A: Standard full visibility & angle extension
            if wrist_pt.y < shoulder_pt.y and elbow_angle >= config.ELBOW_LOCKOUT_ANGLE:
                return True

            # Case B: Perspective foreshortening (wrist above elbow with moderate angle)
            if wrist_pt.y < elbow_pt.y and elbow_angle >= 138.0:
                return True

            # Case C: Forearm cut off at upper webcam border (athlete standing close or camera angled down)
            wrist_cut_off = (wrist_pt.y <= 0.10) or (wrist_pt.v is not None and wrist_pt.v < 0.40)
            if wrist_cut_off and (wrist_pt.y < elbow_pt.y or elbow_angle >= 135.0):
                return True

            return False

        l_overhead = is_arm_overhead(l_sh, l_el, l_wr, shoulder_l, elbow_l)
        r_overhead = is_arm_overhead(r_sh, r_el, r_wr, shoulder_r, elbow_r)

        event = None
        hint = ""

        # 1. State: LOCKOUT -> Track if the scoring arm has begun its descent
        if self.state == "LOCKOUT" and self.locked_arm:
            is_still_overhead = (
                (self.locked_arm == "left" and l_overhead) or
                (self.locked_arm == "right" and r_overhead)
            )
            if not is_still_overhead:
                # Transition to DESCENDING.
                # Crucial: self.locked_arm remains set so we know which arm MUST be fully lowered!
                self.state = "DESCENDING"

        # 2. State: DESCENDING -> Must fully lower the scoring arm before counter re-arms
        if self.state == "DESCENDING" and self.locked_arm:
            target_wr = l_wr if self.locked_arm == "left" else r_wr
            target_el = l_el if self.locked_arm == "left" else r_el
            target_sh = l_sh if self.locked_arm == "left" else r_sh
            target_hip = anchor_hip_l if self.locked_arm == "left" else anchor_hip_r
            target_el_angle = elbow_l if self.locked_arm == "left" else elbow_r
            target_sh_angle = shoulder_l if self.locked_arm == "left" else shoulder_r

            # Full descent criteria:
            # Case A (Snatch / Swing): Hand drops down near waist / hips (well below mid-torso)
            is_swing_bottom = (target_wr.y > (target_sh.y + 0.20)) or (target_wr.y >= (target_hip.y - 0.08))

            # Case B (Jerk / Rack position): Hand at chest, elbow resting low against ribcage with acute angle
            is_rack_bottom = (
                (target_wr.y > (target_sh.y + 0.08)) and
                (target_el.y > (target_sh.y + 0.12)) and
                (target_el_angle < 110.0)
            )

            # Case C: Arm hanging relaxed along the body
            is_arm_hanging = (target_sh_angle < 75.0) and (target_wr.y > (target_sh.y + 0.15))

            if is_swing_bottom or is_rack_bottom or is_arm_hanging:
                # The scoring arm has completed its descent! Counter is now RE-ARMED!
                self.state = "BOTTOM"
                self.locked_arm = None

        # 3. State: BOTTOM or ASCENDING -> Armed to score new reps!
        # Note: DESCENDING is strictly excluded here. A rep can never be scored during descent!
        if self.state in ("BOTTOM", "ASCENDING"):
            if r_overhead:
                self._handle_lockout_entry("right")
                event = "rep"
                hint = "Kettlebell anheben"
            elif l_overhead:
                self._handle_lockout_entry("left")
                event = "rep"
                hint = "Kettlebell anheben"
            elif r_wr.y < (r_sh.y + 0.05):
                self.state = "ASCENDING"
                self.active_arm = "right"
                hint = "Kettlebell anheben"
            elif l_wr.y < (l_sh.y + 0.05):
                self.state = "ASCENDING"
                self.active_arm = "left"
                hint = "Kettlebell anheben"
            else:
                hint = "Kettlebell anheben"

        # 4. Check for Swing Bottom & Hand Switch proximity
        cur_wr = l_wr if self.active_arm == "left" else r_wr if self.active_arm == "right" else None
        cur_sh = l_sh if self.active_arm == "left" else r_sh if self.active_arm == "right" else None

        if cur_wr and cur_sh:
            if cur_wr.y > (cur_sh.y + 0.20):
                if self.state != "BOTTOM" and not self.locked_arm:
                    self.state = "BOTTOM"

                # Check proximity between hands for hand switch
                if wrist_dist < config.HAND_SWITCH_DISTANCE_THRESHOLD:
                    self.switch_candidate = True

        # Calculate visual Lockout-Progress (0.0 to 1.0) for the Synthwave Power-Bar Gauge
        eval_arm = self.active_arm or ("right" if (r_wr.y < l_wr.y) else "left")
        eval_el_angle = elbow_r if eval_arm == "right" else elbow_l
        eval_sh_angle = shoulder_r if eval_arm == "right" else shoulder_l
        eval_wr = r_wr if eval_arm == "right" else l_wr
        eval_sh = r_sh if eval_arm == "right" else l_sh

        # Height progression: 0.0 at chest/shoulder, 1.0 overhead (wrist above shoulder by 0.30+)
        height_prog = max(0.0, min(1.0, (eval_sh.y - eval_wr.y + 0.08) / 0.38))
        elbow_prog = max(0.0, min(1.0, (eval_el_angle - 70.0) / (config.ELBOW_LOCKOUT_ANGLE - 70.0)))
        # Natural rest angle threshold: 32 degrees (arms hanging with bell have ~20-30° lateral angle)
        shoulder_prog = max(0.0, min(1.0, (eval_sh_angle - 32.0) / (config.SHOULDER_LOCKOUT_ANGLE - 32.0)))

        if self.state == "LOCKOUT" or (eval_arm == "left" and l_overhead) or (eval_arm == "right" and r_overhead):
            lockout_progress = 1.0
        elif self.state == "BOTTOM" or eval_wr.y > (eval_sh.y + 0.18) or eval_sh_angle < 32.0:
            # Arm hanging down or at bottom of swing: strictly 0.0 (anchored at 6 o'clock)
            lockout_progress = 0.0
        else:
            raw_prog = 0.40 * height_prog + 0.35 * elbow_prog + 0.25 * shoulder_prog
            lockout_progress = round(max(0.0, min(0.99, raw_prog)), 2)

        # Update metrics cache
        self.metrics.update({
            "elbow_l": round(elbow_l, 1),
            "elbow_r": round(elbow_r, 1),
            "shoulder_l": round(shoulder_l, 1),
            "shoulder_r": round(shoulder_r, 1),
            "wrist_dist": round(wrist_dist, 3),
            "active_arm": self.active_arm,
            "locked_arm": self.locked_arm,
            "state": self.state,
            "hint": hint,
            "lockout_progress": lockout_progress
        })

        return event, self.get_stats()

    def _handle_lockout_entry(self, arm: str):
        """Handle transition into LOCKOUT state, count immediately, and evaluate hand switches."""
        # Simple & robust: Whenever a point on one arm follows a point on the other, increment switch counter +1
        if self.last_scored_arm is not None and self.last_scored_arm != arm:
            self.hand_switches += 1

        self.last_scored_arm = arm
        self.active_arm = arm
        self.locked_arm = arm
        self.state = "LOCKOUT"
        self.total_reps += 1
        if arm == "left":
            self.left_reps += 1
        else:
            self.right_reps += 1

    def get_stats(self) -> Dict[str, Any]:
        """Return a snapshot of rep counters and current metrics."""
        return {
            "total_reps": self.total_reps,
            "left_reps": self.left_reps,
            "right_reps": self.right_reps,
            "hand_switches": self.hand_switches,
            "active_arm": self.active_arm,
            "locked_arm": self.locked_arm,
            "state": self.state,
            "metrics": self.metrics
        }
