// The real room as the game sees it: phone sensors, walls set up before play, furniture recognition.
(function (g) {
  'use strict';
  const G = g.MagicGeometry;
  const KEY = 'magicwand.field.v1';
  const HEIGHTS = { desk: { h: 0.75, label: '机' }, waist: { h: 1.1, label: '腰の高さ' }, wall: { h: 2.2, label: '壁' } };
  const VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18';

  class ARField {
    constructor() {
      let saved = {};
      try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (_) {}
      this.longFov = saved.longFov || 66;
      this.phoneHeight = saved.phoneHeight || 1.3;
      this.walls = [];
      this.camPos = [0, 0, 0];
      this.raw = null;
      this.yawOffset = null;
      this.dragYaw = 0;
      this.shared = null;      // { length } once both players pressed the same two floor points
      this.accelPeaks = [];
      this.scanMeshes = [];    // what the camera saw, used to hide things behind furniture
      this._listening = false;
    }

    save() {
      try { localStorage.setItem(KEY, JSON.stringify({ longFov: this.longFov, phoneHeight: this.phoneHeight })); } catch (_) {}
    }
    get floorY() { return -this.phoneHeight; }
    get sensorActive() { return !!this.raw; }

    // Must be called directly from a tap: iOS only shows the permission prompt then.
    async startSensors() {
      const asks = [g.DeviceOrientationEvent, g.DeviceMotionEvent]
        .filter(E => E && typeof E.requestPermission === 'function')
        .map(E => E.requestPermission().catch(() => 'denied'));
      await Promise.all(asks);
      if (this._listening) return;
      this._listening = true;
      g.addEventListener('deviceorientation', (e) => {
        if (e.alpha === null || e.beta === null) return;
        const angle = (g.screen && g.screen.orientation && g.screen.orientation.angle) || g.orientation || 0;
        this.raw = G.quatFromDevice(e.alpha, e.beta, e.gamma || 0, angle);
        if (this.yawOffset === null) this.yawOffset = -G.headingOf(this.raw);
      });
      g.addEventListener('devicemotion', (e) => {
        const a = e.acceleration;
        if (!a || a.x === null) return;
        const m = Math.hypot(a.x, a.y, a.z), now = performance.now();
        if (m > 6) this.accelPeaks.push({ t: now, m });
        while (this.accelPeaks.length && now - this.accelPeaks[0].t > 900) this.accelPeaks.shift();
      });
    }
    swung() {
      const now = performance.now();
      return this.accelPeaks.some(p => now - p.t < 900 && p.m > 9);
    }

    quat() {
      if (!this.raw) return null;
      return G.qmul(G.axisAngle(0, 1, 0, this.yawOffset + this.dragYaw), this.raw);
    }
    dirFromScreen(sx, sy, video) {
      const q = this.quat();
      if (!q || !video.videoWidth) return null;
      return G.rotate(q, G.screenRay(sx, sy, video.videoWidth, video.videoHeight, g.innerWidth, g.innerHeight, this.longFov));
    }
    floorAt(sx, sy, video) {
      const d = this.dirFromScreen(sx, sy, video);
      return d ? G.floorHit(this.camPos, d, this.floorY) : null;
    }
    verticalFov(video) {
      if (!video.videoWidth) return 58;
      return G.verticalFov(video.videoWidth, video.videoHeight, g.innerWidth, g.innerHeight, this.longFov);
    }

    addWall(a, b, kind, src) {
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (len < 0.15) return false;
      this.walls.push({ a: [a[0], a[2]], b: [b[0], b[2]], h: typeof kind === 'number' ? kind : HEIGHTS[kind].h, src: src || 'finger' });
      return true;
    }
    // Undo takes back the last wall placed by finger; a scan is removed with clear().
    undo() {
      for (let i = this.walls.length - 1; i >= 0; i--) if (this.walls[i].src === 'finger') { this.walls.splice(i, 1); return true; }
      return false;
    }
    clear() { this.walls = []; this.scanMeshes = []; }

    // Every distance on the floor scales with the assumed phone height.
    setPhoneHeight(h) {
      h = Math.max(0.6, Math.min(2.0, h));
      const k = h / this.phoneHeight;
      const s = p => [this.camPos[0] + (p[0] - this.camPos[0]) * k, this.camPos[2] + (p[1] - this.camPos[2]) * k];
      this.walls.forEach(w => {
        w.a = s(w.a); w.b = s(w.b);
        if (w.src === 'scan') { w.h *= k; w.t *= k; }
      });
      this.scanMeshes.forEach(m => {
        for (let i = 0; i < m.pos.length; i++) m.pos[i] = this.camPos[i % 3] + (m.pos[i] - this.camPos[i % 3]) * k;
      });
      if (this.shared) this.shared.length *= k;
      this.phoneHeight = Math.round(h * 100) / 100;
      this.save();
    }

    // Move everything into the frame both players share.
    alignShared(a, b) {
      const fr = G.frameFromPoints(a, b);
      if (fr.length < 0.4) return false;
      const conv = p => { const r = G.toFrame([p[0], 0, p[1]], fr); return [r[0], r[2]]; };
      this.walls.forEach(w => { w.a = conv(w.a); w.b = conv(w.b); });
      this.scanMeshes.forEach(m => {
        for (let i = 0; i < m.pos.length; i += 3) m.pos.set(G.toFrame([m.pos[i], m.pos[i + 1], m.pos[i + 2]], fr), i);
      });
      this.camPos = G.toFrame(this.camPos, fr);
      this.yawOffset = (this.yawOffset || 0) - fr.theta;
      this.shared = { length: fr.length };
      return true;
    }
  }

  g.MagicField = { ARField, HEIGHTS };
})(window);
