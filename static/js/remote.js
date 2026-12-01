/**
 * Smartphone Remote Control Client.
 * Handles Workout Configuration, Start/Stop Controls, and Screen Wake Lock API.
 * Acoustic audio feedback removed as requested.
 */
document.addEventListener("DOMContentLoaded", () => {
    // Socket initialization with fallback
    let socket = null;
    if (typeof io !== "undefined") {
        socket = io({
            reconnection: true,
            reconnectionAttempts: Infinity,
            reconnectionDelay: 1000
        });
    } else {
        console.warn("Socket.IO client library not loaded.");
    }

    // UI Elements
    const connIndicator = document.getElementById("connIndicator");
    const modeTimeBtn = document.getElementById("modeTimeBtn");
    const modeRepsBtn = document.getElementById("modeRepsBtn");
    const presetsContainer = document.getElementById("presetsContainer");
    const manualInput = document.getElementById("manualInput");
    const manualUnit = document.getElementById("manualUnit");

    const liveStatsCard = document.getElementById("liveStatsCard");
    const statRepsEl = document.getElementById("statReps");
    const statTimeEl = document.getElementById("statTime");
    const statSplitEl = document.getElementById("statSplit");

    const massiveBtn = document.getElementById("massiveBtn");
    const pauseBtn = document.getElementById("pauseBtn");
    const resetBtn = document.getElementById("resetBtn");
    const reloadTvBtn = document.getElementById("reloadTvBtn");
    const wakeLockStatus = document.getElementById("wakeLockStatus");

    // TV View Mode Elements
    const remoteViewInstrumentBtn = document.getElementById("remoteViewInstrumentBtn");
    const remoteViewAvatarBtn = document.getElementById("remoteViewAvatarBtn");

    // State Variables
    let currentMode = "time"; // "time" or "reps"
    let currentTarget = 300;   // Default 300s (5 min)
    let currentViewMode = localStorage.getItem("workout_view_mode") || "instrument";
    let sessionStatus = "idle";
    let lastRepCount = 0;

    // Presets definitions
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

    // --- Screen Wake Lock API ---
    let wakeLock = null;

    async function requestWakeLock() {
        if ('wakeLock' in navigator) {
            try {
                wakeLock = await navigator.wakeLock.request('screen');
                if (wakeLockStatus) wakeLockStatus.textContent = "Display Aktiv (Wake Lock an)";
                wakeLock.addEventListener('release', () => {
                    if (wakeLockStatus) wakeLockStatus.textContent = "Display Standby";
                });
            } catch (err) {
                console.warn(`Wake Lock Error: ${err.name}, ${err.message}`);
            }
        }
    }

    function releaseWakeLock() {
        if (wakeLock !== null) {
            wakeLock.release().then(() => {
                wakeLock = null;
            });
        }
    }

    document.addEventListener('visibilitychange', async () => {
        if (wakeLock !== null && document.visibilityState === 'visible' && sessionStatus === "running") {
            await requestWakeLock();
        }
    });

    // --- Presets Rendering & Mode Switching ---
    function renderPresets() {
        if (!presetsContainer) return;
        presetsContainer.className = currentMode === "time" ? "presets-grid presets-3-col" : "presets-grid presets-4-col";
        presetsContainer.innerHTML = "";
        const presets = currentMode === "time" ? TIME_PRESETS : REPS_PRESETS;

        presets.forEach(preset => {
            const btn = document.createElement("button");
            btn.className = "chip-btn";
            btn.textContent = preset.label;
            if (preset.value === currentTarget) {
                btn.classList.add("active");
            }

            btn.addEventListener("click", () => {
                currentTarget = preset.value;
                manualInput.value = currentMode === "time" ? (preset.value / 60) : preset.value;
                renderPresets();
                emitConfig();
            });

            presetsContainer.appendChild(btn);
        });
    }

    function setMode(mode) {
        currentMode = mode;
        if (mode === "time") {
            modeTimeBtn.classList.add("active");
            modeRepsBtn.classList.remove("active");
            currentTarget = 300;
            manualInput.value = "5";
            manualInput.removeAttribute("max");
            manualInput.step = "0.5";
            manualUnit.textContent = "Min";
        } else {
            modeRepsBtn.classList.add("active");
            modeTimeBtn.classList.remove("active");
            currentTarget = 50;
            manualInput.value = "50";
            manualInput.max = "100";
            manualInput.step = "5";
            manualUnit.textContent = "Reps";
        }
        renderPresets();
        emitConfig();
    }

    modeTimeBtn.addEventListener("click", (e) => {
        e.preventDefault();
        setMode("time");
    });

    modeRepsBtn.addEventListener("click", (e) => {
        e.preventDefault();
        setMode("reps");
    });

    manualInput.addEventListener("input", () => {
        let val = parseFloat(manualInput.value) || 1;
        if (currentMode === "time") {
            currentTarget = Math.round(val * 60);
        } else {
            val = Math.min(100, Math.max(1, Math.round(val)));
            manualInput.value = val;
            currentTarget = val;
        }
        renderPresets();
        emitConfig();
    });

    function emitConfig() {
        if (socket && socket.connected) {
            socket.emit("configure_session", {
                mode: currentMode,
                target: currentTarget
            });
        }
    }

    // --- Format Helper ---
    function formatTime(seconds) {
        const total = Math.max(0, Math.round(seconds));
        const mins = Math.floor(total / 60);
        const secs = total % 60;
        return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    // Countdown state
    let isCountingDown = false;
    let countdownInterval = null;
    let countdownSecs = 5;

    function startRemoteCountdown() {
        if (isCountingDown || sessionStatus === "running") return;
        isCountingDown = true;
        countdownSecs = 5;
        massiveBtn.textContent = `BEREITMACHEN (5s)...`;
        massiveBtn.className = "massive-btn btn-countdown";

        if (socket) socket.emit("start_countdown");

        countdownInterval = setInterval(() => {
            countdownSecs--;
            if (countdownSecs > 0) {
                massiveBtn.textContent = `BEREITMACHEN (${countdownSecs}s)...`;
            } else {
                stopRemoteCountdown(false);
                if (socket) socket.emit("start_session");
            }
        }, 1000);
    }

    function stopRemoteCountdown(emitCancel = true) {
        if (countdownInterval !== null) {
            clearInterval(countdownInterval);
            countdownInterval = null;
        }
        isCountingDown = false;
        massiveBtn.textContent = "START";
        massiveBtn.className = "massive-btn btn-start";
        if (emitCancel && socket) {
            socket.emit("cancel_countdown");
        }
    }

    // --- Button Actions ---
    massiveBtn.addEventListener("click", () => {
        if (isCountingDown) {
            stopRemoteCountdown(true);
            releaseWakeLock();
        } else if (sessionStatus === "idle" || sessionStatus === "finished") {
            requestWakeLock();
            startRemoteCountdown();
        } else if (sessionStatus === "running") {
            if (socket) socket.emit("stop_session");
            releaseWakeLock();
        } else if (sessionStatus === "paused") {
            if (socket) socket.emit("resume_session");
        }
    });

    pauseBtn.addEventListener("click", () => {
        if (sessionStatus === "running") {
            if (socket) socket.emit("pause_session");
        } else if (sessionStatus === "paused") {
            if (socket) socket.emit("resume_session");
        }
    });

    resetBtn.addEventListener("click", () => {
        stopRemoteCountdown(false);
        if (socket) socket.emit("reset_session");
        releaseWakeLock();
    });

    if (reloadTvBtn) {
        reloadTvBtn.addEventListener("click", () => {
            if (socket) socket.emit("reload_tv");
        });
    }

    // --- WebSocket Handlers ---
    if (socket) {
        socket.on("connect", () => {
            if (connIndicator) connIndicator.classList.add("connected");
        });

        socket.on("session_update", (data) => {
            if (sessionStatus === "idle" && data) {
                if (data.mode && data.mode !== currentMode) {
                    currentMode = data.mode;
                    if (currentMode === "time") {
                        modeTimeBtn.classList.add("active");
                        modeRepsBtn.classList.remove("active");
                        manualUnit.textContent = "Min";
                        manualInput.removeAttribute("max");
                        manualInput.step = "0.5";
                    } else {
                        modeRepsBtn.classList.add("active");
                        modeTimeBtn.classList.remove("active");
                        manualUnit.textContent = "Reps";
                        manualInput.max = "100";
                        manualInput.step = "5";
                    }
                }
                if (data.target) {
                    currentTarget = data.target;
                    manualInput.value = currentMode === "time" ? (data.target / 60) : data.target;
                }
                renderPresets();
            }
        });

        socket.on("disconnect", () => {
            if (connIndicator) connIndicator.classList.remove("connected");
        });

        socket.on("countdown_started", () => {
            if (!isCountingDown && sessionStatus !== "running") {
                isCountingDown = true;
                countdownSecs = 5;
                massiveBtn.textContent = `BEREITMACHEN (5s)...`;
                massiveBtn.className = "massive-btn btn-countdown";
                countdownInterval = setInterval(() => {
                    countdownSecs--;
                    if (countdownSecs > 0) {
                        massiveBtn.textContent = `BEREITMACHEN (${countdownSecs}s)...`;
                    } else {
                        stopRemoteCountdown(false);
                    }
                }, 1000);
            }
        });

        socket.on("countdown_cancelled", () => {
            stopRemoteCountdown(false);
        });

        socket.on("session_started", () => {
            stopRemoteCountdown(false);
        });

        socket.on("session_reset", () => {
            stopRemoteCountdown(false);
        });

        socket.on("telemetry", (data) => {
            const session = data.session || {};
            const reps = data.reps || { total: 0, left: 0, right: 0 };
            sessionStatus = session.status || "idle";

            if (sessionStatus === "finished") {
                releaseWakeLock();
            }

            lastRepCount = reps.total;

            // Live stats update
            statRepsEl.textContent = reps.total;
            statSplitEl.textContent = `L ${reps.left} | R ${reps.right}`;
            const timeVal = session.mode === "time" ? session.remaining_seconds : session.elapsed_seconds;
            statTimeEl.textContent = formatTime(timeVal);

            // Update Button Styles (unless counting down)
            if (!isCountingDown) {
                if (sessionStatus === "idle") {
                    massiveBtn.textContent = "START";
                    massiveBtn.className = "massive-btn btn-start";
                    pauseBtn.style.display = "none";
                    resetBtn.style.display = "none";
                } else if (sessionStatus === "running") {
                    massiveBtn.textContent = "STOPP";
                    massiveBtn.className = "massive-btn btn-stop";
                    pauseBtn.style.display = "block";
                    pauseBtn.textContent = "PAUSE";
                    resetBtn.style.display = "none";
                } else if (sessionStatus === "paused") {
                    massiveBtn.textContent = "WEITER";
                    massiveBtn.className = "massive-btn btn-start";
                    pauseBtn.style.display = "none";
                    resetBtn.style.display = "block";
                } else if (sessionStatus === "finished") {
                    massiveBtn.textContent = "NEUSTART";
                    massiveBtn.className = "massive-btn btn-start";
                    pauseBtn.style.display = "none";
                    resetBtn.style.display = "block";
                }
            }
        });

        socket.on("view_mode_changed", (data) => {
            if (data && data.mode) {
                currentViewMode = data.mode;
                localStorage.setItem("workout_view_mode", currentViewMode);
                updateViewModeUI(currentViewMode);
            }
        });
    }

    function updateViewModeUI(mode) {
        if (remoteViewInstrumentBtn && remoteViewAvatarBtn) {
            if (mode === "instrument") {
                remoteViewInstrumentBtn.classList.add("active");
                remoteViewAvatarBtn.classList.remove("active");
            } else {
                remoteViewAvatarBtn.classList.add("active");
                remoteViewInstrumentBtn.classList.remove("active");
            }
        }
    }

    function setViewMode(mode) {
        currentViewMode = mode;
        localStorage.setItem("workout_view_mode", mode);
        updateViewModeUI(mode);
        if (socket && socket.connected) {
            socket.emit("set_view_mode", { mode: mode });
        }
    }

    if (remoteViewInstrumentBtn) {
        remoteViewInstrumentBtn.addEventListener("click", () => setViewMode("instrument"));
    }
    if (remoteViewAvatarBtn) {
        remoteViewAvatarBtn.addEventListener("click", () => setViewMode("avatar"));
    }

    // Initialize UI directly so presets, view mode, and mode buttons work immediately
    updateViewModeUI(currentViewMode);
    setMode("time");
});
