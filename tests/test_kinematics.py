"""Unit tests for 3D kinematics and vector angle calculations."""
import unittest
import math
from engine.kinematics import calculate_angle_3d, euclidean_distance_3d, euclidean_distance_2d


class TestKinematics(unittest.TestCase):
    def test_straight_line_180_degrees(self):
        # A, B, C collinear: (0, 0, 0), (1, 0, 0), (2, 0, 0)
        a = (0.0, 0.0, 0.0)
        b = (1.0, 0.0, 0.0)
        c = (2.0, 0.0, 0.0)
        angle = calculate_angle_3d(a, b, c)
        self.assertAlmostEqual(angle, 180.0, places=4)

    def test_right_angle_90_degrees(self):
        # Vector BA along Y, vector BC along X
        a = (0.0, 1.0, 0.0)
        b = (0.0, 0.0, 0.0)
        c = (1.0, 0.0, 0.0)
        angle = calculate_angle_3d(a, b, c)
        self.assertAlmostEqual(angle, 90.0, places=4)

    def test_3d_depth_compensation(self):
        # Test angle with non-zero Z coordinate (oblique perspective)
        # Vector BA = (0, 1, 0), Vector BC = (0, 0, 1) -> 90 degrees in 3D
        a = (0.0, 1.0, 0.0)
        b = (0.0, 0.0, 0.0)
        c = (0.0, 0.0, 1.0)
        angle = calculate_angle_3d(a, b, c)
        self.assertAlmostEqual(angle, 90.0, places=4)

    def test_lockout_threshold(self):
        # Arm angle with 170 degrees
        rad = math.radians(170)
        a = (0.0, 1.0, 0.0)
        b = (0.0, 0.0, 0.0)
        c = (math.sin(rad), math.cos(rad), 0.0)
        angle = calculate_angle_3d(a, b, c)
        self.assertAlmostEqual(angle, 170.0, places=3)
        self.assertGreater(angle, 165.0)

    def test_distance(self):
        p1 = {'x': 0.0, 'y': 0.0, 'z': 0.0}
        p2 = {'x': 3.0, 'y': 4.0, 'z': 0.0}
        dist2d = euclidean_distance_2d(p1, p2)
        dist3d = euclidean_distance_3d(p1, p2)
        self.assertAlmostEqual(dist2d, 5.0, places=4)
        self.assertAlmostEqual(dist3d, 5.0, places=4)


if __name__ == '__main__':
    unittest.main()
