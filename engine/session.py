"""
Workout Session Manager.
Handles Timer, Targets (Time vs. Reps), and Pacing (RPM).
"""
import time
from typing import Dict, Any, Optional, Tuple


class WorkoutSession:
    def __init__(self):
        self.mode = "time"            # "time" or "reps"
        self.target_seconds = 300     # Default 5 minutes
        self.target_reps = 100        # Default 100 reps
        self.status = "idle"          # "idle", "running", "paused", "finished"
        self.start_timestamp: Optional[float] = None
        self.pause_timestamp: Optional[float] = None
        self.total_paused_duration: float = 0.0
        self.finished_timestamp: Optional[float] = None

    def configure(self, mode: str, target: float):
        """Configure session mode and target value."""
        if mode in ("time", "reps"):
            self.mode = mode
            if mode == "time":
                self.target_seconds = max(1, int(target))
            else:
                self.target_reps = max(1, int(target))

    def start(self):
        """Start or restart workout session."""
        self.status = "running"
        self.start_timestamp = time.time()
        self.pause_timestamp = None
        self.total_paused_duration = 0.0
        self.finished_timestamp = None

    def pause(self):
        """Pause running session."""
        if self.status == "running":
            self.status = "paused"
            self.pause_timestamp = time.time()

    def resume(self):
        """Resume paused session."""
        if self.status == "paused" and self.pause_timestamp:
            self.total_paused_duration += (time.time() - self.pause_timestamp)
            self.pause_timestamp = None
            self.status = "running"

    def stop(self):
        """Manually stop session."""
        if self.status in ("running", "paused"):
            self.status = "finished"
            self.finished_timestamp = time.time()

    def reset(self):
        """Reset session to idle."""
        self.status = "idle"
        self.start_timestamp = None
        self.pause_timestamp = None
        self.total_paused_duration = 0.0
        self.finished_timestamp = None

    def tick(self, current_total_reps: int) -> Tuple[Optional[str], Dict[str, Any]]:
        """
        Evaluate time and rep progression.
        Returns:
            event: 'finished' if target reached, else None
            state_dict: dictionary with current timer and progress stats
        """
        now = time.time()
        elapsed = 0.0

        if self.status == "running" and self.start_timestamp:
            elapsed = now - self.start_timestamp - self.total_paused_duration
        elif self.status == "paused" and self.start_timestamp and self.pause_timestamp:
            elapsed = self.pause_timestamp - self.start_timestamp - self.total_paused_duration
        elif self.status == "finished" and self.start_timestamp and self.finished_timestamp:
            elapsed = self.finished_timestamp - self.start_timestamp - self.total_paused_duration

        elapsed = max(0.0, elapsed)
        remaining = 0.0
        event = None

        if self.mode == "time":
            remaining = max(0.0, self.target_seconds - elapsed)
            if self.status == "running" and remaining <= 0:
                self.status = "finished"
                self.finished_timestamp = now
                event = "finished"
        else:  # reps mode
            remaining = max(0, self.target_reps - current_total_reps)
            if self.status == "running" and current_total_reps >= self.target_reps:
                self.status = "finished"
                self.finished_timestamp = now
                event = "finished"

        # Reps per minute (RPM)
        rpm = 0.0
        if elapsed > 5:
            rpm = round((current_total_reps / elapsed) * 60.0, 1)

        payload = {
            "status": self.status,
            "mode": self.mode,
            "elapsed_seconds": round(elapsed, 1),
            "remaining_seconds": round(remaining, 1),
            "target_seconds": self.target_seconds,
            "target_reps": self.target_reps,
            "rpm": rpm
        }
        return event, payload
