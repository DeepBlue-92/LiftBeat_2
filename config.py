"""
Configuration settings for Kettlebell Rep Counter on Raspberry Pi 400.
Optimized for low CPU overhead (640x480 resolution, 10-15 FPS WebSocket telemetry).
"""
import os

# Camera hardware settings
CAMERA_INDEX = int(os.environ.get("CAMERA_INDEX", 0))
FRAME_WIDTH = 640
FRAME_HEIGHT = 480
CAMERA_FPS = 30           # Hardware capture FPS
TELEMETRY_FPS = 12        # Target broadcast rate for WebSocket (Pi CPU friendly)
FRAME_INTERVAL = 1.0 / TELEMETRY_FPS

# MediaPipe Pose settings
MODEL_COMPLEXITY = 0
MIN_DETECTION_CONFIDENCE = 0.5
MIN_TRACKING_CONFIDENCE = 0.5

# Biomechanical Angle & Movement Thresholds (Degrees)
# Tolerances tuned for realistic Kettlebell Snatch/Jerk form (generous V-lockout & lateral flaring):
ELBOW_LOCKOUT_ANGLE = 130.0       # Shoulder -> Elbow -> Wrist (instant responsive lockout trigger)
SHOULDER_LOCKOUT_ANGLE = 118.0    # Hip/Torso -> Shoulder -> Elbow (tolerant to V-shaped overhead lockout)

# Reset threshold: Wrist must drop below shoulder level to complete rep
RESET_Y_OFFSET = 0.00

# Hand switch detection threshold
HAND_SWITCH_DISTANCE_THRESHOLD = 0.16
SWING_BOTTOM_HIP_RATIO = 0.85

# Server settings
SERVER_HOST = "0.0.0.0"
SERVER_PORT = int(os.environ.get("PORT", 5000))
