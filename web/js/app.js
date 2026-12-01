/**
 * Kettlebell Pro Web - Master App Controller
 * Miami Vice Aesthetic, 100% Client-Side WebAssembly Pose Processing.
 */

import { KettlebellRepCounter } from './rep_counter.js';
import { PoseTracker } from './tracker.js';
import { sound } from './audio.js';

document.addEventListener("DOMContentLoaded", async () => {
    // --- DOM Elements ---
    const canvas = document.getElementById("skeletonCanvas");
    const ctx = canvas.getContext("2d");
    const cameraPreview = document.getElementById("cameraPreview");
    const previewCtx = cameraPreview.getContext("2d");

    const timerEl = document.getElementById("timerDisplay");
    const timerLabel = document.getElementById("timerLabel");
    const splitL = document.getElementById("splitL");
    const splitR = document.getElementById("splitR");
    const switchesEl = document.getElementById("switchesDisplay");

    const repEl = document.getElementById("repDisplay");
    const repsLabel = document.getElementById("repsLabel");
    const stateBadgeEl = document.getElementById("stateBadge");

    const idleCard = document.getElementById("idleCard");
    const counterContainer = document.getElementById("counterContainer");
    const tvStartBtn = document.getElementById("tvStartBtn");
    const tvStopBtn = document.getElementById("tvStopBtn");

    const tvModeTimeBtn = document.getElementById("tvModeTimeBtn");
    const tvModeRepsBtn = document.getElementById("tvModeRepsBtn");
    const tvPresetsContainer = document.getElementById("tvPresetsContainer");
    const tvManualInput = document.getElementById("tvManualInput");
    const tvManualUnit = document.getElementById("tvManualUnit");

    const countdownOverlay = document.getElementById("countdownOverlay");
    const countdownNum = document.getElementById("countdownNum");
    const countdownCancel = document.getElementById("countdownCancel");

    const summaryOverlay = document.getElementById("summaryOverlay");
    const sumTotal = document.getElementById("sumTotal");
    const sumSplit = document.getElementById("sumSplit");
    const sumSwitches = document.getElementById("sumSwitches");
    const sumPace = document.getElementById("sumPace");
    const summaryResetBtn = document.getElementById("summaryResetBtn");

    const camFlipBtn = document.getElementById("camFlipBtn");
    const camFlipText = document.getElementById("camFlipText");
    const fullscreenBtn = document.getElementById("fullscreenBtn");

    const loadingOverlay = document.getElementById("loadingOverlay");
    const loadingTitle = document.getElementById("loadingTitle");
    const loadingSubtext = document.getElementById("loadingSubtext");
    const startCamBtn = document.getElementById("startCamBtn");
    const skipCamBtn = document.getElementById("skipCamBtn");

    const viewInstrumentBtn = document.getElementById("viewInstrumentBtn");
    const viewAvatarBtn = document.getElementById("viewAvatarBtn");
    const canvasHint = document.getElementById("canvasHint");

    const milestoneBanner = document.getElementById("milestoneBanner");
    const milestoneKicker = document.getElementById("milestoneKicker");
    const milestoneText = document.getElementById("milestoneText");

    // --- State & Engines ---
    const repCounter = new KettlebellRepCounter();
    const poseTracker = new PoseTracker();

    let workoutStatus = "idle"; // "idle", "countdown", "running", "finished"
    let workoutViewMode = localStorage.getItem("workout_view_mode") || "instrument";
    let currentMode = "time"; // "time" or "reps"
    let currentTarget = 300; // seconds or reps
    let elapsedSeconds = 0;
    let workoutInterval = null;
    let countdownInterval = null;
    let workoutStartTime = null;
    let milestoneHideTimeout = null;
    const triggeredMilestones = new Set();

    const TIME_PRESETS = [
        { label: "1 MIN", value: 60 },
        { label: "3 MIN", value: 180 },
        { label: "5 MIN", value: 300 },
        { label: "10 MIN", value: 600 }
    ];

    const REPS_PRESETS = [
        { label: "20", value: 20 },
        { label: "50", value: 50 },
        { label: "100", value: 100 }
    ];

    // Smooth animation buffers
    let animLeftProgress = 0.0;
    let animRightProgress = 0.0;
    let animRadarX = 0.0;
    let animRadarY = 0.0;
    let animRadarDist = 0.25;
    let lastLockoutBurst = 0;

    let latestLandmarks = null;
    let latestVideo = null;
    let latestFacingMode = "user";

    // --- High-DPI Canvas Resizing ---
    function resizeCanvases() {
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.parentElement.getBoundingClientRect();
        const w = Math.round(rect.width * dpr);
        const h = Math.round(rect.height * dpr);

        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
            cameraPreview.width = w;
            cameraPreview.height = h;
        }
    }
    window.addEventListener("resize", resizeCanvases);
    resizeCanvases();

    // --- View Mode UI ---
    function updateViewModeUI(mode) {
        workoutViewMode = mode;
        localStorage.setItem("workout_view_mode", mode);
        if (mode === "instrument") {
            viewInstrumentBtn.classList.add("active");
            viewAvatarBtn.classList.remove("active");
            if (canvasHint) canvasHint.style.opacity = "0";
        } else {
            viewAvatarBtn.classList.add("active");
            viewInstrumentBtn.classList.remove("active");
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
    }

    viewInstrumentBtn.addEventListener("click", () => updateViewModeUI("instrument"));
    viewAvatarBtn.addEventListener("click", () => updateViewModeUI("avatar"));
    updateViewModeUI(workoutViewMode);

    // --- Target & Presets UI ---
    function formatTime(totalSecs) {
        const mins = Math.floor(totalSecs / 60);
        const secs = Math.floor(totalSecs % 60);
        return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    function renderPresets() {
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
                tvManualInput.value = currentMode === "time" ? (preset.value / 60) : preset.value;
                renderPresets();
                updateTimerDisplay();
            });

            tvPresetsContainer.appendChild(btn);
        });
    }

    function setMode(mode) {
        currentMode = mode;
        if (mode === "time") {
            tvModeTimeBtn.classList.add("active");
            tvModeRepsBtn.classList.remove("active");
            currentTarget = 300;
            tvManualInput.value = "5";
            tvManualInput.step = "0.5";
            tvManualUnit.textContent = "Min";
            timerLabel.textContent = "TIME REMAINING";
        } else {
            tvModeRepsBtn.classList.add("active");
            tvModeTimeBtn.classList.remove("active");
            currentTarget = 50;
            tvManualInput.value = "50";
            tvManualInput.step = "5";
            tvManualUnit.textContent = "Reps";
            timerLabel.textContent = "ELAPSED TIME";
        }
        repEl.classList.toggle("reps-target-mode", mode === "reps");
        renderPresets();
        updateTimerDisplay();
    }

    tvModeTimeBtn.addEventListener("click", () => setMode("time"));
    tvModeRepsBtn.addEventListener("click", () => setMode("reps"));

    tvManualInput.addEventListener("input", () => {
        let val = parseFloat(tvManualInput.value) || 1;
        if (currentMode === "time") {
            currentTarget = Math.round(val * 60);
        } else {
            currentTarget = Math.max(1, Math.round(val));
        }
        renderPresets();
        updateTimerDisplay();
    });

    function updateTimerDisplay() {
        if (workoutStatus === "running") {
            if (currentMode === "time") {
                const remaining = Math.max(0, currentTarget - elapsedSeconds);
                timerEl.textContent = formatTime(remaining);
            } else {
                timerEl.textContent = formatTime(elapsedSeconds);
            }
        } else {
            if (currentMode === "time") {
                timerEl.textContent = formatTime(currentTarget);
            } else {
                timerEl.textContent = formatTime(0);
                repEl.textContent = `0 / ${currentTarget}`;
            }
        }
    }

    setMode("time");

    // --- Milestone Animations & Jingles ---
    function clearMilestones() {
        triggeredMilestones.clear();
        if (milestoneHideTimeout) {
            clearTimeout(milestoneHideTimeout);
            milestoneHideTimeout = null;
        }
        if (milestoneBanner) {
            milestoneBanner.className = "milestone-banner";
        }
        timerEl.classList.remove("sprint-pulse");
        repEl.classList.remove("sprint-pulse");
    }

    function showMilestoneBanner(variant, kicker, title) {
        if (!milestoneBanner || !milestoneKicker || !milestoneText) return;
        if (milestoneHideTimeout) {
            clearTimeout(milestoneHideTimeout);
            milestoneHideTimeout = null;
        }
        milestoneKicker.textContent = kicker;
        milestoneText.textContent = title;
        milestoneBanner.className = "milestone-banner";
        void milestoneBanner.offsetWidth; // Restart pop animation cleanly
        milestoneBanner.classList.add(`milestone-${variant}`, "active");

        milestoneHideTimeout = setTimeout(() => {
            milestoneBanner.classList.remove("active");
        }, 2600);
    }

    function checkTimeMilestones() {
        if (currentMode !== "time" || workoutStatus !== "running") return;
        const remaining = Math.max(0, currentTarget - elapsedSeconds);
        const halfSec = Math.floor(currentTarget / 2);

        if (currentTarget > 10 && remaining <= 10 && remaining > 0) {
            timerEl.classList.add("sprint-pulse");
            if (!triggeredMilestones.has("final_10")) {
                triggeredMilestones.add("final_10");
                sound.playFinalSprintJingle();
                showMilestoneBanner("final", "FINALE", "LETZTE 10 SEKUNDEN!");
                return;
            }
        }

        if (currentTarget > 60 && remaining <= 60 && remaining > 10) {
            if (!triggeredMilestones.has("last_minute")) {
                triggeredMilestones.add("last_minute");
                sound.playLastMinuteJingle();
                showMilestoneBanner("push", "ENDSPURT", "LETZTE MINUTE!");
                return;
            }
        }

        if (currentTarget >= 20 && remaining <= halfSec && remaining > 0) {
            if (!triggeredMilestones.has("halfway")) {
                triggeredMilestones.add("halfway");
                sound.playHalfwayJingle();
                showMilestoneBanner("halfway", "HALBZEIT", "50 % GESCHAFFT!");
            }
        }
    }

    function checkRepMilestones(totalReps) {
        if (currentMode !== "reps" || workoutStatus !== "running") return;
        const remainingReps = currentTarget - totalReps;
        const halfReps = Math.floor(currentTarget / 2);

        if (currentTarget > 3 && remainingReps <= 3 && remainingReps > 0) {
            repEl.classList.add("sprint-pulse");
            if (!triggeredMilestones.has("final_3")) {
                triggeredMilestones.add("final_3");
                sound.playFinalSprintJingle();
                showMilestoneBanner("final", "FINALE", "LETZTE 3 REPS!");
                return;
            }
        }

        if (currentTarget > 20 && remainingReps <= 10 && remainingReps > 3) {
            if (!triggeredMilestones.has("last_10_reps")) {
                triggeredMilestones.add("last_10_reps");
                sound.playLastMinuteJingle();
                showMilestoneBanner("push", "ENDSPURT", "LETZTE 10 REPS!");
                return;
            }
        }

        if (currentTarget >= 6 && totalReps >= halfReps && remainingReps > 0) {
            if (!triggeredMilestones.has("halfway")) {
                triggeredMilestones.add("halfway");
                sound.playHalfwayJingle();
                showMilestoneBanner("halfway", "HALBZEIT", `${totalReps} / ${currentTarget} REPS`);
            }
        }
    }

    // --- Workout Flow & Countdown ---
    function startCountdown() {
        if (workoutStatus !== "idle") return;
        workoutStatus = "countdown";
        countdownOverlay.style.display = "flex";
        let count = 10;
        countdownNum.textContent = count;
        sound.playCountdownTick();

        if (countdownInterval) clearInterval(countdownInterval);
        countdownInterval = setInterval(() => {
            count--;
            if (count > 0) {
                countdownNum.textContent = count;
                sound.playCountdownTick();
            } else {
                clearInterval(countdownInterval);
                countdownInterval = null;
                sound.playCountdownGo();
                countdownOverlay.style.display = "none";
                launchWorkout();
            }
        }, 1000);
    }

    function cancelCountdown() {
        if (countdownInterval) {
            clearInterval(countdownInterval);
            countdownInterval = null;
        }
        countdownOverlay.style.display = "none";
        workoutStatus = "idle";
    }

    countdownCancel.addEventListener("click", cancelCountdown);

    function launchWorkout() {
        workoutStatus = "running";
        elapsedSeconds = 0;
        workoutStartTime = Date.now();
        repCounter.reset();
        clearMilestones();

        idleCard.style.display = "none";
        counterContainer.style.display = "flex";
        summaryOverlay.style.display = "none";
        tvStopBtn.style.display = "inline-flex";

        // Stop camera preview background during workout to preserve GPU & battery
        previewCtx.clearRect(0, 0, cameraPreview.width, cameraPreview.height);

        updateStatsUI();

        if (workoutInterval) clearInterval(workoutInterval);
        workoutInterval = setInterval(() => {
            elapsedSeconds++;
            updateTimerDisplay();

            // Check completion conditions
            if (currentMode === "time" && elapsedSeconds >= currentTarget) {
                finishWorkout();
            } else {
                checkTimeMilestones();
            }
        }, 1000);
    }

    function stopWorkout() {
        if (workoutStatus !== "running") return;
        finishWorkout();
    }

    function finishWorkout() {
        workoutStatus = "finished";
        if (workoutInterval) {
            clearInterval(workoutInterval);
            workoutInterval = null;
        }

        tvStopBtn.style.display = "none";
        clearMilestones();
        sound.playWorkoutFinished();

        const stats = repCounter.getStats();
        sumTotal.textContent = stats.total_reps;
        sumSplit.textContent = `L ${stats.left_reps} | R ${stats.right_reps}`;
        sumSwitches.textContent = `${stats.hand_switches} Handwechsel`;

        const mins = Math.max(0.1, elapsedSeconds / 60);
        const rpm = Math.round(stats.total_reps / mins);
        sumPace.textContent = `${rpm} RPM`;

        summaryOverlay.style.display = "flex";
    }

    function resetToIdle() {
        workoutStatus = "idle";
        tvStopBtn.style.display = "none";
        clearMilestones();
        summaryOverlay.style.display = "none";
        counterContainer.style.display = "none";
        idleCard.style.display = "flex";
        repCounter.reset();
        updateStatsUI();
        updateTimerDisplay();
    }

    tvStartBtn.addEventListener("click", startCountdown);
    tvStopBtn.addEventListener("click", stopWorkout);
    summaryResetBtn.addEventListener("click", resetToIdle);

    // Keyboard Shortcuts (Spacebar to Start/Stop)
    window.addEventListener("keydown", (e) => {
        if (e.code === "Space" && e.target.tagName !== "INPUT") {
            e.preventDefault();
            if (workoutStatus === "idle") startCountdown();
            else if (workoutStatus === "countdown") cancelCountdown();
            else if (workoutStatus === "running") stopWorkout();
            else if (workoutStatus === "finished") resetToIdle();
        }
    });

    // --- Camera Flip & Fullscreen ---
    camFlipBtn.addEventListener("click", async () => {
        try {
            await poseTracker.toggleCamera();
            camFlipText.textContent = poseTracker.facingMode === "user" ? "WEITWINKEL" : "HAUPTKAMERA";
        } catch (e) {
            if (canvasHint) {
                canvasHint.textContent = "Kameramodus konnte nicht gewechselt werden: " + e.message;
                canvasHint.style.opacity = "1";
                setTimeout(() => { canvasHint.style.opacity = "0"; }, 3500);
            }
        }
    });

    fullscreenBtn.addEventListener("click", () => {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(() => {});
        } else {
            document.exitFullscreen().catch(() => {});
        }
    });

    // --- Updating UI Numbers ---
    function updateStatsUI() {
        const stats = repCounter.getStats();
        const metrics = stats.metrics;

        // Rep Display
        if (currentMode === "reps") {
            repEl.textContent = `${stats.total_reps} / ${currentTarget}`;
        } else {
            repEl.textContent = stats.total_reps;
        }

        // Split
        splitL.textContent = `L ${stats.left_reps}`;
        splitR.textContent = `R ${stats.right_reps}`;
        if (stats.active_arm === "left") {
            splitL.classList.add("arm-active");
            splitR.classList.remove("arm-active");
        } else if (stats.active_arm === "right") {
            splitR.classList.add("arm-active");
            splitL.classList.remove("arm-active");
        } else {
            splitL.classList.remove("arm-active");
            splitR.classList.remove("arm-active");
        }

        // Switches
        switchesEl.textContent = `${stats.hand_switches} SW`;

        // State Badge
        const stateLabels = {
            "BOTTOM": "BEREIT",
            "ASCENDING": "AUFWÄRTS",
            "LOCKOUT": "LOCKOUT ✓",
            "DESCENDING": "ABWÄRTS"
        };
        stateBadgeEl.textContent = stateLabels[stats.state] || stats.state;

        if (stats.state === "LOCKOUT") {
            stateBadgeEl.style.color = "var(--accent-green)";
        } else if (stats.state === "ASCENDING") {
            stateBadgeEl.style.color = "var(--neon-cyan)";
        } else {
            stateBadgeEl.style.color = "var(--text-secondary)";
        }
    }

    function flashRep() {
        repEl.classList.add("rep-flash");
        setTimeout(() => repEl.classList.remove("rep-flash"), 220);
    }

    // --- Vice City Dual-Needle Instrument ---
    function drawInstrument(landmarks, activeArm, lockedArm, metrics, isWorkoutActive) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (canvasHint) canvasHint.style.opacity = "0";

        const w = canvas.width;
        const h = canvas.height;
        const dpr = window.devicePixelRatio || 1;

        const cx = w / 2;
        const cy = h / 2;
        const R = Math.min(w, h) * 0.40;

        const rawProgress = (metrics && metrics.lockout_progress !== undefined) ? Math.max(0, Math.min(1.0, metrics.lockout_progress)) : 0.0;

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
                targetL = (metrics && metrics.arm === "left") ? rawProgress : 0;
                targetR = (metrics && metrics.arm === "right") ? rawProgress : 0;
            }
        }

        if (metrics && (metrics.state === "BOTTOM" || metrics.state === "IDLE")) {
            targetL = 0.0;
            targetR = 0.0;
        }

        if (targetL < 0.08) targetL = 0.0;
        if (targetR < 0.08) targetR = 0.0;
        if (targetL > 0.96) targetL = 1.0;
        if (targetR > 0.96) targetR = 1.0;

        function filterProgress(current, target) {
            const diff = target - current;
            const absDiff = Math.abs(diff);
            if (absDiff < 0.020) return current;
            let factor = absDiff > 0.10 ? Math.min(0.55, 0.25 + absDiff * 1.8) : 0.15;
            return current + diff * factor;
        }

        animLeftProgress = filterProgress(animLeftProgress, targetL);
        animRightProgress = filterProgress(animRightProgress, targetR);
        if (targetL === 0.0 && animLeftProgress < 0.03) animLeftProgress = 0.0;
        if (targetR === 0.0 && animRightProgress < 0.03) animRightProgress = 0.0;

        const isLocked = (lockedArm !== null && lockedArm !== undefined) || (rawProgress >= 0.96);
        const now = Date.now();
        if (isLocked) lastLockoutBurst = now;
        const timeSinceLockout = now - lastLockoutBurst;
        const isBurstActive = (timeSinceLockout < 380);

        // Radar Centering
        let midShX = 0.5;
        let midShY = 0.42;
        let shDist = 0.25;
        let hasPlayer = false;

        if (landmarks && landmarks.length >= 25) {
            const l_sh = landmarks[11];
            const r_sh = landmarks[12];
            if (l_sh && r_sh && (l_sh.v || l_sh.visibility || 0) > 0.3 && (r_sh.v || r_sh.visibility || 0) > 0.3) {
                const ml_sh_x = 1.0 - l_sh.x;
                const mr_sh_x = 1.0 - r_sh.x;
                midShX = (ml_sh_x + mr_sh_x) / 2;
                midShY = (l_sh.y + r_sh.y) / 2;
                shDist = Math.hypot(mr_sh_x - ml_sh_x, r_sh.y - l_sh.y);
                hasPlayer = true;
            }
        }

        const dxNorm = (midShX - 0.5) * 2.4;
        const dyNorm = (midShY - 0.42) * 2.4;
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

        ctx.save();

        // Outer Bezel
        const bezelColor = isOutOfBounds ? "#FF3366" : "#FF2A85";
        const bezelGlow = isOutOfBounds ? "rgba(255, 51, 102, 0.75)" : "rgba(255, 42, 133, 0.65)";
        ctx.shadowColor = bezelGlow;
        ctx.shadowBlur = isOutOfBounds ? 26 : 18;
        ctx.strokeStyle = bezelColor;
        ctx.lineWidth = 6 * dpr;
        ctx.beginPath();
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.stroke();

        // Cockpit Dark Glass
        ctx.shadowBlur = 0;
        const glassGrad = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R);
        glassGrad.addColorStop(0, "rgba(14, 18, 30, 0.94)");
        glassGrad.addColorStop(0.7, "rgba(8, 10, 18, 0.96)");
        glassGrad.addColorStop(1, "rgba(5, 6, 12, 0.98)");
        ctx.fillStyle = glassGrad;
        ctx.fill();

        // Radar Grid Rings
        ctx.strokeStyle = "rgba(255, 42, 133, 0.12)";
        ctx.lineWidth = 1.2 * dpr;
        [0.32, 0.58, 0.82].forEach(fraction => {
            ctx.beginPath();
            ctx.arc(cx, cy, R * fraction, 0, Math.PI * 2);
            ctx.stroke();
        });

        // Crosshairs
        ctx.strokeStyle = "rgba(255, 42, 133, 0.15)";
        ctx.beginPath();
        ctx.moveTo(cx - R * 0.95, cy); ctx.lineTo(cx - R * 0.35, cy);
        ctx.moveTo(cx + R * 0.35, cy); ctx.lineTo(cx + R * 0.95, cy);
        ctx.moveTo(cx, cy - R * 0.95); ctx.lineTo(cx, cy - R * 0.35);
        ctx.moveTo(cx, cy + R * 0.35); ctx.lineTo(cx, cy + R * 0.95);
        ctx.stroke();

        // Ticks
        for (let deg = 0; deg < 360; deg += 15) {
            const rad = (deg * Math.PI) / 180;
            const isMajor = (deg % 90 === 0);
            const isSemi = (deg % 45 === 0);
            const tickLen = isMajor ? 14 * dpr : (isSemi ? 9 * dpr : 5 * dpr);
            const rOuter = R - 3 * dpr;
            const rInner = rOuter - tickLen;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(rad) * rInner, cy + Math.sin(rad) * rInner);
            ctx.lineTo(cx + Math.cos(rad) * rOuter, cy + Math.sin(rad) * rOuter);
            ctx.strokeStyle = isMajor ? "#FF2A85" : (isSemi ? "rgba(255, 42, 133, 0.6)" : "rgba(255, 255, 255, 0.25)");
            ctx.lineWidth = (isMajor ? 2.5 : 1.2) * dpr;
            ctx.stroke();
        }

        // Left & Right Gauge Tracks
        const trackR = R * 0.88;
        const trackWidth = 14 * dpr;

        function getProgressColor(prog) {
            const p = Math.max(0, Math.min(1, prog));
            const r = 0;
            const g = Math.round(245 - p * 15);
            const b = Math.round(212 - p * 94);
            return `rgb(${r}, ${g}, ${b})`;
        }

        // Left Track Background & Active
        ctx.beginPath();
        ctx.arc(cx, cy, trackR, Math.PI / 2, (3 * Math.PI) / 2, false);
        ctx.strokeStyle = "rgba(0, 245, 212, 0.12)";
        ctx.lineWidth = trackWidth;
        ctx.lineCap = "round";
        ctx.stroke();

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

        // Right Track Background & Active
        ctx.beginPath();
        ctx.arc(cx, cy, trackR, Math.PI / 2, -Math.PI / 2, true);
        ctx.strokeStyle = "rgba(0, 245, 212, 0.12)";
        ctx.lineWidth = trackWidth;
        ctx.stroke();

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

        // Glowing Needles
        const radarR = R * 0.30;
        const needleInnerR = radarR + 4 * dpr;
        const needleOuterR = R * 0.85;

        function drawNeedleBar(angle, progress, isActive, armColor) {
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            const xStart = cx + cos * needleInnerR;
            const yStart = cy + sin * needleInnerR;
            const xEnd = cx + cos * needleOuterR;
            const yEnd = cy + sin * needleOuterR;

            const barThickness = (isActive ? 13.0 : 9.0) * dpr;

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

            // Inner Core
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

        const angleL = Math.PI / 2 + animLeftProgress * Math.PI;
        drawNeedleBar(angleL, animLeftProgress, (activeArm === "left"), getProgressColor(animLeftProgress));

        const angleR = Math.PI / 2 - animRightProgress * Math.PI;
        drawNeedleBar(angleR, animRightProgress, (activeArm === "right"), getProgressColor(animRightProgress));

        // Labels L and R
        ctx.font = `bold ${Math.round(22 * dpr)}px 'Orbitron', sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        const isLeftActive = (activeArm === "left");
        ctx.fillStyle = isLeftActive ? getProgressColor(animLeftProgress) : "rgba(0, 245, 212, 0.4)";
        if (isLeftActive) { ctx.shadowColor = getProgressColor(animLeftProgress); ctx.shadowBlur = 12; }
        ctx.fillText("L", cx - R * 0.72, cy);
        ctx.shadowBlur = 0;

        const isRightActive = (activeArm === "right");
        ctx.fillStyle = isRightActive ? getProgressColor(animRightProgress) : "rgba(0, 245, 212, 0.4)";
        if (isRightActive) { ctx.shadowColor = getProgressColor(animRightProgress); ctx.shadowBlur = 12; }
        ctx.fillText("R", cx + R * 0.72, cy);
        ctx.shadowBlur = 0;

        // 12 o'clock Lockout Beacon & 0.15s Hold Charging Ring
        const topX = cx, topY = cy - R;
        const holdProgress = (metrics && metrics.lockout_hold_progress !== undefined)
            ? Math.max(0, Math.min(1.0, metrics.lockout_hold_progress))
            : 0.0;
        const isHoldingLockout = !isLocked && holdProgress > 0.01;

        if (isBurstActive) {
            const burstRatio = 1 - (timeSinceLockout / 380);
            ctx.beginPath();
            ctx.arc(topX, topY, (14 + (1 - burstRatio) * 22) * dpr, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(0, 230, 118, ${0.45 * burstRatio})`;
            ctx.shadowColor = "#00E676";
            ctx.shadowBlur = 25;
            ctx.fill();
            ctx.shadowBlur = 0;
        }

        if (isHoldingLockout) {
            const ringR = 14 * dpr;
            // Subtle background ring track
            ctx.beginPath();
            ctx.arc(topX, topY, ringR, 0, Math.PI * 2);
            ctx.strokeStyle = "rgba(0, 230, 118, 0.25)";
            ctx.lineWidth = 3 * dpr;
            ctx.stroke();

            // Active 0.15s charging arc
            ctx.beginPath();
            ctx.arc(topX, topY, ringR, -Math.PI / 2, -Math.PI / 2 + holdProgress * Math.PI * 2, false);
            ctx.strokeStyle = "#00E676";
            ctx.shadowColor = "#00E676";
            ctx.shadowBlur = 16;
            ctx.lineWidth = 3.2 * dpr;
            ctx.lineCap = "round";
            ctx.stroke();
            ctx.shadowBlur = 0;
        }

        ctx.beginPath();
        ctx.arc(topX, topY, 8 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = isLocked ? "#00E676" : (isHoldingLockout ? "#69F0AE" : "#FF2A85");
        ctx.shadowColor = (isLocked || isHoldingLockout) ? "#00E676" : "#FF2A85";
        ctx.shadowBlur = isHoldingLockout ? 20 : 15;
        ctx.fill();
        ctx.shadowBlur = 0;

        // 6 o'clock Rest Beacon
        const botX = cx, botY = cy + R;
        const isArmed = (rawProgress < 0.15);
        ctx.beginPath();
        ctx.arc(botX, botY, 9 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = isArmed ? "#00F5D4" : "rgba(0, 245, 212, 0.3)";
        ctx.shadowColor = isArmed ? "#00F5D4" : "transparent";
        ctx.shadowBlur = 15;
        ctx.fill();
        ctx.shadowBlur = 0;

        // Center Radar Reticle
        ctx.beginPath();
        ctx.arc(cx, cy, radarR, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(4, 6, 12, 0.90)";
        ctx.strokeStyle = isOutOfBounds ? "rgba(255, 51, 102, 0.5)" : "rgba(255, 42, 133, 0.35)";
        ctx.lineWidth = 1.5 * dpr;
        ctx.fill();
        ctx.stroke();

        // Player Marker on Radar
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

    // --- Avatar Skeleton Mode ---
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

        const mirrored = landmarks.map(lm => lm ? {
            x: 1.0 - lm.x,
            y: lm.y,
            z: lm.z || 0,
            v: lm.v ?? lm.visibility ?? 1.0
        } : lm);

        const l_sh = mirrored[11], r_sh = mirrored[12];
        const l_el = mirrored[13], r_el = mirrored[14];
        const l_wr = mirrored[15], r_wr = mirrored[16];
        let l_hip = mirrored[23], r_hip = mirrored[24];

        if (!l_sh || !r_sh) return;

        const sh1 = { x: l_sh.x * w, y: l_sh.y * h, v: l_sh.v };
        const sh2 = { x: r_sh.x * w, y: r_sh.y * h, v: r_sh.v };
        const pt_sh_l = (sh1.x < sh2.x) ? sh1 : sh2;
        const pt_sh_r = (sh1.x < sh2.x) ? sh2 : sh1;

        const shDist = Math.hypot(pt_sh_r.x - pt_sh_l.x, pt_sh_r.y - pt_sh_l.y);
        const midShX = (pt_sh_l.x + pt_sh_r.x) / 2;
        const midShY = (pt_sh_l.y + pt_sh_r.y) / 2;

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
            pt_hip_l = { x: pt_sh_l.x + (midShX - pt_sh_l.x) * 0.15, y: synthY, v: 1.0 };
            pt_hip_r = { x: pt_sh_r.x + (midShX - pt_sh_r.x) * 0.15, y: synthY, v: 1.0 };
        }

        // Synthwave Ground Floor Pedestal
        const pedestalX = midShX;
        const pedestalY = h - 26 * dpr;
        const pedRadiusX = Math.min(w * 0.44, Math.max(90 * dpr, shDist * 1.15));
        const pedRadiusY = pedRadiusX * 0.24;

        ctx.save();
        ctx.beginPath();
        ctx.ellipse(pedestalX, pedestalY, pedRadiusX, pedRadiusY, 0, 0, 2 * Math.PI);
        ctx.strokeStyle = "rgba(124, 77, 255, 0.45)";
        ctx.lineWidth = 2 * dpr;
        ctx.shadowColor = "rgba(124, 77, 255, 0.7)";
        ctx.shadowBlur = 12;
        ctx.stroke();

        ctx.beginPath();
        ctx.ellipse(pedestalX, pedestalY, pedRadiusX * 0.55, pedRadiusY * 0.55, 0, 0, 2 * Math.PI);
        ctx.strokeStyle = "rgba(0, 229, 255, 0.6)";
        ctx.lineWidth = 1.8 * dpr;
        ctx.shadowColor = "rgba(0, 229, 255, 0.85)";
        ctx.shadowBlur = 10;
        ctx.stroke();
        ctx.restore();

        // Draw Skeleton Lines & Joints
        function drawBone(p1, p2, color, width = 3) {
            if (!p1 || !p2) return;
            const x1 = p1.x * (p1.x <= 1.05 ? w : 1);
            const y1 = p1.y * (p1.y <= 1.05 ? h : 1);
            const x2 = p2.x * (p2.x <= 1.05 ? w : 1);
            const y2 = p2.y * (p2.y <= 1.05 ? h : 1);

            ctx.save();
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.strokeStyle = color;
            ctx.shadowColor = color;
            ctx.shadowBlur = 14;
            ctx.lineWidth = width * dpr;
            ctx.lineCap = "round";
            ctx.stroke();
            ctx.restore();
        }

        function drawJoint(p, color, size = 6) {
            if (!p) return;
            const px = p.x * (p.x <= 1.05 ? w : 1);
            const py = p.y * (p.y <= 1.05 ? h : 1);
            ctx.save();
            ctx.beginPath();
            ctx.arc(px, py, size * dpr, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.shadowColor = color;
            ctx.shadowBlur = 16;
            ctx.fill();
            ctx.restore();
        }

        // Torso Box
        drawBone(pt_sh_l, pt_sh_r, "rgba(255, 42, 133, 0.7)", 4);
        drawBone(pt_sh_l, pt_hip_l, "rgba(157, 78, 221, 0.6)", 3);
        drawBone(pt_sh_r, pt_hip_r, "rgba(157, 78, 221, 0.6)", 3);
        drawBone(pt_hip_l, pt_hip_r, "rgba(255, 42, 133, 0.7)", 4);

        // Anthropometric Arm Sanitizer & Hallucination Guard
        function sanitizeArm(sh, el, wr, side) {
            if (!sh || !el || !wr) return { el, wr };
            const sx = sh.x * (sh.x <= 1.05 ? w : 1);
            const sy = sh.y * (sh.y <= 1.05 ? h : 1);
            const ex = el.x * (el.x <= 1.05 ? w : 1);
            const ey = el.y * (el.y <= 1.05 ? h : 1);
            let wx = wr.x * (wr.x <= 1.05 ? w : 1);
            let wy = wr.y * (wr.y <= 1.05 ? h : 1);

            const dx1 = ex - sx;
            const dy1 = ey - sy;
            const upperArmLen = Math.hypot(dx1, dy1);

            const dx2 = wx - ex;
            const dy2 = wy - ey;
            const rawForearmLen = Math.hypot(dx2, dy2);

            const elVis = el.v ?? el.visibility ?? 1.0;
            const wrVis = wr.v ?? wr.visibility ?? 1.0;

            let u1y = upperArmLen > 4 ? dy1 / upperArmLen : 0.98;
            let u2x = rawForearmLen > 4 ? dx2 / rawForearmLen : (side === "left" ? -0.2 : 0.2);
            let u2y = rawForearmLen > 4 ? dy2 / rawForearmLen : 0.98;

            // 1. Hallucination Guard: If upper arm points down, but forearm points straight up with low confidence
            const isCeilingHallucination = (u1y > 0.35 && u2y < -0.25 && wrVis < 0.65);
            if (wrVis < 0.35 || isCeilingHallucination) {
                u2x = (dx1 / (upperArmLen || 1)) * 0.7 + (side === "left" ? -0.1 : 0.1);
                u2y = Math.max(0.85, u1y);
                const norm = Math.hypot(u2x, u2y) || 1;
                u2x /= norm;
                u2y /= norm;
            }

            // 2. Strict Anthropometric Clamping: Forearm can NEVER exceed 1.0x Upper Arm Length!
            const maxForearmLen = Math.max(30 * dpr, upperArmLen * 0.90);
            const clampedForearmLen = Math.min(rawForearmLen || maxForearmLen, maxForearmLen);

            const clampedWx = ex + u2x * clampedForearmLen;
            const clampedWy = ey + u2y * clampedForearmLen;

            return {
                el: el,
                wr: {
                    x: clampedWx / w,
                    y: clampedWy / h,
                    v: isCeilingHallucination ? 0.3 : wrVis
                }
            };
        }

        const cleanL = sanitizeArm(l_sh, l_el, l_wr, "left");
        const cleanR = sanitizeArm(r_sh, r_el, r_wr, "right");
        const sane_l_el = cleanL.el, sane_l_wr = cleanL.wr;
        const sane_r_el = cleanR.el, sane_r_wr = cleanR.wr;

        // Arms
        const isLeftActive = (activeArm === "left");
        const isRightActive = (activeArm === "right");

        const leftArmCol = isLeftActive ? "#00E676" : "#00F5D4";
        const rightArmCol = isRightActive ? "#00E676" : "#00F5D4";

        drawBone(l_sh, sane_l_el, leftArmCol, isLeftActive ? 5 : 3.5);
        drawBone(sane_l_el, sane_l_wr, leftArmCol, isLeftActive ? 5 : 3.5);

        drawBone(r_sh, sane_r_el, rightArmCol, isRightActive ? 5 : 3.5);
        drawBone(sane_r_el, sane_r_wr, rightArmCol, isRightActive ? 5 : 3.5);

        // Joints
        [pt_sh_l, pt_sh_r, pt_hip_l, pt_hip_r].forEach(pt => drawJoint(pt, "#FF2A85", 5));
        drawJoint(sane_l_el, leftArmCol, 5);
        drawJoint(sane_l_wr, leftArmCol, isLeftActive ? 8 : 6);
        drawJoint(sane_r_el, rightArmCol, 5);
        drawJoint(sane_r_wr, rightArmCol, isRightActive ? 8 : 6);
    }

    // --- MediaPipe Pipeline Processing ---
    function onPoseDetected({ landmarks, worldLandmarks, aspectRatio, video, facingMode }) {
        resizeCanvases();
        latestLandmarks = landmarks;
        latestVideo = video;
        latestFacingMode = facingMode;

        let repEvent = null;
        let stats = repCounter.getStats();

        if (workoutStatus === "running") {
            const result = repCounter.process(landmarks, performance.now(), {
                worldLandmarks,
                aspectRatio
            });
            repEvent = result.event;
            stats = result.stats;

            if (repEvent === "rep") {
                sound.playRepDing();
                flashRep();

                // Check rep target completion or milestone jingles
                if (currentMode === "reps" && stats.total_reps >= currentTarget) {
                    finishWorkout();
                } else {
                    checkRepMilestones(stats.total_reps);
                }
            } else if (repEvent === "switch") {
                sound.playSwitchChime();
            }

            updateStatsUI();
        }

        // Draw HUD / Instrument or Avatar
        if (workoutViewMode === "instrument") {
            drawInstrument(landmarks, stats.active_arm, stats.locked_arm, stats.metrics, workoutStatus === "running");
        } else {
            drawSkeleton(landmarks, stats.active_arm, stats.locked_arm, stats.metrics, workoutStatus === "running");
        }

        // Idle Camera Framing Preview
        if (workoutStatus === "idle" && video && video.videoWidth > 0) {
            previewCtx.save();
            previewCtx.clearRect(0, 0, cameraPreview.width, cameraPreview.height);
            // Flip horizontally for natural mirror feel
            previewCtx.translate(cameraPreview.width, 0);
            previewCtx.scale(-1, 1);
            previewCtx.drawImage(video, 0, 0, cameraPreview.width, cameraPreview.height);
            previewCtx.restore();
        }
    }

    // --- Initialization & Camera Permission ---
    function enterWithoutCamera() {
        loadingOverlay.style.display = "none";
        resizeCanvases();
        if (workoutViewMode === "instrument") {
            drawInstrument(null, null, null, null, false);
        } else {
            drawSkeleton(null, null, null, null, false);
        }
    }

    if (skipCamBtn) {
        skipCamBtn.addEventListener("click", enterWithoutCamera);
    }

    async function initSystem() {
        const spinnerEl = loadingOverlay ? loadingOverlay.querySelector(".spinner") : null;
        try {
            if (spinnerEl) spinnerEl.style.display = "block";
            loadingTitle.textContent = "KI-MODELL WIRD GELADEN...";
            loadingSubtext.textContent = "MediaPipe Pose WebAssembly wird initialisiert";

            const success = await poseTracker.init();
            if (!success) {
                if (spinnerEl) spinnerEl.style.display = "none";
                loadingTitle.textContent = "LADEFEHLER";
                loadingSubtext.textContent = poseTracker.loadError || "Modell konnte nicht geladen werden.";
                if (skipCamBtn) skipCamBtn.style.display = "inline-flex";
                return;
            }

            if (spinnerEl) spinnerEl.style.display = "none";
            loadingTitle.textContent = "BEREIT FÜR KAMERA";
            loadingSubtext.textContent = "Klicke auf den Button, um den Kamerazugriff zu starten.";
            startCamBtn.style.display = "block";

            startCamBtn.addEventListener("click", async () => {
                try {
                    startCamBtn.disabled = true;
                    if (spinnerEl) spinnerEl.style.display = "block";
                    loadingTitle.textContent = "KAMERA STARTET...";
                    loadingSubtext.textContent = "Bitte Kamerazugriff im Browser erlauben.";
                    await poseTracker.startCamera("user");
                    loadingOverlay.style.display = "none";
                    poseTracker.startTracking(onPoseDetected);
                } catch (err) {
                    if (spinnerEl) spinnerEl.style.display = "none";
                    const isDenied = err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError" || /permission|denied/i.test(err.message || ""));
                    loadingTitle.textContent = isDenied ? "KAMERAZUGRIFF BLOCKIERT" : "KAMERA-FEHLER";
                    loadingSubtext.textContent = isDenied
                        ? "Kamerazugriff im Preview-Fenster blockiert. Öffne die App in einem eigenen Browser-Tab (über Share/Link) oder prüfe die Kamera-Einstellungen deines Browsers (z. B. Regler-Symbol links neben der URL bzw. brave://settings/content/camera)."
                        : ("Kamera konnte nicht gestartet werden: " + (err?.message || "Unbekannter Fehler"));
                    startCamBtn.textContent = "📷 ERNEUT VERSUCHEN";
                    startCamBtn.disabled = false;
                    if (skipCamBtn) skipCamBtn.style.display = "inline-flex";
                }
            });
        } catch (err) {
            console.warn("Initialization error:", err);
            if (spinnerEl) spinnerEl.style.display = "none";
            loadingTitle.textContent = "INITIALISIERUNGSFEHLER";
            loadingSubtext.textContent = err.message || String(err);
            if (skipCamBtn) skipCamBtn.style.display = "inline-flex";
        }
    }

    initSystem();
});
