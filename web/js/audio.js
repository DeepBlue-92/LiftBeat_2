/**
 * Web Audio Synthesizer for Miami Vice Audio Feedback.
 * Runs directly in the browser and plays loud and clear over HDMI to TV speakers.
 */

class SoundSynthesizer {
    constructor() {
        this.ctx = null;
        this.isMuted = false;
    }

    _initContext() {
        if (!this.ctx) {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (AudioContext) {
                this.ctx = new AudioContext();
            }
        }
        if (this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume();
        }
    }

    playCountdownTick() {
        if (this.isMuted) return;
        this._initContext();
        if (!this.ctx) return;

        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = "sine";
        osc.frequency.setValueAtTime(523.25, now); // C5
        osc.frequency.exponentialRampToValueAtTime(392.0, now + 0.12);

        gain.gain.setValueAtTime(0.35, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

        osc.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(now);
        osc.stop(now + 0.13);
    }

    playCountdownGo() {
        if (this.isMuted) return;
        this._initContext();
        if (!this.ctx) return;

        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = "triangle";
        osc.frequency.setValueAtTime(659.25, now); // E5
        osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.28); // C6

        gain.gain.setValueAtTime(0.45, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

        osc.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(now);
        osc.stop(now + 0.36);
    }

    _playWarmNote(freq, startOffset = 0, duration = 0.24, volume = 0.28, type = "triangle", cutoff = 1500) {
        if (this.isMuted) return;
        this._initContext();
        if (!this.ctx) return;

        const now = this.ctx.currentTime + startOffset;
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();

        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);

        filter.type = "lowpass";
        filter.frequency.setValueAtTime(cutoff, now);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(volume, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(now);
        osc.stop(now + duration + 0.02);
    }

    playRepDing() {
        if (this.isMuted) return;
        this._initContext();
        if (!this.ctx) return;

        // Warm, pleasant marimba-like double-harmonic chime (no harsh high frequencies)
        this._playWarmNote(440.0, 0.0, 0.24, 0.34, "sine", 1300);       // A4 fundamental
        this._playWarmNote(659.25, 0.01, 0.18, 0.14, "triangle", 1300); // E5 gentle overtone
    }

    playHalfwayJingle() {
        // Upbeat Miami Vice rising triad: C5 -> E5 -> G5
        this._playWarmNote(523.25, 0.00, 0.20, 0.26, "triangle", 1800);
        this._playWarmNote(659.25, 0.11, 0.22, 0.28, "triangle", 1900);
        this._playWarmNote(783.99, 0.22, 0.34, 0.32, "sine", 2200);
    }

    playLastMinuteJingle() {
        // Energetic motivational push motif: G4 -> B4 -> D5 -> G5
        this._playWarmNote(392.00, 0.00, 0.16, 0.24, "triangle", 1700);
        this._playWarmNote(493.88, 0.10, 0.16, 0.26, "triangle", 1800);
        this._playWarmNote(587.33, 0.20, 0.18, 0.28, "triangle", 2000);
        this._playWarmNote(783.99, 0.31, 0.36, 0.32, "sine", 2200);
    }

    playFinalSprintJingle() {
        // Driving final sprint arpeggio: E5 -> G5 -> B5 -> E6
        this._playWarmNote(659.25, 0.00, 0.14, 0.24, "triangle", 2000);
        this._playWarmNote(783.99, 0.09, 0.14, 0.26, "triangle", 2100);
        this._playWarmNote(987.77, 0.18, 0.16, 0.28, "triangle", 2300);
        this._playWarmNote(1318.51, 0.27, 0.34, 0.28, "sine", 2400);
    }

    playSwitchChime() {
        if (this.isMuted) return;
        this._initContext();
        if (!this.ctx) return;

        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = "sine";
        osc.frequency.setValueAtTime(587.33, now); // D5
        osc.frequency.setValueAtTime(783.99, now + 0.08); // G5

        gain.gain.setValueAtTime(0.28, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

        osc.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(now);
        osc.stop(now + 0.3);
    }

    playWorkoutFinished() {
        if (this.isMuted) return;
        this._initContext();
        if (!this.ctx) return;

        const notes = [523.25, 659.25, 783.99, 1046.5]; // C - E - G - C major chord
        notes.forEach((freq, idx) => {
            this._playWarmNote(freq, idx * 0.12, 0.45, 0.26, "triangle", 2200);
        });
    }
}

export const sound = new SoundSynthesizer();
