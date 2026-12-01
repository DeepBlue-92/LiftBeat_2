/**
 * Kettlebell Repetition & Hand Switch State Machine for Snatch and Jerk in JavaScript.
 * Tracks overhead lockout with 3D joint angle tolerances and counts only upon full descent below shoulder line.
 * Includes smart torso fallback when standing close to the camera (hips cut off).
 */

import { Point, toPoint, calculateAngle3D, calculateAngle2D, euclideanDistance3D } from './kinematics.js';

export const NOSE = 0;
export const LEFT_SHOULDER = 11;
export const RIGHT_SHOULDER = 12;
export const LEFT_ELBOW = 13;
export const RIGHT_ELBOW = 14;
export const LEFT_WRIST = 15;
export const RIGHT_WRIST = 16;
export const LEFT_HIP = 23;
export const RIGHT_HIP = 24;

export const SHOULDER_LOCKOUT_ANGLE = 122.0;
export const ELBOW_LOCKOUT_ANGLE = 136.0;
export const UPPER_ARM_RESET_ANGLE = 75.0;
export const RESET_DWELL_MS = 300;
export const LOCKOUT_DWELL_MS = 150;
export const HAND_SWITCH_DISTANCE_THRESHOLD = 0.18;

export class KettlebellRepCounter {
    constructor() {
        this.reset();
    }

    reset() {
        this.totalReps = 0;
        this.leftReps = 0;
        this.rightReps = 0;
        this.handSwitches = 0;
        this.activeArm = null;          // 'left' or 'right'
        this.lastScoredArm = null;      // Tracks previous rep arm for simple hand switches
        this.state = "BOTTOM";          // "BOTTOM", "ASCENDING", "LOCKOUT", "DESCENDING"
        this.lockedArm = null;          // Arm currently locked out waiting for descent reset
        this.resetHoldStartTime = null; // Timestamp when upper arm entered reset zone
        this.lockoutHoldStartTime = null; // Timestamp when arm entered overhead lockout zone
        this.lockoutPendingArm = null;  // Arm currently holding in the 150ms lockout buffer
        this.switchCandidate = false;

        this.metrics = {
            elbow_l: 0.0,
            elbow_r: 0.0,
            shoulder_l: 0.0,
            shoulder_r: 0.0,
            wrist_dist: 0.0,
            active_arm: null,
            locked_arm: null,
            lockout_pending_arm: null,
            lockout_hold_progress: 0.0,
            state: this.state,
            hint: "Bereit",
            lockout_progress: 0.0
        };
    }

    process(
        landmarks,
        nowMs = (typeof performance !== "undefined" ? performance.now() : Date.now()),
        options = {}
    ) {
        if (!landmarks || landmarks.length < 25) {
            return { event: null, stats: this.getStats() };
        }

        const worldLandmarks = (options && Array.isArray(options.worldLandmarks) && options.worldLandmarks.length >= 25)
            ? options.worldLandmarks
            : null;
        const aspectRatio = (options && Number(options.aspectRatio) > 0) ? Number(options.aspectRatio) : 1.0;

        const lSh = toPoint(landmarks[LEFT_SHOULDER]);
        const rSh = toPoint(landmarks[RIGHT_SHOULDER]);
        const lEl = toPoint(landmarks[LEFT_ELBOW]);
        const rEl = toPoint(landmarks[RIGHT_ELBOW]);
        const lWr = toPoint(landmarks[LEFT_WRIST]);
        const rWr = toPoint(landmarks[RIGHT_WRIST]);
        const lHip = toPoint(landmarks[LEFT_HIP]);
        const rHip = toPoint(landmarks[RIGHT_HIP]);

        // Close-up camera fallback: If athlete stands close and hips are cut off at bottom of camera,
        // synthesize a vertical spine anchor directly below shoulders
        let anchorHipL = lHip;
        if (lHip.y > 0.90 || lHip.v < 0.35) {
            anchorHipL = new Point(lSh.x, lSh.y + 0.35, lSh.z, 1.0);
        }

        let anchorHipR = rHip;
        if (rHip.y > 0.90 || rHip.v < 0.35) {
            anchorHipR = new Point(rSh.x, rSh.y + 0.35, rSh.z, 1.0);
        }

        // Aspect-ratio-corrected 2D angles (completely immune to MediaPipe Z-depth noise)
        const elbowL2D = calculateAngle2D(lSh, lEl, lWr, aspectRatio);
        const shoulderL2D = calculateAngle2D(anchorHipL, lSh, lEl, aspectRatio);
        const elbowR2D = calculateAngle2D(rSh, rEl, rWr, aspectRatio);
        const shoulderR2D = calculateAngle2D(anchorHipR, rSh, rEl, aspectRatio);

        // Metric 3D angles from worldLandmarks when available (compensates for oblique camera angles)
        let elbowL = elbowL2D;
        let shoulderL = shoulderL2D;
        let elbowR = elbowR2D;
        let shoulderR = shoulderR2D;
        let shoulderLReset = shoulderL2D;
        let shoulderRReset = shoulderR2D;

        if (worldLandmarks) {
            const wlSh = toPoint(worldLandmarks[LEFT_SHOULDER]);
            const wrSh = toPoint(worldLandmarks[RIGHT_SHOULDER]);
            const wlEl = toPoint(worldLandmarks[LEFT_ELBOW]);
            const wrEl = toPoint(worldLandmarks[RIGHT_ELBOW]);
            const wlWr = toPoint(worldLandmarks[LEFT_WRIST]);
            const wrWr = toPoint(worldLandmarks[RIGHT_WRIST]);
            const wlHip = (lHip.y > 0.90 || lHip.v < 0.35)
                ? new Point(wlSh.x, wlSh.y + 0.45, wlSh.z, 1.0)
                : toPoint(worldLandmarks[LEFT_HIP]);
            const wrHip = (rHip.y > 0.90 || rHip.v < 0.35)
                ? new Point(wrSh.x, wrSh.y + 0.45, wrSh.z, 1.0)
                : toPoint(worldLandmarks[RIGHT_HIP]);

            const elbowLWorld = calculateAngle3D(wlSh, wlEl, wlWr);
            const shoulderLWorld = calculateAngle3D(wlHip, wlSh, wlEl);
            const elbowRWorld = calculateAngle3D(wrSh, wrEl, wrWr);
            const shoulderRWorld = calculateAngle3D(wrHip, wrSh, wrEl);

            elbowL = Math.max(elbowL2D, elbowLWorld);
            shoulderL = Math.max(shoulderL2D, shoulderLWorld);
            elbowR = Math.max(elbowR2D, elbowRWorld);
            shoulderR = Math.max(shoulderR2D, shoulderRWorld);
            shoulderLReset = shoulderLWorld;
            shoulderRReset = shoulderRWorld;
        }

        const wristDist = euclideanDistance3D(lWr, rWr);

        // Robust Overhead criteria:
        // Handles perspective distortion, camera angles from below/above, and forearms cut off at frame top
        const isArmOverhead = (shoulderPt, elbowPt, wristPt, shoulderAngle, elbowAngle) => {
            // 1. Upper arm must be elevated overhead
            const upperArmOverhead = (elbowPt.y < shoulderPt.y) && (shoulderAngle >= SHOULDER_LOCKOUT_ANGLE);
            if (!upperArmOverhead) return false;

            // 2. Forearm criteria:
            // Case A: Standard full visibility & angle extension
            if (wristPt.y < shoulderPt.y && elbowAngle >= ELBOW_LOCKOUT_ANGLE) {
                return true;
            }

            // Case B: Perspective foreshortening (wrist above elbow with moderate angle)
            if (wristPt.y < elbowPt.y && elbowAngle >= 128.0) {
                return true;
            }

            // Case C: Forearm cut off at upper webcam border (athlete standing close or camera angled down)
            const wristCutOff = (wristPt.y <= 0.16) || (wristPt.v !== null && wristPt.v < 0.45);
            if (wristCutOff && (wristPt.y < elbowPt.y || elbowAngle >= 125.0)) {
                return true;
            }

            return false;
        };

        const lOverhead = isArmOverhead(lSh, lEl, lWr, shoulderL, elbowL);
        const rOverhead = isArmOverhead(rSh, rEl, rWr, shoulderR, elbowR);

        let event = null;
        let hint = "";
        let lockoutHoldProgress = 0.0;

        // 1. State: LOCKOUT -> Track if the scoring arm has begun its descent
        if (this.state === "LOCKOUT" && this.lockedArm) {
            const isStillOverhead = (
                (this.lockedArm === "left" && lOverhead) ||
                (this.lockedArm === "right" && rOverhead)
            );
            if (!isStillOverhead) {
                this.state = "DESCENDING";
                this.resetHoldStartTime = null;
                this.lockoutHoldStartTime = null;
                this.lockoutPendingArm = null;
            }
        }

        // 2. State: DESCENDING -> Upper arm must lower below horizontal (<= 75°) for 0.3s
        // Works regardless of whether the forearm points up (Jerk/Push rack) or down (Snatch/Swing)
        if (this.state === "DESCENDING" && this.lockedArm) {
            const targetEl = this.lockedArm === "left" ? lEl : rEl;
            const targetSh = this.lockedArm === "left" ? lSh : rSh;
            const targetShAngle = this.lockedArm === "left" ? shoulderLReset : shoulderRReset;

            const isUpperArmLowered = (targetEl.y > targetSh.y) && (targetShAngle <= UPPER_ARM_RESET_ANGLE);

            if (isUpperArmLowered) {
                if (this.resetHoldStartTime === null) {
                    this.resetHoldStartTime = nowMs;
                }
                if ((nowMs - this.resetHoldStartTime) >= RESET_DWELL_MS) {
                    this.state = "BOTTOM";
                    this.lockedArm = null;
                    this.resetHoldStartTime = null;
                }
            } else {
                this.resetHoldStartTime = null;
            }
        }

        // 3. State: BOTTOM or ASCENDING -> Armed to score new reps with 150ms overhead hold buffer!
        if (this.state === "BOTTOM" || this.state === "ASCENDING") {
            const isRightRising = (rEl.y <= rSh.y) || (shoulderR > UPPER_ARM_RESET_ANGLE);
            const isLeftRising = (lEl.y <= lSh.y) || (shoulderL > UPPER_ARM_RESET_ANGLE);

            let candidateArm = null;
            if (rOverhead && lOverhead) {
                candidateArm = (this.activeArm === "left" || this.lockoutPendingArm === "left") ? "left" : "right";
            } else if (rOverhead) {
                candidateArm = "right";
            } else if (lOverhead) {
                candidateArm = "left";
            }

            if (candidateArm) {
                if (this.lockoutPendingArm !== candidateArm || this.lockoutHoldStartTime === null) {
                    this.lockoutPendingArm = candidateArm;
                    this.lockoutHoldStartTime = nowMs;
                }
                const heldMs = nowMs - this.lockoutHoldStartTime;
                lockoutHoldProgress = Math.max(0.0, Math.min(1.0, heldMs / LOCKOUT_DWELL_MS));

                if (heldMs >= LOCKOUT_DWELL_MS) {
                    this._handleLockoutEntry(candidateArm);
                    event = "rep";
                    lockoutHoldProgress = 1.0;
                } else {
                    this.state = "ASCENDING";
                    this.activeArm = candidateArm;
                }
                hint = "Kettlebell anheben";
            } else {
                this.lockoutPendingArm = null;
                this.lockoutHoldStartTime = null;
                lockoutHoldProgress = 0.0;

                if (isRightRising && (!isLeftRising || shoulderR >= shoulderL)) {
                    this.state = "ASCENDING";
                    this.activeArm = "right";
                    hint = "Kettlebell anheben";
                } else if (isLeftRising) {
                    this.state = "ASCENDING";
                    this.activeArm = "left";
                    hint = "Kettlebell anheben";
                } else {
                    this.state = "BOTTOM";
                    hint = "Kettlebell anheben";
                }
            }
        }

        // 4. Check for Bottom/Rack rest & Hand Switch proximity
        const curWr = this.activeArm === "left" ? lWr : this.activeArm === "right" ? rWr : null;
        const curEl = this.activeArm === "left" ? lEl : this.activeArm === "right" ? rEl : null;
        const curSh = this.activeArm === "left" ? lSh : this.activeArm === "right" ? rSh : null;
        const curShAngle = this.activeArm === "left" ? shoulderLReset : this.activeArm === "right" ? shoulderRReset : 0.0;

        if (curWr && curEl && curSh) {
            const curUpperArmLowered = (curEl.y > curSh.y) && (curShAngle <= UPPER_ARM_RESET_ANGLE);
            if (curUpperArmLowered || curWr.y > (curSh.y + 0.20)) {
                if (this.state !== "BOTTOM" && !this.lockedArm) {
                    this.state = "BOTTOM";
                }
                if (wristDist < HAND_SWITCH_DISTANCE_THRESHOLD) {
                    this.switchCandidate = true;
                }
            }
        }

        // Calculate visual Lockout-Progress (0.0 to 1.0) for the Vice City Dual-Needle Gauge
        const evalArm = this.activeArm || (shoulderR >= shoulderL ? "right" : "left");
        const evalElAngle = evalArm === "right" ? elbowR : elbowL;
        const evalShAngle = evalArm === "right" ? shoulderR : shoulderL;
        const evalShResetAngle = evalArm === "right" ? shoulderRReset : shoulderLReset;
        const evalWr = evalArm === "right" ? rWr : lWr;
        const evalEl = evalArm === "right" ? rEl : lEl;
        const evalSh = evalArm === "right" ? rSh : lSh;

        const isEvalUpperArmLowered = (evalEl.y > evalSh.y) && (evalShResetAngle <= UPPER_ARM_RESET_ANGLE);

        let lockoutProgress = 0.0;
        if (this.state === "LOCKOUT" || (evalArm === "left" && lOverhead) || (evalArm === "right" && rOverhead)) {
            lockoutProgress = 1.0;
        } else if (this.state === "BOTTOM" || isEvalUpperArmLowered) {
            // Keep needle at 0% during Rack or bottom rest until upper arm rises above 75°
            lockoutProgress = 0.0;
        } else {
            const heightProg = Math.max(0.0, Math.min(1.0, (evalSh.y - evalWr.y + 0.08) / 0.38));
            const elbowProg = Math.max(0.0, Math.min(1.0, (evalElAngle - 70.0) / (ELBOW_LOCKOUT_ANGLE - 70.0)));
            const shoulderProg = Math.max(0.0, Math.min(1.0, (evalShAngle - UPPER_ARM_RESET_ANGLE) / (SHOULDER_LOCKOUT_ANGLE - UPPER_ARM_RESET_ANGLE)));
            const rawProg = shoulderProg * (0.45 + 0.30 * elbowProg + 0.25 * heightProg);
            lockoutProgress = Math.round(Math.max(0.0, Math.min(0.99, rawProg)) * 100) / 100;
        }

        // Update metrics cache
        this.metrics = {
            elbow_l: Math.round(elbowL * 10) / 10,
            elbow_r: Math.round(elbowR * 10) / 10,
            shoulder_l: Math.round(shoulderL * 10) / 10,
            shoulder_r: Math.round(shoulderR * 10) / 10,
            wrist_dist: Math.round(wristDist * 1000) / 1000,
            active_arm: this.activeArm,
            locked_arm: this.lockedArm,
            lockout_pending_arm: this.lockoutPendingArm,
            lockout_hold_progress: Math.round(lockoutHoldProgress * 100) / 100,
            state: this.state,
            hint: hint,
            lockout_progress: lockoutProgress
        };

        return { event, stats: this.getStats() };
    }

    _handleLockoutEntry(arm) {
        if (this.lastScoredArm !== null && this.lastScoredArm !== arm) {
            this.handSwitches += 1;
        }
        this.lastScoredArm = arm;
        this.activeArm = arm;
        this.lockedArm = arm;
        this.resetHoldStartTime = null;
        this.lockoutHoldStartTime = null;
        this.lockoutPendingArm = null;
        this.state = "LOCKOUT";
        this.totalReps += 1;
        if (arm === "left") {
            this.leftReps += 1;
        } else {
            this.rightReps += 1;
        }
    }

    getStats() {
        return {
            total_reps: this.totalReps,
            left_reps: this.leftReps,
            right_reps: this.rightReps,
            hand_switches: this.handSwitches,
            active_arm: this.activeArm,
            locked_arm: this.lockedArm,
            state: this.state,
            metrics: this.metrics
        };
    }
}
