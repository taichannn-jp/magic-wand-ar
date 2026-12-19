(function (global) {
  'use strict';

  // --- 1. AR Object-Recognition Occlusion + Virtual Monolith Fallback ---
  class OcclusionManager {
    constructor(THREE, scene, virtualBarriers) {
      this.THREE = THREE;
      this.scene = scene;
      this.virtualBarriers = virtualBarriers;
      this.mode = 'virtual'; // 'ai' | 'virtual'
      this.detector = null;
      this.aiInitializing = false;
      this.aiBoxes = []; // { xMin, yMin, xMax, yMax, label, mesh, wire } in NDC [-1, 1]
      this.aiGroup = new THREE.Group();
      this.scene.add(this.aiGroup);
      this.lastDetectAt = 0;
      this.onStatusChange = null;
      this.setMode('virtual', '仮想障壁');
    }

    setMode(mode, detail) {
      this.mode = mode;
      const useVirtual = mode === 'virtual';
      this.virtualBarriers.forEach(b => { b.visible = useVirtual; });
      this.aiGroup.visible = !useVirtual;
      if (this.onStatusChange) this.onStatusChange(mode, detail);
    }

    async tryEnableAI(videoEl) {
      if (this.detector || this.aiInitializing) return;
      if (!videoEl || !videoEl.srcObject) {
        this.setMode('virtual', '仮想障壁（カメラなし）');
        return;
      }
      this.aiInitializing = true;
      this.setMode('virtual', 'AI認識読込中…');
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
          scoreThreshold: 0.42,
          maxResults: 4,
          runningMode: 'VIDEO'
        });
        this.setMode('ai', 'AI物体認識');
      } catch (err) {
        this.detector = null;
        this.setMode('virtual', '仮想障壁（AI不可）');
      } finally {
        this.aiInitializing = false;
      }
    }

    update(nowMs, videoEl, camera) {
      if (this.mode !== 'ai' || !this.detector || !videoEl || videoEl.readyState < 2) return;
      if (nowMs - this.lastDetectAt < 140) return;
      this.lastDetectAt = nowMs;

      try {
        const res = this.detector.detectForVideo(videoEl, nowMs);
        this.syncDetections(res && res.detections ? res.detections : [], videoEl, camera);
      } catch (_) {
        this.setMode('virtual', '仮想障壁（認識エラー）');
      }
    }

    syncDetections(detections, videoEl, camera) {
      const THREE = this.THREE;
      // Clear old meshes
      while (this.aiGroup.children.length > 0) {
        const c = this.aiGroup.children[0];
        this.aiGroup.remove(c);
        if (c.geometry) c.geometry.dispose();
        if (c.material) c.material.dispose();
      }
      this.aiBoxes = [];

      const vw = videoEl.videoWidth || 640;
      const vh = videoEl.videoHeight || 480;
      const cw = window.innerWidth || vw;
      const ch = window.innerHeight || vh;
      const videoAspect = vw / vh;
      const viewAspect = cw / ch;
      // Account for CSS object-fit: cover scaling/cropping
      let scaleX = 1, scaleY = 1;
      if (videoAspect > viewAspect) {
        scaleX = videoAspect / viewAspect;
      } else {
        scaleY = viewAspect / videoAspect;
      }
      const depth = 3.2;
      const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * depth;
      const halfW = halfH * camera.aspect;

      for (const det of detections) {
        const bb = det.boundingBox;
        if (!bb || bb.width < vw * 0.08 || bb.height < vh * 0.08) continue;
        // Convert video pixel box to screen NDC [-1, 1] accounting for object-fit: cover
        const xMin = ((bb.originX / vw) * 2 - 1) * scaleX;
        const xMax = (((bb.originX + bb.width) / vw) * 2 - 1) * scaleX;
        const yMax = (1 - (bb.originY / vh) * 2) * scaleY;
        const yMin = (1 - ((bb.originY + bb.height) / vh) * 2) * scaleY;
        if (xMax < -1 || xMin > 1 || yMax < -1 || yMin > 1) continue;
        const cx = (xMin + xMax) * 0.5;
        const cy = (yMin + yMax) * 0.5;
        const w = Math.max(0.25, (xMax - xMin) * halfW);
        const h = Math.max(0.25, (yMax - yMin) * halfH);

        // Depth-only invisible occluder plane in camera space
        const planeGeo = new THREE.PlaneGeometry(w, h);
        const occluderMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true });
        const plane = new THREE.Mesh(planeGeo, occluderMat);
        const localPos = new THREE.Vector3(cx * halfW, cy * halfH, -depth);
        plane.position.copy(localPos).applyMatrix4(camera.matrixWorld);
        plane.quaternion.copy(camera.quaternion);
        this.aiGroup.add(plane);

        const wire = new THREE.LineSegments(
          new THREE.EdgesGeometry(planeGeo),
          new THREE.LineBasicMaterial({ color: 0x56d8ff, transparent: true, opacity: 0.45 })
        );
        wire.position.copy(plane.position);
        wire.quaternion.copy(plane.quaternion);
        this.aiGroup.add(wire);

        const label = det.categories && det.categories[0] ? det.categories[0].categoryName : '物体';
        this.aiBoxes.push({ xMin, xMax, yMin, yMax, depth, label });
      }
    }

    // Check if a projectile moving from prevPos -> nextPos collides with any barrier
    checkProjectileHit(prevPos, nextPos, camera) {
      const THREE = this.THREE;
      if (this.mode === 'virtual') {
        for (const b of this.virtualBarriers) {
          if (!b.visible) continue;
          const hw = b.userData.width * 0.5 + 0.14;
          const hh = b.userData.height * 0.5 + 0.14;
          const hd = b.userData.depth * 0.5 + 0.14;
          const cx = b.position.x, cy = b.position.y, cz = b.position.z;
          // Sample 3 points along segment
          for (let t = 0.25; t <= 1.0; t += 0.35) {
            const px = prevPos.x + (nextPos.x - prevPos.x) * t;
            const py = prevPos.y + (nextPos.y - prevPos.y) * t;
            const pz = prevPos.z + (nextPos.z - prevPos.z) * t;
            if (Math.abs(px - cx) <= hw && Math.abs(py - cy) <= hh && Math.abs(pz - cz) <= hd) {
              b.userData.flashTimer = 0.35;
              return { pos: new THREE.Vector3(px, py, pz), label: b.userData.label };
            }
          }
        }
        return null;
      }

      // AI mode: project nextPos into camera space and check against detected NDC boxes
      if (this.aiBoxes.length > 0) {
        const camSpace = nextPos.clone().applyMatrix4(camera.matrixWorldInverse);
        const ndc = nextPos.clone().project(camera);
        for (const box of this.aiBoxes) {
          if (ndc.x >= box.xMin && ndc.x <= box.xMax && ndc.y >= box.yMin && ndc.y <= box.yMax) {
            if (-camSpace.z >= box.depth - 0.35) {
              return { pos: nextPos.clone(), label: box.label };
            }
          }
        }
      }
      return null;
    }

    // Check if an occlusion barrier sits between camera origin and world point
    isPointOccluded(worldPos, camera) {
      if (this.mode === 'virtual') {
        const dir = worldPos.clone().sub(camera.position);
        const dist = dir.length();
        dir.normalize();
        const ray = new this.THREE.Ray(camera.position, dir);
        for (const b of this.virtualBarriers) {
          if (!b.visible) continue;
          const box = new this.THREE.Box3().setFromObject(b);
          const hit = ray.intersectBox(box, new this.THREE.Vector3());
          if (hit && hit.distanceTo(camera.position) < dist - 0.25) return true;
        }
        return false;
      }
      if (this.aiBoxes.length > 0) {
        const ndc = worldPos.clone().project(camera);
        const camSpace = worldPos.clone().applyMatrix4(camera.matrixWorldInverse);
        for (const box of this.aiBoxes) {
          if (ndc.x >= box.xMin && ndc.x <= box.xMax && ndc.y >= box.yMin && ndc.y <= box.yMax) {
            if (-camSpace.z > box.depth) return true;
          }
        }
      }
      return false;
    }

    getCoverPositions() {
      if (this.mode === 'virtual') {
        return this.virtualBarriers.map(b => {
          const targetZ = b.position.z - 1.9;
          const scale = targetZ / b.position.z;
          return { x: b.position.x * scale, z: targetZ, peekX: b.position.x * scale * 0.45 };
        });
      }
      return [];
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
        this.unavailableReason = 'Web Speech API非対応端末';
        this.updateStatus('unavailable', '音声認識不可（非対応端末）');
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
            this.unavailableReason = '音声認識ネットワーク不可';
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

  // --- 3. PeerJS PvP Multiplayer Manager ---
  class PvPManager {
    constructor(callbacks) {
      this.cb = callbacks || {};
      this.peer = null;
      this.conn = null;
      this.role = null; // 'host' | 'guest'
      this.roomCode = '';
      this.connected = false;
    }

    static genCode() {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let out = '';
      for (let i = 0; i < 5; i++) out += chars[Math.floor(Math.random() * chars.length)];
      return out;
    }

    hostRoom() {
      this.destroy();
      if (typeof window.Peer === 'undefined') {
        this.cb.onStatus && this.cb.onStatus('error', 'PeerJS読込失敗');
        return;
      }
      this.role = 'host';
      this.roomCode = PvPManager.genCode();
      this.cb.onStatus && this.cb.onStatus('hosting', '部屋を作成中…', this.roomCode);
      const peer = new window.Peer('magicwandar-' + this.roomCode, { debug: 0 });
      this.peer = peer;

      peer.on('open', () => {
        this.cb.onStatus && this.cb.onStatus('waiting', '相手の接続待ち…', this.roomCode);
      });
      peer.on('connection', (conn) => {
        if (this.conn) { conn.close(); return; }
        this.attachConn(conn);
      });
      peer.on('error', (err) => {
        this.cb.onStatus && this.cb.onStatus('error', '接続エラー: ' + (err.type || err.message));
      });
    }

    joinRoom(code) {
      this.destroy();
      const clean = (code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (clean.length < 4) {
        this.cb.onStatus && this.cb.onStatus('error', '部屋コードを入力してください');
        return;
      }
      if (typeof window.Peer === 'undefined') {
        this.cb.onStatus && this.cb.onStatus('error', 'PeerJS読込失敗');
        return;
      }
      this.role = 'guest';
      this.roomCode = clean;
      this.cb.onStatus && this.cb.onStatus('connecting', '部屋へ接続中…', clean);
      const peer = new window.Peer(undefined, { debug: 0 });
      this.peer = peer;

      peer.on('open', () => {
        const conn = peer.connect('magicwandar-' + clean, { reliable: true });
        this.attachConn(conn);
      });
      peer.on('error', (err) => {
        this.cb.onStatus && this.cb.onStatus('error', '部屋が見つかりません (' + (err.type || '') + ')');
      });
    }

    attachConn(conn) {
      this.conn = conn;
      conn.on('open', () => {
        this.connected = true;
        this.cb.onStatus && this.cb.onStatus('connected', '対戦相手と接続完了！', this.roomCode);
        this.cb.onConnected && this.cb.onConnected(this.role);
      });
      conn.on('data', (data) => {
        if (data && typeof data === 'object') {
          this.cb.onMessage && this.cb.onMessage(data);
        }
      });
      conn.on('close', () => {
        this.connected = false;
        this.cb.onDisconnected && this.cb.onDisconnected();
      });
      conn.on('error', () => {
        this.connected = false;
        this.cb.onDisconnected && this.cb.onDisconnected();
      });
    }

    send(obj) {
      if (this.conn && this.connected) {
        try { this.conn.send(obj); } catch (_) {}
      }
    }

    destroy() {
      this.connected = false;
      if (this.conn) { try { this.conn.close(); } catch (_) {} this.conn = null; }
      if (this.peer) { try { this.peer.destroy(); } catch (_) {} this.peer = null; }
    }
  }

  global.MagicSystems = {
    OcclusionManager,
    VoiceChantEngine,
    PvPManager
  };
})(window);
