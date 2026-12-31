(function () {
  'use strict';

  const THREE = window.THREE;
  const ADDONS = window.THREE_ADDONS;
  const { SPELLS, computeDistanceEffect, AudioFX, SpellFXManager } = window.MagicSpells;
  const { FLOOR_Y, createPBRTextureSet, createEnvironmentMap, createGolem, createRivalAvatar, createWand, createFallbackArena, createVirtualBarriers, attachGLBModels } = window.MagicModels;
  const { OcclusionManager, VoiceChantEngine, PvPManager } = window.MagicSystems;

  // --- DOM References ---
  const el = {
    video: document.getElementById('cam'),
    canvas: document.getElementById('gl'),
    vignette: document.getElementById('vignette'),
    coverRim: document.getElementById('coverRim'),
    cross: document.getElementById('cross'),
    phpBar: document.getElementById('phpBar'),
    pmpBar: document.getElementById('pmpBar'),
    ehpBar: document.getElementById('ehpBar'),
    phpTxt: document.getElementById('phpTxt'),
    pmpTxt: document.getElementById('pmpTxt'),
    ehpTxt: document.getElementById('ehpTxt'),
    enemyLabel: document.getElementById('enemyLabel'),
    distRow: document.getElementById('distRow'),
    occBadge: document.getElementById('occBadge'),
    coverBadge: document.getElementById('coverBadge'),
    coverTxt: document.getElementById('coverTxt'),
    voiceBadge: document.getElementById('voiceBadge'),
    practiceToggle: document.getElementById('practiceToggle'),
    pvpBadge: document.getElementById('pvpBadge'),
    toast: document.getElementById('toast'),
    chantReadout: document.getElementById('chantReadout'),
    spellsDock: document.getElementById('spellsDock'),
    movePad: document.getElementById('movePad'),
    moveThumb: document.getElementById('moveThumb'),
    castBtn: document.getElementById('castBtn'),
    castLabel: document.getElementById('castLabel'),
    muteBtn: document.getElementById('muteBtn'),
    startOverlay: document.getElementById('startOverlay'),
    btnStack: document.querySelector('#startOverlay .btn-stack'),
    btnSoloCam: document.getElementById('btnSoloCam'),
    btnSoloSim: document.getElementById('btnSoloSim'),
    btnHostPvP: document.getElementById('btnHostPvP'),
    btnJoinPvP: document.getElementById('btnJoinPvP'),
    pvpPanel: document.getElementById('pvpPanel'),
    roomCodeBox: document.getElementById('roomCodeBox'),
    roomCodeVal: document.getElementById('roomCodeVal'),
    copyCodeBtn: document.getElementById('copyCodeBtn'),
    joinInputWrap: document.getElementById('joinInputWrap'),
    joinCodeInput: document.getElementById('joinCodeInput'),
    confirmJoinBtn: document.getElementById('confirmJoinBtn'),
    pvpStatusTxt: document.getElementById('pvpStatusTxt'),
    pvpStartCamBtn: document.getElementById('pvpStartCamBtn'),
    pvpStartSimBtn: document.getElementById('pvpStartSimBtn'),
    pvpBackBtn: document.getElementById('pvpBackBtn'),
    resultOverlay: document.getElementById('resultOverlay'),
    resultTitle: document.getElementById('resultTitle'),
    resultSub: document.getElementById('resultSub'),
    resultStats: document.getElementById('resultStats'),
    rematchBtn: document.getElementById('rematchBtn'),
    titleReturnBtn: document.getElementById('titleReturnBtn')
  };

  // --- Three.js Scene & Alpha-Preserving Bloom Setup ---
  const renderer = new THREE.WebGLRenderer({
    canvas: el.canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.05, 80);
  camera.position.set(0, 0, 1.2);
  scene.add(camera);

  // PBR Lighting
  scene.add(new THREE.HemisphereLight(0x98c1ff, 0x241938, 1.15));
  const keyLight = new THREE.DirectionalLight(0xfff0d8, 2.3);
  keyLight.position.set(3.5, 5.5, 3.0);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0x6daeff, 1.1);
  rimLight.position.set(-4.0, 2.0, -5.0);
  scene.add(rimLight);
  const castFlashLight = new THREE.PointLight(0xff8833, 0, 7);
  camera.add(castFlashLight);
  castFlashLight.position.set(0.2, -0.1, -0.5);

  // Post-processing Composer with Transparent Alpha Preservation for Camera AR
  const rt = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, {
    format: THREE.RGBAFormat,
    type: THREE.HalfFloatType
  });
  const composer = new ADDONS.EffectComposer(renderer, rt);
  const renderPass = new ADDONS.RenderPass(scene, camera);
  renderPass.clearAlpha = 0;
  composer.addPass(renderPass);

  const bloomPass = new ADDONS.UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.46, 0.42, 0.85
  );
  // Preserve alpha on transparent AR background
  bloomPass.compositeMaterial.fragmentShader = bloomPass.compositeMaterial.fragmentShader.replace(
    /gl_FragColor\s*=\s*bloomStrength\s*\*\s*\(([\s\S]*?)\);/,
    `vec4 _bloomRaw = bloomStrength * ($1);
     float _bloomAlpha = clamp(max(_bloomRaw.r, max(_bloomRaw.g, _bloomRaw.b)) * 1.45, 0.0, 1.0);
     gl_FragColor = vec4(_bloomRaw.rgb, _bloomAlpha);`
  );
  bloomPass.compositeMaterial.needsUpdate = true;
  composer.addPass(bloomPass);
  composer.addPass(new ADDONS.OutputPass());

  // --- Build Procedural Assets ---
  scene.environment = createEnvironmentMap(THREE, renderer);
  const tex = createPBRTextureSet(THREE);
  const fallbackArena = createFallbackArena(THREE, tex);
  scene.add(fallbackArena);

  const virtualBarriers = createVirtualBarriers(THREE, tex);
  virtualBarriers.forEach(b => scene.add(b));

  const golem = createGolem(THREE, tex);
  scene.add(golem);

  const rivalAvatar = createRivalAvatar(THREE, tex);
  rivalAvatar.visible = false;
  scene.add(rivalAvatar);

  const wand = createWand(THREE, tex);
  camera.add(wand);

  // Blender GLB models replace the procedural bodies when loaded
  // (?model=procedural forces the procedural fallback, for comparison)
  if (!new URLSearchParams(location.search).has('model') && ADDONS.GLTFLoader) {
    attachGLBModels(THREE, ADDONS.GLTFLoader, golem, wand, () => selectSpell(state.selectedSpellIdx));
  }

  const fx = new SpellFXManager(THREE, scene, tex);
  const audio = new AudioFX();
  const occlusion = new OcclusionManager(THREE, scene, virtualBarriers, FLOOR_Y);

  // --- Game State ---
  const state = {
    mode: 'solo', // 'solo' | 'pvp'
    cameraActive: false,
    playing: false,
    ended: false,
    selectedSpellIdx: 0,
    playerHp: 100,
    playerMaxHp: 100,
    playerMp: 100,
    playerMaxMp: 100,
    enemyHp: 140,
    enemyMaxHp: 140,
    lastCastAt: 0,
    spellCooldowns: {},
    shotsFired: 0,
    shotsHit: 0,
    totalDmg: 0,
    startTime: 0,
    aimYaw: 0,
    aimPitch: 0,
    // Distance walked with the move stick. The real camera does not move with it.
    stickOffset: new THREE.Vector3(),
    gyroBaseAlpha: null,
    gyroBaseBeta: null,
    shakePower: 0,
    vignetteTimer: 0,
    vignetteKind: 'hit',
    moveInput: { x: 0, y: 0 },
    walkPhase: 0,
    inCover: false,
    coverBlockerLabel: '',
    lastFlankNoticeAt: 0,
    wandAnim: { phase: 'idle', t: 0, pendingSpell: null },
    enemy: {
      pos: new THREE.Vector3(0, FLOOR_Y + 0.84, -4.2),
      targetPos: new THREE.Vector3(0, FLOOR_Y + 0.84, -4.2),
      aiState: 'patrol',
      stateTimer: 0,
      attackCooldown: 2.2,
      windupTimer: 0,
      hitFlash: 0,
      evadeCooldown: 0,
      losLostAt: 0,
      lastSeenPlayerPos: new THREE.Vector3(0, 0, 1.2),
      time: 0
    },
    rival: {
      pos: new THREE.Vector3(0, FLOOR_Y + 0.70, -4.2),
      targetPos: new THREE.Vector3(0, FLOOR_Y + 0.70, -4.2),
      hitFlash: 0,
      chargingSpell: null
    },
    projectiles: [],
    enemyProjectiles: [],
    fpsSamples: [],
    currentFps: 60
  };

  // --- Build Spell Dock UI (Single-color Line-art SVG only) ---
  function buildSpellDock() {
    el.spellsDock.innerHTML = '';
    SPELLS.forEach((s, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'spell-btn' + (idx === 0 ? ' selected' : '');
      btn.dataset.spellId = s.id;
      btn.innerHTML = `
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${s.svg}"/></svg>
        <span class="sp-name">${s.name}</span>
        <i class="cd-fill"></i>
      `;
      btn.addEventListener('click', () => selectSpell(idx, true));
      el.spellsDock.appendChild(btn);
    });
  }
  buildSpellDock();

  function selectSpell(idx, showHint = false) {
    state.selectedSpellIdx = idx;
    const sp = SPELLS[idx];
    const buttons = el.spellsDock.querySelectorAll('.spell-btn');
    buttons.forEach((b, i) => b.classList.toggle('selected', i === idx));
    // Tint wand tip crystal to match selected spell
    wand.userData.orbMat.color.setHex(sp.color);
    wand.userData.orbMat.emissive.setHex(sp.color);
    wand.userData.chargeMat.color.setHex(sp.color);
    if (showHint && state.playing && sp.rangeHint) {
      showToast(`${sp.name}: ${sp.rangeHint}`, 1400);
    }
  }
  selectSpell(0);

  let toastTimer = null;
  function showToast(text, duration = 1700) {
    el.toast.textContent = text;
    el.toast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.classList.remove('show');
    }, duration);
  }

  function updateHud() {
    el.phpBar.style.width = Math.max(0, (state.playerHp / state.playerMaxHp) * 100) + '%';
    el.pmpBar.style.width = Math.max(0, (state.playerMp / state.playerMaxMp) * 100) + '%';
    el.ehpBar.style.width = Math.max(0, (state.enemyHp / state.enemyMaxHp) * 100) + '%';
    el.phpTxt.textContent = `${Math.max(0, Math.ceil(state.playerHp))}`;
    el.pmpTxt.textContent = `${Math.floor(state.playerMp)}`;
    el.ehpTxt.textContent = `${Math.max(0, Math.ceil(state.enemyHp))}`;

    const now = performance.now();
    const buttons = el.spellsDock.querySelectorAll('.spell-btn');
    SPELLS.forEach((sp, i) => {
      const btn = buttons[i];
      if (!btn) return;
      const cdEnd = state.spellCooldowns[sp.id] || 0;
      const rem = Math.max(0, cdEnd - now);
      const ratio = rem / sp.cd;
      const fill = btn.querySelector('.cd-fill');
      fill.style.height = (ratio * 100).toFixed(1) + '%';
      btn.classList.toggle('low-mp', state.playerMp < sp.mp);
      btn.classList.toggle('on-cd', rem > 0);
    });
  }

  // --- Voice Chant Engine ---
  const voice = new VoiceChantEngine(
    SPELLS,
    (matchedSpell, transcript) => {
      if (!state.playing || state.ended) return;
      const idx = SPELLS.findIndex(s => s.id === matchedSpell.id);
      if (idx >= 0) selectSpell(idx);
      el.chantReadout.textContent = `詠唱認識:「${matchedSpell.name}」`;
      el.chantReadout.classList.add('active');
      setTimeout(() => el.chantReadout.classList.remove('active'), 1100);
      triggerCast(matchedSpell, 'voice');
    },
    (vState, msg, isPractice) => {
      el.voiceBadge.textContent = isPractice ? '詠唱: 練習中' : (vState === 'listening' ? '詠唱: 音声待機' : '詠唱: 音声不可');
      el.voiceBadge.dataset.state = isPractice ? 'practice' : vState;
      el.castLabel.textContent = isPractice ? '放つ' : '詠唱';
      el.castBtn.classList.toggle('voice-mode', !isPractice);
      el.practiceToggle.textContent = isPractice ? '声必須へ' : '練習へ';
      if (vState === 'unavailable' && state.playing) {
        showToast(msg, 2800);
      }
    }
  );

  el.practiceToggle.addEventListener('click', () => {
    voice.setPracticeMode(!voice.practiceMode);
    if (voice.practiceMode) {
      showToast('練習モード ON：ボタンで魔法を発動できます', 2000);
    } else {
      showToast('通常モード ON：声で呪文名を唱えると発動します', 2000);
    }
  });

  // --- Occlusion Status Callback ---
  occlusion.onStatusChange = (mode, detail) => {
    el.occBadge.textContent = `地形: ${detail}`;
    el.occBadge.dataset.mode = mode;
  };

  // --- PvP Manager ---
  let pvpSendTimer = 0;
  const pvp = new PvPManager({
    onStatus: (status, msg, code) => {
      el.pvpStatusTxt.textContent = msg;
      if (code && pvp.role === 'host') {
        el.roomCodeVal.textContent = code;
        el.roomCodeBox.style.display = 'flex';
      }
      if (status === 'connected') {
        el.pvpStartCamBtn.disabled = false;
        el.pvpStartSimBtn.disabled = false;
      }
    },
    onConnected: () => {
      showToast('対戦相手と接続しました！開始を選択してください', 2400);
    },
    onMessage: (msg) => {
      handlePvPMessage(msg);
    },
    onDisconnected: () => {
      if (state.playing && state.mode === 'pvp' && !state.ended) {
        showToast('対戦相手との接続が切れました', 3000);
        endMatch(true, '相手が切断しました');
      }
    }
  });

  function handlePvPMessage(msg) {
    if (msg.type === 'start') {
      // Opponent already started, sync match start if we are on lobby
      if (!state.playing && el.pvpPanel.style.display !== 'none') {
        startBattle('pvp', false);
      }
    } else if (msg.type === 'state') {
      state.enemyHp = msg.hp;
      state.enemyMaxHp = msg.maxHp || 100;
      state.rival.targetPos.set((msg.aimX || 0) * -2.2, 0.05 + (msg.aimY || 0) * 0.6, -5.5);
      state.rival.chargingSpell = msg.charging || null;
      updateHud();
    } else if (msg.type === 'cast') {
      if (!state.playing || state.ended) return;
      const spell = SPELLS.find(s => s.id === msg.spellId) || SPELLS[0];
      if (msg.blocked) {
        // Opponent's spell hit their own barrier
        const origin = state.rival.pos.clone().add(new THREE.Vector3(0, 0.25, 0.4));
        fx.spawnBurst(origin, spell.color, 12, 2.0, 0.14);
        return;
      }
      spawnIncomingPvPSpell(spell, msg.castId, msg.aimOffsetX || 0, msg.aimOffsetY || 0);
    } else if (msg.type === 'hitResult') {
      if (msg.blocked) {
        showToast('相手の遮蔽物に阻まれた！', 1400);
      } else if (msg.hit) {
        state.shotsHit++;
        state.totalDmg += msg.dmg || 0;
        state.rival.hitFlash = 0.22;
        state.enemyHp = msg.hp;
        const sp = SPELLS.find(s => s.id === msg.spellId) || SPELLS[0];
        fx.spawnBurst(state.rival.pos.clone(), sp.color, 28, 3.6, 0.24);
        audio.playImpact(sp, false);
        showToast(`${sp.name}命中！ -${msg.dmg}`, 1300);
        updateHud();
      }
    } else if (msg.type === 'heal') {
      state.enemyHp = msg.hp;
      fx.spawnHealSpiral(state.rival.pos.clone());
      showToast('相手が癒しの魔法を唱えた！', 1400);
      updateHud();
    } else if (msg.type === 'defeat') {
      if (!state.ended) {
        state.enemyHp = 0;
        updateHud();
        endMatch(true, '対人戦に勝利した！');
      }
    } else if (msg.type === 'rematch') {
      showToast('相手が再戦を希望しています', 1800);
      resetAndStartBattle(state.mode, state.cameraActive);
    }
  }

  // --- Casting & Projectiles ---
  function triggerCast(spell, source) {
    if (!state.playing || state.ended) return;
    if (source === 'button' && !voice.practiceMode) {
      // Mandatory Voice Chant enforcement
      el.castBtn.classList.add('nudge');
      setTimeout(() => el.castBtn.classList.remove('nudge'), 320);
      showToast(`声で「${spell.name}」と唱えて発動（マイク不可時は練習モードへ）`, 1800);
      return;
    }

    const now = performance.now();
    if (state.wandAnim.phase !== 'idle') return;
    if ((state.spellCooldowns[spell.id] || 0) > now) {
      showToast(`${spell.name}は詠唱クールダウン中`, 1000);
      return;
    }
    if (state.playerMp < spell.mp) {
      showToast('魔力が足りない！', 1100);
      return;
    }

    state.playerMp -= spell.mp;
    state.spellCooldowns[spell.id] = now + spell.cd;
    updateHud();

    // Start charge -> thrust animation
    state.wandAnim = { phase: 'charge', t: 0, pendingSpell: spell };
    audio.playCharge(spell);
  }

  function releaseSpell(spell) {
    audio.playCast(spell);
    castFlashLight.color.setHex(spell.color);
    castFlashLight.intensity = 3.5;
    state.shakePower = Math.max(state.shakePower, 0.018);

    const tipWorld = new THREE.Vector3();
    wand.userData.tipAnchor.getWorldPosition(tipWorld);

    if (spell.id === 'heal') {
      state.playerHp = Math.min(state.playerMaxHp, state.playerHp + 28);
      state.vignetteKind = 'heal';
      state.vignetteTimer = 0.45;
      fx.spawnHealSpiral(tipWorld);
      showToast('癒しの光で HP+28 回復！', 1400);
      updateHud();
      if (state.mode === 'pvp') {
        pvp.send({ type: 'heal', amount: 28, hp: state.playerHp });
      }
      return;
    }

    state.shotsFired++;

    // Aim ray from screen center reticle (0, 0.08 slightly above center matching #cross at top:46%)
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(0, 0.08), camera);
    const enemyRef = state.mode === 'pvp' ? state.rival.pos : state.enemy.pos;
    const convDist = THREE.MathUtils.clamp(camera.position.distanceTo(enemyRef), 3.2, 12.0);
    const targetPoint = raycaster.ray.origin.clone().addScaledVector(raycaster.ray.direction, convDist);

    const baseDir = targetPoint.clone().sub(tipWorld).normalize();
    const angles = spell.id === 'wind' ? [-0.085, 0, 0.085] : [0];
    const dmgScale = spell.id === 'wind' ? 0.52 : 1.0;

    angles.forEach((yawOff) => {
      const dir = baseDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), yawOff);
      const mesh = fx.buildProjectileMesh(spell);
      mesh.position.copy(tipWorld);
      mesh.lookAt(tipWorld.clone().add(dir));
      scene.add(mesh);

      const castId = 'c' + Math.random().toString(36).slice(2, 8);
      state.projectiles.push({
        id: castId,
        spell,
        mesh,
        origin: tipWorld.clone(),
        launchPos: camera.position.clone(),
        pos: tipWorld.clone(),
        vel: dir.multiplyScalar(spell.speed),
        gravity: spell.id === 'dark' ? 1.85 : 0,
        dmgScale,
        age: 0,
        life: 2.1,
        pvpSent: false
      });
    });

    // Solo enemy AI evades fast if off cooldown
    if (state.mode === 'solo' && state.enemy.evadeCooldown <= 0 && Math.random() < 0.55) {
      state.enemy.evadeCooldown = 2.6;
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      const side = Math.random() < 0.5 ? -1 : 1;
      const candidate = state.enemy.pos.clone().addScaledVector(right, side * 1.45);
      occlusion.resolveXZCollision(candidate, 0.6);
      state.enemy.targetPos.x = candidate.x;
      state.enemy.targetPos.z = candidate.z;
    }
  }

  function spawnIncomingPvPSpell(spell, castId, aimOffsetX, aimOffsetY) {
    const startPos = state.rival.pos.clone().add(new THREE.Vector3(0, 0.45, 0.35));
    const mesh = fx.buildProjectileMesh(spell);
    mesh.position.copy(startPos);
    scene.add(mesh);
    const target = camera.position.clone().add(new THREE.Vector3(aimOffsetX, -0.05 + aimOffsetY, 0));
    const dir = target.sub(startPos).normalize();
    state.enemyProjectiles.push({
      id: castId,
      spell,
      mesh,
      origin: startPos.clone(),
      pos: startPos.clone(),
      vel: dir.multiplyScalar(Math.max(7.0, spell.speed * 0.72)),
      age: 0,
      life: 2.6,
      isPvP: true
    });
    showToast(`相手が${spell.name}を放った！`, 1100);
  }

  function spawnEnemyBolt() {
    const startPos = state.enemy.pos.clone().add(new THREE.Vector3(0, 0.42, 0));
    const aimDir = camera.position.clone().sub(startPos).normalize();
    startPos.addScaledVector(aimDir, 0.45);
    const enemySpell = SPELLS[0]; // Fiery arcane bolt
    const mesh = fx.buildProjectileMesh({ id: 'fire', color: 0xff4e3a });
    mesh.position.copy(startPos);
    scene.add(mesh);

    const dist = startPos.distanceTo(camera.position);
    const spread = Math.min(0.65, 0.16 + dist * 0.045);
    const target = camera.position.clone().add(new THREE.Vector3(
      (Math.random() - 0.5) * spread,
      -0.08 + (Math.random() - 0.5) * (spread * 0.6),
      (Math.random() - 0.5) * (spread * 0.4)
    ));
    const dir = target.sub(startPos).normalize();
    const boltSpeed = dist < 3.8 ? 7.2 : 6.0;
    state.enemyProjectiles.push({
      spell: enemySpell,
      mesh,
      origin: startPos.clone(),
      pos: startPos.clone(),
      vel: dir.multiplyScalar(boltSpeed),
      age: 0,
      life: 3.0,
      isPvP: false
    });
  }

  function applyPlayerDamage(dmg, spellName) {
    if (state.ended) return;
    state.playerHp = Math.max(0, state.playerHp - dmg);
    state.vignetteKind = 'hit';
    state.vignetteTimer = 0.45;
    state.shakePower = 0.055;
    audio.playPlayerHit();
    updateHud();
    showToast(`${spellName ? spellName + 'に' : ''}被弾！ HP -${dmg}`, 1400);

    if (state.playerHp <= 0) {
      if (state.mode === 'pvp') {
        pvp.send({ type: 'defeat' });
      }
      endMatch(false, state.mode === 'pvp' ? '相手の魔法に倒れた…' : '魔導人形に敗北した…');
    }
  }

  function endMatch(win, subtitle) {
    state.playing = false;
    state.ended = true;
    voice.stop();
    audio.playResult(win);
    el.resultTitle.textContent = win ? '勝利！' : '敗北…';
    el.resultTitle.className = win ? 'win' : 'lose';
    el.resultSub.textContent = subtitle;
    const elapsed = ((performance.now() - state.startTime) / 1000).toFixed(1);
    const acc = state.shotsFired > 0 ? Math.round((state.shotsHit / state.shotsFired) * 100) : 0;
    el.resultStats.textContent = `経過時間 ${elapsed}秒 ・ 命中率 ${acc}% (${state.shotsHit}/${state.shotsFired}) ・ 与ダメージ ${state.totalDmg}`;
    el.resultOverlay.style.display = 'flex';
  }

  // --- Input: Cast Button, Movement Pad, Keyboard (silent fallback), Touch/Mouse Drag Aim, Gyro ---
  el.castBtn.addEventListener('click', (e) => {
    e.preventDefault();
    triggerCast(SPELLS[state.selectedSpellIdx], 'button');
  });

  // Virtual Movement Pad (bottom-left translucent circle)
  let padPointerId = null;
  function updateMovePad(clientX, clientY) {
    const rect = el.movePad.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.36;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR && dist > 0) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    el.moveThumb.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    state.moveInput.x = dx / maxR;
    state.moveInput.y = -dy / maxR;
  }
  function resetMovePad() {
    padPointerId = null;
    el.moveThumb.style.transform = 'translate(0px, 0px)';
    state.moveInput.x = 0;
    state.moveInput.y = 0;
  }
  el.movePad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    padPointerId = e.pointerId;
    if (el.movePad.setPointerCapture) {
      try { el.movePad.setPointerCapture(e.pointerId); } catch (_) {}
    }
    updateMovePad(e.clientX, e.clientY);
    audio.ensure();
  });
  el.movePad.addEventListener('pointermove', (e) => {
    if (padPointerId !== e.pointerId) return;
    updateMovePad(e.clientX, e.clientY);
  });
  el.movePad.addEventListener('pointerup', (e) => { if (padPointerId === e.pointerId) resetMovePad(); });
  el.movePad.addEventListener('pointercancel', (e) => { if (padPointerId === e.pointerId) resetMovePad(); });

  // Silent desktop keyboard shortcuts (not displayed in mobile UI)
  const keysHeld = {};
  window.addEventListener('keydown', (e) => {
    if (!state.playing || state.ended) return;
    keysHeld[e.code] = true;
    if (e.code === 'Space') {
      e.preventDefault();
      triggerCast(SPELLS[state.selectedSpellIdx], 'button');
    }
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= SPELLS.length) selectSpell(n - 1, true);
  });
  window.addEventListener('keyup', (e) => { keysHeld[e.code] = false; });

  let dragActive = false, lastDragX = 0, lastDragY = 0;
  el.canvas.addEventListener('pointerdown', (e) => {
    dragActive = true;
    lastDragX = e.clientX;
    lastDragY = e.clientY;
    audio.ensure();
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragActive || !state.playing) return;
    const dx = e.clientX - lastDragX;
    const dy = e.clientY - lastDragY;
    lastDragX = e.clientX;
    lastDragY = e.clientY;
    state.aimYaw -= dx * 0.0032;
    state.aimPitch = THREE.MathUtils.clamp(state.aimPitch - dy * 0.0024, -0.62, 0.62);
  });
  window.addEventListener('pointerup', () => { dragActive = false; });

  function setupGyro() {
    window.addEventListener('deviceorientation', (e) => {
      if (!state.playing || e.alpha === null || e.beta === null) return;
      if (state.gyroBaseAlpha === null) {
        state.gyroBaseAlpha = e.alpha;
        state.gyroBaseBeta = e.beta;
        return;
      }
      let dA = e.alpha - state.gyroBaseAlpha;
      if (dA > 180) dA -= 360;
      if (dA < -180) dA += 360;
      const dB = e.beta - state.gyroBaseBeta;
      state.aimYaw = THREE.MathUtils.degToRad(dA) * 0.9;
      state.aimPitch = THREE.MathUtils.clamp(THREE.MathUtils.degToRad(dB) * 0.65, -0.62, 0.62);
    });
  }

  // --- Start / Camera Initialization ---
  async function startBattle(mode, useCamera) {
    state.mode = mode;
    state.ended = false;
    state.playing = true;
    state.playerHp = state.playerMaxHp = 100;
    state.playerMp = state.playerMaxMp = 100;
    state.enemyHp = state.enemyMaxHp = mode === 'pvp' ? 100 : 140;
    state.shotsFired = 0;
    state.shotsHit = 0;
    state.totalDmg = 0;
    state.startTime = performance.now();
    state.spellCooldowns = {};
    state.aimYaw = 0;
    state.aimPitch = 0;
    state.gyroBaseAlpha = null;
    state.inCover = false;
    state.coverBlockerLabel = '';
    camera.position.set(0, 0, 1.2);
    state.stickOffset.set(0, 0, 0);
    resetMovePad();
    state.projectiles.forEach(p => fx.disposeGroup(p.mesh));
    state.enemyProjectiles.forEach(p => fx.disposeGroup(p.mesh));
    state.projectiles = [];
    state.enemyProjectiles = [];

    const enemyY = occlusion.floorY + 0.84;
    state.enemy.pos.set(0, enemyY, -4.2);
    state.enemy.targetPos.set(0, enemyY, -4.2);
    state.enemy.aiState = 'patrol';
    state.enemy.attackCooldown = 2.4;
    state.enemy.windupTimer = 0;
    state.enemy.hitFlash = 0;
    state.enemy.losLostAt = 0;
    state.enemy.flankGoal = null;
    state.enemy.lastSeenPlayerPos.copy(camera.position);

    state.rival.pos.set(0, occlusion.floorY + 0.70, -4.2);
    state.rival.targetPos.set(0, occlusion.floorY + 0.70, -4.2);

    golem.visible = (mode === 'solo');
    rivalAvatar.visible = (mode === 'pvp');
    el.enemyLabel.textContent = mode === 'pvp' ? '対戦相手 HP' : '魔導人形 HP';
    el.pvpBadge.textContent = mode === 'pvp' ? `対人戦(${pvp.role === 'host' ? 'ホスト' : 'ゲスト'})` : '';
    el.pvpBadge.style.display = mode === 'pvp' ? 'inline-flex' : 'none';
    el.startOverlay.style.display = 'none';
    el.resultOverlay.style.display = 'none';

    audio.ensure();

    // iOS DeviceOrientation permission if available
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      try { await DeviceOrientationEvent.requestPermission(); } catch (_) {}
    }
    setupGyro();

    if (useCamera && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false
        });
        el.video.srcObject = stream;
        el.video.style.display = 'block';
        el.video.play().catch(() => {});
        state.cameraActive = true;
        fallbackArena.visible = false;
        el.video.onloadeddata = () => {
          occlusion.tryEnableAI(el.video);
        };
      } catch (_) {
        state.cameraActive = false;
        el.video.style.display = 'none';
        fallbackArena.visible = true;
        occlusion.setMode('virtual', '仮想地形');
        showToast('カメラ不使用のため仮想空間で開始します', 2200);
      }
    } else {
      state.cameraActive = false;
      el.video.style.display = 'none';
      fallbackArena.visible = true;
      occlusion.setMode('virtual', '仮想地形');
    }

    if (mode === 'pvp') {
      pvp.send({ type: 'start' });
    }

    updateHud();
    voice.start();
    showToast(mode === 'pvp' ? '対人決闘 開始！呪文名を唱えよ！' : '魔導人形が現れた！呪文名を唱えよ！', 2200);
  }

  function resetAndStartBattle(mode, useCamera) {
    startBattle(mode, useCamera);
  }

  // --- Title & PvP Lobby Listeners ---
  el.btnSoloCam.addEventListener('click', () => startBattle('solo', true));
  el.btnSoloSim.addEventListener('click', () => startBattle('solo', false));

  el.btnHostPvP.addEventListener('click', () => {
    el.btnStack.style.display = 'none';
    el.pvpPanel.style.display = 'flex';
    el.roomCodeBox.style.display = 'none';
    el.joinInputWrap.style.display = 'none';
    el.pvpStartCamBtn.disabled = true;
    el.pvpStartSimBtn.disabled = true;
    pvp.hostRoom();
  });

  el.btnJoinPvP.addEventListener('click', () => {
    el.btnStack.style.display = 'none';
    el.pvpPanel.style.display = 'flex';
    el.roomCodeBox.style.display = 'none';
    el.joinInputWrap.style.display = 'flex';
    el.pvpStartCamBtn.disabled = true;
    el.pvpStartSimBtn.disabled = true;
    el.pvpStatusTxt.textContent = 'ホストの5桁コードを入力';
  });

  el.confirmJoinBtn.addEventListener('click', () => {
    pvp.joinRoom(el.joinCodeInput.value);
  });

  el.copyCodeBtn.addEventListener('click', () => {
    const code = el.roomCodeVal.textContent;
    if (navigator.clipboard) navigator.clipboard.writeText(code).catch(() => {});
    showToast('部屋コードをコピーしました: ' + code, 1500);
  });

  el.pvpStartCamBtn.addEventListener('click', () => startBattle('pvp', true));
  el.pvpStartSimBtn.addEventListener('click', () => startBattle('pvp', false));
  el.pvpBackBtn.addEventListener('click', () => {
    pvp.destroy();
    el.pvpPanel.style.display = 'none';
    el.btnStack.style.display = 'flex';
  });

  el.rematchBtn.addEventListener('click', () => {
    if (state.mode === 'pvp') pvp.send({ type: 'rematch' });
    resetAndStartBattle(state.mode, state.cameraActive);
  });

  el.titleReturnBtn.addEventListener('click', () => {
    pvp.destroy();
    voice.stop();
    state.playing = false;
    state.ended = false;
    el.resultOverlay.style.display = 'none';
    el.pvpPanel.style.display = 'none';
    el.btnStack.style.display = 'flex';
    el.startOverlay.style.display = 'flex';
  });

  el.muteBtn.addEventListener('click', () => {
    audio.muted = !audio.muted;
    el.muteBtn.classList.toggle('muted', audio.muted);
  });

  // --- Resize Handler ---
  function onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloomPass.resolution.set(w, h);
  }
  window.addEventListener('resize', onResize);

  // --- Main Animation Loop ---
  let prevTime = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const rawDt = (now - prevTime) / 1000;
    const dt = Math.min(0.05, rawDt);
    prevTime = now;

    // FPS measurement
    if (dt > 0) {
      state.fpsSamples.push(1 / rawDt);
      if (state.fpsSamples.length > 30) state.fpsSamples.shift();
      state.currentFps = Math.round(state.fpsSamples.reduce((a, b) => a + b, 0) / state.fpsSamples.length);
    }

    // Gentle idle animation even on title screen
    const idleT = now * 0.001;

    // Camera orientation + screen shake
    let shakeX = 0, shakeY = 0;
    if (state.shakePower > 0.001) {
      shakeX = (Math.random() - 0.5) * state.shakePower;
      shakeY = (Math.random() - 0.5) * state.shakePower;
      state.shakePower *= Math.pow(0.02, dt);
    }
    camera.rotation.order = 'YXZ';
    camera.rotation.y = state.aimYaw + shakeX;
    camera.rotation.x = state.aimPitch + shakeY;
    camera.updateMatrixWorld();

    // Decay hit/heal vignette & cast flash
    if (state.vignetteTimer > 0) {
      state.vignetteTimer = Math.max(0, state.vignetteTimer - dt);
      el.vignette.classList.toggle('heal', state.vignetteKind === 'heal');
      el.vignette.style.opacity = (state.vignetteTimer / 0.45 * 0.85).toFixed(2);
    } else {
      el.vignette.style.opacity = '0';
    }
    castFlashLight.intensity *= Math.pow(0.01, dt);

    // Update virtual barrier hit flash glow
    for (const b of virtualBarriers) {
      if (b.userData.flashTimer > 0) {
        b.userData.flashTimer = Math.max(0, b.userData.flashTimer - dt);
        b.userData.edgeMat.opacity = 0.42 + (b.userData.flashTimer / 0.35) * 0.58;
      } else {
        b.userData.edgeMat.opacity = 0.42;
      }
    }

    // Wand Positioning (adapts smoothly to portrait vs landscape without obscuring target)
    const isLandscape = window.innerWidth > window.innerHeight;
    const baseWandPos = isLandscape
      ? new THREE.Vector3(0.36, -0.36, -0.62)
      : new THREE.Vector3(0.26, -0.33, -0.60);
    const swayX = Math.sin(idleT * 1.9) * 0.012;
    const swayY = Math.cos(idleT * 2.5) * 0.010;
    let chargePull = 0, thrustFwd = 0, wandTilt = 0;

    if (state.wandAnim.phase === 'charge') {
      state.wandAnim.t += dt / 0.16;
      const p = Math.min(1, state.wandAnim.t);
      chargePull = p * 0.10;
      wandTilt = p * 0.25;
      wand.userData.chargeMat.opacity = p * 0.9;
      wand.userData.chargeRing.rotation.z += dt * 9;
      wand.userData.chargeRing.scale.setScalar(0.6 + p * 0.7);
      if (state.wandAnim.t >= 1) {
        const sp = state.wandAnim.pendingSpell;
        state.wandAnim = { phase: 'thrust', t: 0, pendingSpell: null };
        releaseSpell(sp);
      }
    } else if (state.wandAnim.phase === 'thrust') {
      state.wandAnim.t += dt / 0.22;
      const p = Math.min(1, state.wandAnim.t);
      const swing = Math.sin(p * Math.PI);
      thrustFwd = swing * 0.18;
      wandTilt = -swing * 0.42;
      wand.userData.chargeMat.opacity = (1 - p) * 0.6;
      if (state.wandAnim.t >= 1) {
        state.wandAnim = { phase: 'idle', t: 0, pendingSpell: null };
        wand.userData.chargeMat.opacity = 0;
      }
    } else {
      wand.userData.chargeMat.opacity = voice.active ? 0.18 + Math.sin(idleT * 4) * 0.08 : 0;
      wand.userData.chargeRing.rotation.z += dt * 1.4;
      wand.userData.chargeRing.scale.setScalar(0.85);
    }

    wand.position.set(
      baseWandPos.x + swayX,
      baseWandPos.y + swayY + chargePull * 0.3,
      baseWandPos.z + chargePull - thrustFwd
    );
    wand.rotation.set(-0.68 + wandTilt, 0.24, 0.32);

    if (state.playing && !state.ended) {
      // Regenerate MP smoothly
      state.playerMp = Math.min(state.playerMaxMp, state.playerMp + 5.2 * dt);

      // Update AR Terrain & Object Recognition
      if (state.cameraActive) {
        // Anchor recognized terrain to where the phone really is, so it stays put while the stick moves us.
        occlusion.update(now, el.video, camera, camera.position.clone().sub(state.stickOffset));
      }

      // --- Player 3D Movement (Touch Pad + Silent Keyboard) ---
      let inX = state.moveInput.x;
      let inY = state.moveInput.y;
      if (keysHeld.KeyA || keysHeld.ArrowLeft) inX -= 1;
      if (keysHeld.KeyD || keysHeld.ArrowRight) inX += 1;
      if (keysHeld.KeyW || keysHeld.ArrowUp) inY += 1;
      if (keysHeld.KeyS || keysHeld.ArrowDown) inY -= 1;
      const moveLen = Math.hypot(inX, inY);
      if (moveLen > 0.05) {
        const norm = Math.min(1, moveLen);
        const mx = (inX / moveLen) * norm;
        const my = (inY / moveLen) * norm;
        const fwdX = -Math.sin(state.aimYaw);
        const fwdZ = -Math.cos(state.aimYaw);
        const rightX = Math.cos(state.aimYaw);
        const rightZ = -Math.sin(state.aimYaw);
        const speed = 3.25;
        const prevX = camera.position.x;
        const prevZ = camera.position.z;
        camera.position.x += (rightX * mx + fwdX * my) * speed * dt;
        camera.position.z += (rightZ * mx + fwdZ * my) * speed * dt;
        occlusion.resolveXZCollision(camera.position, 0.38);
        state.stickOffset.x += camera.position.x - prevX;
        state.stickOffset.z += camera.position.z - prevZ;
        state.walkPhase += dt * 11 * norm;
        camera.position.y = Math.sin(state.walkPhase) * 0.025;
      } else {
        camera.position.y += (0 - camera.position.y) * Math.min(1, dt * 8);
      }

      // --- Cover, Occlusion & Distance HUD Feedback ---
      const targetWorld = (state.mode === 'pvp' ? state.rival.pos : state.enemy.pos).clone();
      const targetNdc = targetWorld.clone().project(camera);
      const aimDist = Math.hypot(targetNdc.x, targetNdc.y - 0.08);
      const blocked = occlusion.isPointOccluded(targetWorld, camera);
      el.cross.classList.toggle('locked', aimDist < 0.22 && !blocked && targetNdc.z < 1);
      el.cross.classList.toggle('blocked', blocked);

      const coverStatus = occlusion.getCoverStatus(camera.position, targetWorld);
      if (coverStatus.inCover && !state.inCover) {
        showToast(`${coverStatus.blocker ? coverStatus.blocker.label : '障害物'}の陰に入った！`, 1200);
      }
      state.inCover = coverStatus.inCover;
      state.coverBlockerLabel = coverStatus.blocker ? coverStatus.blocker.label : '';
      el.coverBadge.dataset.cover = state.inCover ? 'safe' : 'exposed';
      el.coverTxt.textContent = state.inCover ? `遮蔽中` : `露出`;
      el.coverRim.classList.toggle('active', state.inCover);

      const playerEnemyDist = camera.position.distanceTo(targetWorld);
      const distBand = playerEnemyDist < 4.0 ? 'near' : (playerEnemyDist <= 7.0 ? 'mid' : 'far');
      const bandLabel = distBand === 'near' ? '近距離' : (distBand === 'mid' ? '中距離' : '遠距離');
      el.distRow.dataset.band = distBand;
      el.distRow.textContent = `距離 ${playerEnemyDist.toFixed(1)}m・${bandLabel}`;

      // --- Solo Enemy AI (Grounded on Floor, Flanking, Pursuit, Cover) ---
      if (state.mode === 'solo') {
        const ai = state.enemy;
        ai.time += dt;
        ai.evadeCooldown = Math.max(0, ai.evadeCooldown - dt);
        ai.stateTimer += dt;

        const losCheck = occlusion.checkLineBlocked(
          ai.pos.clone().add(new THREE.Vector3(0, 0.52, 0)),
          camera.position.clone().add(new THREE.Vector3(0, -0.22, 0))
        );
        const enemyLOS = !losCheck.blocked;
        if (enemyLOS) {
          ai.losLostAt = now;
          ai.lastSeenPlayerPos.copy(camera.position);
        }

        // Attack windup & firing (fires when LOS is clear or briefly at last known spot)
        if (ai.windupTimer > 0) {
          ai.windupTimer -= dt;
          if (ai.windupTimer <= 0) {
            spawnEnemyBolt();
            ai.attackCooldown = 2.2 + Math.random() * 1.1;
          }
        } else {
          ai.attackCooldown -= dt;
          if (ai.attackCooldown <= 0 && (enemyLOS || now - ai.losLostAt < 900)) {
            ai.windupTimer = 0.85; // 0.85s visual windup telegraph
          }
        }

        const xzDist = Math.hypot(ai.pos.x - camera.position.x, ai.pos.z - camera.position.z);
        // Flanking starts when the player hides, and lasts until the enemy reaches a spot with a clear shot.
        // While the enemy itself is taking cover, let it stay there for a moment.
        const takingCover = ai.aiState === 'cover' && ai.stateTimer < 2.6;
        const flanking = ai.aiState === 'flank' && ai.flankGoal &&
          Math.hypot(ai.flankGoal.x - ai.pos.x, ai.flankGoal.z - ai.pos.z) > 0.2;
        if ((!enemyLOS && losCheck.blocker && !takingCover) || flanking) {
          if (ai.aiState !== 'flank') ai.replanAt = 0;
          ai.aiState = 'flank';
          // Replan periodically, and as soon as the current corner is reached
          const reached = Math.hypot(ai.targetPos.x - ai.pos.x, ai.targetPos.z - ai.pos.z) <= 0.1;
          if (reached || now >= (ai.replanAt || 0)) {
            ai.replanAt = now + 350;
            const route = occlusion.planFlankRoute(ai.pos, camera.position);
            ai.flankGoal = route ? route.goal : null;
            ai.targetPos.copy(route ? route.next : ai.pos);
          }
          if (now - state.lastFlankNoticeAt > 5200) {
            state.lastFlankNoticeAt = now;
            showToast('魔導人形が遮蔽の横に回り込んでくる！', 1400);
          }
        } else if (ai.aiState === 'flank') {
          // Arrived: hold position and attack before repositioning
          ai.aiState = 'engage';
          ai.flankGoal = null;
          ai.stateTimer = 0;
          ai.targetPos.copy(ai.pos);
        } else if (xzDist > 6.0) {
          // Player retreated -> Enemy pursues!
          ai.aiState = 'chase';
          const toPlayer = new THREE.Vector3(camera.position.x - ai.pos.x, 0, camera.position.z - ai.pos.z).normalize();
          const chaseStop = camera.position.clone().addScaledVector(toPlayer, -4.2);
          ai.targetPos.set(chaseStop.x, occlusion.floorY + 0.84, chaseStop.z);
        } else if (ai.stateTimer > 2.6 || ai.aiState === 'chase') {
          ai.stateTimer = 0;
          const covers = occlusion.getCoverPositions(camera.position);
          if (covers.length > 0 && state.enemyHp < state.enemyMaxHp * 0.78 && Math.random() < 0.45) {
            const c = covers[Math.floor(Math.random() * covers.length)];
            ai.aiState = 'cover';
            ai.coverRef = c;
            ai.targetPos.set(c.x, occlusion.floorY + 0.84, c.z);
          } else {
            ai.aiState = 'patrol';
            const angle = Math.atan2(ai.pos.x - camera.position.x, ai.pos.z - camera.position.z) + (Math.random() - 0.5) * 1.1;
            const ringDist = 4.2 + Math.random() * 1.4;
            ai.targetPos.set(
              camera.position.x + Math.sin(angle) * ringDist,
              occlusion.floorY + 0.84,
              camera.position.z + Math.cos(angle) * ringDist
            );
            occlusion.resolveXZCollision(ai.targetPos, 0.65);
          }
        }

        // Move smoothly with obstacle avoidance & slide steering
        const peekShiftX = (ai.aiState === 'cover' && ai.windupTimer > 0 && ai.coverRef)
          ? (ai.coverRef.peekX - ai.coverRef.x) * 0.75
          : 0;
        const desiredX = ai.targetPos.x + peekShiftX + (ai.aiState === 'patrol' ? Math.sin(ai.time * 1.1) * 0.45 : 0);
        const desiredZ = ai.targetPos.z;
        const moveDx = desiredX - ai.pos.x;
        const moveDz = desiredZ - ai.pos.z;
        const moveD = Math.hypot(moveDx, moveDz);
        const aiSpeed = ai.aiState === 'flank' ? 2.45 : (ai.aiState === 'chase' ? 2.20 : 1.75);
        if (moveD > (ai.aiState === 'flank' ? 0.02 : 0.08)) {
          const step = Math.min(moveD, aiSpeed * dt);
          ai.pos.x += (moveDx / moveD) * step;
          ai.pos.z += (moveDz / moveD) * step;
        }
        ai.pos.y = occlusion.floorY + 0.84;
        occlusion.resolveXZCollision(ai.pos, 0.58);

        golem.position.copy(ai.pos);
        golem.lookAt(camera.position.x, ai.pos.y, camera.position.z);

        // Articulated Golem Animation (body bobs gently, ground rune stays on floor)
        const gp = golem.userData.parts;
        gp.bodyGroup.position.y = Math.sin(ai.time * 2.3) * 0.035;
        gp.halo.rotation.z += dt * 0.7;
        gp.runeDisc.rotation.z -= dt * 0.9;
        gp.core.rotation.y += dt * 1.8;
        gp.shards.forEach(s => {
          s.phase += dt * 1.3;
          s.mesh.position.set(Math.cos(s.phase) * s.radius, s.yOff + Math.sin(s.phase * 2) * 0.08, Math.sin(s.phase) * s.radius);
          s.mesh.rotation.x += dt * 1.5;
        });

        const windupFactor = ai.windupTimer > 0 ? (1 - ai.windupTimer / 0.85) : 0;
        gp.leftArm.rotation.x = -windupFactor * 1.35 + Math.sin(ai.time * 2.4) * 0.08;
        gp.rightArm.rotation.x = -windupFactor * 1.35 - Math.sin(ai.time * 2.4) * 0.08;
        gp.castOrb.scale.setScalar(windupFactor > 0 ? 0.25 + windupFactor * 0.95 : 0.01);
        gp.castOrbMat.opacity = windupFactor * 0.85;
        gp.coreMat.emissiveIntensity = ai.hitFlash > 0 ? 7.0 : (2.4 + windupFactor * 3.8);
        gp.eyeMat.emissiveIntensity = ai.hitFlash > 0 ? 7.0 : (2.8 + windupFactor * 3.2);
        if (ai.hitFlash > 0) {
          ai.hitFlash = Math.max(0, ai.hitFlash - dt);
          gp.stoneMat.emissive.setHex(0xffffff);
          gp.stoneMat.emissiveIntensity = ai.hitFlash * 2.5;
        } else {
          gp.stoneMat.emissiveIntensity = 0;
        }
      } else {
        // --- PvP Rival Sync & Animation ---
        state.rival.pos.lerp(state.rival.targetPos, Math.min(1, dt * 6));
        rivalAvatar.position.copy(state.rival.pos);
        rivalAvatar.position.y = occlusion.floorY + 0.70;
        rivalAvatar.userData.parts.bodyGroup.position.y = Math.sin(idleT * 2.2) * 0.04;
        rivalAvatar.lookAt(camera.position.x, rivalAvatar.position.y, camera.position.z);
        const rp = rivalAvatar.userData.parts;
        rp.runeDisc.rotation.z += dt * 1.1;
        if (state.rival.hitFlash > 0) {
          state.rival.hitFlash = Math.max(0, state.rival.hitFlash - dt);
          rp.stoneMat.emissive.setHex(0xffffff);
          rp.stoneMat.emissiveIntensity = state.rival.hitFlash * 2.5;
        } else {
          rp.stoneMat.emissiveIntensity = 0;
        }

        // Send local PvP state at ~14Hz
        pvpSendTimer += dt;
        if (pvpSendTimer >= 0.07) {
          pvpSendTimer = 0;
          pvp.send({
            type: 'state',
            hp: state.playerHp,
            maxHp: state.playerMaxHp,
            aimX: state.aimYaw,
            aimY: state.aimPitch,
            charging: state.wandAnim.phase === 'charge' ? SPELLS[state.selectedSpellIdx].id : null
          });
        }
      }

      // --- Update Player Projectiles ---
      for (let i = state.projectiles.length - 1; i >= 0; i--) {
        const p = state.projectiles[i];
        const prevPos = p.pos.clone();
        if (p.gravity) p.vel.y -= p.gravity * dt;
        p.pos.addScaledVector(p.vel, dt);
        p.mesh.position.copy(p.pos);
        p.age += dt;
        p.life -= dt;
        p.mesh.scale.setScalar(Math.min(1, 0.42 + (p.age / 0.12) * 0.58));
        if (p.mesh.userData.spin) p.mesh.userData.spin.rotation.z += dt * 14;
        if (p.mesh.userData.zig) p.mesh.userData.zig.rotation.z += dt * 24;

        // Trail particles
        if (Math.random() < 0.78) {
          fx.spawnParticle(
            p.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08, 0)),
            new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, 0),
            p.spell.color,
            0.13,
            0.32
          );
        }

        // 1. Check Terrain (Floor / Wall / Obstacle) Impact FIRST so walls always block
        const wallHit = occlusion.checkProjectileHit(prevPos, p.pos, camera);
        if (wallHit) {
          fx.spawnBurst(wallHit.pos, p.spell.color, 20, 3.0, 0.18, p.spell.id);
          audio.playImpact(p.spell, true);
          showToast(`${wallHit.label}に遮られた！`, 1100);
          if (state.mode === 'pvp' && !p.pvpSent) {
            p.pvpSent = true;
            pvp.send({ type: 'cast', spellId: p.spell.id, blocked: true });
          }
          fx.disposeGroup(p.mesh);
          state.projectiles.splice(i, 1);
          continue;
        }

        // In PvP, once bolt travels past mid-range safely past local occlusion, transmit aim offset relative to rival
        if (state.mode === 'pvp' && !p.pvpSent && p.pos.distanceTo(p.origin) >= 3.0) {
          p.pvpSent = true;
          const tRival = (state.rival.pos.z - p.pos.z) / (p.vel.z || -1);
          const projX = p.pos.x + p.vel.x * tRival;
          const projY = p.pos.y + p.vel.y * tRival;
          pvp.send({
            type: 'cast',
            castId: p.id,
            spellId: p.spell.id,
            blocked: false,
            aimOffsetX: THREE.MathUtils.clamp((projX - state.rival.pos.x) * 0.45, -1.8, 1.8),
            aimOffsetY: THREE.MathUtils.clamp((projY - state.rival.pos.y) * 0.45, -1.0, 1.0)
          });
        }

        // 2. Check Target Hit with Distance-Scaled Damage & Hitbox (never hit through walls)
        const targetPos = state.mode === 'pvp' ? state.rival.pos : state.enemy.pos;
        const travelDist = p.pos.distanceTo(p.origin);
        const effectDist = p.launchPos ? p.launchPos.distanceTo(targetPos) : travelDist;
        const distFx = computeDistanceEffect(p.spell, effectDist);
        const hitThreshold = 0.72 + p.spell.radius * 1.4 * distFx.hitRadiusMult;
        const distToTarget = p.pos.distanceTo(targetPos);
        if (distToTarget < hitThreshold && !occlusion.checkLineBlocked(p.pos, targetPos).blocked) {
          const finalDmg = Math.max(1, Math.round(p.spell.dmg * distFx.dmgMult * (p.dmgScale || 1)));
          if (state.mode === 'solo') {
            state.shotsHit++;
            state.totalDmg += finalDmg;
            state.enemyHp = Math.max(0, state.enemyHp - finalDmg);
            state.enemy.hitFlash = 0.24;
            state.shakePower = Math.max(state.shakePower, 0.032);
            fx.spawnBurst(p.pos, p.spell.color, 34, 4.2, 0.25, p.spell.id);
            audio.playImpact(p.spell, false);
            const tagTxt = distFx.rangeTag ? `(${distFx.rangeTag})` : '';
            showToast(`${p.spell.name}${tagTxt}命中！ -${finalDmg}`, 1300);
            updateHud();
            if (state.enemyHp <= 0) {
              fx.spawnBurst(targetPos, 0xffd76b, 64, 5.8, 0.32, 'light');
              endMatch(true, '魔導人形を撃破した！');
            }
          } else {
            fx.spawnBurst(p.pos, p.spell.color, 18, 2.8, 0.18, p.spell.id);
          }
          fx.disposeGroup(p.mesh);
          state.projectiles.splice(i, 1);
          continue;
        }

        if (p.life <= 0 || travelDist > 22) {
          fx.disposeGroup(p.mesh);
          state.projectiles.splice(i, 1);
        }
      }

      // --- Update Enemy / Incoming PvP Projectiles ---
      for (let i = state.enemyProjectiles.length - 1; i >= 0; i--) {
        const ep = state.enemyProjectiles[i];
        const prevPos = ep.pos.clone();
        ep.pos.addScaledVector(ep.vel, dt);
        ep.mesh.position.copy(ep.pos);
        ep.age += dt;
        ep.life -= dt;
        ep.mesh.scale.setScalar(Math.min(1, 0.55 + (ep.age / 0.14) * 0.45));
        if (ep.mesh.userData.spin) ep.mesh.userData.spin.rotation.z += dt * 12;

        if (Math.random() < 0.7) {
          fx.spawnParticle(ep.pos, new THREE.Vector3(0, 0.3, 0), ep.spell.color, 0.14, 0.28);
        }

        // Check if terrain (wall/obstacle/floor) blocks incoming projectile!
        const wallHit = occlusion.checkProjectileHit(prevPos, ep.pos, camera);
        if (wallHit) {
          fx.spawnBurst(wallHit.pos, ep.spell.color, 20, 3.0, 0.18, ep.spell.id);
          audio.playImpact(ep.spell, true);
          showToast(`${wallHit.label}が敵の魔法を防いだ！`, 1200);
          if (ep.isPvP) {
            pvp.send({ type: 'hitResult', castId: ep.id, blocked: true, hit: false, dmg: 0, hp: state.playerHp });
          }
          fx.disposeGroup(ep.mesh);
          state.enemyProjectiles.splice(i, 1);
          continue;
        }

        // Check 3D proximity to player
        const distToPlayer = ep.pos.distanceTo(camera.position);
        const passedTarget = ep.origin && ep.pos.distanceTo(ep.origin) > ep.origin.distanceTo(camera.position) + 0.55;
        if (distToPlayer < 0.72 || passedTarget || ep.life <= 0) {
          const hitPlayer = distToPlayer < 0.78;
          if (hitPlayer) {
            const dmg = ep.isPvP ? ep.spell.dmg : 11;
            if (ep.isPvP) {
              const newHp = Math.max(0, state.playerHp - dmg);
              pvp.send({ type: 'hitResult', castId: ep.id, blocked: false, hit: true, spellId: ep.spell.id, dmg, hp: newHp });
            }
            applyPlayerDamage(dmg, ep.isPvP ? ep.spell.name : '魔導弾');
          } else if (ep.isPvP) {
            pvp.send({ type: 'hitResult', castId: ep.id, blocked: false, hit: false, dmg: 0, hp: state.playerHp });
          }
          fx.disposeGroup(ep.mesh);
          state.enemyProjectiles.splice(i, 1);
        }
      }

      updateHud();
    } else {
      // Grounded Golem idle stance on Title Screen
      golem.position.set(0, occlusion.floorY + 0.84, -4.2);
      golem.rotation.y = Math.sin(idleT * 0.5) * 0.25;
      golem.userData.parts.bodyGroup.position.y = Math.sin(idleT * 1.6) * 0.04;
      golem.userData.parts.halo.rotation.z += dt * 0.5;
      golem.userData.parts.runeDisc.rotation.z -= dt * 0.6;
    }

    fx.update(dt, camera);
    composer.render();
  }
  requestAnimationFrame(animate);

  // Expose QA hook for automated Puppeteer verification
  window.__MAGIC_AR = {
    getState: () => {
      const targetPos = state.mode === 'pvp' ? state.rival.pos : state.enemy.pos;
      return {
        playing: state.playing,
        ended: state.ended,
        mode: state.mode,
        cameraActive: state.cameraActive,
        occlusionMode: occlusion.mode,
        practiceMode: voice.practiceMode,
        playerHp: state.playerHp,
        playerMp: Math.round(state.playerMp),
        enemyHp: state.enemyHp,
        fps: state.currentFps,
        projectiles: state.projectiles.length,
        wandPhase: state.wandAnim.phase,
        shotsFired: state.shotsFired,
        shotsHit: state.shotsHit,
        glbGolem: !!golem.userData.glbLoaded,
        glbWand: !!wand.userData.glbLoaded,
        totalDmg: state.totalDmg,
        selectedSpell: SPELLS[state.selectedSpellIdx].name,
        playerPos: { x: +camera.position.x.toFixed(2), y: +camera.position.y.toFixed(2), z: +camera.position.z.toFixed(2) },
        enemyPos: { x: +state.enemy.pos.x.toFixed(2), y: +state.enemy.pos.y.toFixed(2), z: +state.enemy.pos.z.toFixed(2) },
        floorY: occlusion.floorY,
        distance: +camera.position.distanceTo(targetPos).toFixed(2),
        inCover: state.inCover,
        enemyAiState: state.enemy.aiState,
        terrainCount: occlusion.getActiveTerrain().length,
        terrain: occlusion.getActiveTerrain().map(t => ({ type: t.type, x: +t.cx.toFixed(2), z: +t.cz.toFixed(2) })),
        enemyOccluded: occlusion.isPointOccluded(targetPos, camera)
      };
    },
    setPracticeMode: (v) => voice.setPracticeMode(v),
    simulateVoiceChant: (spellName) => {
      const sp = voice.matchSpell(spellName);
      if (sp) {
        const idx = SPELLS.findIndex(s => s.id === sp.id);
        if (idx >= 0) selectSpell(idx);
        el.chantReadout.textContent = `詠唱認識:「${sp.name}」`;
        el.chantReadout.classList.add('active');
        setTimeout(() => el.chantReadout.classList.remove('active'), 1100);
        triggerCast(sp, 'voice');
        return true;
      }
      return false;
    },
    selectSpell: (idx) => selectSpell(idx),
    setMoveInput: (x, y) => { state.moveInput.x = x; state.moveInput.y = y; },
    movePlayerTo: (x, z) => {
      camera.position.set(x, 0, z);
      occlusion.resolveXZCollision(camera.position, 0.38);
    },
    aimAtEnemy: () => {
      const dir = state.enemy.pos.clone().sub(camera.position).normalize();
      state.aimYaw = Math.atan2(-dir.x, -dir.z);
      state.aimPitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.9, 0.9)) - 0.044;
    },
    aimAt: (x, y, z) => {
      const dir = new THREE.Vector3(x, y, z).sub(camera.position).normalize();
      state.aimYaw = Math.atan2(-dir.x, -dir.z);
      state.aimPitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.9, 0.9)) - 0.044;
    },
    aimAtBarrier: (idx = 0) => {
      const b = virtualBarriers[idx];
      if (!b) return;
      const dir = b.position.clone().sub(camera.position).normalize();
      state.aimYaw = Math.atan2(-dir.x, -dir.z);
      state.aimPitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.9, 0.9)) - 0.044;
    }
  };
})();
