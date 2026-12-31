// The screen before a match: line up two players, register walls and furniture, adjust.
(function (g) {
  'use strict';
  const STAT_NAMES = { speed: '弾の速さ', size: '弾の大きさ', charge: '溜めの速さ', guard: '盾の固さ' };
  const STAT_TOTAL = 12;

  function loadStats() {
    try {
      const s = JSON.parse(localStorage.getItem('magicwand.stats.v1'));
      if (s && Object.keys(STAT_NAMES).every(k => s[k] >= 1 && s[k] <= 5)) return s;
    } catch (_) {}
    return { speed: 3, size: 3, charge: 3, guard: 3 };
  }

  function createSetup({ THREE, scene, field, occlusion, video, canvas, showToast, onStart, onCancel }) {
    const $ = id => document.getElementById(id);
    const stats = loadStats();
    const ui = {
      active: false, mode: 'solo', step: 'walls', first: null, height: 'wall',
      scanning: false, lastScan: 0, calib: null, drift: null, fps: 0
    };
    const group = new THREE.Group();
    scene.add(group);
    const dot = () => new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffd76b }));
    const firstDot = dot(), driftDot = dot();
    driftDot.material.color.setHex(0xff6e9c);
    const preview = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0xffd76b }));
    preview.frustumCulled = false;
    group.add(firstDot, driftDot, preview);

    const aim = () => field.floorAt(innerWidth / 2, innerHeight / 2, video);
    const refreshWalls = () => occlusion.setFieldWalls(field.walls, field.floorY);

    function message() {
      if (ui.calib) return ui.calib.first ? '向きを変えて、同じ目印をもう一度さわる' : '遠くの動かない目印を、画面の端の方でさわる';
      if (!field.sensorActive) return '端末の向きが取れません。「動作と方向」の許可を確かめてください';
      if (ui.step === 'alignA') return '全員が同じ床の点を2つ使います。1点目に照準を合わせて押す';
      if (ui.step === 'alignB') return '2点目に照準を合わせて押す（1m以上離す）';
      if (ui.guest) return '位置合わせができました。壁は部屋の持ち主が登録したものを使います';
      if (ui.scanning) return 'ゆっくり見回してください。家具の足元が映ると壁になります';
      if (ui.first) return 'もう一方の端の足元に合わせて押す';
      return '壁や机の足元の端に照準を合わせて押す';
    }
    function render() {
      $('setupMsg').textContent = message();
      const aligning = ui.step !== 'walls';
      $('heightChips').style.display = aligning ? 'none' : 'flex';
      $('sScan').style.display = aligning ? 'none' : 'inline-flex';
      $('sStart').disabled = aligning;
      $('sStart').textContent = ui.mode === 'pvp' ? '準備できた' : 'この部屋で始める';
      // Guests of a party take the walls from the room holder, so there is nothing to register.
      const noWalls = ui.guest && !aligning;
      if (noWalls) { $('heightChips').style.display = 'none'; $('sScan').style.display = 'none'; }
      ['sPlace', 'sUndo', 'sClear'].forEach(id => { $(id).style.display = noWalls ? 'none' : ''; });
      $('sScan').textContent = ui.scanning ? '認識を止める' : '見回して認識';
      document.querySelectorAll('#heightChips button').forEach(b => b.classList.toggle('on', b.dataset.h === ui.height));
      $('heightVal').textContent = field.phoneHeight.toFixed(2) + 'm';
      $('fovVal').textContent = Math.round(field.longFov) + '度';
      const total = Object.values(stats).reduce((a, b) => a + b, 0);
      $('statLeft').textContent = `残り ${STAT_TOTAL - total}`;
      Object.keys(STAT_NAMES).forEach(k => { $('stat-' + k).textContent = stats[k]; });
    }

    // Stat rows
    Object.entries(STAT_NAMES).forEach(([key, name]) => {
      const row = document.createElement('div');
      row.className = 'adj-row';
      row.innerHTML = `<span>${name}</span><span class="stepper"><button type="button">−</button><b id="stat-${key}"></b><button type="button">＋</button></span>`;
      const [minus, plus] = row.querySelectorAll('button');
      const change = d => {
        const total = Object.values(stats).reduce((a, b) => a + b, 0);
        if (stats[key] + d < 1 || stats[key] + d > 5 || total + d > STAT_TOTAL) return;
        stats[key] += d;
        try { localStorage.setItem('magicwand.stats.v1', JSON.stringify(stats)); } catch (_) {}
        render();
      };
      minus.onclick = () => change(-1);
      plus.onclick = () => change(1);
      $('statRows').appendChild(row);
    });

    function place() {
      const p = aim();
      if (!p) { showToast('床が映るように、少し下へ向けて', 1500); return; }
      if (ui.step === 'alignA') { ui.first = p; ui.step = 'alignB'; }
      else if (ui.step === 'alignB') {
        if (field.alignShared(ui.first, p)) { ui.step = 'walls'; ui.first = null; refreshWalls(); showToast('2人の位置を合わせる基準ができました', 1800); }
        else showToast('2点をもう少し離して', 1500);
      } else if (!ui.first) ui.first = p;
      else {
        if (field.addWall(ui.first, p, ui.height)) { ui.first = null; refreshWalls(); }
        else showToast('2点をもう少し離して', 1500);
      }
      render();
    }

    async function toggleScan() {
      if (ui.scanning) { ui.scanning = false; render(); return; }
      $('sScan').textContent = '準備中…';
      try {
        await field.loadDetector();
        ui.scanning = true;
      } catch (_) {
        showToast('認識の読み込みができません。指で置いてください', 2400);
      }
      render();
    }

    canvas.addEventListener('pointerdown', (e) => {
      if (!ui.active || !ui.calib) return;
      const q = field.quat();
      if (!q) return;
      const tap = { x: e.clientX, y: e.clientY, q };
      if (!ui.calib.first) { ui.calib.first = tap; render(); return; }
      const res = G().solveFov(ui.calib.first, tap, { vw: video.videoWidth, vh: video.videoHeight, cw: innerWidth, ch: innerHeight });
      if (res.ok) {
        field.longFov = res.fov; field.save(); ui.calib = null;
        showToast(`画角を合わせました（${res.fov}度）`, 2000);
      } else {
        ui.calib.first = null;
        showToast(res.reason === 'turn' ? 'もう少し大きく向きを変えて' : 'うまく合いません。もう一度', 2000);
      }
      render();
    });
    const G = () => g.MagicGeometry;

    $('sPlace').onclick = place;
    $('sScan').onclick = toggleScan;
    $('sUndo').onclick = () => { if (ui.first) ui.first = null; else field.undo(); refreshWalls(); render(); };
    $('sClear').onclick = () => { ui.first = null; field.clear(); refreshWalls(); render(); };
    $('sAdjust').onclick = () => { $('adjustSheet').style.display = 'flex'; $('setupPanel').style.display = 'none'; render(); };
    $('aClose').onclick = () => { $('adjustSheet').style.display = 'none'; $('setupPanel').style.display = 'flex'; render(); };
    $('aLower').onclick = () => { field.setPhoneHeight(field.phoneHeight - 0.05); refreshWalls(); render(); };
    $('aHigher').onclick = () => { field.setPhoneHeight(field.phoneHeight + 0.05); refreshWalls(); render(); };
    $('aFov').onclick = () => { ui.calib = { first: null }; $('aClose').onclick(); };
    $('aDrift').onclick = () => {
      const dir = field.dirFromScreen(innerWidth / 2, innerHeight / 2, video);
      if (!dir) return;
      if (!ui.drift) {
        ui.drift = dir;
        $('aDrift').textContent = 'ずれを測る';
        $('aClose').onclick();
        showToast('目印を覚えました。後ろを向いて戻り、同じ物に合わせて「調整」から測る', 3200);
      } else {
        const d = ui.drift;
        const deg = Math.acos(Math.max(-1, Math.min(1, d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2]))) * 180 / Math.PI;
        $('driftOut').textContent = `向きのずれ ${deg.toFixed(1)}度`;
        ui.drift = null;
        $('aDrift').textContent = '目印を覚える';
      }
    };
    document.querySelectorAll('#heightChips button').forEach(b => { b.onclick = () => { ui.height = b.dataset.h; render(); }; });
    $('sStart').onclick = () => { close(); onStart(ui.mode); };
    $('sBack').onclick = () => { close(); onCancel(); };

    function open(mode, opts) {
      ui.active = true; ui.mode = mode; ui.guest = !!(opts && opts.guest); ui.first = null; ui.scanning = false; ui.calib = null;
      ui.step = (mode === 'pvp' && !field.shared) ? 'alignA' : 'walls';
      document.body.classList.add('setup');
      $('setupPanel').style.display = 'flex';
      $('adjustSheet').style.display = 'none';
      group.visible = true;
      refreshWalls();
      render();
    }
    function close() {
      ui.active = false; ui.scanning = false; ui.calib = null;
      document.body.classList.remove('setup');
      $('setupPanel').style.display = 'none';
      $('adjustSheet').style.display = 'none';
      group.visible = false;
    }

    let lastInfo = 0, lastSensor = null;
    function update(now, fps) {
      if (!ui.active) return;
      if (lastSensor !== field.sensorActive) { lastSensor = field.sensorActive; render(); }
      if (ui.scanning && now - ui.lastScan > 500) {
        ui.lastScan = now;
        try { if (field.recognise(video)) { refreshWalls(); showToast('家具を壁にしました', 900); } }
        catch (_) { ui.scanning = false; render(); }
      }
      const p = aim();
      firstDot.visible = !!ui.first;
      preview.visible = !!(ui.first && p && ui.step === 'walls');
      if (ui.first) firstDot.position.set(...ui.first);
      if (preview.visible) preview.geometry.setFromPoints([new THREE.Vector3(...ui.first), new THREE.Vector3(...p)]);
      driftDot.visible = !!ui.drift;
      if (ui.drift) driftDot.position.set(...[0, 1, 2].map(i => field.camPos[i] + ui.drift[i] * 3));
      if (now - lastInfo > 250) {
        lastInfo = now;
        const dist = p ? Math.hypot(p[0] - field.camPos[0], p[2] - field.camPos[2]).toFixed(1) + 'm' : '—';
        $('setupInfo').textContent = `壁 ${field.walls.length}枚 ・ 照準まで ${dist} ・ ${fps}fps`;
      }
    }

    return { open, close, update, stats, get active() { return ui.active; } };
  }

  g.MagicSetup = { createSetup, loadStats };
})(window);
