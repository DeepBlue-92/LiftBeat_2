/**
 * Kettlebell Repetition & Hand Switch State Machine for Snatch and Jerk in JavaScript.
 * Tracks overhead lockout with 3D joint angle tolerances and counts only upon full descent below shoulder line.
 * Includes smart torso fallback when standing close to the camera (hips cut off).
 */

import { Point, toPoint, calculateAngle3D, euclideanDistance3D } from './kinematics.js';

export const NOSE = 0;
export const LEFT_SHOULDER = 11;
export const RIGHT_SHOULDER = 12;
export const LEFT_ELBOW = 13;
export const RIGHT_ELBOW = 14;
export const LEFT_WRIST = 15;
export const RIGHT_WRIST = 16;
export const LEFT_HIP = 23;
export const RIGHT_HIP = 24;

export const SHOULDER_LOCKOUT_ANGLE = 140.0;
export const ELBOW_LOCKOUT_ANGLE = 155.0;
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
        this.activeArm = null;       // 'left' or 'right'
        this.lastScoredArm = null;   // Tracks previous rep arm for simple hand switches
        this.state = "BOTTOM";       // "BOTTOM", "ASCENDING", "LOCKOUT", "DESCENDING"
        this.lockedArm = null;       // Arm currently locked out waiting for descent reset
        this.switchCandidate = false;

        this.metrics = {
            elbow_l: 0.0,
            elbow_r: 0.0,
            shoulder_l: 0.0,
            shoulder_r: 0.0,
            wrist_dist: 0.0,
            active_arm: null,
            locked_arm: null,
            state: this.state,
            hint: "Bereit",
            lockout_progress: 0.0
        };
    }

    process(landmarks) {
        if (!landmarks || landmarks.length < 25) {
            return { event: null, stats: this.getStats() };
        }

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

        // Calculate 3D angles
        const elbowL = calculateAngle3D(lSh, lEl, lWr);
        const shoulderL = calculateAngle3D(anchorHipL, lSh, lEl);

        const elbowR = calculateAngle3D(rSh, rEl, rWr);
        const shoulderR = calculateAngle3D(anchorHipR, rSh, rEl);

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
            if (wristPt.y < elbowPt.y && elbowAngle >= 138.0) {
                return true;
            }

            // Case C: Forearm cut off at upper webcam border (athlete standing close or camera angled down)
            const wristCutOff = (wristPt.y <= 0.10) || (wristPt.v !== null && wristPt.v < 0.40);
            if (wristCutOff && (wristPt.y < elbowPt.y || elbowAngle >= 135.0)) {
                return true;
            }

            return false;
        };

        const lOverhead = isArmOverhead(lSh, lEl, lWr, shoulderL, elbowL);
        const rOverhead = isArmOverhead(rSh, rEl, rWr, shoulderR, elbowR);

        let event = null;
        let hint = "";

        // 1. State: LOCKOUT -> Track if the scoring arm has begun its descent
        if (this.state === "LOCKOUT" && this.lockedArm) {
            const isStillOverhead = (
                (this.lockedArm === "left" && lOverhead) ||
                (this.lockedArm === "right" && rOverhead)
            );
            if (!isStillOverhead) {
                this.state = "DESCENDING";
            }
        }

        // 2. State: DESCENDING -> Must fully lower the scoring arm before counter re-arms
        if (this.state === "DESCENDING" && this.lockedArm) {
            const targetWr = this.lockedArm === "left" ? lWr : rWr;
            const targetEl = this.lockedArm === "left" ? lEl : rEl;
            const targetSh = this.lockedArm === "left" ? lSh : rSh;
            const targetHip = this.lockedArm === "left" ? anchorHipL : anchorHipR;
            const targetElAngle = this.lockedArm === "left" ? elbowL : elbowR;
            const targetShAngle = this.lockedArm === "left" ? shoulderL : shoulderR;

            // Full descent criteria:
            // Case A (Snatch / Swing): Hand drops down near waist / hips (well below mid-torso)
            const isSwingBottom = (targetWr.y > (targetSh.y + 0.20)) || (targetWr.y >= (targetHip.y - 0.08));

            // Case B (Jerk / Rack position): Hand at chest, elbow resting low against ribcage with acute angle
            const isRackBottom = (
                (targetWr.y > (targetSh.y + 0.08)) &&
                (targetEl.y > (targetSh.y + 0.12)) &&
                (targetElAngle < 110.0)
            );

            // Case C: Arm hanging relaxed along the body
            const isArmHanging = (targetShAngle < 75.0) && (targetWr.y > (targetSh.y + 0.15));

            if (isSwingBottom || isRackBottom || isArmHanging) {
                this.state = "BOTTOM";
                this.lockedArm = null;
            }
        }

        // 3. State: BOTTOM or ASCENDING -> Armed to score new reps!
        if (this.state === "BOTTOM" || this.state === "ASCENDING") {
            if (rOverhead) {
                this._handleLockoutEntry("right");
                event = "rep";
                hint = "Kettlebell anheben";
            } else if (lOverhead) {
                this._handleLockoutEntry("left");
                event = "rep";
                hint = "Kettlebell anheben";
            } else if (rWr.y < (rSh.y + 0.05)) {
                this.state = "ASCENDING";
                this.activeArm = "right";
                hint = "Kettlebell anheben";
            } else if (lWr.y < (lSh.y + 0.05)) {
                this.state = "ASCENDING";
                this.activeArm = "left";
                hint = "Kettlebell anheben";
            } else {
                hint = "Kettlebell anheben";
            }
        }

        // 4. Check for Swing Bottom & Hand Switch proximity
        const curWr = this.activeArm === "left" ? lWr : this.activeArm === "right" ? rWr : null;
        const curSh = this.activeArm === "left" ? lSh : this.activeArm === "right" ? rSh : null;

        if (curWr && curSh) {
            if (curWr.y > (curSh.y + 0.20)) {
                if (this.state !== "BOTTOM" && !this.lockedArm) {
                    this.state = "BOTTOM";
                }
                if (wristDist < HAND_SWITCH_DISTANCE_THRESHOLD) {
                    this.switchCandidate = true;
                }
            }
        }

        // Calculate visual Lockout-Progress (0.0 to 1.0) for the Vice City Dual-Needle Gauge
        const evalArm = this.activeArm || (rWr.y < lWr.y ? "right" : "left");
        const evalElAngle = evalArm === "right" ? elbowR : elbowL;
        const evalShAngle = evalArm === "right" ? shoulderR : shoulderL;
        const evalWr = evalArm === "right" ? rWr : lWr;
        const evalSh = evalArm === "right" ? rSh : lSh;

        const heightProg = Math.max(0.0, Math.min(1.0, (evalSh.y - evalWr.y + 0.08) / 0.38));
        const elbowProg = Math.max(0.0, Math.min(1.0, (evalElAngle - 70.0) / (ELBOW_LOCKOUT_ANGLE - 70.0)));
        // Natural rest angle threshold: 32 degrees (arms hanging with bell have ~20-30° lateral angle)
        const shoulderProg = Math.max(0.0, Math.min(1.0, (evalShAngle - 32.0) / (SHOULDER_LOCKOUT_ANGLE - 32.0)));

        let lockoutProgress = 0.0;
        if (this.state === "LOCKOUT" || (evalArm === "left" && lOverhead) || (evalArm === "right" && rOverhead)) {
            lockoutProgress = 1.0;
        } else if (this.state === "BOTTOM" || evalWr.y > (evalSh.y + 0.18) || evalShAngle < 32.0) {
            // Arm hanging down or at bottom of swing: strictly 0.0 (anchored at 6 o'clock)
            lockoutProgress = 0.0;
        } else {
            const rawProg = 0.40 * heightProg + 0.35 * elbowProg + 0.25 * shoulderProg;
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
