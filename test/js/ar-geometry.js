// Pure math for the AR field: device orientation, camera angle of view, floor hits, shared frame.
(function (g) {
  'use strict';
  const D2R = Math.PI / 180;

  function qmul(a, b) {
    return [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
    ];
  }
  function axisAngle(x, y, z, a) {
    const s = Math.sin(a / 2);
    return [x * s, y * s, z * s, Math.cos(a / 2)];
  }
  // deviceorientation angles -> camera orientation (y up, -z is where the back camera looks).
  function quatFromDevice(alpha, beta, gamma, screenAngle) {
    let q = qmul(qmul(axisAngle(0, 1, 0, alpha * D2R), axisAngle(1, 0, 0, beta * D2R)), axisAngle(0, 0, 1, -gamma * D2R));
    q = qmul(q, axisAngle(1, 0, 0, -Math.PI / 2));
    return qmul(q, axisAngle(0, 0, 1, -(screenAngle || 0) * D2R));
  }
  function rotate(q, v) {
    const p = qmul(qmul(q, [v[0], v[1], v[2], 0]), [-q[0], -q[1], -q[2], q[3]]);
    return [p[0], p[1], p[2]];
  }
  function rotY(v, a) {
    const c = Math.cos(a), s = Math.sin(a);
    return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
  }
  // Heading around +y. 0 means looking toward -z.
  function headingOf(q) {
    let f = rotate(q, [0, 0, -1]);
    if (Math.hypot(f[0], f[2]) < 0.2) { // looking straight down or up: use the top of the screen
      const u = rotate(q, [0, 1, 0]);
      f = f[1] < 0 ? u : [-u[0], -u[1], -u[2]];
    }
    return Math.atan2(-f[0], -f[2]);
  }

  // longFov is the angle of view across the long side of the camera frame.
  function focalPx(vw, vh, longFov) {
    return Math.max(vw, vh) / 2 / Math.tan(longFov * D2R / 2);
  }
  // Vertical angle of view of what is actually visible when the video covers the screen.
  function verticalFov(vw, vh, cw, ch, longFov) {
    const scale = Math.max(cw / vw, ch / vh);
    return 2 * Math.atan(ch / scale / 2 / focalPx(vw, vh, longFov)) / D2R;
  }
  // Ray (camera frame) through a screen point.
  function screenRay(sx, sy, vw, vh, cw, ch, longFov) {
    const scale = Math.max(cw / vw, ch / vh), f = focalPx(vw, vh, longFov);
    const v = [(sx - cw / 2) / scale / f, -(sy - ch / 2) / scale / f, -1];
    const n = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / n, v[1] / n, v[2] / n];
  }
  // Point where a ray from the camera meets the floor `height` metres below it.
  function floorHit(camPos, dir, floorY, maxDist) {
    if (dir[1] > -0.06) return null;
    const t = (floorY - camPos[1]) / dir[1];
    if (t <= 0 || t * Math.hypot(dir[0], dir[2]) > (maxDist || 12)) return null;
    return [camPos[0] + dir[0] * t, floorY, camPos[2] + dir[2] * t];
  }

  // Two taps on the same real thing from two phone directions fix the angle of view.
  function solveFov(a, b, size) {
    const { vw, vh, cw, ch } = size;
    function err(fov) {
      const u = rotate(a.q, screenRay(a.x, a.y, vw, vh, cw, ch, fov));
      const v = rotate(b.q, screenRay(b.x, b.y, vw, vh, cw, ch, fov));
      return Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2])));
    }
    const turned = Math.acos(Math.max(-1, Math.min(1, dot(rotate(a.q, [0, 0, -1]), rotate(b.q, [0, 0, -1])))));
    if (turned < 10 * D2R) return { ok: false, reason: 'turn' };
    let best = 66, bestE = Infinity;
    for (let f = 35; f <= 100; f += 0.1) {
      const e = err(f);
      if (e < bestE) { bestE = e; best = f; }
    }
    if (bestE > 3 * D2R || best <= 35.2 || best >= 99.8) return { ok: false, reason: 'mismatch' };
    return { ok: true, fov: Math.round(best * 10) / 10, errorDeg: bestE / D2R };
  }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

  // Frame whose origin is floor point A and whose +x points to floor point B.
  function frameFromPoints(a, b) {
    const dx = b[0] - a[0], dz = b[2] - a[2];
    return { origin: [a[0], 0, a[2]], theta: Math.atan2(-dz, dx), length: Math.hypot(dx, dz) };
  }
  function toFrame(p, frame) {
    const r = rotY([p[0] - frame.origin[0], 0, p[2] - frame.origin[2]], -frame.theta);
    return [r[0], p[1], r[2]];
  }

  const api = { quatFromDevice, qmul, axisAngle, rotate, rotY, headingOf, focalPx, verticalFov, screenRay, floorHit, solveFov, frameFromPoints, toFrame };
  g.MagicGeometry = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
