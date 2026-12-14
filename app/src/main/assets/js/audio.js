// Procedural + Stereo OGG Nature Audio Engine for ELDERWILD

const AMBIENT_TRACKS = [
  { key: 'meadow', url: './audio/meadow_breeze.ogg', baseVol: 0.24 },
  { key: 'water', url: './audio/lakeside_waves.ogg', baseVol: 0.0 },
  { key: 'highland', url: './audio/highland_wind.ogg', baseVol: 0.0 },
  { key: 'twilight', url: './audio/twilight_forest.ogg', baseVol: 0.0 },
];

export class ProceduralAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.windGain = null;
    this.windFilter = null;
    this.waterGain = null;
    this.waterFilter = null;
    this.noiseBuffer = null;

    this.ambientBeds = new Map();
    this.ambientStarted = false;

    this.muted = false;
    this.paused = false;
    this.initialized = false;
  }

  initAmbientBeds() {
    if (this.ambientStarted || typeof Audio === 'undefined') return;
    this.ambientStarted = true;
    for (const track of AMBIENT_TRACKS) {
      try {
        const el = new Audio(track.url);
        el.loop = true;
        el.preload = 'auto';
        el.volume = this.muted || this.paused ? 0 : track.baseVol;
        const p = el.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
        this.ambientBeds.set(track.key, { el, vol: track.baseVol });
      } catch (_) {}
    }
  }

  unlock() {
    this.initAmbientBeds();
    if (!this.paused && !this.muted) {
      for (const bed of this.ambientBeds.values()) {
        if (bed.el.paused) {
          const p = bed.el.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      }
    }

    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended' && !this.paused) {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);

      // Build 2-second seamless filtered pink-ish noise buffer
      const sampleRate = this.ctx.sampleRate;
      const length = sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.02) * 0.45;
      }

      // 1. Mountain Wind Ambience Loop
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = this.noiseBuffer;
      windSrc.loop = true;

      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 340;
      this.windFilter.Q.value = 0.85;

      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.04;

      windSrc.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.masterGain);
      windSrc.start();

      // 2. Soft Pond Water Lapping Loop
      const waterSrc = this.ctx.createBufferSource();
      waterSrc.buffer = this.noiseBuffer;
      waterSrc.loop = true;

      this.waterFilter = this.ctx.createBiquadFilter();
      this.waterFilter.type = 'lowpass';
      this.waterFilter.frequency.value = 620;
      this.waterFilter.Q.value = 1.4;

      this.waterGain = this.ctx.createGain();
      this.waterGain.gain.value = 0.0;

      waterSrc.connect(this.waterFilter);
      this.waterFilter.connect(this.waterGain);
      this.waterGain.connect(this.masterGain);
      waterSrc.start();

      this.initialized = true;
    } catch (_) {
      // Ignore audio init restrictions if browser blocks before gesture
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.05);
    }
    for (const bed of this.ambientBeds.values()) {
      bed.el.volume = this.muted || this.paused ? 0 : bed.vol;
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    for (const bed of this.ambientBeds.values()) {
      if (this.paused) {
        bed.el.pause();
      } else if (!this.muted) {
        const p = bed.el.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    }
    if (!this.ctx) return;
    if (this.paused) {
      this.ctx.suspend().catch(() => {});
    } else if (!this.muted) {
      this.ctx.resume().catch(() => {});
    }
  }

  updateAmbience(elapsed, elevation, speed, isGliding, nearestWaterDist, isTwilightOrNight = false) {
    const altFactor = Math.min(1, Math.max(0, elevation / 95));
    const speedFactor = Math.min(1, speed / 22);
    const waterProx = nearestWaterDist >= 0 ? Math.max(0, 1 - nearestWaterDist / 48) : 0;

    if (!this.paused && !this.muted && this.ambientBeds.size > 0) {
      const targetVolumes = {
        meadow: Math.max(0.05, 0.28 * (1 - altFactor * 0.6) * (isTwilightOrNight ? 0.55 : 1.0)),
        water: waterProx * waterProx * 0.34,
        highland: Math.min(0.36, altFactor * 0.28 + (isGliding ? 0.16 : 0) + speedFactor * 0.06),
        twilight: isTwilightOrNight ? 0.28 : 0.05,
      };
      for (const [k, bed] of this.ambientBeds.entries()) {
        const tv = Math.min(1, Math.max(0, targetVolumes[k] ?? 0));
        bed.vol += (tv - bed.vol) * 0.08;
        bed.el.volume = Math.min(1, Math.max(0, bed.vol));
      }
    }

    if (!this.initialized || !this.ctx || this.paused || this.muted) return;
    const now = this.ctx.currentTime;

    // Gentle mountain wind swells with altitude, gliding speed & natural gusts
    const gust = 0.5 + 0.5 * Math.sin(elapsed * 0.42) * Math.cos(elapsed * 0.19);
    const targetWindGain = 0.035 + altFactor * 0.11 + speedFactor * 0.08 + (isGliding ? 0.14 : 0) + gust * 0.04;
    const targetWindFreq = 260 + altFactor * 360 + speedFactor * 420 + (isGliding ? 450 : 0) + gust * 140;

    this.windGain.gain.setTargetAtTime(Math.min(0.36, targetWindGain), now, 0.18);
    this.windFilter.frequency.setTargetAtTime(targetWindFreq, now, 0.18);

    // Soft pond water lapping rises smoothly near shorelines & ponds
    const lapWave = 0.55 + 0.45 * Math.sin(elapsed * 1.45);
    const targetWaterGain = waterProx * waterProx * 0.22 * lapWave;
    this.waterGain.gain.setTargetAtTime(targetWaterGain, now, 0.18);
    this.waterFilter.frequency.setTargetAtTime(420 + lapWave * 280, now, 0.2);
  }

  playFootstep(surface = 'grass', intensity = 1.0) {
    if (!this.initialized || !this.ctx || !this.noiseBuffer || this.muted || this.paused) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    if (surface === 'water') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(750, now);
      filter.frequency.exponentialRampToValueAtTime(320, now + 0.18);
      filter.Q.value = 1.6;
      gain.gain.setValueAtTime(0.16 * intensity, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      src.start(now, Math.random() * 1.2, 0.22);
    } else if (surface === 'rock' || surface === 'climb') {
      filter.type = 'highpass';
      filter.frequency.value = surface === 'climb' ? 950 : 1200;
      gain.gain.setValueAtTime(0.11 * intensity, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      src.start(now, Math.random() * 1.4, 0.09);

      // Subtle low mineral thud
      const osc = this.ctx.createOscillator();
      const oscGain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(surface === 'climb' ? 135 : 155, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.065);
      oscGain.gain.setValueAtTime(0.09 * intensity, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(oscGain);
      oscGain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.08);
    } else {
      // Grass / meadow rustle step
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1600 + Math.random() * 450, now);
      filter.Q.value = 1.1;
      gain.gain.setValueAtTime(0.085 * intensity, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      src.start(now, Math.random() * 1.3, 0.12);
    }
  }

  playHarvestChime(isShard = false) {
    if (!this.initialized || !this.ctx || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const notes = isShard ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 739.99, 880.0];

    notes.forEach((freq, idx) => {
      const start = now + idx * 0.065;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = isShard ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(isShard ? 0.14 : 0.11, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.42);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  }

  playSwordSwing() {
    if (!this.initialized || !this.ctx || !this.noiseBuffer || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.16);
    filter.Q.value = 1.8;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 1.1, 0.18);
  }

  playHitImpact(defeated = false) {
    if (!this.initialized || !this.ctx || this.muted || this.paused) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(defeated ? 240 : 185, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.14);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);

    if (defeated) {
      this.playHarvestChime(false);
    }
  }

  playPlayerHurt() {
    if (!this.initialized || !this.ctx || this.muted || this.paused) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.22);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.25);
  }
}

