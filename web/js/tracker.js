/**
 * In-Browser MediaPipe Tasks Vision Pose Landmarker.
 * Runs on WebAssembly / WebGL GPU for real-time 30-60 FPS tracking directly on mobile devices.
 */

import {
    PoseLandmarker,
    FilesetResolver
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";

export class PoseTracker {
    constructor() {
        this.poseLandmarker = null;
        this.video = null;
        this.stream = null;
        this.isRunning = false;
        this.facingMode = "user"; // 'user' (selfie / wide) or 'environment'
        this.onResultsCallback = null;
        this.lastVideoTime = -1;
        this.isLoaded = false;
        this.loadError = null;
    }

    async init() {
        try {
            // First try resolving from CDN for vision wasm files
            const vision = await FilesetResolver.forVisionTasks(
                "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
            );

            // Model can be loaded locally or fallback to official Google Cloud CDN
            const modelPath = "./models/pose_landmarker_lite.task";
            const fallbackPath = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

            let selectedModel = modelPath;
            try {
                const res = await fetch(modelPath, { method: 'HEAD' });
                if (!res.ok) selectedModel = fallbackPath;
            } catch (e) {
                selectedModel = fallbackPath;
            }

            const baseOptions = {
                modelAssetPath: selectedModel,
                delegate: "GPU"
            };
            const landmarkerConfig = {
                baseOptions,
                runningMode: "VIDEO",
                numPoses: 1,
                minPoseDetectionConfidence: 0.5,
                minPosePresenceConfidence: 0.5,
                minTrackingConfidence: 0.5
            };

            try {
                this.poseLandmarker = await PoseLandmarker.createFromOptions(vision, landmarkerConfig);
            } catch (gpuErr) {
                console.warn("GPU delegate failed, falling back to CPU:", gpuErr);
                this.poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
                    ...landmarkerConfig,
                    baseOptions: {
                        modelAssetPath: selectedModel,
                        delegate: "CPU"
                    }
                });
            }

            this.isLoaded = true;
            return true;
        } catch (err) {
            console.warn("Failed to initialize PoseLandmarker:", err);
            this.loadError = err.message || String(err);
            return false;
        }
    }

    async startCamera(facingMode = "user") {
        this.facingMode = facingMode;

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            throw new Error("Kamera-API (getUserMedia) wird in diesem Browser/Kontext nicht unterstützt.");
        }

        if (this.stream) {
            this.stopCamera();
        }

        if (!this.video) {
            this.video = document.createElement("video");
            this.video.setAttribute("playsinline", "true");
            this.video.setAttribute("autoplay", "true");
            this.video.muted = true;
            this.video.style.display = "none";
            document.body.appendChild(this.video);
        }

        // Constraints requesting wide angle in landscape
        const constraints = {
            audio: false,
            video: {
                facingMode: this.facingMode,
                width: { ideal: 1280, max: 1920 },
                height: { ideal: 720, max: 1080 }
            }
        };

        try {
            try {
                this.stream = await navigator.mediaDevices.getUserMedia(constraints);
            } catch (constraintErr) {
                if (constraintErr && (constraintErr.name === "OverconstrainedError" || constraintErr.name === "ConstraintNotSatisfiedError")) {
                    this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
                } else {
                    throw constraintErr;
                }
            }
            this.video.srcObject = this.stream;
            await new Promise((resolve) => {
                this.video.onloadedmetadata = () => {
                    this.video.play().catch(() => {});
                    resolve();
                };
            });
            return true;
        } catch (err) {
            console.warn("Camera access unavailable:", err?.name || err?.message || err);
            throw err;
        }
    }

    stopCamera() {
        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
            this.stream = null;
        }
        if (this.video) {
            this.video.srcObject = null;
        }
    }

    toggleCamera() {
        const nextMode = this.facingMode === "user" ? "environment" : "user";
        return this.startCamera(nextMode);
    }

    startTracking(callback) {
        this.onResultsCallback = callback;
        this.isRunning = true;
        this._renderLoop();
    }

    stopTracking() {
        this.isRunning = false;
    }

    _renderLoop() {
        if (!this.isRunning) return;

        if (this.video && this.video.readyState >= 2 && this.poseLandmarker) {
            if (this.video.currentTime !== this.lastVideoTime) {
                this.lastVideoTime = this.video.currentTime;
                const startTimeMs = performance.now();
                const results = this.poseLandmarker.detectForVideo(this.video, startTimeMs);

                let landmarks = null;
                if (results && results.landmarks && results.landmarks.length > 0) {
                    landmarks = results.landmarks[0];
                }

                let worldLandmarks = null;
                if (results && results.worldLandmarks && results.worldLandmarks.length > 0) {
                    worldLandmarks = results.worldLandmarks[0];
                }

                const aspectRatio = (this.video.videoWidth && this.video.videoHeight)
                    ? (this.video.videoWidth / this.video.videoHeight)
                    : (16 / 9);

                if (this.onResultsCallback) {
                    this.onResultsCallback({
                        landmarks: landmarks,
                        worldLandmarks: worldLandmarks,
                        aspectRatio: aspectRatio,
                        video: this.video,
                        facingMode: this.facingMode
                    });
                }
            }
        }

        requestAnimationFrame(() => this._renderLoop());
    }
}
