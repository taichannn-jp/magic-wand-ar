(function () {
  'use strict';

  const THREE = window.THREE;
  const ADDONS = window.THREE_ADDONS;
  const { SPELLS, computeDistanceEffect, AudioFX, SpellFXManager } = window.MagicSpells;
  const { FLOOR_Y, createPBRTextureSet, createEnvironmentMap, createGolem, createRivalAvatar, createWand, createFallbackArena, createVirtualBarriers, attachGLBModels } = window.MagicModels;
  const { OcclusionManager, VoiceChantEngine } = window.MagicSystems;
  const G = window.MagicGeometry;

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
    btnParty: document.getElementById('btnParty'),
    partyPanel: document.getElementById('partyPanel'),
    partyForm: document.getElementById('partyForm'),
    partyWord: document.getElementById('partyWord'),
    partyName: document.getElementById('partyName'),
    partyJoin: document.getElementById('partyJoin'),
    partyRoom: document.getElementById('partyRoom'),
    partyStatus: document.getElementById('partyStatus'),
    partyList: document.getElementById('partyList'),
    partyArena: document.getElementById('partyArena'),
    partyReady: document.getElementById('partyReady'),
    partyStart: document.getElementById('partyStart'),
    partyBack: document.getElementById('partyBack'),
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

  const field = new window.MagicField.ARField();
  const SHIELD = { id: 'shield', name: '盾', mp: 15, cd: 8000, aliases: ['盾', 'たて', 'タテ', '守れ', 'まもれ', 'シールド'] };
  const MATCH_SECONDS = 80;

  // Guard shown in front of the player
  const shieldMesh = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.26, 6),
    new THREE.MeshBasicMaterial({ color: 0x8ce8ff, transparent: true, opacity: 0.7, depthTest: false, side: THREE.DoubleSide }));
  shieldMesh.position.set(0, 0, -0.8);
  shieldMesh.visible = false;
  camera.add(shieldMesh);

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
    // Distance walked with the move stick in the camera-less arena.
    stickOffset: new THREE.Vector3(),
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
    arField: false, // camera match on a registered room
    stats: window.MagicSetup.loadStats(),
    shield: { hp: 0, until: 0, readyAt: 0 },
    crouching: false,
    crouch: 0,
    timeLeft: MATCH_SECONDS,
    lookAroundShown: false,
    wallBlocks: 0,
    deaf: false,
    matchStartedAt: 0,
    remoteField: null,
    fovKey: '',
    ringDist: 4.6,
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
    if (state.mode === 'pvp') {
      // The right-hand box follows whoever the player is looking at.
      state.enemyHp = focused ? focused.hp : 0;
      state.enemyMaxHp = 100;
      el.enemyLabel.textContent = focused ? focused.name : '相手';
    }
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
    [...SPELLS, SHIELD],
    (matchedSpell, transcript) => {
      if (!state.playing || state.ended) return;
      if (matchedSpell.id === 'shield') { raiseShield('voice'); return; }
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

  voice.onResult = () => { state.deaf = false; };
  voice.onMisfire = (text) => {
    if (!state.playing || state.ended) return;
    const tip = new THREE.Vector3();
    wand.userData.tipAnchor.getWorldPosition(tip);
    fx.spawnBurst(tip, 0x9aa3b8, 8, 0.8, 0.07);
    showToast(`ぼふっ…「${text.slice(0, 10)}」は呪文ではない`, 1300);
  };

  function raiseShield(source) {
    if (!state.playing || state.ended || state.playerHp <= 0) return;
    if (source === 'button' && !voice.practiceMode && !state.deaf) { showToast('声で「盾」と唱えて', 1200); return; }
    const now = performance.now();
    if (now < state.shield.readyAt) { showToast('盾はまだ張れない', 900); return; }
    if (state.playerMp < SHIELD.mp) { showToast('魔力が足りない！', 1100); return; }
    state.playerMp -= SHIELD.mp;
    state.shield.hp = [1, 1, 2, 2, 3][state.stats.guard - 1];
    state.shield.until = now + 4000;
    state.shield.readyAt = now + SHIELD.cd;
    showToast('盾を張った', 900);
    updateHud();
  }
  const shieldBtn = document.getElementById('shieldBtn');
  const crouchBtn = document.getElementById('crouchBtn');
  shieldBtn.addEventListener('click', () => raiseShield('button'));
  const setCrouch = v => { state.crouching = v; crouchBtn.classList.toggle('on', v); };
  crouchBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); setCrouch(true); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => crouchBtn.addEventListener(n, () => setCrouch(false)));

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

  // --- Party (passphrase rooms, up to six players) ---
  let sendTimer = 0;
  let enemyScale = 1;
  let focused = null;
  const party = window.MagicParty.createParty({
    THREE, scene,
    makeAvatar: () => createRivalAvatar(THREE, tex),
    hooks: {
      toast: (t, ms) => showToast(t, ms),
      onRoster: () => renderParty(),
      onClosed: () => {
        state.remoteField = null;
        if (state.mode === 'pvp' && state.playing) endMatch(false, '部屋の持ち主が抜けました', true);
        else if (!setup.active && el.resultOverlay.style.display !== 'flex') el.startOverlay.style.display = 'flex';
        renderParty();
        showToast('部屋が閉じました。同じ合言葉で入り直してください', 3000);
      },
      hostField: () => (field.shared && state.arField) ? { ab: field.shared.length, walls: field.walls } : null,
      onField: (m) => { state.remoteField = m; adoptHostField(); },
      onBegin: (config) => beginPartyMatch(config),
      onShot: (msg) => { if (state.playing && state.mode === 'pvp') spawnSharedPvPSpell(SPELLS.find(x => x.id === msg.spellId) || SPELLS[0], msg); },
      onRemoteHit: (h) => {
        if (!state.playing) return;
        const sp = SPELLS.find(x => x.id === h.spellId) || SPELLS[0];
        // A shot that reached someone is gone for everyone.
        for (let i = state.enemyProjectiles.length - 1; i >= 0; i--) {
          if (state.enemyProjectiles[i].id === h.castId) { fx.disposeGroup(state.enemyProjectiles[i].mesh); state.enemyProjectiles.splice(i, 1); }
        }
        if (h.shooter !== party.id) return;
        if (h.blocked) { showToast(`${h.victim.name}の盾に防がれた`, 1200); return; }
        state.shotsHit++;
        state.totalDmg += h.dmg;
        fx.spawnBurst(h.victim.pos.clone(), sp.color, 28, 3.6, 0.24);
        audio.playImpact(sp, false);
        showToast(`${h.victim.name}に${sp.name}命中！ -${h.dmg}`, 1300);
      },
      onRemoteHeal: (p) => fx.spawnHealSpiral(p.pos.clone()),
      onEnd: (r) => {
        const title = r.draw ? '引き分け' : (r.win ? 'あなたの勝ち' : '勝負あり');
        if (state.playing) endMatch(r.win, `${r.reason}。${r.lines.join(' / ')}`, r.draw);
        else {
          el.startOverlay.style.display = 'flex';
          showToast(title, 2000);
          renderParty();
        }
      }
    }
  });

  function renderParty() {
    const joined = party.joined;
    el.partyForm.style.display = joined ? 'none' : 'flex';
    el.partyRoom.style.display = joined ? 'flex' : 'none';
    if (!joined) return;
    const list = [...party.players.values()].sort((a, b) => a.id - b.id);
    el.partyStatus.textContent = `合言葉「${party.word}」 ${list.length}/${window.MagicParty.MAX}人` + (party.inMatch && !state.playing ? '・対戦中。次の試合から参加' : '');
    el.partyList.textContent = '';
    list.forEach(p => {
      const row = document.createElement('li');
      row.style.color = party.color(p.id);
      row.textContent = `${p.name}${p.id === party.id ? '（あなた）' : ''}${p.id === 1 ? '・部屋の持ち主' : ''}　${p.ready ? '準備OK' : '準備中'}`;
      el.partyList.appendChild(row);
    });
    el.partyArena.querySelectorAll('button').forEach(b => {
      b.classList.toggle('on', b.dataset.arena === party.arena);
      b.disabled = !party.host;
    });
    const me = party.me();
    el.partyReady.textContent = party.arena === 'camera' ? (me && me.ready ? '部屋を直す' : '部屋の準備をする') : (me && me.ready ? '準備を取り消す' : '準備OK');
    el.partyStart.style.display = party.host ? 'inline-flex' : 'none';
    el.partyStart.disabled = !party.canStart();
  }

  // Everyone in the room starts at the same moment, after a short count.
  function beginPartyMatch(config) {
    state.party = config;
    el.startOverlay.style.display = 'none';
    el.resultOverlay.style.display = 'none';
    setup.close();
    if (config.arena === 'virtual' && state.cameraActive) closeCamera();
    showToast(`${config.count}人の決闘。3秒後に開始`, 2600);
    setTimeout(() => { if (party.joined && party.inMatch) startBattle('pvp', config.arena === 'camera'); }, 3000);
  }

  // --- Casting & Projectiles ---
  function triggerCast(spell, source) {
    if (!state.playing || state.ended || state.playerHp <= 0) return;
    if (source === 'button' && !voice.practiceMode && !state.deaf) {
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
    state.spellCooldowns[spell.id] = now + spell.cd * (1 - (state.stats.charge - 3) * 0.1);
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
      if (state.mode === 'pvp') party.sendHeal(state.playerHp);
      return;
    }

    state.shotsFired++;

    // Aim ray from screen center reticle (0, 0.08 slightly above center matching #cross at top:46%)
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(0, 0.08), camera);
    const foe = state.mode === 'pvp' ? party.focus(camera) : null;
    const enemyRef = state.mode === 'pvp' ? (foe ? foe.pos : new THREE.Vector3(0, 0, 0)) : state.enemy.pos;
    const convDist = THREE.MathUtils.clamp(camera.position.distanceTo(enemyRef), 3.2, 12.0);
    const targetPoint = raycaster.ray.origin.clone().addScaledVector(raycaster.ray.direction, convDist);

    const baseDir = targetPoint.clone().sub(tipWorld).normalize();
    const angles = spell.id === 'wind' ? [-0.085, 0, 0.085] : [0];
    const swung = field.swung();
    if (swung) showToast('振りが乗った！', 900);
    const dmgScale = (spell.id === 'wind' ? 0.52 : 1.0) * (swung ? 1.25 : 1);
    const speed = spell.speed * (1 + (state.stats.speed - 3) * 0.1);
    const size = 1 + (state.stats.size - 3) * 0.12;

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
        vel: dir.multiplyScalar(speed),
        size,
        gravity: spell.id === 'dark' ? 1.85 : 0,
        dmgScale,
        age: 0,
        life: 2.1,
      });
      // Everyone shares the same floor frame: send the shot itself.
      if (state.mode === 'pvp') {
        const last = state.projectiles[state.projectiles.length - 1];
        party.sendCast({ castId, spellId: spell.id,
          origin: [tipWorld.x, tipWorld.y - occlusion.floorY, tipWorld.z], vel: [last.vel.x, last.vel.y, last.vel.z] });
      }
    });

    // Solo enemy AI evades fast if off cooldown
    if (state.mode === 'solo' && state.enemy.evadeCooldown <= 0 && Math.random() < 0.55) {
      state.enemy.evadeCooldown = 2.6;
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      const side = Math.random() < 0.5 ? -1 : 1;
      const candidate = state.enemy.pos.clone().addScaledVector(right, side * 1.45);
      occlusion.resolveXZCollision(candidate, 0.6 * enemyScale);
      state.enemy.targetPos.x = candidate.x;
      state.enemy.targetPos.z = candidate.z;
    }
  }

  function spawnSharedPvPSpell(spell, msg) {
    const startPos = new THREE.Vector3(msg.origin[0], occlusion.floorY + msg.origin[1], msg.origin[2]);
    const mesh = fx.buildProjectileMesh(spell);
    mesh.position.copy(startPos);
    scene.add(mesh);
    state.enemyProjectiles.push({
      id: msg.castId, spell, mesh, origin: startPos.clone(), pos: startPos.clone(),
      vel: new THREE.Vector3(...msg.vel), age: 0, life: 2.2, isPvP: true, shared: true, shooter: msg.from
    });
    showToast(`${msg.name}が${spell.name}を放った！`, 900);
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
      // With more players the match goes on; a player who is out only watches.
      if (state.mode === 'pvp') showToast('脱落。最後まで見届けよう', 2600);
      else endMatch(false, '魔導人形に敗北した…');
    }
  }

  function finishByTime() {
    const mine = state.playerHp / state.playerMaxHp, theirs = state.enemyHp / state.enemyMaxHp;
    endMatch(mine > theirs, mine === theirs ? '時間切れ。引き分け' : '時間切れ。残りの体力で決着', mine === theirs);
  }

  function endMatch(win, subtitle, draw) {
    state.playing = false;
    state.ended = true;
    voice.stop();
    audio.playResult(win);
    el.resultTitle.textContent = draw ? '引き分け' : (win ? '勝利！' : '敗北…');
    el.resultTitle.className = draw ? '' : (win ? 'win' : 'lose');
    el.resultSub.textContent = `${subtitle} 腕を下ろして、ひと休み。`;
    document.body.classList.remove('playing');
    setCrouch(false);
    shieldMesh.visible = false;
    const elapsed = ((performance.now() - state.startTime) / 1000).toFixed(1);
    const acc = state.shotsFired > 0 ? Math.round((state.shotsHit / state.shotsFired) * 100) : 0;
    el.resultStats.textContent = `経過時間 ${elapsed}秒 ・ 命中率 ${acc}% (${state.shotsHit}/${state.shotsFired}) ・ 与ダメージ ${state.totalDmg} ・ 壁で止まった弾 ${state.wallBlocks}`;
    el.rematchBtn.textContent = state.mode === 'pvp' ? '部屋に戻る' : '再戦する';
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
    if (field.sensorActive) { if (!state.arField) field.dragYaw -= dx * 0.0032; return; }
    state.aimYaw -= dx * 0.0032;
    state.aimPitch = THREE.MathUtils.clamp(state.aimPitch - dy * 0.0024, -0.62, 0.62);
  });
  window.addEventListener('pointerup', () => { dragActive = false; });

  // --- Start / Camera Initialization ---
  async function openCamera() {
    if (state.cameraActive && el.video.srcObject) return true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
      el.video.srcObject = stream;
      el.video.style.display = 'block';
      await el.video.play().catch(() => {});
      state.cameraActive = true;
      fallbackArena.visible = false;
      return true;
    } catch (_) {
      return false;
    }
  }

  function closeCamera() {
    if (el.video.srcObject) el.video.srcObject.getTracks().forEach(t => t.stop());
    el.video.srcObject = null;
    el.video.style.display = 'none';
    state.cameraActive = false;
    state.arField = false;
    fallbackArena.visible = true;
    golem.visible = true;
    document.body.classList.remove('ar');
    occlusion.setMode('virtual', '仮想地形');
  }

  // Camera match: look around and register the room first.
  async function openSetup(mode) {
    audio.ensure();
    const sensors = field.startSensors(); // asks for permission inside the tap
    el.startOverlay.style.display = 'none';
    el.resultOverlay.style.display = 'none';
    await sensors;
    if (!await openCamera()) {
      if (mode === 'pvp') {
        showToast('カメラが使えません。仮想空間を選んでください', 2600);
        el.startOverlay.style.display = 'flex';
        renderParty();
        return;
      }
      showToast('カメラが使えないため仮想空間で始めます', 2200);
      startBattle(mode, false);
      return;
    }
    state.arField = true;
    golem.visible = false; // no enemy while the room is being set up
    document.body.classList.add('ar');
    occlusion.setMode('field', '部屋を登録中');
    camera.position.set(...field.camPos);
    setup.open(mode, { guest: mode === 'pvp' && !party.host });
  }

  const setup = window.MagicSetup.createSetup({
    THREE, scene, field, occlusion, video: el.video, canvas: el.canvas, showToast,
    onStart: (mode) => {
      if (mode !== 'pvp') { startBattle(mode, true); return; }
      readyUp(true);
      el.startOverlay.style.display = 'flex';
    },
    onCancel: () => { closeCamera(); el.startOverlay.style.display = 'flex'; renderParty(); }
  });
  occlusion.setMode('virtual', '仮想地形');

  // The guest uses the host's walls, and matches the host's idea of distance.
  function adoptHostField() {
    const m = state.remoteField;
    if (!m || party.host || !field.shared || !state.arField) return;
    field.setPhoneHeight(field.phoneHeight * (m.ab / field.shared.length));
    field.walls = m.walls.map(w => ({ a: [...w.a], b: [...w.b], h: w.h, src: w.src }));
    occlusion.setFieldWalls(field.walls, field.floorY, field.scanMeshes);
    showToast('部屋の持ち主の壁を使います', 1600);
  }

  function prepareArena() {
    occlusion.setMode('field', field.walls.some(w => w.src === 'scan') ? '読み取った部屋' : field.walls.length ? `登録した壁 ${field.walls.length}枚` : '仮の壁');
    let walls = field.walls;
    const ahead = field.sensorActive ? G.headingOf(field.quat()) : 0;
    if (!walls.length && state.mode === 'pvp' && field.shared) {
      // Same two walls for everyone, placed in the shared floor frame between the two sides.
      walls = [-1, 1].map(x => ({ a: [x - 0.4, 0], b: [x + 0.4, 0], h: 1.1, src: 'virtual' }));
      showToast('登録した壁がないので、仮の壁を置きました', 2200);
    } else if (!walls.length) {
      // Nothing registered: two see-through walls in front so that hiding still works.
      walls = [-1.2, 1.2].map(x => {
        const at = dx => { const v = G.rotY([x + dx, 0, -2.3], ahead); return [field.camPos[0] + v[0], field.camPos[2] + v[2]]; };
        return { a: at(-0.45), b: at(0.45), h: 1.1, src: 'virtual' };
      });
      showToast('登録した壁がないので、仮の壁を置きました', 2200);
    }
    occlusion.setFieldWalls(walls, field.floorY, field.scanMeshes);
    return ahead;
  }

  async function startBattle(mode, useCamera) {
    audio.ensure();
    if (!useCamera) {
      const sensors = field.startSensors();
      closeCamera();
      await sensors;
    }
    state.mode = mode;
    state.ended = false;
    state.playing = true;
    state.stats = window.MagicSetup.loadStats();
    state.playerHp = state.playerMaxHp = 100;
    state.playerMp = state.playerMaxMp = 100;
    state.enemyHp = state.enemyMaxHp = mode === 'pvp' ? 100 : 140;
    if (mode !== 'pvp') state.party = null;
    state.shotsFired = 0;
    state.shotsHit = 0;
    state.totalDmg = 0;
    state.wallBlocks = 0;
    state.startTime = performance.now();
    state.matchStartedAt = state.startTime;
    state.timeLeft = MATCH_SECONDS;
    state.lookAroundShown = false;
    state.deaf = false;
    state.shield = { hp: 0, until: 0, readyAt: 0 };
    state.spellCooldowns = {};
    state.aimYaw = 0;
    state.aimPitch = 0;
    state.inCover = false;
    state.coverBlockerLabel = '';
    state.stickOffset.set(0, 0, 0);
    resetMovePad();
    state.projectiles.forEach(p => fx.disposeGroup(p.mesh));
    state.enemyProjectiles.forEach(p => fx.disposeGroup(p.mesh));
    state.projectiles = [];
    state.enemyProjectiles = [];

    if (mode === 'pvp') adoptHostField();

    let ahead = 0, origin = new THREE.Vector3(0, 0, 1.2);
    if (mode === 'pvp' && !state.arField) {
      // Camera-less party: everyone stands on a circle, facing the middle.
      const a = state.party.index / state.party.count * Math.PI * 2;
      origin.set(Math.sin(a) * 4, 0, -1.5 + Math.cos(a) * 4);
      occlusion.setMode('virtual', '仮想地形');
      occlusion.resolveXZCollision(origin, 0.38);
      const want = Math.atan2(origin.x, origin.z + 1.5);
      state.aimYaw = want;
      if (field.sensorActive) { field.dragYaw = 0; field.dragYaw = want - G.headingOf(field.quat()); }
    } else if (state.arField) {
      ahead = prepareArena();
      origin.set(...field.camPos);
    } else {
      occlusion.setMode('virtual', '仮想地形');
    }
    camera.position.copy(origin);

    const front = G.rotY([0, 0, -1], ahead);
    const room = occlusion.mode === 'field' ? occlusion.room : null;
    enemyScale = room && Math.min(room.maxU - room.minU, room.maxV - room.minV) < 4.5 ? 0.65 : 1;
    const enemyY = occlusion.floorY + 0.84 * enemyScale;
    const reach = state.arField ? 3.5 : 5.4;
    state.enemy.pos.set(origin.x + front[0] * reach, enemyY, origin.z + front[2] * reach);
    // A small real room gets a smaller golem, kept inside its walls.
    occlusion.clampToRoom(state.enemy.pos, 0.6 * enemyScale);
    golem.scale.setScalar(enemyScale);
    state.enemy.targetPos.copy(state.enemy.pos);
    state.enemy.aiState = 'patrol';
    state.enemy.attackCooldown = 2.4;
    state.enemy.windupTimer = 0;
    state.enemy.hitFlash = 0;
    state.enemy.losLostAt = 0;
    state.enemy.flankGoal = null;
    state.enemy.lastSeenPlayerPos.copy(camera.position);

    focused = null;
    golem.visible = (mode === 'solo');
    el.enemyLabel.textContent = mode === 'pvp' ? '相手' : '魔導人形 HP';
    el.pvpBadge.style.display = mode === 'pvp' ? 'inline-flex' : 'none';
    el.startOverlay.style.display = 'none';
    el.resultOverlay.style.display = 'none';
    document.body.classList.add('playing');

    updateHud();
    voice.start();
    showToast(mode === 'pvp' ? '決闘 開始！呪文名を唱えよ！' : '魔導人形が現れた！呪文名を唱えよ！', 2200);
  }

  function resetAndStartBattle(mode, useCamera) {
    startBattle(mode, useCamera);
  }

  // --- Title & PvP Lobby Listeners ---
  el.btnSoloCam.addEventListener('click', () => openSetup('solo'));
  el.btnSoloSim.addEventListener('click', () => startBattle('solo', false));

  el.btnParty.addEventListener('click', () => {
    el.btnStack.style.display = 'none';
    el.partyPanel.style.display = 'flex';
    renderParty();
  });
  el.partyJoin.addEventListener('click', async () => {
    audio.ensure();
    el.partyJoin.disabled = true;
    el.partyJoin.textContent = '接続中…';
    try {
      await party.join(el.partyWord.value, el.partyName.value);
    } catch (e) {
      const why = { word: '合言葉を入れてください', full: 'この部屋は6人でいっぱいです', unsupported: 'このブラウザでは対戦できません' };
      showToast(why[e.message] || 'つながりませんでした。少し待ってもう一度', 2600);
    }
    el.partyJoin.disabled = false;
    el.partyJoin.textContent = '部屋に入る';
    renderParty();
  });
  el.partyArena.querySelectorAll('button').forEach(b => b.addEventListener('click', () => party.setArena(b.dataset.arena)));

  // The microphone and sound must be opened by a tap; the match itself starts from the network.
  function readyUp(ready) {
    if (ready) { audio.ensure(); voice.start(); }
    party.setReady(ready);
    renderParty();
  }
  el.partyReady.addEventListener('click', () => {
    if (party.arena === 'camera') { party.setReady(false); voice.start(); openSetup('pvp'); }
    else { field.startSensors(); readyUp(!party.me().ready); }
  });
  el.partyStart.addEventListener('click', () => party.start());
  el.partyBack.addEventListener('click', () => {
    party.leave();
    state.remoteField = null;
    voice.stop();
    closeCamera();
    field.shared = null;
    el.partyPanel.style.display = 'none';
    el.btnStack.style.display = 'flex';
  });

  el.rematchBtn.addEventListener('click', () => {
    if (state.mode === 'pvp') {
      // Back to the room: everyone gets ready again with the same walls.
      el.resultOverlay.style.display = 'none';
      el.startOverlay.style.display = 'flex';
      renderParty();
      return;
    }
    resetAndStartBattle(state.mode, state.cameraActive);
  });

  el.titleReturnBtn.addEventListener('click', () => {
    party.leave();
    voice.stop();
    closeCamera();
    field.shared = null;
    state.playing = false;
    state.ended = false;
    el.resultOverlay.style.display = 'none';
    el.partyPanel.style.display = 'none';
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
    if (field.sensorActive && (state.playing || setup.active)) {
      camera.quaternion.set(...field.quat());
      const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
      state.aimYaw = e.y;
      state.aimPitch = e.x;
      camera.rotation.set(e.x + shakeY, e.y + shakeX, e.z);
    } else {
      camera.rotation.set(state.aimPitch + shakeY, state.aimYaw + shakeX, 0);
    }
    const fov = state.arField ? field.verticalFov(el.video) : 58;
    const fovKey = `${fov.toFixed(2)}:${window.innerWidth}x${window.innerHeight}`;
    if (fovKey !== state.fovKey) {
      state.fovKey = fovKey;
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    setup.update(now, state.currentFps);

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

    const view = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(29));
    wand.scale.setScalar(view);
    wand.position.set(
      (baseWandPos.x + swayX) * view,
      (baseWandPos.y + swayY + chargePull * 0.3) * view,
      baseWandPos.z + chargePull - thrustFwd
    );
    wand.visible = !setup.active;
    wand.rotation.set(-0.68 + wandTilt, 0.24, 0.32);

    if (state.playing && !state.ended) {
      // Regenerate MP smoothly
      state.playerMp = Math.min(state.playerMaxMp, state.playerMp + 5.2 * (1 + (state.stats.charge - 3) * 0.1) * dt);

      const shieldOn = state.shield.hp > 0 && now < state.shield.until;
      if (!shieldOn) state.shield.hp = 0;
      shieldMesh.visible = shieldOn;
      shieldMesh.rotation.z += dt * 2;
      shieldBtn.classList.toggle('wait', now < state.shield.readyAt);

      state.timeLeft -= rawDt;
      if (!state.lookAroundShown && state.arField && state.timeLeft < MATCH_SECONDS / 2) {
        state.lookAroundShown = true;
        showToast('周りを一度見て、ぶつかる物がないか確かめて', 2400);
      }
      if (state.timeLeft <= 0) {
        if (state.mode !== 'pvp') finishByTime();
        else if (party.host) party.timeUp();
        else if (state.timeLeft < -5) party.finishLocal();
      }
      // Microphone open but nothing heard for a while: let the button cast, and restart listening.
      if (!state.deaf && voice.active && !voice.practiceMode && now - Math.max(voice.lastResultAt || 0, state.matchStartedAt) > 15000) {
        state.deaf = true;
        showToast('声が届かないときは、右下のボタンで撃てます', 2600);
        try { voice.recognition.stop(); } catch (_) {}
      }
      state.crouch += ((state.crouching ? 1 : 0) - state.crouch) * Math.min(1, dt * 9);

      // --- Player 3D Movement (Touch Pad + Silent Keyboard) ---
      let inX = state.moveInput.x;
      let inY = state.moveInput.y;
      if (keysHeld.KeyA || keysHeld.ArrowLeft) inX -= 1;
      if (keysHeld.KeyD || keysHeld.ArrowRight) inX += 1;
      if (keysHeld.KeyW || keysHeld.ArrowUp) inY += 1;
      if (keysHeld.KeyS || keysHeld.ArrowDown) inY -= 1;
      const moveLen = Math.hypot(inX, inY);
      const crouchDrop = state.crouch * field.phoneHeight * 0.45;
      if (state.arField) {
        // The phone stays where the room was registered. Crouching really lowers it.
        camera.position.set(field.camPos[0], field.camPos[1] - crouchDrop, field.camPos[2]);
      } else if (moveLen > 0.05) {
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
        camera.position.y = Math.sin(state.walkPhase) * 0.025 - crouchDrop;
      } else {
        camera.position.y += (-crouchDrop - camera.position.y) * Math.min(1, dt * 8);
      }

      const offArrow = document.getElementById('offArrow');
      if (state.mode === 'pvp') focused = party.focus(camera);
      const targetPosNow = state.mode === 'pvp' ? (focused ? focused.pos : camera.position.clone().add(new THREE.Vector3(0, 0, -5).applyQuaternion(camera.quaternion))) : state.enemy.pos;
      const rel = targetPosNow.clone().applyMatrix4(camera.matrixWorldInverse);
      const seen = rel.z < 0 && Math.abs(rel.x / -rel.z) < Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
      offArrow.setAttribute('class', seen ? '' : (rel.x < 0 ? 'left' : 'right'));

      // --- Cover, Occlusion & Distance HUD Feedback ---
      const targetWorld = targetPosNow.clone();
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
      const secs = Math.max(0, Math.ceil(state.timeLeft));
      el.distRow.textContent = state.mode === 'pvp'
        ? `${playerEnemyDist.toFixed(1)}m・残り${secs}秒・${party.aliveCount()}人`
        : `${playerEnemyDist.toFixed(1)}m・${bandLabel}・残り${secs}秒`;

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
        } else if (xzDist > 8.0) {
          // Player retreated -> Enemy pursues!
          ai.aiState = 'chase';
          const toPlayer = new THREE.Vector3(camera.position.x - ai.pos.x, 0, camera.position.z - ai.pos.z).normalize();
          const chaseStop = camera.position.clone().addScaledVector(toPlayer, -4.2);
          ai.targetPos.set(chaseStop.x, occlusion.floorY + 0.84 * enemyScale, chaseStop.z);
        } else if (ai.stateTimer > 2.6 || ai.aiState === 'chase') {
          ai.stateTimer = 0;
          const covers = occlusion.getCoverPositions(camera.position);
          if (covers.length > 0 && state.enemyHp < state.enemyMaxHp * 0.78 && Math.random() < 0.45) {
            const c = covers[Math.floor(Math.random() * covers.length)];
            ai.aiState = 'cover';
            ai.coverRef = c;
            ai.targetPos.set(c.x, occlusion.floorY + 0.84 * enemyScale, c.z);
          } else {
            ai.aiState = 'patrol';
            const angle = Math.atan2(ai.pos.x - camera.position.x, ai.pos.z - camera.position.z) + (Math.random() - 0.5) * 1.1;
            if (Math.random() < 0.35) {
              const next = [2.8, 4.6, 6.6][Math.floor(Math.random() * 3)];
              if (next !== state.ringDist) showToast(next > state.ringDist ? '魔導人形が距離を取った' : '魔導人形が詰めてきた', 1100);
              state.ringDist = next;
            }
            const ringDist = state.ringDist + Math.random() * 0.6;
            ai.targetPos.set(
              camera.position.x + Math.sin(angle) * ringDist,
              occlusion.floorY + 0.84 * enemyScale,
              camera.position.z + Math.cos(angle) * ringDist
            );
            occlusion.resolveXZCollision(ai.targetPos, 0.65 * enemyScale);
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
        ai.pos.y = occlusion.floorY + 0.84 * enemyScale;
        occlusion.resolveXZCollision(ai.pos, 0.58 * enemyScale);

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
        // --- Other players ---
        party.update(dt, occlusion.floorY, camera, idleT);
        sendTimer += dt;
        if (sendTimer >= 0.1) {
          sendTimer = 0;
          party.sendState({ hp: state.playerHp, crouch: state.crouching,
            pos: [camera.position.x, camera.position.y - occlusion.floorY, camera.position.z] });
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
        p.mesh.scale.setScalar(Math.min(1, 0.42 + (p.age / 0.12) * 0.58) * (p.size || 1));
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
          state.wallBlocks++;
          showToast(`${wallHit.label}に遮られた！`, 1100);
          fx.disposeGroup(p.mesh);
          state.projectiles.splice(i, 1);
          continue;
        }

        // 2. Check Target Hit with Distance-Scaled Damage & Hitbox (never hit through walls)
        // In a party the one being hit decides; here the shot only stops at whoever it reaches.
        const reached = state.mode === 'pvp'
          ? party.opponents().find(o => o.seenPos && p.pos.distanceTo(o.pos) < 0.72 + p.spell.radius * 1.4 * (p.size || 1)) : null;
        const targetPos = state.mode === 'pvp' ? (reached ? reached.pos : null) : state.enemy.pos;
        const travelDist = p.pos.distanceTo(p.origin);
        if (!targetPos) {
          if (p.life <= 0 || travelDist > 22) { fx.disposeGroup(p.mesh); state.projectiles.splice(i, 1); }
          continue;
        }
        const effectDist = p.launchPos ? p.launchPos.distanceTo(targetPos) : travelDist;
        const distFx = computeDistanceEffect(p.spell, effectDist);
        const hitThreshold = 0.72 + p.spell.radius * 1.4 * distFx.hitRadiusMult * (p.size || 1);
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
          fx.disposeGroup(ep.mesh);
          state.enemyProjectiles.splice(i, 1);
          continue;
        }

        // Check 3D proximity to player
        const distToPlayer = ep.pos.distanceTo(camera.position);
        const passedTarget = !ep.shared && ep.origin && ep.pos.distanceTo(ep.origin) > ep.origin.distanceTo(camera.position) + 0.55;
        if (distToPlayer < 0.72 || passedTarget || ep.life <= 0) {
          const hitPlayer = distToPlayer < 0.78 && state.playerHp > 0;
          if (hitPlayer && state.shield.hp > 0) {
            state.shield.hp--;
            fx.spawnBurst(ep.pos, 0x8ce8ff, 24, 2.6, 0.18);
            audio.playImpact(ep.spell, true);
            showToast('盾が防いだ！', 1100);
            if (ep.isPvP) party.sendHit({ castId: ep.id, shooter: ep.shooter, spellId: ep.spell.id, blocked: true, dmg: 0, hp: state.playerHp });
          } else if (hitPlayer) {
            const dmg = ep.isPvP ? ep.spell.dmg : 11;
            applyPlayerDamage(dmg, ep.isPvP ? ep.spell.name : '魔導弾');
            if (ep.isPvP) party.sendHit({ castId: ep.id, shooter: ep.shooter, spellId: ep.spell.id, blocked: false, dmg, hp: state.playerHp });
          }
          fx.disposeGroup(ep.mesh);
          state.enemyProjectiles.splice(i, 1);
        }
      }

      updateHud();
    } else {
      // Grounded Golem idle stance on Title Screen
      golem.position.set(0, occlusion.floorY + 0.84 * enemyScale, -4.2);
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
      const targetPos = state.mode === 'pvp' ? (focused ? focused.pos : camera.position) : state.enemy.pos;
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
    field, setup, occlusion, camera, party,
    hurt: (dmg) => {
      applyPlayerDamage(dmg, '試験');
      if (state.mode === 'pvp') party.sendHit({ castId: 'qa', shooter: 0, spellId: 'fire', blocked: false, dmg, hp: state.playerHp });
    },
    placeEnemy: (x, z) => { state.enemy.pos.x = x; state.enemy.pos.z = z; state.enemy.targetPos.set(x, state.enemy.pos.y, z); state.enemy.attackCooldown = 9; },
    raiseShield: () => raiseShield('button'),
    setTimeLeft: (v) => { state.timeLeft = v; },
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
