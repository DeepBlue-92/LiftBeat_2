"""Unit tests for Kettlebell State Machine & Rep Counter."""
import unittest
from engine.rep_counter import KettlebellRepCounter, LEFT_SHOULDER, RIGHT_SHOULDER, LEFT_ELBOW, RIGHT_ELBOW, LEFT_WRIST, RIGHT_WRIST, LEFT_HIP, RIGHT_HIP


class Landmark:
    def __init__(self, x=0.0, y=0.0, z=0.0):
        self.x = x
        self.y = y
        self.z = z


def build_mock_landmarks(l_wrist_y=0.8, r_wrist_y=0.8, l_elbow_angle=90, r_elbow_angle=90, l_wrist_x=0.4, r_wrist_x=0.6):
    """Build 33 dummy landmarks with configurable arm coordinates."""
    lms = [Landmark(0.5, 0.5, 0.0) for _ in range(33)]

    # Hips around y=0.6
    lms[LEFT_HIP] = Landmark(0.45, 0.6, 0.0)
    lms[RIGHT_HIP] = Landmark(0.55, 0.6, 0.0)

    # Shoulders around y=0.3
    lms[LEFT_SHOULDER] = Landmark(0.4, 0.3, 0.0)
    lms[RIGHT_SHOULDER] = Landmark(0.6, 0.3, 0.0)

    # Left arm
    lms[LEFT_ELBOW] = Landmark(0.4, 0.2, 0.0)
    lms[LEFT_WRIST] = Landmark(l_wrist_x, l_wrist_y, 0.0)

    # Right arm
    lms[RIGHT_ELBOW] = Landmark(0.6, 0.2, 0.0)
    lms[RIGHT_WRIST] = Landmark(r_wrist_x, r_wrist_y, 0.0)

    return lms


class TestRepCounter(unittest.TestCase):
    def setUp(self):
        self.counter = KettlebellRepCounter()

    def test_full_rep_cycle(self):
        # 1. Start in bottom position: wrist at y=0.7 (below hip 0.6)
        lms_bottom = build_mock_landmarks(l_wrist_y=0.7)
        event, stats = self.counter.process(lms_bottom)
        self.assertEqual(self.counter.total_reps, 0)

        # 2. Ascend to Lockout: counts immediately (+1) on lockout!
        # Left shoulder at (0.4, 0.3), elbow at (0.4, 0.2), wrist at (0.4, 0.1) -> straight vertical line = 180°
        lms_lockout = build_mock_landmarks(l_wrist_y=0.1)
        event, stats = self.counter.process(lms_lockout)
        self.assertEqual(self.counter.state, "LOCKOUT")
        self.assertEqual(event, "rep")
        self.assertEqual(self.counter.total_reps, 1)
        self.assertEqual(self.counter.left_reps, 1)
        self.assertEqual(self.counter.right_reps, 0)

        # 3. Drop wrist below shoulder (re-arms for next rep, no duplicate rep)
        lms_drop = build_mock_landmarks(l_wrist_y=0.45)
        event, stats = self.counter.process(lms_drop)
        self.assertIsNone(event)
        self.assertEqual(self.counter.total_reps, 1)
        self.assertEqual(self.counter.state, "DESCENDING")

    def test_no_rep_without_full_lockout(self):
        # Bent elbow: shoulder (0.4, 0.3), elbow (0.4, 0.2), wrist (0.55, 0.2) -> 90 degrees
        lms_bent = build_mock_landmarks(l_wrist_y=0.2, l_wrist_x=0.55)
        event, stats = self.counter.process(lms_bent)
        self.assertNotEqual(self.counter.state, "LOCKOUT")

        # Wrist drops down: no rep counted
        lms_drop = build_mock_landmarks(l_wrist_y=0.5)
        event, stats = self.counter.process(lms_drop)
        self.assertIsNone(event)
        self.assertEqual(self.counter.total_reps, 0)

    def test_hand_switch_detection(self):
        # Complete a left rep first
        lms_bottom = build_mock_landmarks(l_wrist_y=0.7)
        self.counter.process(lms_bottom)
        lms_lockout_l = build_mock_landmarks(l_wrist_y=0.1)
        self.counter.process(lms_lockout_l)
        self.assertEqual(self.counter.total_reps, 1)
        self.assertEqual(self.counter.hand_switches, 0)

        lms_drop_l = build_mock_landmarks(l_wrist_y=0.45)
        self.counter.process(lms_drop_l)

        # Right arm locks out (a point on the right following a point on the left)
        # Immediately increments hand_switches to 1
        lms_lockout_r = build_mock_landmarks(l_wrist_y=0.7, r_wrist_y=0.1)
        self.counter.process(lms_lockout_r)
        self.assertEqual(self.counter.hand_switches, 1)
        self.assertEqual(self.counter.active_arm, "right")
        self.assertEqual(self.counter.total_reps, 2)

    def test_cutoff_forearm_lockout(self):
        """Verify lockout is recognized when wrist is cut off at the top border (y <= 0.08)."""
        # Shoulder at 0.3, elbow raised overhead at 0.18, wrist cut off near top at 0.05
        lms_cutoff = build_mock_landmarks(l_wrist_y=0.05, l_wrist_x=0.45)
        lms_cutoff[LEFT_WRIST].v = 0.35
        event, stats = self.counter.process(lms_cutoff)
        self.assertEqual(self.counter.state, "LOCKOUT")
        self.assertEqual(event, "rep")
        self.assertEqual(self.counter.total_reps, 1)

        # Descent: Athlete lowers arm, re-arms
        lms_drop = build_mock_landmarks(l_wrist_y=0.35)
        lms_drop[LEFT_ELBOW].y = 0.35
        event, stats = self.counter.process(lms_drop)
        self.assertIsNone(event)
        self.assertEqual(self.counter.total_reps, 1)
        self.assertEqual(self.counter.state, "DESCENDING")

    def test_v_lockout_lateral_flaring(self):
        """Verify generous lockout when arm points outward laterally (V-lockout)."""
        # Right shoulder at (0.6, 0.3), elbow flared out to (0.72, 0.2), wrist flared to (0.80, 0.08)
        # This creates a diagonal V-shaped overhead position
        lms_v = build_mock_landmarks(l_wrist_y=0.7, r_wrist_y=0.08, r_wrist_x=0.80)
        lms_v[RIGHT_ELBOW] = Landmark(0.72, 0.20, 0.0)
        event, stats = self.counter.process(lms_v)
        self.assertEqual(self.counter.state, "LOCKOUT")
        self.assertEqual(event, "rep")
        self.assertEqual(self.counter.total_reps, 1)
        self.assertEqual(self.counter.right_reps, 1)
        self.assertGreaterEqual(stats["metrics"]["lockout_progress"], 0.90)

    def test_no_double_count_while_holding_lockout(self):
        """Holding kettlebell overhead across multiple frames must never count more than 1 rep."""
        lms_lockout = build_mock_landmarks(r_wrist_y=0.1)
        # First frame triggers rep
        event1, _ = self.counter.process(lms_lockout)
        self.assertEqual(event1, "rep")
        self.assertEqual(self.counter.total_reps, 1)

        # Subsequent 10 frames holding lockout must NOT increment counter
        for _ in range(10):
            event, _ = self.counter.process(lms_lockout)
            self.assertIsNone(event)
            self.assertEqual(self.counter.total_reps, 1)
            self.assertEqual(self.counter.state, "LOCKOUT")

    def test_no_double_count_on_partial_descent(self):
        """Dropping arm only partially (e.g. to shoulder/chest level) and locking out again must NOT count."""
        # 1. First rep scored
        lms_lockout = build_mock_landmarks(r_wrist_y=0.1)
        self.counter.process(lms_lockout)
        self.assertEqual(self.counter.total_reps, 1)

        # 2. Arm dips to shoulder level (y=0.35)
        lms_partial_dip = build_mock_landmarks(r_wrist_y=0.35)
        event_dip, _ = self.counter.process(lms_partial_dip)
        self.assertIsNone(event_dip)
        self.assertEqual(self.counter.state, "DESCENDING")

        # 3. Arm extends overhead again WITHOUT having fully lowered to bottom
        event_re_up, _ = self.counter.process(lms_lockout)
        # Must NOT count because descent was incomplete!
        self.assertIsNone(event_re_up)
        self.assertEqual(self.counter.total_reps, 1)

    def test_rearm_after_full_descent_swing(self):
        """Full descent into the swing (wrist below hips/waist) re-arms the counter for rep #2."""
        # 1. Rep 1
        lms_lockout = build_mock_landmarks(r_wrist_y=0.1)
        self.counter.process(lms_lockout)
        self.assertEqual(self.counter.total_reps, 1)

        # 2. Descent into swing (wrist at y=0.7, well below hips y=0.6)
        lms_swing_bottom = build_mock_landmarks(r_wrist_y=0.7)
        self.counter.process(lms_swing_bottom)
        self.assertEqual(self.counter.state, "BOTTOM")
        self.assertIsNone(self.counter.locked_arm)

        # 3. Ascend to rep 2
        event2, _ = self.counter.process(lms_lockout)
        self.assertEqual(event2, "rep")
        self.assertEqual(self.counter.total_reps, 2)
        self.assertEqual(self.counter.right_reps, 2)

    def test_rearm_after_rack_position(self):
        """Dropping into the rack position (Jerk) re-arms the counter for rep #2."""
        # 1. Rep 1
        lms_lockout = build_mock_landmarks(r_wrist_y=0.1)
        self.counter.process(lms_lockout)
        self.assertEqual(self.counter.total_reps, 1)

        # 2. Descent into Rack: Elbow low against ribs (y=0.48, shoulder at 0.3), wrist at chest (y=0.40), elbow acute angle
        lms_rack = build_mock_landmarks(r_wrist_y=0.40, r_wrist_x=0.55)
        lms_rack[RIGHT_ELBOW] = Landmark(0.60, 0.48, 0.0)  # low elbow below shoulder 0.3
        self.counter.process(lms_rack)
        self.assertEqual(self.counter.state, "BOTTOM")

        # 3. Jerk to rep 2
        event2, _ = self.counter.process(lms_lockout)
        self.assertEqual(event2, "rep")
        self.assertEqual(self.counter.total_reps, 2)


if __name__ == '__main__':
    unittest.main()
