(function (global) {
  'use strict';

  const SPELLS = [
    {
      id: 'fire', name: '焔玉', reading: 'ほのおだま',
      color: 0xff6e2e, css: '#ff6e2e', mp: 12, dmg: 18, cd: 950, speed: 9.5, radius: 0.22,
      rangeType: 'near', rangeHint: '近距離で高威力・遠距離で減衰',
      aliases: ['焔玉', '炎玉', '炎の玉', '火の玉', 'ほのおだま', 'ほのおのたま', 'えんぎょく', 'えんだま', 'えんたま', 'ほのお', 'ほのうだま', 'ひのたま', '炎'],
      svg: 'M12 2.5c2.2 3.8 5.8 6.4 5.8 10.8a5.8 5.8 0 1 1-11.6 0c0-2.6 1.5-4.7 2.8-6.4.8 1.9 2 2.8 3 2.8 0-2.6-.2-4.8 0-7.2z'
    },
    {
      id: 'ice', name: '氷槍', reading: 'ひょうそう',
      color: 0x7ee6ff, css: '#7ee6ff', mp: 10, dmg: 15, cd: 780, speed: 14.5, radius: 0.14,
      rangeType: 'far', rangeHint: '遠距離ほど加速し威力が伸びる',
      aliases: ['氷槍', '氷の槍', 'ひょうそう', 'こおりやり', 'こおりのやり', 'ひょうざん', 'ひょうそ', 'こおり', '氷'],
      svg: 'M12 2v20M12 2l-4 5.5M12 2l4 5.5M7 13l5 3 5-3M8.5 18.5L12 22l3.5-3.5'
    },
    {
      id: 'bolt', name: '雷撃', reading: 'らいげき',
      color: 0xffe44d, css: '#ffe44d', mp: 16, dmg: 24, cd: 1350, speed: 20.5, radius: 0.15,
      rangeType: 'far', rangeHint: '中〜遠距離を貫く高速雷撃',
      aliases: ['雷撃', 'らいげき', 'らいげつ', 'いかずち', 'かみなり', 'いなずま', '稲妻', '雷'],
      svg: 'M13.5 2L5.5 13h5.2l-2.2 9 8-11h-5.2z'
    },
    {
      id: 'wind', name: '風刃', reading: 'ふうじん',
      color: 0x7affbe, css: '#7affbe', mp: 8, dmg: 12, cd: 580, speed: 15.5, radius: 0.20,
      rangeType: 'near', rangeHint: '三連の風刃・至近距離で全弾命中',
      aliases: ['風刃', '風の刃', 'ふうじん', 'かぜやいば', 'かぜのやいば', 'ふうじんけん', 'かぜ', '風'],
      svg: 'M3 8.5h11a2.8 2.8 0 1 0-2.8-2.8M2 13h15.5a2.8 2.8 0 1 1-2.8 2.8M4 17.5h8.5'
    },
    {
      id: 'water', name: '水流', reading: 'すいりゅう',
      color: 0x4ca6ff, css: '#4ca6ff', mp: 11, dmg: 15, cd: 850, speed: 11.2, radius: 0.21,
      rangeType: 'mid', rangeHint: '中距離で命中範囲が広がる',
      aliases: ['水流', '水の流れ', 'すいりゅう', 'みずながれ', 'すいりゅ', 'みず', '水'],
      svg: 'M12 3c3.5 4.8 6.5 7.8 6.5 11.5a6.5 6.5 0 1 1-13 0C5.5 10.8 8.5 7.8 12 3zM9 15.5c.6 1.2 1.8 2 3.2 2'
    },
    {
      id: 'light', name: '光矢', reading: 'こうし',
      color: 0xfff0a0, css: '#fff0a0', mp: 14, dmg: 20, cd: 1100, speed: 22.0, radius: 0.14,
      rangeType: 'far', rangeHint: '遠距離狙撃で最大の威力',
      aliases: ['光矢', '光の矢', 'こうし', 'ひかりや', 'ひかりのや', 'こうや', 'ひかり', '光'],
      svg: 'M12 2.5v19M12 2.5l-3.5 4M12 2.5l3.5 4M4.5 12h15M7 7l10 10M17 7L7 17'
    },
    {
      id: 'dark', name: '闇弾', reading: 'あんだん',
      color: 0xb77dff, css: '#b77dff', mp: 18, dmg: 28, cd: 1650, speed: 8.4, radius: 0.25,
      rangeType: 'near', rangeHint: '近距離で重撃・遠くは弧を描いて落下',
      aliases: ['闇弾', '闇の玉', '闇の弾', 'あんだん', 'やみだま', 'やみのたま', 'やみだん', 'やみ', '闇'],
      svg: 'M19.5 14A7.5 7.5 0 1 1 10 4.5a6 6 0 0 0 9.5 9.5zM8 14.5a1 1 0 1 0 0 .1'
    },
    {
      id: 'heal', name: '癒し', reading: 'いやし',
      color: 0x7eff9f, css: '#7eff9f', mp: 20, dmg: -28, cd: 2800, speed: 0, radius: 0,
      rangeType: 'self', rangeHint: '距離を取って安全に回復',
      aliases: ['癒し', 'いやし', '癒やし', '癒しの光', 'かいふく', '回復', 'いやしのひかり'],
      svg: 'M12 5v14M5 12h14M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19z'
    }
  ];

  function computeDistanceEffect(spell, distance) {
    const d = Math.max(0.5, distance || 5.0);
    if (spell.id === 'fire') {
      if (d < 4.0) return { dmgMult: 1.38, hitRadiusMult: 1.25, rangeTag: '至近' };
      if (d > 7.2) return { dmgMult: 0.68, hitRadiusMult: 0.85, rangeTag: '減衰' };
      return { dmgMult: 1.0, hitRadiusMult: 1.0, rangeTag: '' };
    }
    if (spell.id === 'wind') {
      if (d < 4.2) return { dmgMult: 1.15, hitRadiusMult: 1.30, rangeTag: '至近' };
      if (d > 7.0) return { dmgMult: 0.62, hitRadiusMult: 0.82, rangeTag: '減衰' };
      return { dmgMult: 0.9, hitRadiusMult: 1.0, rangeTag: '' };
    }
    if (spell.id === 'dark') {
      if (d < 4.5) return { dmgMult: 1.32, hitRadiusMult: 1.22, rangeTag: '至近' };
      if (d > 7.2) return { dmgMult: 0.74, hitRadiusMult: 0.90, rangeTag: '減衰' };
      return { dmgMult: 1.0, hitRadiusMult: 1.0, rangeTag: '' };
    }
    if (spell.id === 'ice') {
      if (d < 3.4) return { dmgMult: 0.78, hitRadiusMult: 0.85, rangeTag: '近' };
      if (d > 6.5) return { dmgMult: 1.38, hitRadiusMult: 1.15, rangeTag: '遠距離' };
      return { dmgMult: 1.05, hitRadiusMult: 1.0, rangeTag: '' };
    }
    if (spell.id === 'light') {
      if (d < 3.4) return { dmgMult: 0.74, hitRadiusMult: 0.80, rangeTag: '近' };
      if (d > 6.5) return { dmgMult: 1.45, hitRadiusMult: 1.20, rangeTag: '遠距離' };
      return { dmgMult: 1.0, hitRadiusMult: 1.0, rangeTag: '' };
    }
    if (spell.id === 'bolt') {
      if (d < 3.4) return { dmgMult: 0.82, hitRadiusMult: 0.88, rangeTag: '近' };
      if (d > 6.2) return { dmgMult: 1.26, hitRadiusMult: 0.96, rangeTag: '遠距離' };
      return { dmgMult: 1.0, hitRadiusMult: 1.0, rangeTag: '' };
    }
    if (spell.id === 'water') {
      if (d >= 3.8 && d <= 7.2) return { dmgMult: 1.22, hitRadiusMult: 1.22, rangeTag: '適距離' };
      return { dmgMult: 0.88, hitRadiusMult: 0.95, rangeTag: '' };
    }
    return { dmgMult: 1.0, hitRadiusMult: 1.0, rangeTag: '' };
  }

  // --- Procedural WebAudio Synthesizer ---
  class AudioFX {
    constructor() {
      this.ctx = null;
      this.muted = false;
    }

    ensure() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        try {
          this.ctx = new AC();
        } catch (_) {
          return null;
        }
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    noiseBuffer(ctx, duration) {
      const len = Math.floor(ctx.sampleRate * duration);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      return buf;
    }

    playCharge(spell) {
      const ctx = this.ensure();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const base = spell.id === 'dark' ? 140 : spell.id === 'light' ? 520 : 280;
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 1.9, now + 0.16);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.08, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.18);
    }

    playCast(spell) {
      const ctx = this.ensure();
      if (!ctx) return;
      const now = ctx.currentTime;

      if (spell.id === 'heal') {
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, now + i * 0.07);
          g.gain.setValueAtTime(0.001, now + i * 0.07);
          g.gain.linearRampToValueAtTime(0.11, now + i * 0.07 + 0.03);
          g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.45);
          osc.connect(g).connect(ctx.destination);
          osc.start(now + i * 0.07);
          osc.stop(now + i * 0.07 + 0.48);
        });
        return;
      }

      // Filtered noise whoosh + tonal sweep tailored per spell
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer(ctx, 0.28);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      const nGain = ctx.createGain();
      const freqMap = { fire: 650, ice: 2400, bolt: 3200, wind: 1400, water: 950, light: 2600, dark: 320 };
      const f0 = freqMap[spell.id] || 1000;
      filter.frequency.setValueAtTime(f0, now);
      filter.frequency.exponentialRampToValueAtTime(f0 * 0.35, now + 0.26);
      filter.Q.value = spell.id === 'wind' ? 4.5 : 2.0;
      nGain.gain.setValueAtTime(0.14, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
      src.connect(filter).connect(nGain).connect(ctx.destination);
      src.start(now);

      const osc = ctx.createOscillator();
      const oGain = ctx.createGain();
      osc.type = spell.id === 'bolt' ? 'sawtooth' : spell.id === 'dark' ? 'triangle' : 'sine';
      const pitch = spell.id === 'bolt' ? 880 : spell.id === 'dark' ? 160 : spell.id === 'ice' ? 1180 : 480;
      osc.frequency.setValueAtTime(pitch, now);
      osc.frequency.exponentialRampToValueAtTime(pitch * 0.42, now + 0.22);
      oGain.gain.setValueAtTime(0.12, now);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
      osc.connect(oGain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.24);
    }

    playImpact(spell, blocked = false) {
      const ctx = this.ensure();
      if (!ctx) return;
      const now = ctx.currentTime;

      if (blocked) {
        // Resonant stone/shield deflection clang
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.exponentialRampToValueAtTime(95, now + 0.16);
        g.gain.setValueAtTime(0.16, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.connect(g).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.19);
        return;
      }

      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer(ctx, 0.34);
      const filter = ctx.createBiquadFilter();
      filter.type = spell.id === 'ice' || spell.id === 'light' ? 'highpass' : 'lowpass';
      filter.frequency.setValueAtTime(spell.id === 'fire' || spell.id === 'dark' ? 750 : 1800, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      src.connect(filter).connect(g).connect(ctx.destination);
      src.start(now);

      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = spell.id === 'ice' ? 'sine' : 'sawtooth';
      sub.frequency.setValueAtTime(spell.id === 'ice' ? 1480 : 155, now);
      sub.frequency.exponentialRampToValueAtTime(spell.id === 'ice' ? 620 : 42, now + 0.24);
      sg.gain.setValueAtTime(0.16, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      sub.connect(sg).connect(ctx.destination);
      sub.start(now);
      sub.stop(now + 0.26);
    }

    playPlayerHit() {
      const ctx = this.ensure();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(125, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.28);
      g.gain.setValueAtTime(0.2, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.31);
    }

    playResult(win) {
      const ctx = this.ensure();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes = win ? [440, 554.37, 659.25, 880] : [293.66, 261.63, 220, 174.61];
      notes.forEach((f, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = win ? 'triangle' : 'sawtooth';
        osc.frequency.setValueAtTime(f, now + i * 0.13);
        g.gain.setValueAtTime(0.001, now + i * 0.13);
        g.gain.linearRampToValueAtTime(0.13, now + i * 0.13 + 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.13 + 0.55);
        osc.connect(g).connect(ctx.destination);
        osc.start(now + i * 0.13);
        osc.stop(now + i * 0.13 + 0.58);
      });
    }
  }

  // --- 3D Spell & Particle Manager ---
  class SpellFXManager {
    constructor(THREE, scene, tex) {
      this.THREE = THREE;
      this.scene = scene;
      this.tex = tex;
      this.particles = [];
      this.rings = [];
      this.bolts = [];
    }

    buildProjectileMesh(spell) {
      const THREE = this.THREE;
      const grp = new THREE.Group();
      const coreMat = new THREE.MeshBasicMaterial({ color: spell.color });

      if (spell.id === 'fire') {
        // White-hot inner core + swirling flame halo rings
        grp.add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 12), new THREE.MeshBasicMaterial({ color: 0xfff0b8 })));
        const shell = new THREE.Mesh(
          new THREE.SphereGeometry(0.17, 14, 12),
          new THREE.MeshBasicMaterial({ color: 0xff5a1f, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false })
        );
        grp.add(shell);
        const flameRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.19, 0.018, 6, 18),
          new THREE.MeshBasicMaterial({ color: 0xffaa33, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending })
        );
        grp.add(flameRing);
        grp.userData.spin = flameRing;
      } else if (spell.id === 'ice') {
        const spear = new THREE.Mesh(
          new THREE.ConeGeometry(0.08, 0.56, 6),
          new THREE.MeshStandardMaterial({ color: 0xaef2ff, emissive: 0x3ec8ff, emissiveIntensity: 1.5, roughness: 0.1, metalness: 0.2 })
        );
        spear.rotation.x = -Math.PI / 2;
        grp.add(spear);
        const tail = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.30, 6), new THREE.MeshBasicMaterial({ color: 0xe6fbff }));
        tail.rotation.x = Math.PI / 2;
        tail.position.z = 0.24;
        grp.add(tail);
        grp.userData.spin = spear;
      } else if (spell.id === 'bolt') {
        grp.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), new THREE.MeshBasicMaterial({ color: 0xffffff })));
        const pts = [];
        for (let i = 0; i < 8; i++) {
          pts.push(new THREE.Vector3((Math.random() - 0.5) * 0.24, (Math.random() - 0.5) * 0.24, -0.42 + i * 0.12));
        }
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: 0xffe44d })
        );
        grp.add(line);
        grp.userData.zig = line;
      } else if (spell.id === 'wind') {
        const spinGrp = new THREE.Group();
        const crescent1 = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.026, 6, 20, Math.PI * 1.15), coreMat);
        crescent1.rotation.x = Math.PI / 2;
        const crescent2 = crescent1.clone();
        crescent2.rotation.z = Math.PI;
        crescent2.scale.setScalar(0.75);
        spinGrp.add(crescent1, crescent2);
        grp.add(spinGrp);
        grp.userData.spin = spinGrp;
      } else if (spell.id === 'water') {
        grp.add(new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), new THREE.MeshBasicMaterial({ color: 0x70c4ff })));
        const ringGrp = new THREE.Group();
        const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.02, 8, 20), new THREE.MeshBasicMaterial({ color: 0xc8ebff }));
        const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.016, 8, 18), coreMat);
        ring2.rotation.y = Math.PI / 2;
        ringGrp.add(ring1, ring2);
        grp.add(ringGrp);
        grp.userData.spin = ringGrp;
      } else if (spell.id === 'light') {
        const lance = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.042, 0.62, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
        lance.rotation.x = Math.PI / 2;
        grp.add(lance);
        const halo = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.016, 6, 20), coreMat);
        grp.add(halo);
        grp.userData.spin = halo;
      } else if (spell.id === 'dark') {
        grp.add(new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), new THREE.MeshBasicMaterial({ color: 0x0b0316 })));
        const auraGrp = new THREE.Group();
        const aura1 = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.026, 8, 24), new THREE.MeshBasicMaterial({ color: 0xb77dff }));
        const aura2 = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.014, 8, 24), new THREE.MeshBasicMaterial({ color: 0xff66cc }));
        aura2.rotation.x = Math.PI / 3;
        auraGrp.add(aura1, aura2);
        grp.add(auraGrp);
        grp.userData.spin = auraGrp;
      } else {
        grp.add(new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 10), coreMat));
      }

      // Soft additive sprite glow
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.tex.glowMap,
        color: spell.color,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }));
      sprite.scale.set(0.62, 0.62, 1);
      grp.add(sprite);
      grp.scale.setScalar(0.42);

      return grp;
    }

    disposeGroup(grp) {
      this.scene.remove(grp);
      grp.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
          else obj.material.dispose();
        }
      });
    }

    spawnParticle(pos, vel, color, size = 0.14, life = 0.55) {
      const THREE = this.THREE;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.tex.glowMap,
        color,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }));
      sp.position.copy(pos);
      sp.scale.set(size, size, 1);
      this.scene.add(sp);
      this.particles.push({ mesh: sp, vel: vel.clone(), life, maxLife: life, baseSize: size });
    }

    spawnBurst(pos, color, count = 24, speed = 3.2, size = 0.22, spellId = '') {
      const THREE = this.THREE;
      for (let i = 0; i < count; i++) {
        const th = Math.random() * Math.PI * 2;
        const ph = Math.acos(Math.random() * 2 - 1);
        const s = (0.35 + Math.random() * 0.85) * speed;
        const yBoost = spellId === 'water' || spellId === 'fire' ? 1.1 : 0.4;
        const vel = new THREE.Vector3(
          Math.sin(ph) * Math.cos(th) * s,
          Math.cos(ph) * s + yBoost,
          Math.sin(ph) * Math.sin(th) * s
        );
        const pCol = spellId === 'bolt' && i % 2 === 0 ? 0xffffff : (spellId === 'dark' && i % 3 === 0 ? 0x22083a : color);
        this.spawnParticle(pos, vel, pCol, size * (0.6 + Math.random() * 0.8), 0.32 + Math.random() * 0.4);
      }
      // Expanding crisp shockwave ring
      const ringMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.19, 0.22, 32), ringMat);
      ring.position.copy(pos);
      this.scene.add(ring);
      this.rings.push({ mesh: ring, mat: ringMat, life: 0.34, maxLife: 0.34, scaleRate: spellId === 'dark' ? -0.55 : 6.8 });
    }

    spawnHealSpiral(anchorPos) {
      const THREE = this.THREE;
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 4;
        const p = anchorPos.clone().add(new THREE.Vector3(Math.cos(a) * 0.26, -0.22 + i * 0.018, Math.sin(a) * 0.26));
        const v = new THREE.Vector3(Math.cos(a) * 0.5, 1.4 + Math.random() * 0.8, Math.sin(a) * 0.5);
        this.spawnParticle(p, v, 0x7eff9f, 0.16, 0.72);
      }
    }

    update(dt, camera) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          this.scene.remove(p.mesh);
          p.mesh.material.dispose();
          this.particles.splice(i, 1);
          continue;
        }
        p.mesh.position.addScaledVector(p.vel, dt);
        p.vel.y -= 1.8 * dt;
        const k = p.life / p.maxLife;
        p.mesh.material.opacity = k;
        const s = p.baseSize * (0.4 + k * 0.8);
        p.mesh.scale.set(s, s, 1);
      }

      for (let i = this.rings.length - 1; i >= 0; i--) {
        const r = this.rings[i];
        r.life -= dt;
        if (r.life <= 0) {
          this.scene.remove(r.mesh);
          r.mesh.geometry.dispose();
          r.mat.dispose();
          this.rings.splice(i, 1);
          continue;
        }
        const t = 1 - r.life / r.maxLife;
        const sc = 1 + t * r.scaleRate;
        r.mesh.scale.set(sc, sc, 1);
        r.mesh.lookAt(camera.position);
        r.mat.opacity = 0.72 * (1 - t);
      }
    }
  }

  global.MagicSpells = {
    SPELLS,
    computeDistanceEffect,
    AudioFX,
    SpellFXManager
  };
})(window);
