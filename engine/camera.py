"""
Threaded Camera Capture Module.
Auto-detects active USB camera on Linux/V4L2 with fixed 640x480 resolution.
Includes synthetic fallback generator if camera hardware is not connected.
"""
import threading
import time
import logging
from typing import Optional
import config

logger = logging.getLogger(__name__)

try:
    import cv2
    import numpy as np
    CV2_AVAILABLE = True
except ImportError:
    cv2 = None
    np = None
    CV2_AVAILABLE = False
    logger.warning("OpenCV not installed in current environment.")


class CameraCapture:
    def __init__(self, camera_index: int = config.CAMERA_INDEX):
        self.camera_index = camera_index
        self.cap = None
        self.running = False
        self.lock = threading.Lock()
        self.latest_frame = None
        self.is_synthetic = False
        self.thread: Optional[threading.Thread] = None

    @property
    def is_connected(self) -> bool:
        """Whether real camera hardware is connected and providing frames."""
        return not self.is_synthetic and self.cap is not None and self.cap.isOpened()

    def start(self) -> bool:
        """Start threaded camera acquisition with multi-index fallback."""
        if not CV2_AVAILABLE:
            logger.warning("cv2 is missing, switching to synthetic camera mode.")
            self._start_synthetic()
            return True

        # Try candidate indices (specified index first, then 0, 1, 2)
        candidates = [self.camera_index] + [i for i in [0, 1, 2] if i != self.camera_index]
        found = False

        for idx in candidates:
            for api_backend in [cv2.CAP_V4L2, cv2.CAP_ANY]:
                try:
                    cap = cv2.VideoCapture(idx, api_backend)
                    if cap.isOpened():
                        # Set resolution before test frame
                        cap.set(cv2.CAP_PROP_FRAME_WIDTH, config.FRAME_WIDTH)
                        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, config.FRAME_HEIGHT)
                        ret, test_frame = cap.read()
                        if ret and test_frame is not None and test_frame.size > 0:
                            self.cap = cap
                            self.camera_index = idx
                            found = True
                            logger.info(f"Successfully opened camera index {idx} (backend={api_backend}).")
                            break
                        cap.release()
                except Exception as e:
                    logger.debug(f"Failed candidate {idx} with backend {api_backend}: {e}")
            if found:
                break

        if not found:
            logger.warning("No functional camera stream found. Falling back to synthetic stream.")
            self._start_synthetic()
            return True

        self.is_synthetic = False
        self.running = True
        self.thread = threading.Thread(target=self._capture_loop, daemon=True)
        self.thread.start()
        return True

    def _start_synthetic(self):
        """Start fallback loop if no camera hardware is connected."""
        self.is_synthetic = True
        self.running = True
        self.thread = threading.Thread(target=self._synthetic_loop, daemon=True)
        self.thread.start()

    def _capture_loop(self):
        """Continuously read latest frame from camera buffer."""
        while self.running and self.cap and self.cap.isOpened():
            ret, frame = self.cap.read()
            if ret and frame is not None:
                with self.lock:
                    self.latest_frame = frame
            else:
                time.sleep(0.01)

    def _synthetic_loop(self):
        """Generates synthetic dummy frames for testing without camera hardware."""
        while self.running:
            if CV2_AVAILABLE and np is not None:
                frame = np.zeros((config.FRAME_HEIGHT, config.FRAME_WIDTH, 3), dtype=np.uint8)
                with self.lock:
                    self.latest_frame = frame
            time.sleep(1.0 / config.CAMERA_FPS)

    def read_frame(self):
        """Return the most recent frame."""
        with self.lock:
            if self.latest_frame is not None:
                return self.latest_frame.copy()
            return None

    def stop(self):
        """Release camera hardware and stop thread."""
        self.running = False
        if self.thread:
            self.thread.join(timeout=1.0)
        if self.cap:
            self.cap.release()
            self.cap = None
        logger.info("Camera capture stopped.")
