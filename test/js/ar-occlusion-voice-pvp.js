(function (global) {
  'use strict';

  // --- 1. AR Terrain & Object-Recognition Occlusion + Virtual Terrain Fallback ---
  class OcclusionManager {
    constructor(THREE, scene, virtualBarriers, floorY = -1.65) {
      this.THREE = THREE;
      this.scene = scene;
      this.virtualBarriers = virtualBarriers;
      this.floorY = floorY;
      this.baseFloorY = floorY;
      this.mode = 'virtual'; // 'ai' | 'virtual'
      this.detector = null;
      this.aiInitializing = false;
      this.aiTerrain = []; // { id, type, label, box, cx, cz, hw, hh, hd, mesh, wire, seenAt }
      this.virtualTerrain = this._buildVirtualTerrain(virtualBarriers);
      this.aiGroup = new THREE.Group();
      this.scene.add(this.aiGroup);
      this.aiFloorMesh = this._createAIFloorVisual();
      this.aiGroup.add(this.aiFloorMesh);
      this.lastDetectAt = 0;
      this.onStatusChange = null;
      this._probeCanvas = document.createElement('canvas');
      this._probeCanvas.width = 64;
      this._probeCanvas.height = 48;
      this._probeCtx = this._probeCanvas.getContext('2d', { willReadFrequently: true });
      this.setMode('virtual', '仮想地形');
    }

    _buildVirtualTerrain(barriers) {
      const THREE = this.THREE;
      return barriers.map(b => {
        const hw = b.userData.width * 0.5;
        const hh = b.userData.height * 0.5;
        const hd = b.userData.depth * 0.5;
        const box = new THREE.Box3(
          new THREE.Vector3(b.position.x - hw, b.position.y - hh, b.position.z - hd),
          new THREE.Vector3(b.position.x + hw, b.position.y + hh, b.position.z + hd)
        );
        return {
          id: b.userData.id,
          type: b.userData.type || 'obstacle',
          label: b.userData.label || '石柱',
          box,
          cx: b.position.x,
          cz: b.position.z,
          hw, hh, hd,
          mesh: b
        };
      });
    }

    _createAIFloorVisual() {
      const THREE = this.THREE;
      const grid = new THREE.GridHelper(18, 18, 0x56d8ff, 0x2b6a8a);
      grid.position.y = this.floorY + 0.01;
      grid.material.transparent = true;
      grid.material.opacity = 0.22;
      grid.renderOrder = 1;
      return grid;
    }

    getActiveTerrain() {
      if (this.mode === 'field') return this.fieldTerrain;
      return this.mode === 'ai' ? this.aiTerrain : this.virtualTerrain;
    }

    // Walls registered on the real floor: { a:[x,z], b:[x,z], h, t?, src }
    // meshes: what the camera saw while scanning. They give the exact outline of furniture.
    setFieldWalls(walls, floorY, meshes = []) {
      const THREE = this.THREE;
      if (!this.fieldGroup) { this.fieldGroup = new THREE.Group(); this.scene.add(this.fieldGroup); this.fieldTerrain = []; }
      this.fieldGroup.visible = this.mode === 'field';
      for (let i = this.fieldGroup.children.length - 1; i >= 0; i--) {
        const c = this.fieldGroup.children[i];
        this.fieldGroup.remove(c);
        c.geometry.dispose(); c.material.dispose();
      }
      this.floorY = floorY;
      this.room = this._roomFrom(walls.filter(w => w.src === 'boundary'));
      for (const m of meshes) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
        geo.setIndex(new THREE.BufferAttribute(m.index, 1));
        const surface = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
        surface.renderOrder = -2;
        surface.frustumCulled = false;
        this.fieldGroup.add(surface);
      }
      if (this.room) this.fieldGroup.add(this._floorLines(this.room, floorY));
      this.fieldTerrain = walls.map((w, i) => {
        const thick = w.t || 0.12;
        const dx = w.b[0] - w.a[0], dz = w.b[1] - w.a[1];
        const len = Math.hypot(dx, dz), yaw = Math.atan2(-dz, dx);
        const cx = (w.a[0] + w.b[0]) / 2, cz = (w.a[1] + w.b[1]) / 2, cy = floorY + w.h / 2;
        // Small axis-aligned pieces along the wall for walking around it
        const step = thick > 0.15 ? 0.6 : 0.4;
        const n = Math.max(1, Math.ceil(len / step)), across = thick > 0.15 ? Math.ceil(thick / step) : 1, rects = [];
        const side = [-dz / len * thick, dx / len * thick];
        for (let k = 0; k < n; k++) {
          for (let j = 0; j < across; j++) {
            const xs = [], zs = [];
            for (const u of [k / n, (k + 1) / n]) {
              for (const v of [j / across - 0.5, (j + 1) / across - 0.5]) {
                xs.push(w.a[0] + dx * u + side[0] * v); zs.push(w.a[1] + dz * u + side[1] * v);
              }
            }
            rects.push(new THREE.Box3(
              new THREE.Vector3(Math.min(...xs), floorY, Math.min(...zs)),
              new THREE.Vector3(Math.max(...xs), floorY + w.h, Math.max(...zs))));
          }
        }
        const box = rects[0].clone(); rects.forEach(r => box.union(r));
        const geo = new THREE.BoxGeometry(len, w.h, thick);
        const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial(w.src === 'virtual'
          ? { color: 0x5a6b8c, transparent: true, opacity: 0.55 }
          : { colorWrite: false, depthWrite: true }));
        mesh.position.set(cx, cy, cz); mesh.rotation.y = yaw; mesh.renderOrder = -1;
        // The scanned surfaces hide things far more exactly than the boxes, and the outer walls are only for physics.
        if (w.src === 'boundary' || (w.src === 'scan' && meshes.length)) mesh.visible = false;
        // Scanned things get thin lines only: their footprint, and a lid on furniture low enough to hide behind.
        let outline = null;
        if (w.src === 'scan') {
          const x = len / 2, z = thick / 2, ys = w.h < 1.2 ? [-w.h / 2, w.h / 2] : [-w.h / 2], p = [];
          for (const y of ys) p.push(-x, y, -z, x, y, -z, x, y, -z, x, y, z, x, y, z, -x, y, z, -x, y, z, -x, y, -z);
          outline = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
        }
        const wire = new THREE.LineSegments(outline || new THREE.EdgesGeometry(geo),
          new THREE.LineBasicMaterial({ color: w.src === 'finger' || w.src === 'virtual' ? 0x56d8ff : 0x86f5c2, transparent: true,
            opacity: w.src === 'scan' ? 0.3 : 0.5, depthWrite: false }));
        wire.position.copy(mesh.position); wire.rotation.y = yaw; wire.renderOrder = 3;
        if (w.src === 'boundary') wire.visible = false;
        this.fieldGroup.add(mesh, wire);
        return {
          id: 'field-' + i, type: 'wall', src: w.src, label: w.h < 1 ? (w.src === 'scan' ? '家具' : '机') : '壁', box, rects, mesh, wire,
          obb: { c: new THREE.Vector3(cx, cy, cz), yaw, half: new THREE.Vector3(len / 2, w.h / 2, thick / 2) },
          cx, cz, hw: (box.max.x - box.min.x) / 2, hh: w.h / 2, hd: (box.max.z - box.min.z) / 2
        };
      });
    }

    // The room as a rectangle in its own axes, read back from the four outer walls.
    _roomFrom(outer) {
      if (outer.length !== 4) return null;
      const w = outer[0], len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
      const u = [(w.b[0] - w.a[0]) / len, (w.b[1] - w.a[1]) / len], v = [-u[1], u[0]];
      const mids = outer.map(o => [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2]);
      const us = mids.map(p => p[0] * u[0] + p[1] * u[1]), vs = mids.map(p => p[0] * v[0] + p[1] * v[1]);
      return { u, v, minU: Math.min(...us), maxU: Math.max(...us), minV: Math.min(...vs), maxV: Math.max(...vs) };
    }

    clampToRoom(pos, margin) {
      const r = this.room;
      if (!r || this.mode !== 'field') return;
      const fit = (x, lo, hi) => (hi - lo < margin * 2 ? (lo + hi) / 2 : Math.max(lo + margin, Math.min(hi - margin, x)));
      const a = fit(pos.x * r.u[0] + pos.z * r.u[1], r.minU, r.maxU), b = fit(pos.x * r.v[0] + pos.z * r.v[1], r.minV, r.maxV);
      pos.x = r.u[0] * a + r.v[0] * b;
      pos.z = r.u[1] * a + r.v[1] * b;
    }

    // Faint lines on the real floor: they show how deep the room is.
    _floorLines(r, floorY) {
      const THREE = this.THREE, pts = [];
      const at = (a, b) => new THREE.Vector3(r.u[0] * a + r.v[0] * b, floorY + 0.006, r.u[1] * a + r.v[1] * b);
      for (let a = r.minU; a < r.maxU + 0.01; a += 0.5) pts.push(at(a, r.minV), at(a, r.maxV));
      for (let b = r.minV; b < r.maxV + 0.01; b += 0.5) pts.push(at(r.minU, b), at(r.maxU, b));
      const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0x56d8ff, transparent: true, opacity: 0.16, depthWrite: false }));
      lines.renderOrder = 2;
      return lines;
    }

    // Distance along the ray to a terrain item, or null. Rotated walls are tested in their own frame.
    rayItem(item, origin, dir, pad) {
      const THREE = this.THREE;
      let o = origin, d = dir, box;
      if (item.obb) {
        const up = new THREE.Vector3(0, 1, 0);
        o = origin.clone().sub(item.obb.c).applyAxisAngle(up, -item.obb.yaw);
        d = dir.clone().applyAxisAngle(up, -item.obb.yaw);
        box = new THREE.Box3(item.obb.half.clone().negate(), item.obb.half.clone()).expandByScalar(pad);
      } else {
        box = item.box.clone().expandByScalar(pad);
      }
      if (box.containsPoint(o)) return 0;
      const hit = new THREE.Ray(o, d).intersectBox(box, new THREE.Vector3());
      return hit ? hit.distanceTo(o) : null;
    }

    setMode(mode, detail) {
      this.mode = mode;
      const useVirtual = mode === 'virtual';
      this.virtualBarriers.forEach(b => { b.visible = useVirtual; });
      this.aiGroup.visible = mode === 'ai';
      if (this.fieldGroup) this.fieldGroup.visible = mode === 'field';
      if (useVirtual) this.floorY = this.baseFloorY;
      if (this.onStatusChange) this.onStatusChange(mode, detail);
    }

    async tryEnableAI(videoEl) {
      if (this.detector || this.aiInitializing) return;
      if (!videoEl || !videoEl.srcObject) {
        this.setMode('virtual', '仮想地形（映像なし）');
        return;
      }
      this.aiInitializing = true;
      this.setMode('virtual', '空間読込中…');
      try {
        const mod = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs');
        const vision = await mod.FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
        );
        this.detector = await mod.ObjectDetector.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',
            delegate: 'GPU'
          },
          scoreThreshold: 0.38,
          maxResults: 6,
          runningMode: 'VIDEO'
        });
        this.setMode('ai', '実空間認識');
      } catch (err) {
        this.detector = null;
        this.setMode('virtual', '仮想地形（自動補完）');
      } finally {
        this.aiInitializing = false;
      }
    }

    update(nowMs, videoEl, camera, anchor = camera.position) {
      if (this.mode !== 'ai' || !this.detector || !videoEl || videoEl.readyState < 2) return;
      if (nowMs - this.lastDetectAt < 140) return;
      this.lastDetectAt = nowMs;

      try {
        const res = this.detector.detectForVideo(videoEl, nowMs);
        const wallHints = this.analyzeFloorAndWalls(videoEl);
        this.syncDetections(res && res.detections ? res.detections : [], wallHints, videoEl, camera, nowMs, anchor);
      } catch (_) {
        this.setMode('virtual', '仮想地形（自動補完）');
      }
    }

    // Estimate floor horizon shift & vertical wall bands from camera frame
    analyzeFloorAndWalls(videoEl) {
      const w = 64, h = 48;
      const ctx = this._probeCtx;
      if (!ctx) return { floorShift: 0, walls: [] };
      try {
        ctx.drawImage(videoEl, 0, 0, w, h);
      } catch (_) {
        return { floorShift: 0, walls: [] };
      }
      const data = ctx.getImageData(0, 0, w, h).data;
      // Row-wise horizontal edge vs vertical smoothness to estimate floor plane height
      let bestRow = Math.floor(h * 0.62);
      let bestContrast = 0;
      for (let y = Math.floor(h * 0.45); y < Math.floor(h * 0.85); y++) {
        let rowDiff = 0;
        for (let x = 2; x < w - 2; x += 2) {
          const i1 = ((y - 1) * w + x) * 4;
          const i2 = ((y + 1) * w + x) * 4;
          const l1 = data[i1] * 0.3 + data[i1 + 1] * 0.59 + data[i1 + 2] * 0.11;
          const l2 = data[i2] * 0.3 + data[i2 + 1] * 0.59 + data[i2 + 2] * 0.11;
          rowDiff += Math.abs(l1 - l2);
        }
        if (rowDiff > bestContrast) {
          bestContrast = rowDiff;
          bestRow = y;
        }
      }
      const horizonNorm = bestRow / h;
      const floorShift = this.THREE.MathUtils.clamp((0.62 - horizonNorm) * 0.7, -0.35, 0.35);

      // Detect large vertical low-variance wall columns on left/right thirds
      const walls = [];
      const checkRegion = (xStart, xEnd, side) => {
        let edgeSum = 0, count = 0;
        for (let y = 6; y < Math.floor(h * 0.68); y += 2) {
          for (let x = xStart; x < xEnd; x += 2) {
            const idx = (y * w + x) * 4;
            const rIdx = (y * w + Math.min(w - 1, x + 2)) * 4;
            edgeSum += Math.abs(data[idx] - data[rIdx]) + Math.abs(data[idx + 1] - data[rIdx + 1]);
            count++;
          }
        }
        // Strong uniform wall region bounded by a vertical edge near inner boundary
        const avgVar = count > 0 ? edgeSum / count : 99;
        if (avgVar < 14 && bestContrast > 240) {
          walls.push(side);
        }
      };
      checkRegion(2, 18, -1);
      checkRegion(w - 18, w - 2, 1);
      return { floorShift, walls };
    }

    syncDetections(detections, wallHints, videoEl, camera, nowMs, anchor = camera.position) {
      const THREE = this.THREE;
      // Clear previous dynamic AI meshes (keep floor visual)
      for (let i = this.aiGroup.children.length - 1; i >= 0; i--) {
        const c = this.aiGroup.children[i];
        if (c === this.aiFloorMesh) continue;
        this.aiGroup.remove(c);
        if (c.geometry) c.geometry.dispose();
        if (c.material) c.material.dispose();
      }

      this.floorY = this.baseFloorY + (wallHints ? wallHints.floorShift : 0);
      this.aiFloorMesh.position.y = this.floorY + 0.01;
      this.aiFloorMesh.position.x = Math.round(camera.position.x);
      this.aiFloorMesh.position.z = Math.round(camera.position.z);

      const vw = videoEl.videoWidth || 640;
      const vh = videoEl.videoHeight || 480;
      const cw = window.innerWidth || vw;
      const ch = window.innerHeight || vh;
      const videoAspect = vw / vh;
      const viewAspect = cw / ch;
      let scaleX = 1, scaleY = 1;
      if (videoAspect > viewAspect) scaleX = videoAspect / viewAspect;
      else scaleY = viewAspect / videoAspect;

      const freshItems = [];
      const camForward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);

      for (const det of detections) {
        const bb = det.boundingBox;
        if (!bb || bb.width < vw * 0.08 || bb.height < vh * 0.08) continue;
        const xMin = ((bb.originX / vw) * 2 - 1) * scaleX;
        const xMax = (((bb.originX + bb.width) / vw) * 2 - 1) * scaleX;
        const yMax = (1 - (bb.originY / vh) * 2) * scaleY;
        const yMin = (1 - ((bb.originY + bb.height) / vh) * 2) * scaleY;
        if (xMax < -1 || xMin > 1 || yMax < -1 || yMin > 1) continue;

        const cxNdc = (xMin + xMax) * 0.5;
        const wFrac = Math.min(1.5, Math.max(0.15, (xMax - xMin) * 0.5));
        const hFrac = Math.min(1.8, Math.max(0.15, (yMax - yMin) * 0.5));
        const dist = THREE.MathUtils.clamp(2.4 / Math.max(0.22, hFrac), 2.0, 7.5);
        const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * dist;
        const halfW = halfH * camera.aspect;

        const w3d = THREE.MathUtils.clamp(wFrac * halfW * 1.4, 0.7, 3.2);
        const h3d = THREE.MathUtils.clamp(hFrac * halfH * 1.5, 1.1, 2.9);
        const d3d = Math.min(1.1, Math.max(0.45, w3d * 0.45));

        const worldCenter = anchor.clone()
          .addScaledVector(camForward, dist)
          .addScaledVector(camRight, cxNdc * halfW);
        // Anchor obstacle/wall onto the floor plane
        worldCenter.y = this.floorY + h3d * 0.5;

        const isWall = w3d > 1.85 || h3d > 2.2;
        const cat = det.categories && det.categories[0] ? det.categories[0].categoryName : '';
        const label = isWall ? '実空間の壁' : (cat ? `障害物` : '障害物');

        freshItems.push({
          id: 'ai-' + freshItems.length,
          type: isWall ? 'wall' : 'obstacle',
          label,
          center: worldCenter,
          w: w3d, h: h3d, d: d3d,
          seenAt: nowMs
        });
      }

      // Add detected flanking room walls from luminance analysis if MediaPipe didn't place one there
      if (wallHints && wallHints.walls && wallHints.walls.length > 0 && freshItems.length < 4) {
        wallHints.walls.forEach((side) => {
          const worldCenter = anchor.clone()
            .addScaledVector(camForward, 3.6)
            .addScaledVector(camRight, side * 2.1);
          worldCenter.y = this.floorY + 1.35;
          freshItems.push({
            id: 'ai-wall-' + side,
            type: 'wall',
            label: '壁面',
            center: worldCenter,
            w: 1.8, h: 2.7, d: 0.5,
            seenAt: nowMs
          });
        });
      }

      // Keep previous detections briefly (1.2s) if current frame had transient dropout
      const kept = freshItems.length > 0
        ? freshItems
        : this.aiTerrain.filter(it => (nowMs - (it.seenAt || 0)) < 1200).map(it => ({
            id: it.id,
            type: it.type,
            label: it.label,
            center: new THREE.Vector3(it.cx, this.floorY + it.hh, it.cz),
            w: it.hw * 2,
            h: it.hh * 2,
            d: it.hd * 2,
            seenAt: it.seenAt
          }));

      this.aiTerrain = [];
      for (const item of kept) {
        const boxGeo = new THREE.BoxGeometry(item.w, item.h, item.d);
        const occluderMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true });
        const mesh = new THREE.Mesh(boxGeo, occluderMat);
        mesh.position.copy(item.center);
        mesh.renderOrder = -1;
        this.aiGroup.add(mesh);

        const wire = new THREE.LineSegments(
          new THREE.EdgesGeometry(boxGeo),
          new THREE.LineBasicMaterial({ color: item.type === 'wall' ? 0x56d8ff : 0x86f5c2, transparent: true, opacity: 0.34 })
        );
        wire.position.copy(item.center);
        wire.renderOrder = 3;
        this.aiGroup.add(wire);

        const hw = item.w * 0.5, hh = item.h * 0.5, hd = item.d * 0.5;
        const box = new THREE.Box3(
          new THREE.Vector3(item.center.x - hw, item.center.y - hh, item.center.z - hd),
          new THREE.Vector3(item.center.x + hw, item.center.y + hh, item.center.z + hd)
        );
        this.aiTerrain.push({
          id: item.id,
          type: item.type,
          label: item.label,
          box,
          cx: item.center.x,
          cz: item.center.z,
          hw, hh, hd,
          mesh,
          seenAt: item.seenAt
        });
      }
    }

    // Check if a projectile moving from prevPos -> nextPos hits floor, wall, or obstacle
    checkProjectileHit(prevPos, nextPos) {
      const THREE = this.THREE;
      const floorLimit = this.floorY + 0.08;
      if (nextPos.y <= floorLimit) {
        const dy = prevPos.y - nextPos.y;
        const t = dy > 0.0001 ? THREE.MathUtils.clamp((prevPos.y - floorLimit) / dy, 0, 1) : 1;
        return {
          pos: new THREE.Vector3(
            prevPos.x + (nextPos.x - prevPos.x) * t,
            floorLimit,
            prevPos.z + (nextPos.z - prevPos.z) * t
          ),
          label: '床',
          type: 'floor'
        };
      }
      const seg = nextPos.clone().sub(prevPos);
      const segLen = seg.length();
      if (segLen < 0.0001) return null;
      const dir = seg.divideScalar(segLen);

      for (const item of this.getActiveTerrain()) {
        const d = this.rayItem(item, prevPos, dir, 0.14);
        if (d !== null && d <= segLen + 0.01) {
          if (item.mesh && item.mesh.userData) item.mesh.userData.flashTimer = 0.35;
          return { pos: prevPos.clone().addScaledVector(dir, d), label: item.label, type: item.type, item };
        }
      }
      return null;
    }

    // Raycast between two 3D points against active walls and obstacles
    checkLineBlocked(fromPos, toPos) {
      const THREE = this.THREE;
      const dir = toPos.clone().sub(fromPos);
      const totalDist = dir.length();
      if (totalDist < 0.05) return { blocked: false, blocker: null };
      dir.divideScalar(totalDist);
      let closestDist = totalDist;
      let closestItem = null;
      let closestPoint = null;

      for (const item of this.getActiveTerrain()) {
        const d = this.rayItem(item, fromPos, dir, 0);
        if (d !== null && d > 0.18 && d < totalDist - 0.22 && d < closestDist) {
          closestDist = d;
          closestItem = item;
          closestPoint = fromPos.clone().addScaledVector(dir, d);
        }
      }
      return closestItem
        ? { blocked: true, blocker: closestItem, point: closestPoint, distance: closestDist }
        : { blocked: false, blocker: null };
    }

    isPointOccluded(worldPos, camera) {
      return this.checkLineBlocked(camera.position, worldPos).blocked;
    }

    getCoverStatus(playerPos, enemyPos) {
      const THREE = this.THREE;
      const from = enemyPos.clone().add(new THREE.Vector3(0, 0.55, 0));
      const to = playerPos.clone().add(new THREE.Vector3(0, -0.22, 0));
      const res = this.checkLineBlocked(from, to);
      return { inCover: res.blocked, blocker: res.blocker };
    }

    resolveXZCollision(pos, radius, bounds = { minX: -6.8, maxX: 6.8, minZ: -9.2, maxZ: 6.2 }) {
      pos.x = Math.max(bounds.minX, Math.min(bounds.maxX, pos.x));
      pos.z = Math.max(bounds.minZ, Math.min(bounds.maxZ, pos.z));
      this.clampToRoom(pos, Math.min(radius, 0.4));
      for (const box of this.getFootprints()) {
        const minX = box.min.x - radius;
        const maxX = box.max.x + radius;
        const minZ = box.min.z - radius;
        const maxZ = box.max.z + radius;
        if (pos.x > minX && pos.x < maxX && pos.z > minZ && pos.z < maxZ) {
          const dLeft = Math.abs(pos.x - minX);
          const dRight = Math.abs(maxX - pos.x);
          const dBack = Math.abs(pos.z - minZ);
          const dFront = Math.abs(maxZ - pos.z);
          const m = Math.min(dLeft, dRight, dBack, dFront);
          if (m === dLeft) pos.x = minX;
          else if (m === dRight) pos.x = maxX;
          else if (m === dBack) pos.z = minZ;
          else pos.z = maxZ;
        }
      }
      pos.x = Math.max(bounds.minX, Math.min(bounds.maxX, pos.x));
      pos.z = Math.max(bounds.minZ, Math.min(bounds.maxZ, pos.z));
      // Being pushed out of furniture must not push anyone through the room's walls.
      this.clampToRoom(pos, Math.min(radius, 0.4));
    }

    // What one cannot walk through. The outer walls are handled by clampToRoom.
    getFootprints() {
      return this.getActiveTerrain().filter(it => it.src !== 'boundary' && !(it.src === 'scan' && it.hh < 0.15)).flatMap(it => it.rects || [it.box]);
    }

    // Next waypoint toward the nearest reachable spot that can see the player.
    // Visibility graph over the corners of the inflated obstacle footprints + Dijkstra.
    planFlankRoute(enemyPos, playerPos, radius = 0.58, bounds = { minX: -6.8, maxX: 6.8, minZ: -9.2, maxZ: 6.2 }) {
      const THREE = this.THREE;
      // A scanned room has too many pieces for the corner graph: head for a free spot with a clear view.
      if (this.mode === 'field' && this.room) {
        const to = playerPos.clone().add(new THREE.Vector3(0, -0.22, 0));
        let goal = null, best = Infinity;
        for (const ring of [1.2, 1.8, 2.6]) {
          for (let i = 0; i < 12; i++) {
            const a = i / 12 * Math.PI * 2;
            const spot = new THREE.Vector3(playerPos.x + Math.sin(a) * ring, enemyPos.y, playerPos.z + Math.cos(a) * ring);
            const moved = spot.clone();
            this.resolveXZCollision(moved, radius);
            const d = moved.distanceTo(enemyPos);
            if (moved.distanceTo(spot) > 0.05 || d >= best) continue;
            if (this.checkLineBlocked(new THREE.Vector3(spot.x, enemyPos.y + 0.4, spot.z), to).blocked) continue;
            goal = spot; best = d;
          }
        }
        return goal ? { next: goal, goal } : null;
      }
      const rects = this.getFootprints().map(box => ({
        x0: box.min.x - radius, x1: box.max.x + radius,
        z0: box.min.z - radius, z1: box.max.z + radius
      }));
      const inBounds = (x, z) => x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;
      const inside = (x, z) => rects.some(r => x > r.x0 + 0.01 && x < r.x1 - 0.01 && z > r.z0 + 0.01 && z < r.z1 - 0.01);
      // Slab test: does the walking segment cross any footprint interior?
      const crosses = (a, b) => rects.some(r => {
        let t0 = 0, t1 = 1;
        for (const [p, d, lo, hi] of [[a.x, b.x - a.x, r.x0 + 0.01, r.x1 - 0.01], [a.z, b.z - a.z, r.z0 + 0.01, r.z1 - 0.01]]) {
          if (Math.abs(d) < 1e-6) { if (p <= lo || p >= hi) return false; continue; }
          const u = (lo - p) / d, v = (hi - p) / d;
          t0 = Math.max(t0, Math.min(u, v));
          t1 = Math.min(t1, Math.max(u, v));
          if (t0 >= t1) return false;
        }
        return true;
      });

      const nodes = [{ x: enemyPos.x, z: enemyPos.z }];
      for (const r of rects) {
        for (const x of [r.x0 - 0.04, r.x1 + 0.04]) {
          for (const z of [r.z0 - 0.04, r.z1 + 0.04]) {
            if (inBounds(x, z) && !inside(x, z)) nodes.push({ x, z });
          }
        }
      }
      const target = playerPos.clone().add(new THREE.Vector3(0, -0.22, 0));
      for (const ring of [2.4, 3.6, 5.0]) {
        for (let i = 0; i < 16; i++) {
          const a = i / 16 * Math.PI * 2;
          const x = playerPos.x + Math.sin(a) * ring, z = playerPos.z + Math.cos(a) * ring;
          if (!inBounds(x, z) || inside(x, z)) continue;
          if (this.checkLineBlocked(new THREE.Vector3(x, enemyPos.y + 0.52, z), target).blocked) continue;
          nodes.push({ x, z, goal: true });
        }
      }

      const cost = nodes.map(() => Infinity), prev = nodes.map(() => -1), done = nodes.map(() => false);
      cost[0] = 0;
      for (;;) {
        let u = -1;
        for (let i = 0; i < nodes.length; i++) if (!done[i] && cost[i] < Infinity && (u < 0 || cost[i] < cost[u])) u = i;
        if (u < 0) return null;
        if (nodes[u].goal) {
          let first = u;
          while (prev[first] > 0) first = prev[first];
          return {
            next: new THREE.Vector3(nodes[first].x, enemyPos.y, nodes[first].z),
            goal: new THREE.Vector3(nodes[u].x, enemyPos.y, nodes[u].z)
          };
        }
        done[u] = true;
        for (let v = 1; v < nodes.length; v++) {
          if (done[v]) continue;
          const c = cost[u] + Math.hypot(nodes[v].x - nodes[u].x, nodes[v].z - nodes[u].z);
          if (c < cost[v] && !crosses(nodes[u], nodes[v])) { cost[v] = c; prev[v] = u; }
        }
      }
    }

    getCoverPositions(playerPos) {
      const THREE = this.THREE;
      const origin = playerPos || new THREE.Vector3(0, 0, 1.2);
      return this.getActiveTerrain().filter(item => item.src !== 'boundary').map(item => {
        const away = new THREE.Vector3(item.cx - origin.x, 0, item.cz - origin.z);
        if (away.lengthSq() < 0.01) away.set(0, 0, -1);
        away.normalize();
        const perp = new THREE.Vector3(-away.z, 0, away.x);
        const sideSign = item.cx >= 0 ? -1 : 1;
        const coverDist = Math.max(item.hw, item.hd) + 1.15;
        const cx = THREE.MathUtils.clamp(item.cx + away.x * coverDist, -6.0, 6.0);
        const cz = THREE.MathUtils.clamp(item.cz + away.z * coverDist, -8.5, 5.0);
        const peekX = THREE.MathUtils.clamp(cx + perp.x * sideSign * (item.hw + 0.95), -6.0, 6.0);
        const peekZ = THREE.MathUtils.clamp(cz + perp.z * sideSign * (item.hw + 0.95), -8.5, 5.0);
        return { x: cx, z: cz, peekX, peekZ };
      });
    }
  }

  // --- 2. Mandatory Voice Chant Engine (Web Speech API) ---
  class VoiceChantEngine {
    constructor(spells, onSpellRecognized, onStatusChange) {
      this.spells = spells;
      this.onSpellRecognized = onSpellRecognized;
      this.onStatusChange = onStatusChange;
      this.recognition = null;
      this.active = false;
      this.supported = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
      this.unavailableReason = '';
      this.practiceMode = false; // Default MUST be voice-mandatory
      this.lastMatchAt = 0;
      this.lastHandledIdx = -1;
      this.lastTranscript = '';
    }

    start() {
      if (this.practiceMode) {
        this.updateStatus('practice', '練習モード（タップ発動可）');
        return;
      }
      if (!this.supported) {
        this.unavailableReason = '音声認識非対応端末';
        this.updateStatus('unavailable', '音声認識非対応（練習モード切替可）');
        return;
      }
      if (this.active) return;

      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      try {
        const rec = new SR();
        rec.lang = 'ja-JP';
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 3;

        rec.onstart = () => {
          this.active = true;
          this.unavailableReason = '';
          this.lastHandledIdx = -1;
          this.updateStatus('listening', '詠唱待機中…呪文名を唱えよ');
        };

        rec.onresult = (event) => {
          const latestIdx = event.results.length - 1;
          if (latestIdx < 0 || latestIdx <= this.lastHandledIdx) return;
          const res = event.results[latestIdx];
          let combined = '';
          for (let a = 0; a < res.length; a++) {
            combined += ' ' + res[a].transcript;
          }
          const clean = combined.replace(/[\s。、！!？?]/g, '');
          if (!clean) return;
          this.lastTranscript = clean;
          const matched = this.matchSpell(clean);
          const now = performance.now();
          this.lastResultAt = now;
          if (this.onResult) this.onResult();
          if (!matched && res.isFinal && this.onMisfire) this.onMisfire(clean);
          if (matched && now - this.lastMatchAt > 650) {
            this.lastMatchAt = now;
            this.lastHandledIdx = latestIdx;
            this.onSpellRecognized(matched, clean);
          }
        };

        rec.onerror = (ev) => {
          const code = ev.error || 'unknown';
          if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
            this.active = false;
            this.unavailableReason = code === 'audio-capture' ? 'マイク未検出' : 'マイク許可なし';
            this.updateStatus('unavailable', `音声不可(${this.unavailableReason})・練習モード可`);
          } else if (code === 'no-speech') {
            // Normal silence, keep listening
          } else if (code === 'network') {
            this.active = false;
            this.unavailableReason = '通信不可';
            this.updateStatus('unavailable', '音声認識不可(通信)・練習モード可');
          }
        };

        rec.onend = () => {
          this.active = false;
          if (!this.practiceMode && !this.unavailableReason) {
            // Auto-restart continuous listening while playing
            setTimeout(() => {
              if (!this.practiceMode && !this.unavailableReason && this._keepAlive) {
                this.start();
              }
            }, 250);
          }
        };

        this._keepAlive = true;
        this.recognition = rec;
        rec.start();
      } catch (e) {
        this.unavailableReason = '音声認識起動失敗';
        this.updateStatus('unavailable', '音声認識不可・練習モード可');
      }
    }

    stop() {
      this._keepAlive = false;
      this.active = false;
      if (this.recognition) {
        try { this.recognition.stop(); } catch (_) {}
      }
    }

    setPracticeMode(enabled) {
      this.practiceMode = !!enabled;
      if (this.practiceMode) {
        this.stop();
        this.updateStatus('practice', '練習モード（ボタン発動可）');
      } else {
        this.unavailableReason = '';
        this.updateStatus('listening', '通常モード（声で詠唱必須）');
        this.start();
      }
    }

    matchSpell(text) {
      for (const s of this.spells) {
        for (const alias of s.aliases) {
          if (text.includes(alias)) return s;
        }
      }
      return null;
    }

    updateStatus(state, message) {
      if (this.onStatusChange) this.onStatusChange(state, message, this.practiceMode);
    }
  }

  global.MagicSystems = {
    OcclusionManager,
    VoiceChantEngine
  };
})(window);
