// Turns a few camera stills (relative depth + floor mask + phone orientation) into a room:
// where the floor is free, where walls and furniture stand, and how high they are.
// Pure functions: no DOM, no three.js, so they can be tested with node.
(function (g) {
  'use strict';
  const G = (typeof module !== 'undefined' && module.exports) ? require('./ar-geometry.js') : g.MagicGeometry;
  const FLOOR = 1, PERSON = 2, CEILING = 3;
  const FAR = 9; // metres; anything farther is ignored

  // World direction through every pixel, scaled so that the ray parameter is the depth along the view axis.
  function rays(frame) {
    const { w, h, quat, longFov } = frame;
    const f = G.focalPx(w, h, longFov);
    const right = G.rotate(quat, [1, 0, 0]), up = G.rotate(quat, [0, 1, 0]), fwd = G.rotate(quat, [0, 0, -1]);
    const out = new Float32Array(w * h * 3);
    for (let v = 0; v < h; v++) {
      const y = -(v + 0.5 - h / 2) / f;
      for (let u = 0; u < w; u++) {
        const x = (u + 0.5 - w / 2) / f, i = (v * w + u) * 3;
        for (let k = 0; k < 3; k++) out[i + k] = fwd[k] + right[k] * x + up[k] * y;
      }
    }
    return out;
  }

  // The network gives d = s / z + t. On floor pixels z is known from the phone height: 1/z = -ray.y / height.
  function fitFloor(frame, ray, camHeight) {
    const { w, h, depth, label } = frame;
    let q = [], d = [];
    for (let v = 2; v < h - 2; v += 3) {
      for (let u = 2; u < w - 2; u += 3) {
        const i = v * w + u;
        if (label[i] !== FLOOR || label[i - 2] !== FLOOR || label[i + 2] !== FLOOR) continue;
        const inv = -ray[i * 3 + 1] / camHeight;
        if (inv < 0.08 || inv > 4) continue;
        q.push(inv); d.push(depth[i]);
      }
    }
    return fitLine(q, d, 120);
  }

  // Returns null unless the points really lie on the line: a doubtful scale is worse than none.
  function fitLine(q, d, need, minSpread = 0.015, maxError = 0.5) {
    if (q.length < need) return null;
    let keep = q.map((_, i) => i), s = 0, t = 0, spread = 0;
    for (let round = 0; round < 6; round++) {
      let n = 0, mq = 0, md = 0;
      for (const i of keep) { n++; mq += q[i]; md += d[i]; }
      mq /= n; md /= n;
      let sqq = 0, sqd = 0;
      for (const i of keep) { sqq += (q[i] - mq) ** 2; sqd += (q[i] - mq) * (d[i] - md); }
      if (sqq < 1e-9) return null;
      s = sqd / sqq; t = md - s * mq; spread = Math.sqrt(sqq / n);
      const res = q.map((x, i) => Math.abs(d[i] - (s * x + t)));
      const sorted = [...res].sort((a, b) => a - b);
      const limit = Math.max(sorted[Math.floor(sorted.length * 0.5)] * 2.5, 1e-6);
      keep = res.map((r, i) => (r <= limit ? i : -1)).filter(i => i >= 0);
    }
    if (!(s > 0) || spread < minSpread) return null;
    let err = 0;
    for (const i of keep) err += (d[i] - (s * q[i] + t)) ** 2;
    if (Math.sqrt(err / keep.length) > maxError * s * spread || keep.length < q.length * 0.45) return null;
    return { s, t, samples: q.length };
  }

  // A still without floor in it (a window, a TV) takes its scale from a neighbour that looks partly the same way.
  // Both were taken from the same spot, so every point of the neighbour can be found again in it.
  function fitOverlap(frame, others) {
    const inv = [-frame.quat[0], -frame.quat[1], -frame.quat[2], frame.quat[3]];
    const f = G.focalPx(frame.w, frame.h, frame.longFov), q = [], d = [];
    for (const o of others) {
      const { w, h, label } = o.frame;
      for (let v = 2; v < h - 2; v += 5) {
        for (let u = 2; u < w - 2; u += 5) {
          const i = v * w + u, z = o.z[i];
          if (label[i] === PERSON || !steady(o.z, w, i)) continue;
          const c = G.rotate(inv, [o.ray[i * 3] * z, o.ray[i * 3 + 1] * z, o.ray[i * 3 + 2] * z]);
          if (c[2] > -0.1) continue;
          const x = Math.floor(frame.w / 2 + c[0] / -c[2] * f), y = Math.floor(frame.h / 2 - c[1] / -c[2] * f);
          if (x < 0 || y < 0 || x >= frame.w || y >= frame.h) continue;
          q.push(1 / -c[2]); d.push(frame.depth[y * frame.w + x]);
        }
      }
    }
    return fitLine(q, d, 300, 0.04, 0.35);
  }

  // Scale every still that can be scaled: from the floor first, then from already scaled neighbours.
  function fitAll(frames, camHeight) {
    const out = frames.map(() => null), done = [];
    const keep = (n, fit, ray) => { out[n] = fit; done.push({ frame: frames[n], ray, z: metricDepth(frames[n], fit) }); };
    frames.forEach((frame, n) => {
      const ray = rays(frame), fit = fitFloor(frame, ray, camHeight);
      if (fit) keep(n, fit, ray);
    });
    for (let again = done.length > 0; again;) {
      again = false;
      frames.forEach((frame, n) => {
        if (out[n]) return;
        const fit = fitOverlap(frame, done);
        if (fit) { keep(n, fit, rays(frame)); again = true; }
      });
    }
    return out;
  }

  // Metres along the view axis for every pixel (0 = unknown or too far).
  function metricDepth(frame, fit) {
    const z = new Float32Array(frame.depth.length);
    for (let i = 0; i < z.length; i++) {
      const inv = (frame.depth[i] - fit.t) / fit.s;
      z[i] = inv > 1 / FAR ? 1 / inv : 0;
    }
    return z;
  }

  // Pixels on a jump between near and far things float in the air; leave them out.
  function steady(z, w, i) {
    const a = z[i], near = x => x > 0 && Math.abs(x - a) < 0.06 * a + 0.03;
    return a > 0 && near(z[i - 2]) && near(z[i + 2]) && near(z[i - 2 * w]) && near(z[i + 2 * w]);
  }

  function collect(frame, ray, z, camPos, camHeight, out) {
    const { w, h, label } = frame;
    const f = G.focalPx(w, h, frame.longFov), step = 3;
    for (let v = 2; v < h - 2; v += step) {
      for (let u = 2; u < w - 2; u += step) {
        const i = v * w + u;
        if (label[i] === PERSON || label[i] === CEILING || !steady(z, w, i)) continue;
        const d = z[i];
        const x = camPos[0] + ray[i * 3] * d, z2 = camPos[2] + ray[i * 3 + 2] * d, height = camHeight + ray[i * 3 + 1] * d;
        const area = (d * step / f) ** 2;
        if (label[i] === FLOOR || height < 0.16) { if (height < 0.3) out.floor.push(x, z2, area); continue; }
        if (height > 2.3) continue;
        out.solid.push(x, z2, height, area);
      }
    }
  }

  const spin = (x, z, a) => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];

  // Rooms are boxes: find the angle at which walls line up with the grid.
  function roomAngle(solid) {
    let best = 0, bestScore = -1;
    for (let deg = 0; deg < 90; deg++) {
      const a = deg * Math.PI / 180, hx = new Map(), hz = new Map();
      for (let i = 0; i < solid.length; i += 4) {
        const [x, z] = spin(solid[i], solid[i + 1], a), k = solid[i + 3];
        const bx = Math.round(x * 10), bz = Math.round(z * 10);
        hx.set(bx, (hx.get(bx) || 0) + k); hz.set(bz, (hz.get(bz) || 0) + k);
      }
      let score = 0;
      for (const n of hx.values()) score += n * n;
      for (const n of hz.values()) score += n * n;
      if (score > bestScore) { bestScore = score; best = a; }
    }
    return best;
  }

  function percentile(pairs, p) {
    pairs.sort((a, b) => a[0] - b[0]);
    let total = 0; for (const e of pairs) total += e[1];
    let sum = 0;
    for (const e of pairs) { sum += e[1]; if (sum >= total * p) return e[0]; }
    return pairs.length ? pairs[pairs.length - 1][0] : 0;
  }

  // Heights are kept in steps of 20 cm so that neighbouring cells join up.
  const level = h => Math.max(1, Math.min(11, Math.ceil(h * 5 - 0.3))) / 5;

  // Cells of the same height are joined into as few rectangles as possible.
  function rectangles(grid, nx, nz) {
    const used = new Uint8Array(nx * nz), out = [];
    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++) {
        const hv = grid[z * nx + x];
        if (!hv || used[z * nx + x]) continue;
        let w = 1;
        while (x + w < nx && grid[z * nx + x + w] === hv && !used[z * nx + x + w]) w++;
        let d = 1;
        grow: while (z + d < nz) {
          for (let k = 0; k < w; k++) if (grid[(z + d) * nx + x + k] !== hv || used[(z + d) * nx + x + k]) break grow;
          d++;
        }
        for (let j = 0; j < d; j++) for (let k = 0; k < w; k++) used[(z + j) * nx + x + k] = 1;
        out.push({ x, z, w, d, h: hv });
      }
    }
    return out;
  }

  // frames: [{ w, h, depth, label, quat, longFov }] → walls in the { a, b, h, t } form the game uses.
  function buildRoom(frames, camPos, camHeight) {
    const pts = { solid: [], floor: [] }, used = [];
    const fits = fitAll(frames, camHeight);
    for (let n = 0; n < frames.length; n++) {
      const frame = frames[n], fit = fits[n];
      if (!fit) continue;
      collect(frame, rays(frame), metricDepth(frame, fit), camPos, camHeight, pts);
      used.push({ index: n, fit });
    }
    if (pts.solid.length < 200) return { ok: false, used: used.length };

    const angle = roomAngle(pts.solid);
    const xs = [], zs = [];
    for (let i = 0; i < pts.solid.length; i += 4) {
      const [x, z] = spin(pts.solid[i], pts.solid[i + 1], angle);
      xs.push([x, pts.solid[i + 3]]); zs.push([z, pts.solid[i + 3]]);
    }
    for (let i = 0; i < pts.floor.length; i += 3) {
      const [x, z] = spin(pts.floor[i], pts.floor[i + 1], angle);
      xs.push([x, pts.floor[i + 2]]); zs.push([z, pts.floor[i + 2]]);
    }
    const [cx, cz] = spin(camPos[0], camPos[2], angle);
    // A side nobody looked at gets an ordinary room's distance instead of a wall at the player's back.
    const looked = used.map(u => { const d = G.rotate(frames[u.index].quat, [0, 0, -1]); return spin(d[0], d[2], angle); });
    const margin = (ax, az) => (looked.some(([x, z]) => (x * ax + z * az) / (Math.hypot(x, z) || 1) > 0.7) ? 0.5 : 1.6);
    const room = {
      minX: Math.max(cx - 5, Math.min(percentile(xs, 0.02), cx - margin(-1, 0))),
      maxX: Math.min(cx + 5, Math.max(percentile(xs, 0.98), cx + margin(1, 0))),
      minZ: Math.max(cz - 5, Math.min(percentile(zs, 0.02), cz - margin(0, -1))),
      maxZ: Math.min(cz + 5, Math.max(percentile(zs, 0.98), cz + margin(0, 1)))
    };

    const CELL = 0.2;
    const nx = Math.max(1, Math.ceil((room.maxX - room.minX) / CELL)), nz = Math.max(1, Math.ceil((room.maxZ - room.minZ) / CELL));
    const bins = new Float32Array(nx * nz * 24);
    for (let i = 0; i < pts.solid.length; i += 4) {
      const [x, z] = spin(pts.solid[i], pts.solid[i + 1], angle);
      const gx = Math.floor((x - room.minX) / CELL), gz = Math.floor((z - room.minZ) / CELL);
      if (gx < 0 || gz < 0 || gx >= nx || gz >= nz) continue;
      bins[(gz * nx + gx) * 24 + Math.min(23, Math.floor(pts.solid[i + 2] / 0.1))] += pts.solid[i + 3];
    }
    const grid = new Float32Array(nx * nz);
    for (let gz = 0; gz < nz; gz++) {
      for (let gx = 0; gx < nx; gx++) {
        // Never build something on top of the player.
        const px = room.minX + (gx + 0.5) * CELL, pz = room.minZ + (gz + 0.5) * CELL;
        if (Math.hypot(px - cx, pz - cz) < 0.55) continue;
        const c = (gz * nx + gx) * 24;
        let total = 0, top = 0;
        for (let b = 0; b < 24; b++) { total += bins[c + b]; if (bins[c + b] > 0.0008) top = (b + 0.5) * 0.1; }
        if (total > 0.006 && top > 0) grid[gz * nx + gx] = level(top);
      }
    }
    // A lonely low cell is noise.
    const clean = grid.slice();
    for (let gz = 0; gz < nz; gz++) {
      for (let gx = 0; gx < nx; gx++) {
        const i = gz * nx + gx;
        if (!grid[i] || grid[i] > 0.8) continue;
        const has = (x, z) => x >= 0 && z >= 0 && x < nx && z < nz && grid[z * nx + x] > 0;
        if (!has(gx - 1, gz) && !has(gx + 1, gz) && !has(gx, gz - 1) && !has(gx, gz + 1)) clean[i] = 0;
      }
    }

    const back = (x, z) => spin(x, z, -angle);
    const slab = (x0, z0, x1, z1, height, src) => {
      const alongX = x1 - x0 >= z1 - z0;
      const a = alongX ? back(x0, (z0 + z1) / 2) : back((x0 + x1) / 2, z0);
      const b = alongX ? back(x1, (z0 + z1) / 2) : back((x0 + x1) / 2, z1);
      return { a, b, h: height, t: +(alongX ? z1 - z0 : x1 - x0).toFixed(2), src };
    };
    const rects = rectangles(clean, nx, nz)
      .sort((p, q) => q.w * q.d * q.h - p.w * p.d * p.h).slice(0, 48);
    const walls = rects.map(r => slab(
      room.minX + r.x * CELL, room.minZ + r.z * CELL,
      room.minX + (r.x + r.w) * CELL, room.minZ + (r.z + r.d) * CELL, r.h, 'scan'));
    // The room is closed on all four sides, also where the camera did not look.
    const T = 0.1;
    walls.push(
      slab(room.minX - T, room.minZ - T, room.maxX + T, room.minZ, 2.2, 'boundary'),
      slab(room.minX - T, room.maxZ, room.maxX + T, room.maxZ + T, 2.2, 'boundary'),
      slab(room.minX - T, room.minZ, room.minX, room.maxZ, 2.2, 'boundary'),
      slab(room.maxX, room.minZ, room.maxX + T, room.maxZ, 2.2, 'boundary'));
    return {
      ok: true, walls, used: used.length, angle,
      size: [+(room.maxX - room.minX).toFixed(2), +(room.maxZ - room.minZ).toFixed(2)],
      corners: [back(room.minX, room.minZ), back(room.maxX, room.minZ), back(room.maxX, room.maxZ), back(room.minX, room.maxZ)],
      obstacles: rects.length, fits: used
    };
  }

  // A see-nothing, hide-everything surface shaped like what the camera saw: virtual things go behind it.
  function occluderMesh(frame, camPos, camHeight, fit) {
    const ray = rays(frame), z = metricDepth(frame, fit), { w, h, label } = frame, step = 6;
    const nu = Math.floor((w - 1) / step) + 1, nv = Math.floor((h - 1) / step) + 1;
    const pos = new Float32Array(nu * nv * 3), depthAt = new Float32Array(nu * nv), index = [];
    const floorY = camPos[1] - camHeight;
    for (let b = 0; b < nv; b++) {
      for (let a = 0; a < nu; a++) {
        const i = (b * step) * w + a * step, k = b * nu + a, d = z[i];
        const y = camPos[1] + ray[i * 3 + 1] * d;
        if (!d || label[i] === FLOOR || label[i] === PERSON || y - floorY < 0.1) continue;
        depthAt[k] = d;
        pos.set([camPos[0] + ray[i * 3] * d, y, camPos[2] + ray[i * 3 + 2] * d], k * 3);
      }
    }
    const solid = (p, q, r) => {
      const a = depthAt[p], b = depthAt[q], c = depthAt[r];
      if (a && b && c && Math.max(a, b, c) / Math.min(a, b, c) < 1.12) index.push(p, q, r);
    };
    for (let b = 0; b < nv - 1; b++) {
      for (let a = 0; a < nu - 1; a++) {
        const k = b * nu + a;
        solid(k, k + nu, k + 1); solid(k + 1, k + nu, k + nu + 1);
      }
    }
    return { pos, index: Uint32Array.from(index) };
  }

  // Ceilings in homes are about 2.4 m: when one is in view it tells how high the phone is.
  function heightFromCeiling(frames) {
    const found = [];
    for (const frame of frames) {
      const ray = rays(frame), fit = fitFloor(frame, ray, 1);
      if (!fit) continue;
      const z = metricDepth(frame, fit), up = [];
      for (let i = 0; i < z.length; i += 7) if (frame.label[i] === CEILING && z[i]) up.push(1 + ray[i * 3 + 1] * z[i]);
      if (up.length < 200) continue;
      up.sort((a, b) => a - b);
      found.push(2.4 / up[up.length >> 1]);
    }
    if (found.length < 2) return null;
    found.sort((a, b) => a - b);
    const h = found[found.length >> 1];
    return h > 0.7 && h < 1.8 ? +h.toFixed(2) : null;
  }

  const api = { buildRoom, occluderMesh, heightFromCeiling, fitFloor, fitAll, rays, metricDepth, FLOOR, PERSON, CEILING };
  g.MagicRoom = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
