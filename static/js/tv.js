/**
 * Smart-TV Dashboard Client.
 * Renders abstract skeleton continuously on HTML5 canvas with real-time biometric HUD.
 * Manages video feed during calibration and hides it during workouts to conserve CPU.
 */
document.addEventListener("DOMContentLoaded", () => {
    let socket = null;
    if (typeof io !== "undefined") {
        socket = io({
            reconnection: true,
            reconnectionAttempts: Infinity,
            reconnectionDelay: 1000
        });
    }

    const canvas = document.getElementById("skeletonCanvas");
    const ctx = canvas.getContext("2d");
    const cameraPreview = document.getElementById("cameraPreview");

    const timerEl = document.getElementById("timerDisplay");
    const splitEl = document.getElementById("splitDisplay");
    const switchesEl = document.getElementById("switchesDisplay");
    const repEl = document.getElementById("repDisplay");
    const stateBadgeEl = document.getElementById("stateBadge");

    const camStatusDot = document.getElementById("camStatusDot");
    const camStatusText = document.getElementById("camStatusText");
    const canvasHint = document.getElementById("canvasHint");

    const idleCard = document.getElementById("idleCard");
    let tvStartBtn = document.getElementById("tvStartBtn");
    let tvStopBtn = document.getElementById("tvStopBtn");
    const counterContainer = document.getElementById("counterContainer");
    const summaryOverlay = document.getElementById("summaryOverlay");
    const summaryResetBtn = document.getElementById("summaryResetBtn");

    // Miami Vice Countdown & Label Elements
    const countdownOverlay = document.getElementById("countdownOverlay");
    const countdownNum = document.getElementById("countdownNum");
    const countdownCancel = document.getElementById("countdownCancel");
    const repsLabel = document.getElementById("repsLabel");
    let countdownInterval = null;

    // View Mode Toggle Elements (Instrument vs Avatar)
    const viewInstrumentBtn = document.getElementById("viewInstrumentBtn");
    const viewAvatarBtn = document.getElementById("viewAvatarBtn");
    let workoutViewMode = localStorage.getItem("workout_view_mode") || "instrument";

    // 60 FPS Render Loop State
    let targetSkeleton = null;
    let smoothSkeleton = null;
    let currentActiveArm = null;
    let currentLockedArm = null;
    let currentMetrics = null;
    let currentWorkoutActive = false;

    function updateTvViewModeUI(mode) {
        if (viewInstrumentBtn && viewAvatarBtn) {
            if (mode === "instrument") {
                viewInstrumentBtn.classList.add("active");
                viewAvatarBtn.classList.remove("active");
            } else {
                viewAvatarBtn.classList.add("active");
                viewInstrumentBtn.classList.remove("active");
            }
        }
    }

    function setTvViewMode(mode) {
        workoutViewMode = mode;
        localStorage.setItem("workout_view_mode", mode);
        updateTvViewModeUI(mode);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (mode === "instrument") {
            if (canvasHint) canvasHint.style.opacity = "0";
        }
        if (socket && socket.connected) {
            socket.emit("set_view_mode", { mode: mode });
        }
    }

    if (viewInstrumentBtn) {
        viewInstrumentBtn.addEventListener("click", () => setTvViewMode("instrument"));
    }
    if (viewAvatarBtn) {
        viewAvatarBtn.addEventListener("click", () => setTvViewMode("avatar"));
    }
    updateTvViewModeUI(workoutViewMode);

    if (!tvStartBtn && idleCard) {
        tvStartBtn = document.createElement("button");
        tvStartBtn.id = "tvStartBtn";
        tvStartBtn.className = "tv-start-btn";
        tvStartBtn.textContent = "⚡ WORKOUT STARTEN";
        const idleHint = idleCard.querySelector(".idle-hint");
        if (idleHint) {
            idleCard.insertBefore(tvStartBtn, idleHint);
        } else {
            idleCard.appendChild(tvStartBtn);
        }
    }
    if (!tvStopBtn && counterContainer) {
        tvStopBtn = document.createElement("button");
        tvStopBtn.id = "tvStopBtn";
        tvStopBtn.className = "tv-stop-btn";
        tvStopBtn.textContent = "STOPP / BEENDEN";
        counterContainer.appendChild(tvStopBtn);
    }

    const sumTotalEl = document.getElementById("sumTotal");
    const sumSplitEl = document.getElementById("sumSplit");
    const sumSwitchesEl = document.getElementById("sumSwitches");
    const sumPaceEl = document.getElementById("sumPace");

    let lastRepCount = 0;

    // --- Target Mode & Presets (Zeit vs. Reps) ---
    const timerLabel = document.getElementById("timerLabel");
    const tvModeTimeBtn = document.getElementById("tvModeTimeBtn");
    const tvModeRepsBtn = document.getElementById("tvModeRepsBtn");
    const tvPresetsContainer = document.getElementById("tvPresetsContainer");
    const tvManualInput = document.getElementById("tvManualInput");
    const tvManualUnit = document.getElementById("tvManualUnit");

    const TIME_PRESETS = [
        { label: "1m", value: 60 },
        { label: "1.5m", value: 90 },
        { label: "2m", value: 120 },
        { label: "2.5m", value: 150 },
        { label: "3m", value: 180 },
        { label: "3.5m", value: 210 },
        { label: "4m", value: 240 },
        { label: "4.5m", value: 270 },
        { label: "5m", value: 300 }
    ];

    const REPS_PRESETS = [
        { label: "30", value: 30 },
        { label: "40", value: 40 },
        { label: "50", value: 50 },
        { label: "60", value: 60 },
        { label: "70", value: 70 },
        { label: "80", value: 80 },
        { label: "90", value: 90 },
        { label: "100", value: 100 }
    ];

    let currentMode = "time";
    let currentTarget = 300;

    function renderTvPresets() {
        if (!tvPresetsContainer) return;
        tvPresetsContainer.innerHTML = "";
        const presets = currentMode === "time" ? TIME_PRESETS : REPS_PRESETS;

        presets.forEach(preset => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "tv-chip-btn";
            btn.textContent = preset.label;
            if (preset.value === currentTarget) {
                btn.classList.add("active");
            }

            btn.addEventListener("click", () => {
                currentTarget = preset.value;
                if (tvManualInput) {
                    tvManualInput.value = currentMode === "time" ? (preset.value / 60) : preset.value;
                }
                renderTvPresets();
                emitTvConfig();
            });

            tvPresetsContainer.appendChild(btn);
        });
    }

    function setTvMode(mode) {
        currentMode = mode;
        if (mode === "time") {
            if (tvModeTimeBtn) tvModeTimeBtn.classList.add("active");
            if (tvModeRepsBtn) tvModeRepsBtn.classList.remove("active");
            currentTarget = 300;
            if (tvManualInput) {
                tvManualInput.value = "5";
                tvManualInput.removeAttribute("max");
                tvManualInput.step = "0.5";
            }
            if (tvManualUnit) tvManualUnit.textContent = "Min";
            if (timerEl) timerEl.textContent = formatTime(300);
            if (timerLabel) timerLabel.textContent = "TIME REMAINING";
        } else {
            if (tvModeRepsBtn) tvModeRepsBtn.classList.add("active");
            if (tvModeTimeBtn) tvModeTimeBtn.classList.remove("active");
            currentTarget = 50;
            if (tvManualInput) {
                tvManualInput.value = "50";
                tvManualInput.max = "100";
                tvManualInput.step = "5";
            }
            if (tvManualUnit) tvManualUnit.textContent = "Reps";
            if (timerEl) timerEl.textContent = formatTime(0);
            if (timerLabel) timerLabel.textContent = "ELAPSED TIME";
            if (repEl) repEl.textContent = "0 / 50";
        }
        renderTvPresets();
        emitTvConfig();
    }

    if (tvModeTimeBtn) {
        tvModeTimeBtn.addEventListener("click", (e) => {
            e.preventDefault();
            setTvMode("time");
        });
    }

    if (tvModeRepsBtn) {
        tvModeRepsBtn.addEventListener("click", (e) => {
            e.preventDefault();
            setTvMode("reps");
        });
    }

    if (tvManualInput) {
        tvManualInput.addEventListener("input", () => {
            let val = parseFloat(tvManualInput.value) || 1;
            if (currentMode === "time") {
                currentTarget = Math.round(val * 60);
                if (timerEl) timerEl.textContent = formatTime(currentTarget);
            } else {
                val = Math.min(100, Math.max(1, Math.round(val)));
                currentTarget = val;
                if (repEl) repEl.textContent = `0 / ${currentTarget}`;
            }
            renderTvPresets();
            emitTvConfig();
        });

        tvManualInput.addEventListener("change", () => {
            if (currentMode === "reps") {
                let val = parseFloat(tvManualInput.value) || 1;
                val = Math.min(100, Math.max(1, Math.round(val)));
                tvManualInput.value = val;
                currentTarget = val;
                if (repEl) repEl.textContent = `0 / ${currentTarget}`;
                renderTvPresets();
                emitTvConfig();
            }
        });
    }

    function emitTvConfig() {
        if (socket && socket.connected) {
            socket.emit("configure_session", {
                mode: currentMode,
                target: currentTarget
            });
        }
    }

    function syncSessionConfig(session) {
        if (!session || !session.mode) return;
        const newMode = session.mode;
        let newTarget = newMode === "time" ? (session.target_seconds || 300) : (session.target_reps || 50);
        if (newMode === "reps") {
            newTarget = Math.min(100, newTarget);
        }

        if (document.activeElement !== tvManualInput) {
            const modeChanged = (currentMode !== newMode);
            const targetChanged = (currentTarget !== newTarget);

            if (modeChanged || targetChanged) {
                currentMode = newMode;
                currentTarget = newTarget;

                if (currentMode === "time") {
                    if (tvModeTimeBtn) tvModeTimeBtn.classList.add("active");
                    if (tvModeRepsBtn) tvModeRepsBtn.classList.remove("active");
                    if (tvManualInput) {
                        tvManualInput.value = (currentTarget / 60);
                        tvManualInput.removeAttribute("max");
                        tvManualInput.step = "0.5";
                    }
                    if (tvManualUnit) tvManualUnit.textContent = "Min";
                    if (timerLabel) timerLabel.textContent = "TIME REMAINING";
                } else {
                    if (tvModeRepsBtn) tvModeRepsBtn.classList.add("active");
                    if (tvModeTimeBtn) tvModeTimeBtn.classList.remove("active");
                    if (tvManualInput) {
                        tvManualInput.value = currentTarget;
                        tvManualInput.max = "100";
                        tvManualInput.step = "5";
                    }
                    if (tvManualUnit) tvManualUnit.textContent = "Reps";
                    if (timerLabel) timerLabel.textContent = "ELAPSED TIME";
                }
                renderTvPresets();
            }
        }
    }

    renderTvPresets();

    // Resize canvas dynamically to preserve coordinate space
    function resizeCanvas() {
        const rect = canvas.getBoundingClientRect();
        canvas.width = rect.width * window.devicePixelRatio;
        canvas.height = rect.height * window.devicePixelRatio;
    }
    window.addEventListener("resize", resizeCanvas);
    resizeCanvas();

    // Standard connections between MediaPipe 33 landmark indices
    const SKELETON_CONNECTIONS = [
        // Torso
        [11, 12], [11, 23], [12, 24], [23, 24],
        // Left Arm
        [11, 13], [13, 15],
        // Right Arm
        [12, 14], [14, 16],
        // Left Leg
        [23, 25], [25, 27],
        // Right Leg
        [24, 26], [26, 28]
    ];

    function formatTime(seconds) {
        const total = Math.max(0, Math.round(seconds));
        const mins = Math.floor(total / 60);
        const secs = total % 60;
        return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    // --- Vice City Dual-Dial Instrument & Positioning Radar ---
    let animLeftProgress = 0.0;
    let animRightProgress = 0.0;
    let animRadarX = 0.0;
    let animRadarY = 0.0;
    let animRadarDist = 0.25;
    let lastLockoutBurst = 0;

    function drawInstrument(landmarks, activeArm, lockedArm, metrics, isWorkoutActive) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (canvasHint) canvasHint.style.opacity = "0";

        const w = canvas.width;
        const h = canvas.height;
        const dpr = window.devicePixelRatio || 1;

        const cx = w / 2;
        const cy = h / 2;
        const R = Math.min(w, h) * 0.40;

        // Raw lockout progress from telemetry (0.0 to 1.0)
        const rawProgress = (metrics && metrics.lockout_progress !== undefined) ? Math.max(0, Math.min(1.0, metrics.lockout_progress)) : 0.0;

        // Route progress to active arm
        let targetL = 0.0;
        let targetR = 0.0;
        if (activeArm === "left") {
            targetL = rawProgress;
        } else if (activeArm === "right") {
            targetR = rawProgress;
        } else {
            if (lockedArm === "left") targetL = rawProgress;
            else if (lockedArm === "right") targetR = rawProgress;
            else if (rawProgress > 0.05) {
                targetL = (metrics.arm === "left") ? rawProgress : 0;
                targetR = (metrics.arm === "right") ? rawProgress : 0;
            }
        }

        // If counter state is BOTTOM or re-armed, anchor needles strictly at 6 o'clock
        if (metrics && (metrics.state === "BOTTOM" || metrics.state === "IDLE")) {
            targetL = 0.0;
            targetR = 0.0;
        }

        // 1. Rest & Lockout Anchor Deadbands
        // Eliminates resting hover tremor when arm is down (snaps cleanly to 6 o'clock)
        if (targetL < 0.08) targetL = 0.0;
        if (targetR < 0.08) targetR = 0.0;
        if (targetL > 0.96) targetL = 1.0;
        if (targetR > 0.96) targetR = 1.0;

        // 2. Dual-Regime Velocity-Adaptive Filter:
        // - At standstill (diff < 0.020): locks completely rigid, eliminating micro-sensor jitter.
        // - Active lift (diff > 0.10): snappy dynamic lerp up to 0.55 for zero perceptible latency.
        // - Intermediate motion: silky smooth progressive transition.
        function filterProgress(current, target) {
            const diff = target - current;
            const absDiff = Math.abs(diff);

            if (absDiff < 0.020) {
                return current; // Rigid standstill freeze
            }

            let factor;
            if (absDiff > 0.10) {
                factor = Math.min(0.55, 0.25 + absDiff * 1.8); // Ultra-responsive for active lifts
            } else {
                factor = 0.15; // Smooth cinematic damping for subtle adjustments
            }
            return current + diff * factor;
        }

        animLeftProgress = filterProgress(animLeftProgress, targetL);
        animRightProgress = filterProgress(animRightProgress, targetR);
        if (targetL === 0.0 && animLeftProgress < 0.03) animLeftProgress = 0.0;
        if (targetR === 0.0 && animRightProgress < 0.03) animRightProgress = 0.0;

        // Lockout burst detection
        const isLocked = (lockedArm !== null && lockedArm !== undefined) || (rawProgress >= 0.96);
        const now = Date.now();
        if (isLocked) {
            lastLockoutBurst = now;
        }
        const timeSinceLockout = now - lastLockoutBurst;
        const isBurstActive = (timeSinceLockout < 380);

        // --- 1. Athlete Camera Positioning Radar ---
        let midShX = 0.5;
        let midShY = 0.42;
        let shDist = 0.25;
        let hasPlayer = false;

        if (landmarks && landmarks.length >= 25) {
            const l_sh = landmarks[11];
            const r_sh = landmarks[12];
            if (l_sh && r_sh && (l_sh.v || 0) > 0.3 && (r_sh.v || 0) > 0.3) {
                // Mirrored coordinates (gym mirror orientation)
                const ml_sh_x = 1.0 - l_sh.x;
                const mr_sh_x = 1.0 - r_sh.x;
                midShX = (ml_sh_x + mr_sh_x) / 2;
                midShY = (l_sh.y + r_sh.y) / 2;
                shDist = Math.hypot(mr_sh_x - ml_sh_x, r_sh.y - l_sh.y);
                hasPlayer = true;
            }
        }

        // Normalized offset from ideal center (0.5, 0.42)
        const dxNorm = (midShX - 0.5) * 2.4;
        const dyNorm = (midShY - 0.42) * 2.4;

        // Radar position smoothing with deadband to freeze micro-tremor
        const targetRadarX = dxNorm;
        const targetRadarY = dyNorm;
        const radarDiff = Math.hypot(targetRadarX - animRadarX, targetRadarY - animRadarY);
        if (radarDiff > 0.035) {
            animRadarX += (targetRadarX - animRadarX) * 0.18;
            animRadarY += (targetRadarY - animRadarY) * 0.18;
        }
        animRadarDist += (shDist - animRadarDist) * 0.15;

        const smoothedDist = Math.hypot(animRadarX, animRadarY);
        const isOutOfBounds = !hasPlayer || (smoothedDist > 0.88) || (animRadarDist < 0.08) || (animRadarDist > 0.55);

        // --- 2. Dial Outer Bezel & Cockpit Glass (Vice City Theme) ---
        ctx.save();

        // Outer Neon Bezel Ring (Pink #FF2A85 or Out-of-bounds Amber #FF3366)
        const bezelColor = isOutOfBounds ? "#FF3366" : "#FF2A85";
        const bezelGlow = isOutOfBounds ? "rgba(255, 51, 102, 0.75)" : "rgba(255, 42, 133, 0.65)";

        ctx.shadowColor = bezelGlow;
        ctx.shadowBlur = isOutOfBounds ? 26 : 18;
        ctx.strokeStyle = bezelColor;
        ctx.lineWidth = 6 * dpr;

        ctx.beginPath();
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.stroke();

        // Cockpit Dark Glass Background Disc
        ctx.shadowBlur = 0;
        const glassGrad = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R);
        glassGrad.addColorStop(0, "rgba(14, 18, 30, 0.94)");
        glassGrad.addColorStop(0.7, "rgba(8, 10, 18, 0.96)");
        glassGrad.addColorStop(1, "rgba(5, 6, 12, 0.98)");
        ctx.fillStyle = glassGrad;
        ctx.fill();

        // Subtle Concentric Radar Grid Rings
        ctx.strokeStyle = "rgba(255, 42, 133, 0.12)";
        ctx.lineWidth = 1.2 * dpr;
        [0.32, 0.58, 0.82].forEach(fraction => {
            ctx.beginPath();
            ctx.arc(cx, cy, R * fraction, 0, Math.PI * 2);
            ctx.stroke();
        });

        // Cardinal Crosshair Lines
        ctx.strokeStyle = "rgba(255, 42, 133, 0.15)";
        ctx.beginPath();
        ctx.moveTo(cx - R * 0.95, cy);
        ctx.lineTo(cx - R * 0.35, cy);
        ctx.moveTo(cx + R * 0.35, cy);
        ctx.lineTo(cx + R * 0.95, cy);
        ctx.moveTo(cx, cy - R * 0.95);
        ctx.lineTo(cx, cy - R * 0.35);
        ctx.moveTo(cx, cy + R * 0.35);
        ctx.lineTo(cx, cy + R * 0.95);
        ctx.stroke();

        // Perimeter Dial Ticks (every 15 degrees)
        for (let deg = 0; deg < 360; deg += 15) {
            const rad = (deg * Math.PI) / 180;
            const isMajor = (deg % 90 === 0);
            const isSemi = (deg % 45 === 0);
            const tickLen = isMajor ? 14 * dpr : (isSemi ? 9 * dpr : 5 * dpr);
            const rOuter = R - 3 * dpr;
            const rInner = rOuter - tickLen;

            const cos = Math.cos(rad);
            const sin = Math.sin(rad);

            ctx.beginPath();
            ctx.moveTo(cx + cos * rInner, cy + sin * rInner);
            ctx.lineTo(cx + cos * rOuter, cy + sin * rOuter);
            ctx.strokeStyle = isMajor ? "#FF2A85" : (isSemi ? "rgba(255, 42, 133, 0.6)" : "rgba(255, 255, 255, 0.25)");
            ctx.lineWidth = (isMajor ? 2.5 : 1.2) * dpr;
            ctx.stroke();
        }

        // --- 3. Left & Right Gauge Tracks ---
        const trackR = R * 0.88;
        const trackWidth = 14 * dpr;

        // Dynamic Color: Cyan (#00F5D4) -> Electric Green (#00E676)
        function getProgressColor(prog) {
            const p = Math.max(0, Math.min(1, prog));
            const r = 0;
            const g = Math.round(245 - p * 15);
            const b = Math.round(212 - p * 94);
            return `rgb(${r}, ${g}, ${b})`;
        }

        // Draw Left Track Background Arc
        ctx.beginPath();
        ctx.arc(cx, cy, trackR, Math.PI / 2, (3 * Math.PI) / 2, false);
        ctx.strokeStyle = "rgba(0, 245, 212, 0.12)";
        ctx.lineWidth = trackWidth;
        ctx.lineCap = "round";
        ctx.stroke();

        // Draw Right Track Background Arc
        ctx.beginPath();
        ctx.arc(cx, cy, trackR, Math.PI / 2, -Math.PI / 2, true);
        ctx.strokeStyle = "rgba(0, 245, 212, 0.12)";
        ctx.lineWidth = trackWidth;
        ctx.stroke();

        // Draw Left Active Track Arc (from PI/2 counter-clockwise)
        if (animLeftProgress > 0.01) {
            const leftEndAngle = Math.PI / 2 + animLeftProgress * Math.PI;
            ctx.beginPath();
            ctx.arc(cx, cy, trackR, Math.PI / 2, leftEndAngle, false);
            const colL = getProgressColor(animLeftProgress);
            ctx.strokeStyle = colL;
            ctx.shadowColor = colL;
            ctx.shadowBlur = 18;
            ctx.lineWidth = trackWidth;
            ctx.stroke();
            ctx.shadowBlur = 0;
        }

        // Draw Right Active Track Arc (from PI/2 clockwise)
        if (animRightProgress > 0.01) {
            const rightEndAngle = Math.PI / 2 - animRightProgress * Math.PI;
            ctx.beginPath();
            ctx.arc(cx, cy, trackR, Math.PI / 2, rightEndAngle, true);
            const colR = getProgressColor(animRightProgress);
            ctx.strokeStyle = colR;
            ctx.shadowColor = colR;
            ctx.shadowBlur = 18;
            ctx.lineWidth = trackWidth;
            ctx.stroke();
            ctx.shadowBlur = 0;
        }

        // --- 4. Glowing Needles / Amplitude Balken (Pointers) ---
        const radarR = R * 0.30;
        const needleInnerR = radarR + 4 * dpr;
        const needleOuterR = R * 0.85;

        // Function to draw a prominent glowing bar with high-contrast core
        function drawNeedleBar(angle, progress, isActive, armColor) {
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            const xStart = cx + cos * needleInnerR;
            const yStart = cy + sin * needleInnerR;
            const xEnd = cx + cos * needleOuterR;
            const yEnd = cy + sin * needleOuterR;

            const barThickness = (isActive ? 13.0 : 9.0) * dpr;

            // 1. Neon Outer Glow Mantle
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(xStart, yStart);
            ctx.lineTo(xEnd, yEnd);
            ctx.strokeStyle = armColor;
            ctx.shadowColor = armColor;
            ctx.shadowBlur = isActive ? 24 : 16;
            ctx.lineWidth = barThickness;
            ctx.lineCap = "round";
            ctx.stroke();

            // 2. Bright Inner Core Beam for intense readability from across the room
            ctx.beginPath();
            ctx.moveTo(cx + cos * (needleInnerR + 2 * dpr), cy + sin * (needleInnerR + 2 * dpr));
            ctx.lineTo(cx + cos * (needleOuterR - 2 * dpr), cy + sin * (needleOuterR - 2 * dpr));
            ctx.strokeStyle = isActive ? "#FFFFFF" : "rgba(255, 255, 255, 0.75)";
            ctx.shadowBlur = 0;
            ctx.lineWidth = (isActive ? 4.0 : 3.0) * dpr;
            ctx.lineCap = "round";
            ctx.stroke();
            ctx.restore();
        }

        // Left Needle Bar:
        const angleL = Math.PI / 2 + animLeftProgress * Math.PI;
        const colL = getProgressColor(animLeftProgress);
        drawNeedleBar(angleL, animLeftProgress, (activeArm === "left"), colL);

        // Right Needle Bar:
        const angleR = Math.PI / 2 - animRightProgress * Math.PI;
        const colR = getProgressColor(animRightProgress);
        drawNeedleBar(angleR, animRightProgress, (activeArm === "right"), colR);

        // --- 5. Dial Hub & Labels (L & R) ---
        ctx.shadowBlur = 0;

        // Glowing "L" and "R" Indicators
        ctx.font = `bold ${Math.round(22 * dpr)}px 'Orbitron', sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        // "L" at 9 o'clock
        const isLeftActive = (activeArm === "left");
        ctx.fillStyle = isLeftActive ? colL : "rgba(0, 245, 212, 0.4)";
        if (isLeftActive) {
            ctx.shadowColor = colL;
            ctx.shadowBlur = 12;
        }
        ctx.fillText("L", cx - R * 0.72, cy);
        ctx.shadowBlur = 0;

        // "R" at 3 o'clock
        const isRightActive = (activeArm === "right");
        ctx.fillStyle = isRightActive ? colR : "rgba(0, 245, 212, 0.4)";
        if (isRightActive) {
            ctx.shadowColor = colR;
            ctx.shadowBlur = 12;
        }
        ctx.fillText("R", cx + R * 0.72, cy);
        ctx.shadowBlur = 0;

        // 12 o'clock Lockout Indicator Beacon / Burst
        const topX = cx;
        const topY = cy - R;
        if (isBurstActive) {
            const burstRatio = 1 - (timeSinceLockout / 380);
            ctx.beginPath();
            ctx.arc(topX, topY, (14 + (1 - burstRatio) * 22) * dpr, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(0, 230, 118, ${0.45 * burstRatio})`;
            ctx.shadowColor = "#00E676";
            ctx.shadowBlur = 25;
            ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(topX, topY, 8 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = isLocked ? "#00E676" : "#FF2A85";
        ctx.shadowColor = isLocked ? "#00E676" : "#FF2A85";
        ctx.shadowBlur = 15;
        ctx.fill();
        ctx.shadowBlur = 0;

        // 6 o'clock Rest / Armed Beacon
        const botX = cx;
        const botY = cy + R;
        const isArmed = (rawProgress < 0.15);
        ctx.beginPath();
        ctx.arc(botX, botY, 9 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = isArmed ? "#00F5D4" : "rgba(0, 245, 212, 0.3)";
        ctx.shadowColor = isArmed ? "#00F5D4" : "transparent";
        ctx.shadowBlur = 15;
        ctx.fill();
        ctx.shadowBlur = 0;

        // --- 6. Central Radar Reticle & Player Indicator ---
        ctx.beginPath();
        ctx.arc(cx, cy, radarR, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(4, 6, 12, 0.90)";
        ctx.strokeStyle = isOutOfBounds ? "rgba(255, 51, 102, 0.5)" : "rgba(255, 42, 133, 0.35)";
        ctx.lineWidth = 1.5 * dpr;
        ctx.fill();
        ctx.stroke();

        // Player Marker on Radar (GTA Vice City pink chevron)
        if (hasPlayer) {
            const maxOffset = radarR * 0.70;
            const px = cx + Math.max(-maxOffset, Math.min(maxOffset, animRadarX * radarR * 0.65));
            const py = cy + Math.max(-maxOffset, Math.min(maxOffset, animRadarY * radarR * 0.65));

            ctx.save();
            ctx.translate(px, py);

            ctx.beginPath();
            ctx.moveTo(0, -9 * dpr);
            ctx.lineTo(7 * dpr, 7 * dpr);
            ctx.lineTo(0, 3 * dpr);
            ctx.lineTo(-7 * dpr, 7 * dpr);
            ctx.closePath();

            ctx.fillStyle = isOutOfBounds ? "#FF3366" : "#FF2A85";
            ctx.shadowColor = isOutOfBounds ? "#FF3366" : "#FF2A85";
            ctx.shadowBlur = 12;
            ctx.fill();
            ctx.restore();
        } else {
            const pulse = (Math.sin(Date.now() / 200) + 1) / 2;
            ctx.beginPath();
            ctx.arc(cx, cy, (4 + pulse * 3) * dpr, 0, Math.PI * 2);
            ctx.fillStyle = "#FF3366";
            ctx.shadowColor = "#FF3366";
            ctx.shadowBlur = 12;
            ctx.fill();
        }

        // Out-of-bounds warning banner (positioned ABOVE center radar to avoid needle collision)
        if (isOutOfBounds) {
            ctx.font = `bold ${Math.round(15 * dpr)}px 'Rajdhani', sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillStyle = "#FF3366";
            ctx.shadowColor = "#FF3366";
            ctx.shadowBlur = 10;
            ctx.fillText("BITTE ZENTRIEREN", cx, cy - radarR - 18 * dpr);
            ctx.shadowBlur = 0;
        }

        ctx.restore();
    }

    function drawSkeleton(landmarks, activeArm, lockedArm, metrics, isWorkoutActive) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (!landmarks || landmarks.length < 25) {
            if (canvasHint) {
                canvasHint.style.opacity = "1";
                canvasHint.textContent = "Kamera-Ausrichtung: Bitte ganz ins Bild stellen";
            }
            return;
        }
        if (canvasHint) canvasHint.style.opacity = "0";

        const w = canvas.width;
        const h = canvas.height;
        const dpr = window.devicePixelRatio || 1;

        // Mirror landmarks horizontally (mirror mode: gym mirror view)
        const mirroredLandmarks = landmarks.map(lm => lm ? {
            x: 1.0 - lm.x,
            y: lm.y,
            z: lm.z,
            v: lm.v
        } : lm);

        // Key anatomical points
        const l_sh = mirroredLandmarks[11];
        const r_sh = mirroredLandmarks[12];
        const l_el = mirroredLandmarks[13];
        const r_el = mirroredLandmarks[14];
        const l_wr = mirroredLandmarks[15];
        const r_wr = mirroredLandmarks[16];
        let l_hip = mirroredLandmarks[23];
        let r_hip = mirroredLandmarks[24];
        const l_knee = mirroredLandmarks[25];
        const r_knee = mirroredLandmarks[26];
        const l_ank = mirroredLandmarks[27];
        const r_ank = mirroredLandmarks[28];

        if (!l_sh || !r_sh) return;

        // 1. TOPOLOGICAL LATERAL SORTING:
        // Guarantees screen_left is ALWAYS strictly to the left of screen_right!
        // Biological invariant: left and right contours can never cross (0% crossing lines).
        const sh1 = { x: l_sh.x * w, y: l_sh.y * h, v: l_sh.v };
        const sh2 = { x: r_sh.x * w, y: r_sh.y * h, v: r_sh.v };
        const pt_sh_l = (sh1.x < sh2.x) ? sh1 : sh2;
        const pt_sh_r = (sh1.x < sh2.x) ? sh2 : sh1;

        const shDist = Math.hypot(pt_sh_r.x - pt_sh_l.x, pt_sh_r.y - pt_sh_l.y);
        const midShX = (pt_sh_l.x + pt_sh_r.x) / 2;
        const midShY = (pt_sh_l.y + pt_sh_r.y) / 2;

        // Hip sorting & Close-up portrait fallback:
        // If athlete is seated or close-up (hips/knees not in camera frame), synthesize stable hips strictly aligned below shoulders
        const hasVisibleHips = (l_hip && r_hip && l_hip.y < 0.88 && r_hip.y < 0.88 && (l_hip.v || 0) > 0.40 && (r_hip.v || 0) > 0.40);
        let pt_hip_l, pt_hip_r;

        if (hasVisibleHips) {
            const h1 = { x: l_hip.x * w, y: l_hip.y * h, v: l_hip.v };
            const h2 = { x: r_hip.x * w, y: r_hip.y * h, v: r_hip.v };
            pt_hip_l = (h1.x < h2.x) ? h1 : h2;
            pt_hip_r = (h1.x < h2.x) ? h2 : h1;
        } else {
            const synthLength = Math.max(shDist * 1.35, Math.min(h * 0.40, shDist * 1.6));
            const synthY = Math.min(h - 35 * dpr, midShY + synthLength);
            pt_hip_l = {
                x: pt_sh_l.x + (midShX - pt_sh_l.x) * 0.15,
                y: synthY,
                v: 1.0
            };
            pt_hip_r = {
                x: pt_sh_r.x + (midShX - pt_sh_r.x) * 0.15,
                y: synthY,
                v: 1.0
            };
        }

        const midHipX = (pt_hip_l.x + pt_hip_r.x) / 2;
        const midHipY = (pt_hip_l.y + pt_hip_r.y) / 2;

        // --- 1. Synthwave Projection Pedestal (FIXED TO THE FLOOR) ---
        // Always grounded at bottom of canvas, never floating across the chest!
        const pedestalX = midShX;
        const pedestalY = h - 26 * dpr;
        const pedRadiusX = Math.min(w * 0.44, Math.max(90 * dpr, shDist * 1.15));
        const pedRadiusY = pedRadiusX * 0.24;

        ctx.save();
        // Outer concentric glow ring
        ctx.beginPath();
        ctx.ellipse(pedestalX, pedestalY, pedRadiusX, pedRadiusY, 0, 0, 2 * Math.PI);
        ctx.strokeStyle = "rgba(124, 77, 255, 0.45)";
        ctx.lineWidth = 2 * dpr;
        ctx.shadowColor = "rgba(124, 77, 255, 0.7)";
        ctx.shadowBlur = 12;
        ctx.stroke();

        // Inner glowing core ring
        ctx.beginPath();
        ctx.ellipse(pedestalX, pedestalY, pedRadiusX * 0.55, pedRadiusY * 0.55, 0, 0, 2 * Math.PI);
        ctx.strokeStyle = "rgba(0, 229, 255, 0.6)";
        ctx.lineWidth = 1.8 * dpr;
        ctx.shadowColor = "rgba(0, 229, 255, 0.85)";
        ctx.shadowBlur = 10;
        ctx.stroke();

        // Radial perspective grid ticks
        ctx.shadowBlur = 0;
        ctx.strokeStyle = "rgba(0, 229, 255, 0.25)";
        ctx.lineWidth = 1 * dpr;
        for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) {
            const rx1 = pedestalX + Math.cos(angle) * (pedRadiusX * 0.55);
            const ry1 = pedestalY + Math.sin(angle) * (pedRadiusY * 0.55);
            const rx2 = pedestalX + Math.cos(angle) * (pedRadiusX * 1.05);
            const ry2 = pedestalY + Math.sin(angle) * (pedRadiusY * 1.05);
            ctx.beginPath();
            ctx.moveTo(rx1, ry1);
            ctx.lineTo(rx2, ry2);
            ctx.stroke();
        }
        ctx.restore();

        // --- Helper: Draw Volumetric Hologram Limb Mesh with Wireframe Ribs ---
        function drawCyberLimb(p1, p2, width1, width2, isLocked, isActive, numRibs = 3) {
            if (!p1 || !p2 || (p1.v !== undefined && p1.v < 0.20) || (p2.v !== undefined && p2.v < 0.12)) return;
            const x1 = p1.x * (p1.x <= 1.05 ? w : 1);
            const y1 = p1.y * (p1.y <= 1.05 ? h : 1);
            const x2 = p2.x * (p2.x <= 1.05 ? w : 1);
            const y2 = p2.y * (p2.y <= 1.05 ? h : 1);
            const dx = x2 - x1, dy = y2 - y1;
            const len = Math.hypot(dx, dy);
            if (len < 5) return;

            const nx = (-dy / len);
            const ny = (dx / len);

            const c1_l = { x: x1 + nx * width1, y: y1 + ny * width1 };
            const c1_r = { x: x1 - nx * width1, y: y1 - ny * width1 };
            const c2_l = { x: x2 + nx * width2, y: y2 + ny * width2 };
            const c2_r = { x: x2 - nx * width2, y: y2 - ny * width2 };

            ctx.save();
            const isFaint = (p2.v !== undefined && p2.v < 0.25);
            if (isFaint) {
                ctx.globalAlpha = 0.45;
            }

            ctx.beginPath();
            ctx.moveTo(c1_l.x, c1_l.y);
            ctx.lineTo(c2_l.x, c2_l.y);
            ctx.lineTo(c2_r.x, c2_r.y);
            ctx.lineTo(c1_r.x, c1_r.y);
            ctx.closePath();

            if (isLocked) {
                ctx.fillStyle = "rgba(0, 230, 118, 0.22)";
                ctx.strokeStyle = "#00E676";
                ctx.lineWidth = 3.5 * dpr;
                ctx.shadowColor = "rgba(0, 230, 118, 0.9)";
                ctx.shadowBlur = 18;
            } else if (isActive) {
                ctx.fillStyle = "rgba(0, 229, 255, 0.18)";
                ctx.strokeStyle = "#00E5FF";
                ctx.lineWidth = 2.8 * dpr;
                ctx.shadowColor = "rgba(0, 229, 255, 0.75)";
                ctx.shadowBlur = 12;
            } else {
                ctx.fillStyle = isWorkoutActive ? "rgba(0, 229, 255, 0.04)" : "rgba(0, 229, 255, 0.08)";
                ctx.strokeStyle = isWorkoutActive ? "rgba(0, 229, 255, 0.35)" : "rgba(0, 229, 255, 0.65)";
                ctx.lineWidth = 1.8 * dpr;
                ctx.shadowColor = "rgba(0, 229, 255, 0.3)";
                ctx.shadowBlur = 4;
            }
            ctx.fill();
            ctx.stroke();

            // Internal Hologram Wireframe Ribs (Cross-sections)
            ctx.shadowBlur = 0;
            ctx.lineWidth = 1.2 * dpr;
            ctx.strokeStyle = isLocked ? "rgba(0, 230, 118, 0.7)" : (isActive ? "rgba(0, 229, 255, 0.6)" : "rgba(0, 229, 255, 0.3)");
            for (let k = 1; k <= numRibs; k++) {
                const t = k / (numRibs + 1);
                const rx_l = c1_l.x + (c2_l.x - c1_l.x) * t;
                const ry_l = c1_l.y + (c2_l.y - c1_l.y) * t;
                const rx_r = c1_r.x + (c2_r.x - c1_r.x) * t;
                const ry_r = c1_r.y + (c2_r.y - c1_r.y) * t;

                ctx.beginPath();
                ctx.moveTo(rx_l, ry_l);
                ctx.lineTo(rx_r, ry_r);
                ctx.stroke();
            }

            // Central axial bone conduit
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.strokeStyle = isLocked ? "#FFFFFF" : (isActive ? "rgba(255, 255, 255, 0.9)" : "rgba(255, 255, 255, 0.35)");
            ctx.lineWidth = 1.2 * dpr;
            ctx.stroke();
            ctx.restore();
        }

        // State detection for arms
        const isLeftActive = (activeArm === "left");
        const isRightActive = (activeArm === "right");
        const isLeftLocked = (lockedArm === "left");
        const isRightLocked = (lockedArm === "right");

        // --- 2. Sci-Fi Hologram Emitter Beams (Floor Pedestal to Pelvis) ---
        // Projection rays anchor the floating cyber-torso to the Synthwave pedestal
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pt_hip_l.x, pt_hip_l.y);
        ctx.lineTo(pedestalX - pedRadiusX * 0.55, pedestalY);
        ctx.moveTo(pt_hip_r.x, pt_hip_r.y);
        ctx.lineTo(pedestalX + pedRadiusX * 0.55, pedestalY);
        ctx.moveTo(midHipX, midHipY);
        ctx.lineTo(pedestalX, pedestalY);
        ctx.strokeStyle = "rgba(0, 229, 255, 0.16)";
        ctx.lineWidth = 1.2 * dpr;
        ctx.setLineDash([4 * dpr, 6 * dpr]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Glowing Pelvic Base Emitter Bracket
        ctx.beginPath();
        ctx.moveTo(pt_hip_l.x - 6 * dpr, pt_hip_l.y);
        ctx.lineTo(pt_hip_r.x + 6 * dpr, pt_hip_r.y);
        ctx.strokeStyle = "rgba(0, 229, 255, 0.75)";
        ctx.lineWidth = 3 * dpr;
        ctx.shadowColor = "rgba(0, 229, 255, 0.85)";
        ctx.shadowBlur = 10;
        ctx.stroke();
        ctx.restore();

        // --- 3. Draw Volumetric Torso Mesh (STRICTLY TOPOLOGIZED) ---
        ctx.save();
        // Athletic tapered waist
        const waistL_x = pt_sh_l.x * 0.45 + pt_hip_l.x * 0.55 + (midShX - pt_sh_l.x) * 0.08;
        const waistL_y = pt_sh_l.y * 0.45 + pt_hip_l.y * 0.55;
        const waistR_x = pt_sh_r.x * 0.45 + pt_hip_r.x * 0.55 + (midShX - pt_sh_r.x) * 0.08;
        const waistR_y = pt_sh_r.y * 0.45 + pt_hip_r.y * 0.55;

        // Torso Outer Contour: Guaranteed strictly non-crossing
        ctx.beginPath();
        ctx.moveTo(pt_sh_l.x, pt_sh_l.y);
        ctx.lineTo(pt_sh_r.x, pt_sh_r.y);
        ctx.lineTo(waistR_x, waistR_y);
        ctx.lineTo(pt_hip_r.x, pt_hip_r.y);
        ctx.lineTo(pt_hip_l.x, pt_hip_l.y);
        ctx.lineTo(waistL_x, waistL_y);
        ctx.closePath();

        ctx.fillStyle = "rgba(0, 229, 255, 0.07)";
        ctx.strokeStyle = isWorkoutActive ? "rgba(0, 229, 255, 0.45)" : "rgba(0, 229, 255, 0.75)";
        ctx.lineWidth = 2.2 * dpr;
        ctx.shadowColor = "rgba(0, 229, 255, 0.4)";
        ctx.shadowBlur = 6;
        ctx.fill();
        ctx.stroke();

        // Torso Internal Hologram Cross-Ribs (Pectorals, Solar Plexus, Abs)
        ctx.shadowBlur = 0;
        ctx.lineWidth = 1.2 * dpr;
        ctx.strokeStyle = "rgba(0, 229, 255, 0.28)";
        [0.28, 0.55, 0.78].forEach(t => {
            const lx = pt_sh_l.x + (pt_hip_l.x - pt_sh_l.x) * t;
            const ly = pt_sh_l.y + (pt_hip_l.y - pt_sh_l.y) * t;
            const rx = pt_sh_r.x + (pt_hip_r.x - pt_sh_r.x) * t;
            const ry = pt_sh_r.y + (pt_hip_r.y - pt_sh_r.y) * t;
            ctx.beginPath();
            ctx.moveTo(lx, ly);
            ctx.lineTo(rx, ry);
            ctx.stroke();
        });

        // Glowing Spine / Sternum Central Axis
        ctx.beginPath();
        ctx.moveTo(midShX, midShY);
        ctx.lineTo(midHipX, midHipY);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
        ctx.lineWidth = 1.5 * dpr;
        ctx.stroke();
        ctx.restore();

        // Rigid Forward Kinematics (FK) for Arms:
        // Human skeletal bones (Humerus and Radius/Ulna) are anatomically rigid and invariable.
        // Anchoring bone lengths strictly to shoulder width and torso height guarantees:
        // 1. Arms can NEVER stretch across the screen or shrink into stubs (0% accordion effect).
        // 2. 100% physically invariant lengths at rest and in motion.
        // 3. Joint angles (Shoulder/Elbow) are 100% preserved for accurate lockout detection.
        const torsoHeight = Math.hypot(midHipX - midShX, midHipY - midShY);
        const rawBodyScale = Math.max(shDist, (torsoHeight || 0) * 0.68);
        if (!window._stableBodyScale) window._stableBodyScale = rawBodyScale;
        window._stableBodyScale += (rawBodyScale - window._stableBodyScale) * 0.15;
        // Bound refDist so close-up camera standing/sitting does not blow up arm lengths beyond viewport
        const refDist = Math.min(h * 0.42, window._stableBodyScale);

        function computeRigidArm(sh, el, wr, side) {
            if (!sh || !el) return { el, wr };
            const sx = sh.x * (sh.x <= 1.05 ? w : 1);
            const sy = sh.y * (sh.y <= 1.05 ? h : 1);
            const ex = el.x * (el.x <= 1.05 ? w : 1);
            const ey = el.y * (el.y <= 1.05 ? h : 1);

            // Anatomical bone lengths (Humerus ~85% biacromial breadth, Forearm ~85% of Upper Arm)
            const L_upper = Math.min(h * 0.36, Math.max(35 * dpr, refDist * 0.85));
            const L_forearm = Math.min(h * 0.32, L_upper * 0.85); // Strict anthropometric forearm ratio

            const elVis = el.v !== undefined ? el.v : 1.0;
            const wrVis = wr && wr.v !== undefined ? wr.v : 1.0;

            // 1. Upper Arm Direction Vector (Shoulder -> Elbow)
            const dx1 = ex - sx;
            const dy1 = ey - sy;
            const dist1 = Math.hypot(dx1, dy1);

            let u1x, u1y;
            if (dist1 > 4 * dpr && elVis >= 0.35) {
                u1x = dx1 / dist1;
                u1y = dy1 / dist1;
            } else {
                const lateralSign = (side === "left" ? -1 : 1);
                u1x = lateralSign * 0.2;
                u1y = 0.98;
            }

            const rigid_ex = sx + u1x * L_upper;
            const rigid_ey = sy + u1y * L_upper;

            // 2. Forearm Direction Vector (Elbow -> Wrist)
            let u2x, u2y;
            if (wr && wr.x !== undefined && wr.y !== undefined) {
                const wx = wr.x * (wr.x <= 1.05 ? w : 1);
                const wy = wr.y * (wr.y <= 1.05 ? h : 1);
                const dx2 = wx - ex;
                const dy2 = wy - ey;
                const dist2 = Math.hypot(dx2, dy2);
                if (dist2 > 4 * dpr) {
                    u2x = dx2 / dist2;
                    u2y = dy2 / dist2;
                } else {
                    u2x = u1x;
                    u2y = u1y;
                }
            } else {
                u2x = u1x;
                u2y = u1y;
            }

            // Hallucination Guard:
            // If upper arm is hanging down (u1y > 0.35), but MediaPipe hallucinates forearm straight UP (u2y < -0.25)
            // with low/moderate confidence (wrVis < 0.65), this is an impossible backward ceiling hallucination!
            const isCeilingHallucination = (u1y > 0.35 && u2y < -0.25 && wrVis < 0.65);
            if (wrVis < 0.35 || isCeilingHallucination) {
                // Natural rest: forearm follows upper arm or hangs gently down
                u2x = u1x * 0.6 + (side === "left" ? -0.1 : 0.1);
                u2y = Math.max(0.85, u1y);
                const norm2 = Math.hypot(u2x, u2y);
                u2x /= norm2;
                u2y /= norm2;
            }

            const rigid_wx = rigid_ex + u2x * L_forearm;
            const rigid_wy = rigid_ey + u2y * L_forearm;

            return {
                el: {
                    x: rigid_ex / w,
                    y: rigid_ey / h,
                    z: el.z !== undefined ? el.z : 0,
                    v: elVis
                },
                wr: {
                    x: rigid_wx / w,
                    y: rigid_wy / h,
                    z: wr && wr.z !== undefined ? wr.z : 0,
                    v: isCeilingHallucination ? 0.3 : wrVis
                }
            };
        }

        const leftArm = computeRigidArm(l_sh, l_el, l_wr, "left");
        const rightArm = computeRigidArm(r_sh, r_el, r_wr, "right");

        const rigid_l_el = leftArm.el;
        const rigid_l_wr = leftArm.wr;
        const rigid_r_el = rightArm.el;
        const rigid_r_wr = rightArm.wr;

        // --- 4. Draw Arms (Upper Arm & Forearm) ---
        // Left Arm (11 -> 13 -> 15)
        drawCyberLimb(l_sh, rigid_l_el, 15 * dpr, 11 * dpr, isLeftLocked, isLeftActive, 3);
        drawCyberLimb(rigid_l_el, rigid_l_wr, 11 * dpr, 8 * dpr, isLeftLocked, isLeftActive, 3);

        // Right Arm (12 -> 14 -> 16)
        drawCyberLimb(r_sh, rigid_r_el, 15 * dpr, 11 * dpr, isRightLocked, isRightActive, 3);
        drawCyberLimb(rigid_r_el, rigid_r_wr, 11 * dpr, 8 * dpr, isRightLocked, isRightActive, 3);

        // --- 5. Draw Holographic Head & Anatomical Trapezius / Clavicle ---
        const targetRadius = Math.max(18 * dpr, shDist * 0.23);
        if (!window._stableHeadRadius) window._stableHeadRadius = targetRadius;
        window._stableHeadRadius += (targetRadius - window._stableHeadRadius) * 0.05;
        const headRadius = window._stableHeadRadius;

        const targetHeadX = midShX;
        const targetHeadY = midShY - headRadius * 1.5;
        if (window._stableHeadX === undefined) {
            window._stableHeadX = targetHeadX;
            window._stableHeadY = targetHeadY;
        } else {
            const hDist = Math.hypot(targetHeadX - window._stableHeadX, targetHeadY - window._stableHeadY);
            if (hDist > 3.0 * dpr) {
                window._stableHeadX += (targetHeadX - window._stableHeadX) * 0.18;
                window._stableHeadY += (targetHeadY - window._stableHeadY) * 0.18;
            }
        }

        const headX = window._stableHeadX;
        const headY = window._stableHeadY;

        ctx.save();
        // Anatomical Trapezius slope (from skull base to shoulder points)
        // Never cuts into face or chin!
        ctx.beginPath();
        ctx.moveTo(headX - headRadius * 0.40, headY + headRadius * 0.85);
        ctx.lineTo(pt_sh_l.x, pt_sh_l.y);
        ctx.moveTo(headX + headRadius * 0.40, headY + headRadius * 0.85);
        ctx.lineTo(pt_sh_r.x, pt_sh_r.y);
        ctx.strokeStyle = "rgba(0, 229, 255, 0.55)";
        ctx.lineWidth = 2 * dpr;
        ctx.stroke();

        // Clavicle Collarbone V-Notch (Clavicle arch)
        const jugularY = midShY + 8 * dpr;
        ctx.beginPath();
        ctx.moveTo(pt_sh_l.x, pt_sh_l.y);
        ctx.lineTo(midShX, jugularY);
        ctx.lineTo(pt_sh_r.x, pt_sh_r.y);
        ctx.strokeStyle = "rgba(0, 229, 255, 0.4)";
        ctx.lineWidth = 1.5 * dpr;
        ctx.stroke();

        // Outer Head Contour
        ctx.beginPath();
        ctx.arc(headX, headY, headRadius, 0, 2 * Math.PI);
        ctx.fillStyle = "rgba(0, 229, 255, 0.08)";
        ctx.strokeStyle = isWorkoutActive ? "rgba(0, 229, 255, 0.55)" : "rgba(0, 229, 255, 0.85)";
        ctx.lineWidth = 2.2 * dpr;
        ctx.shadowColor = "rgba(0, 229, 255, 0.6)";
        ctx.shadowBlur = 8;
        ctx.fill();
        ctx.stroke();

        // Visor Strip
        ctx.beginPath();
        ctx.moveTo(headX - headRadius * 0.75, headY - headRadius * 0.08);
        ctx.lineTo(headX + headRadius * 0.75, headY - headRadius * 0.08);
        ctx.strokeStyle = "#00E5FF";
        ctx.lineWidth = 3.5 * dpr;
        ctx.shadowColor = "#00E5FF";
        ctx.shadowBlur = 10;
        ctx.stroke();

        // Meridian tech line
        ctx.beginPath();
        ctx.moveTo(headX, headY - headRadius * 0.95);
        ctx.lineTo(headX, headY + headRadius * 0.95);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
        ctx.lineWidth = 1.2 * dpr;
        ctx.shadowBlur = 0;
        ctx.stroke();
        ctx.restore();

        // --- 6. Glowing Articulated Joint Tech-Nodes & Deltoid Shoulder Caps ---
        const TECH_JOINTS = [
            { pt: l_sh, isWr: false, isSh: true,  isAct: isLeftActive, isLck: isLeftLocked },
            { pt: r_sh, isWr: false, isSh: true,  isAct: isRightActive, isLck: isRightLocked },
            { pt: rigid_l_el, isWr: false, isSh: false, isAct: isLeftActive, isLck: isLeftLocked },
            { pt: rigid_r_el, isWr: false, isSh: false, isAct: isRightActive, isLck: isRightLocked },
            { pt: rigid_l_wr, isWr: true,  isSh: false, isAct: isLeftActive, isLck: isLeftLocked },
            { pt: rigid_r_wr, isWr: true,  isSh: false, isAct: isRightActive, isLck: isRightLocked }
        ];

        TECH_JOINTS.forEach(j => {
            const pt = j.pt;
            if (!pt || (pt.v !== undefined && pt.v < 0.25)) return;

            const px = pt.x * (pt.x <= 1.05 ? w : 1);
            const py = pt.y * (pt.y <= 1.05 ? h : 1);
            const nodeRadius = j.isWr ? (8 * dpr) : (j.isSh ? (6.5 * dpr) : (4.5 * dpr));

            ctx.save();
            // Deltoid shoulder cap ring
            if (j.isSh) {
                ctx.beginPath();
                ctx.arc(px, py, nodeRadius * 1.6, 0, 2 * Math.PI);
                ctx.strokeStyle = j.isLck ? "rgba(0, 230, 118, 0.6)" : (j.isAct ? "rgba(0, 229, 255, 0.6)" : "rgba(0, 229, 255, 0.25)");
                ctx.lineWidth = 1.2 * dpr;
                ctx.stroke();
            }

            ctx.beginPath();
            ctx.arc(px, py, nodeRadius, 0, 2 * Math.PI);

            if (j.isLck) {
                ctx.fillStyle = "#00E676";
                ctx.strokeStyle = "#FFFFFF";
                ctx.lineWidth = 2 * dpr;
                ctx.shadowColor = "#00E676";
                ctx.shadowBlur = 15;
            } else if (j.isAct) {
                ctx.fillStyle = "#00E5FF";
                ctx.strokeStyle = "#FFFFFF";
                ctx.lineWidth = 1.8 * dpr;
                ctx.shadowColor = "#00E5FF";
                ctx.shadowBlur = 10;
            } else {
                ctx.fillStyle = "rgba(0, 229, 255, 0.7)";
                ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
                ctx.lineWidth = 1 * dpr;
                ctx.shadowColor = "rgba(0, 229, 255, 0.4)";
                ctx.shadowBlur = 4;
            }
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        });

    }

    function triggerRepFlash() {
        repEl.classList.remove("rep-flash");
        void repEl.offsetWidth; // Force reflow
        repEl.classList.add("rep-flash");
        setTimeout(() => {
            repEl.classList.remove("rep-flash");
        }, 300);
    }

    if (summaryResetBtn) {
        summaryResetBtn.addEventListener("click", () => {
            if (socket) socket.emit("reset_session");
        });
    }

    function startCountdown() {
        if (countdownInterval !== null || currentWorkoutActive) return;
        countdownRemaining = 5;
        if (countdownNum) countdownNum.textContent = "5";
        if (countdownOverlay) countdownOverlay.style.display = "flex";

        if (socket) socket.emit("start_countdown");

        countdownInterval = setInterval(() => {
            countdownRemaining--;
            if (countdownRemaining > 0) {
                if (countdownNum) countdownNum.textContent = String(countdownRemaining);
            } else {
                stopCountdown(false);
                if (socket) socket.emit("start_session");
            }
        }, 1000);
    }

    function stopCountdown(emitCancel = true) {
        if (countdownInterval !== null) {
            clearInterval(countdownInterval);
            countdownInterval = null;
        }
        if (countdownOverlay) countdownOverlay.style.display = "none";
        if (emitCancel && socket) {
            socket.emit("cancel_countdown");
        }
    }

    if (countdownOverlay) {
        countdownOverlay.addEventListener("click", () => {
            stopCountdown(true);
        });
    }
    if (countdownCancel) {
        countdownCancel.addEventListener("click", (e) => {
            e.stopPropagation();
            stopCountdown(true);
        });
    }

    if (tvStartBtn) {
        tvStartBtn.addEventListener("click", () => {
            startCountdown();
        });
    }

    if (tvStopBtn) {
        tvStopBtn.addEventListener("click", () => {
            stopCountdown(true);
            if (socket) socket.emit("stop_session");
        });
    }

    // Keyboard shortcuts for TV display:
    // [Space] or [Enter] -> Start 5s Countdown / Stop Workout
    // [Escape] or [R] -> Cancel Countdown / Reset
    document.addEventListener("keydown", (e) => {
        if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
        if (e.code === "Space" || e.key === " " || e.key === "Enter") {
            e.preventDefault();
            if (countdownInterval !== null) {
                stopCountdown(true);
            } else if (currentWorkoutActive) {
                if (socket) socket.emit("stop_session");
            } else {
                startCountdown();
            }
        } else if (e.key === "Escape" || e.key === "r" || e.key === "R") {
            if (countdownInterval !== null) {
                stopCountdown(true);
            } else if (socket) {
                socket.emit("reset_session");
            }
        }
    });

    if (socket) {
        socket.on("reload_tv", () => {
            window.location.reload();
        });

        socket.on("view_mode_changed", (data) => {
            if (data && data.mode) {
                workoutViewMode = data.mode;
                localStorage.setItem("workout_view_mode", workoutViewMode);
                updateTvViewModeUI(workoutViewMode);
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                if (workoutViewMode === "instrument") {
                    if (canvasHint) canvasHint.style.opacity = "0";
                }
            }
        });

        socket.on("countdown_started", () => {
            if (countdownInterval === null && !currentWorkoutActive) {
                countdownRemaining = 5;
                if (countdownNum) countdownNum.textContent = "5";
                if (countdownOverlay) countdownOverlay.style.display = "flex";
                countdownInterval = setInterval(() => {
                    countdownRemaining--;
                    if (countdownRemaining > 0) {
                        if (countdownNum) countdownNum.textContent = String(countdownRemaining);
                    } else {
                        stopCountdown(false);
                    }
                }, 1000);
            }
        });

        socket.on("connect", () => {
            renderTvPresets();
        });

        socket.on("session_update", (sessionData) => {
            syncSessionConfig(sessionData);
        });

        socket.on("countdown_cancelled", () => {
            stopCountdown(false);
        });

        socket.on("session_started", () => {
            stopCountdown(false);
            idleCard.style.display = "none";
            counterContainer.style.display = "flex";
            summaryOverlay.style.display = "none";
            cameraPreview.style.opacity = "0";
            stateBadgeEl.textContent = "AKTIV";
        });

        socket.on("session_reset", () => {
            stopCountdown(false);
            idleCard.style.display = "flex";
            counterContainer.style.display = "none";
            summaryOverlay.style.display = "none";
            stateBadgeEl.textContent = "BEREIT";
            repEl.textContent = "0";
            splitEl.innerHTML = "<span>L 0</span> &nbsp;|&nbsp; <span>R 0</span>";
            switchesEl.textContent = "0 SW";
        });

        // Telemetry Stream Handler (10-15 FPS)
        socket.on("telemetry", (data) => {
            const session = data.session || {};
            const reps = data.reps || { total: 0, left: 0, right: 0, hand_switches: 0 };
            const metrics = data.metrics || {};
            const status = session.status || "idle";
            const isWorkoutActive = (status === "running" || status === "paused");

            // Camera status pill (if present in DOM)
            if (camStatusDot && camStatusText) {
                if (data.camera_connected) {
                    camStatusDot.className = "status-dot online";
                    camStatusText.textContent = "Kamera aktiv";
                } else {
                    camStatusDot.className = "status-dot";
                    camStatusText.textContent = "Kamera sucht...";
                }
            }

            // Real Camera Preview Handling: visible ONLY during idle calibration mode
            if (status === "idle") {
                if (data.preview_image) {
                    cameraPreview.src = data.preview_image;
                    cameraPreview.style.opacity = "0.7";
                }
                idleCard.style.display = "flex";
                counterContainer.style.display = "none";
                summaryOverlay.style.display = "none";
                syncSessionConfig(session);
            } else if (status === "finished") {
                cameraPreview.style.opacity = "0";
                idleCard.style.display = "none";
                counterContainer.style.display = "none";
                summaryOverlay.style.display = "flex";

                sumTotalEl.textContent = reps.total;
                sumSplitEl.textContent = `L ${reps.left} | R ${reps.right}`;
                sumSwitchesEl.textContent = `${reps.hand_switches} Switches`;
                sumPaceEl.textContent = `${session.rpm || 0} RPM`;
            } else {
                cameraPreview.style.opacity = "0";
                idleCard.style.display = "none";
                counterContainer.style.display = "flex";
                summaryOverlay.style.display = "none";
            }

            // Timer Display
            const timeToShow = session.mode === "time" ? session.remaining_seconds : session.elapsed_seconds;
            timerEl.textContent = formatTime(timeToShow);
            if (timerLabel) {
                timerLabel.textContent = session.mode === "time" ? "TIME REMAINING" : "ELAPSED TIME";
            }

            // Rep Number & Flash Trigger
            if (reps.total > lastRepCount || data.event === "rep") {
                triggerRepFlash();
            }
            lastRepCount = reps.total;
            if (repsLabel) {
                if (session.mode === "reps") {
                    repsLabel.textContent = "REPS / TOTAL";
                } else {
                    repsLabel.textContent = "REPS";
                }
            }
            if (session.mode === "reps") {
                repEl.textContent = `${reps.total} / ${session.target_reps || 100}`;
            } else {
                repEl.textContent = reps.total;
            }

            // Split Display
            const leftClass = data.active_arm === "left" ? "arm-active" : "";
            const rightClass = data.active_arm === "right" ? "arm-active" : "";
            splitEl.innerHTML = `<span class="${leftClass}">L ${reps.left}</span> &nbsp;|&nbsp; <span class="${rightClass}">R ${reps.right}</span>`;

            // Hand Switches
            switchesEl.textContent = `${reps.hand_switches} SW`;

            // Status Badge: strictly pure instruction text, no "+1" text jumps
            if (isWorkoutActive) {
                stateBadgeEl.textContent = "KETTLEBELL ANHEBEN";
                stateBadgeEl.style.color = "";
            } else {
                stateBadgeEl.textContent = "BEREIT";
                stateBadgeEl.style.color = "";
            }

            // Update render targets for 60 FPS smooth interpolation
            targetSkeleton = data.skeleton;
            currentActiveArm = data.active_arm;
            currentLockedArm = metrics.locked_arm;
            currentMetrics = metrics;
            currentWorkoutActive = isWorkoutActive;
        });
    }

    // --- Smooth 60 FPS Animation & Interpolation Loop ---
    function renderLoop() {
        if (targetSkeleton && targetSkeleton.length >= 25) {
            if (!smoothSkeleton || smoothSkeleton.length !== targetSkeleton.length) {
                smoothSkeleton = targetSkeleton.map(p => ({ x: p.x, y: p.y, z: p.z, v: p.v }));
            } else {
                // Coupled Arm Standstill Detection:
                // Prevents asynchronous freezing where the elbow freezes while the wrist moves (or vice versa),
                // which caused the forearm to stretch or shrink like an accordion at standstill!
                let leftArmStandstill = false;
                let rightArmStandstill = false;
                if (targetSkeleton[13] && targetSkeleton[15] && smoothSkeleton[13] && smoothSkeleton[15]) {
                    const lElDist = Math.hypot(targetSkeleton[13].x - smoothSkeleton[13].x, targetSkeleton[13].y - smoothSkeleton[13].y);
                    const lWrDist = Math.hypot(targetSkeleton[15].x - smoothSkeleton[15].x, targetSkeleton[15].y - smoothSkeleton[15].y);
                    if (lElDist < 0.016 && lWrDist < 0.018) {
                        leftArmStandstill = true;
                    }
                }
                if (targetSkeleton[14] && targetSkeleton[16] && smoothSkeleton[14] && smoothSkeleton[16]) {
                    const rElDist = Math.hypot(targetSkeleton[14].x - smoothSkeleton[14].x, targetSkeleton[14].y - smoothSkeleton[14].y);
                    const rWrDist = Math.hypot(targetSkeleton[16].x - smoothSkeleton[16].x, targetSkeleton[16].y - smoothSkeleton[16].y);
                    if (rElDist < 0.016 && rWrDist < 0.018) {
                        rightArmStandstill = true;
                    }
                }

                for (let i = 0; i < targetSkeleton.length; i++) {
                    const tgt = targetSkeleton[i];
                    const cur = smoothSkeleton[i];

                    const isLeftArm = (i === 13 || i === 15);
                    const isRightArm = (i === 14 || i === 16);

                    // Coupled Arm Standstill: freeze elbow and wrist simultaneously so bone length is invariant
                    if ((isLeftArm && leftArmStandstill) || (isRightArm && rightArmStandstill)) {
                        cur.v = tgt.v;
                        continue;
                    }

                    const dx = tgt.x - cur.x;
                    const dy = tgt.y - cur.y;
                    const dist = Math.hypot(dx, dy);

                    // Deadband threshold:
                    // When standing still, camera noise causes small micro-movements (dist < 0.01).
                    // We freeze points completely if movement is below threshold to eliminate jitter.
                    // Legs (>= 23) get higher deadband because feet are planted and prone to bottom-frame flicker.
                    const isLeg = (i >= 23);
                    const isElbow = (i === 13 || i === 14);
                    const isWrist = (i === 15 || i === 16);

                    // Biomechanical validation for wrists:
                    // Prevents CNN ceiling jumps when hand is lost/occluded
                    if (isWrist) {
                        const isLeft = (i === 15);
                        const elIdx = isLeft ? 13 : 14;
                        const shIdx = isLeft ? 11 : 12;
                        const el = targetSkeleton[elIdx] || smoothSkeleton[elIdx];
                        const sh = targetSkeleton[shIdx] || smoothSkeleton[shIdx];

                        if (el && sh) {
                            // Ceiling jump rejection: elbow is low/down, but wrist jumps near screen top
                            if (tgt.y < 0.18 && el.y > 0.35 && el.y >= sh.y - 0.05) {
                                tgt.x = cur.x;
                                tgt.y = cur.y;
                                tgt.v = 0.12;
                            }
                            // Forearm length clamp (human forearm is ~1.0x to 1.35x upper arm)
                            const upperLen = Math.hypot(el.x - sh.x, el.y - sh.y) || 0.15;
                            const foreDist = Math.hypot(tgt.x - el.x, tgt.y - el.y);
                            if (foreDist > 1.45 * upperLen && foreDist > 0.30 && (tgt.v || 0) < 0.45) {
                                tgt.x = cur.x;
                                tgt.y = cur.y;
                                tgt.v = 0.12;
                            }
                        }
                    }

                    // Deadband threshold:
                    // Elbows and wrists suffer micro-jitter and waving when stationary.
                    let deadband = 0.009;
                    if (isLeg) deadband = 0.015;
                    else if (isElbow) deadband = 0.016;
                    else if (isWrist) deadband = 0.013; // Higher wrist deadband to freeze resting hands rock-solid

                    if (dist < deadband) {
                        // Standing still: freeze completely to prevent any wobble
                        cur.v = tgt.v;
                        continue;
                    }

                    // Suppress lateral (left/right) elbow hopping against the torso
                    if (isElbow && Math.abs(dx) < 0.014 && dist < 0.025) {
                        cur.y += dy * 0.20;
                        cur.v = tgt.v;
                        continue;
                    }

                    // Low-confidence dampening for wrists: eliminates chaotic flutter when tracking dips
                    if (isWrist && tgt.v !== undefined && tgt.v < 0.38) {
                        cur.x += dx * 0.08;
                        cur.y += dy * 0.08;
                        cur.v = tgt.v;
                        continue;
                    }

                    // Adaptive response: fast movements (lifts) interpolate instantly, slow movements are heavily smoothed
                    const speed = (dist - deadband);
                    let lerpFactor;
                    if (isWrist) {
                        lerpFactor = Math.min(0.65, 0.22 + speed * 3.5); // Hand/Wrist: snappy
                    } else if (isElbow) {
                        lerpFactor = Math.min(0.45, 0.15 + speed * 2.2); // Elbow: smooth & well-damped
                    } else if (isLeg) {
                        lerpFactor = Math.min(0.35, 0.10 + speed * 1.8); // Legs: highly stable
                    } else {
                        lerpFactor = Math.min(0.40, 0.12 + speed * 2.0); // Torso: smooth
                    }

                    cur.x += dx * lerpFactor;
                    cur.y += dy * lerpFactor;
                    if (tgt.z !== undefined && cur.z !== undefined) {
                        cur.z += (tgt.z - cur.z) * lerpFactor;
                    }
                    cur.v = tgt.v;
                }
            }
        } else {
            smoothSkeleton = null;
        }

        if (currentWorkoutActive && workoutViewMode === "instrument") {
            drawInstrument(smoothSkeleton, currentActiveArm, currentLockedArm, currentMetrics, currentWorkoutActive);
        } else {
            drawSkeleton(smoothSkeleton, currentActiveArm, currentLockedArm, currentMetrics, currentWorkoutActive);
        }

        requestAnimationFrame(renderLoop);
    }
    requestAnimationFrame(renderLoop);
});
