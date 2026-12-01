"""Unit tests for Workout Session state and timer logic."""
import unittest
import time
from engine.session import WorkoutSession


class TestWorkoutSession(unittest.TestCase):
    def setUp(self):
        self.session = WorkoutSession()

    def test_time_goal_completion(self):
        self.session.configure(mode="time", target=2) # 2 seconds
        self.session.start()
        self.assertEqual(self.session.status, "running")

        # Simulate time passage
        self.session.start_timestamp = time.time() - 3.0
        event, data = self.session.tick(current_total_reps=10)

        self.assertEqual(event, "finished")
        self.assertEqual(self.session.status, "finished")
        self.assertEqual(data["remaining_seconds"], 0.0)

    def test_reps_goal_completion(self):
        self.session.configure(mode="reps", target=50)
        self.session.start()

        # Under target
        event, data = self.session.tick(current_total_reps=49)
        self.assertIsNone(event)
        self.assertEqual(data["status"], "running")
        self.assertEqual(data["remaining_seconds"], 1)

        # Hit target
        event, data = self.session.tick(current_total_reps=50)
        self.assertEqual(event, "finished")
        self.assertEqual(data["status"], "finished")
        self.assertEqual(data["remaining_seconds"], 0)


if __name__ == '__main__':
    unittest.main()
