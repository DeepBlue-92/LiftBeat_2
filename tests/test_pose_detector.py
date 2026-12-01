"""Unit tests for PoseDetector smoothing and biomechanical hallucination rejection."""
import unittest
from engine.pose_detector import PoseDetector


def make_dummy_landmarks(wrist_y=0.70, wrist_x=0.40, elbow_y=0.50, shoulder_y=0.30, wrist_v=0.90):
    """Creates a mock list of 33 MediaPipe landmarks."""
    lms = [{'x': 0.5, 'y': 0.5, 'z': 0.0, 'v': 0.9} for _ in range(33)]
    # Shoulder
    lms[11] = {'x': 0.40, 'y': shoulder_y, 'z': 0.0, 'v': 0.95}
    lms[12] = {'x': 0.60, 'y': shoulder_y, 'z': 0.0, 'v': 0.95}
    # Elbow
    lms[13] = {'x': 0.40, 'y': elbow_y, 'z': 0.0, 'v': 0.95}
    lms[14] = {'x': 0.60, 'y': elbow_y, 'z': 0.0, 'v': 0.95}
    # Wrist
    lms[15] = {'x': wrist_x, 'y': wrist_y, 'z': 0.0, 'v': wrist_v}
    lms[16] = {'x': 0.60, 'y': wrist_y, 'z': 0.0, 'v': wrist_v}
    return lms


class TestPoseSmoothing(unittest.TestCase):
    def setUp(self):
        self.detector = PoseDetector()

    def test_rejection_of_ceiling_jump_hallucination(self):
        # 1. Normal rest state: arms down
        f1 = make_dummy_landmarks(wrist_y=0.70, elbow_y=0.50, shoulder_y=0.30)
        s1 = self.detector._smooth_landmarks(f1)
        self.assertAlmostEqual(s1[15]['y'], 0.70, places=2)

        # 2. Next frame: MediaPipe loses hand, outputs default near top of screen (y = 0.05, low confidence)
        f2 = make_dummy_landmarks(wrist_y=0.05, elbow_y=0.50, shoulder_y=0.30, wrist_v=0.15)
        s2 = self.detector._smooth_landmarks(f2)

        # Biomechanical rejection MUST hold previous valid coordinate rather than jumping to 0.05!
        self.assertGreater(s2[15]['y'], 0.60)
        self.assertLess(abs(s2[15]['y'] - 0.70), 0.05)

    def test_wrist_deadband_kills_micro_jitter(self):
        # 1. Initial position
        f1 = make_dummy_landmarks(wrist_y=0.70)
        self.detector._smooth_landmarks(f1)

        # 2. Subtle camera noise / flutter (dist < 0.014)
        f2 = make_dummy_landmarks(wrist_y=0.705)
        s2 = self.detector._smooth_landmarks(f2)

        # Heavily damped (alpha = 0.04)
        self.assertAlmostEqual(s2[15]['y'], 0.70, places=2)

    def test_real_lift_tracks_responsively(self):
        # When elbow and wrist move up together (real snatch or press)
        f1 = make_dummy_landmarks(wrist_y=0.70, elbow_y=0.50, shoulder_y=0.30)
        self.detector._smooth_landmarks(f1)

        # Arm moves up to overhead lockout: elbow at 0.20, wrist at 0.08 (both above shoulder 0.30)
        f2 = make_dummy_landmarks(wrist_y=0.08, elbow_y=0.20, shoulder_y=0.30, wrist_v=0.95)
        s2 = self.detector._smooth_landmarks(f2)

        # Since elbow is UP (0.20 < shoulder 0.30), this is NOT a ceiling hallucination and moves smoothly
        self.assertLess(s2[15]['y'], 0.55)

    def test_forearm_proportion_preservation_at_standstill(self):
        # Upper arm length = 0.50 - 0.30 = 0.20
        # Normal forearm length = 0.68 - 0.50 = 0.18 (ratio = 0.90)
        f1 = make_dummy_landmarks(wrist_y=0.68, elbow_y=0.50, shoulder_y=0.30)
        self.detector._smooth_landmarks(f1)

        # Standstill: wrist jitters to 0.76 (stretched, ratio = 0.26 / 0.20 = 1.30 > 1.08)
        f2 = make_dummy_landmarks(wrist_y=0.76, elbow_y=0.50, shoulder_y=0.30)
        s2 = self.detector._smooth_landmarks(f2)

        # Proportional clamping must limit the stretched forearm back towards anatomical ratio (<= 1.02)
        fore_len = abs(s2[15]['y'] - s2[13]['y'])
        upper_len = abs(s2[13]['y'] - s2[11]['y'])
        ratio = fore_len / upper_len
        self.assertLessEqual(ratio, 1.05)


if __name__ == '__main__':
    unittest.main()
