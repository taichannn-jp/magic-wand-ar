(function (global) {
  'use strict';

  function hash2(x, y, seed) {
    let n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
    return n - Math.floor(n);
  }

  function smoothNoise(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = hash2(xi, yi, seed);
    const b = hash2(xi + 1, yi, seed);
    const c = hash2(xi, yi + 1, seed);
    const d = hash2(xi + 1, yi + 1, seed);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }

  function fbm(x, y, seed, octaves = 4) {
    let val = 0, amp = 0.5, freq = 1;
    for (let i = 0; i < octaves; i++) {
      val += amp * smoothNoise(x * freq, y * freq, seed + i * 19.3);
      freq *= 2.02;
      amp *= 0.5;
    }
    return val;
  }

  function buildHeightMaps(size, fn) {
    const h = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        h[y * size + x] = fn(x / size, y / size);
      }
    }
    return h;
  }

  function heightToNormalTexture(THREE, h, size, strength) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(size, size);
    const d = img.data;
    for (let y = 0; y < size; y++) {
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      for (let x = 0; x < size; x++) {
        const xm = (x - 1 + size) % size;
        const xp = (x + 1) % size;
        const dx = (h[y * size + xp] - h[y * size + xm]) * strength;
        const dy = (h[yp * size + x] - h[ym * size + x]) * strength;
        const dz = 1.0;
        const len = Math.hypot(dx, dy, dz);
        const idx = (y * size + x) * 4;
        d[idx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
        d[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
        d[idx + 2] = Math.round(((dz / len) * 0.5 + 0.5) * 255);
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  function createPBRTextureSet(THREE) {
    const size = 256;

    // 1. Weathered Obsidian / Basalt Stone
    const stoneH = buildHeightMaps(size, (u, v) => {
      const n = fbm(u * 8, v * 8, 1.7, 4);
      const crack = Math.abs(fbm(u * 14, v * 14, 9.2, 3) - 0.5) * 2;
      return Math.max(0, Math.min(1, n * 0.8 + (crack < 0.14 ? -0.25 : 0.1)));
    });
    const stoneAlbCv = document.createElement('canvas');
    stoneAlbCv.width = stoneAlbCv.height = size;
    const sCtx = stoneAlbCv.getContext('2d');
    const sImg = sCtx.createImageData(size, size);
    const stoneRoughCv = document.createElement('canvas');
    stoneRoughCv.width = stoneRoughCv.height = size;
    const rCtx = stoneRoughCv.getContext('2d');
    const rImg = rCtx.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const v = stoneH[i];
      const idx = i * 4;
      sImg.data[idx] = Math.round(28 + v * 34);
      sImg.data[idx + 1] = Math.round(32 + v * 38);
      sImg.data[idx + 2] = Math.round(44 + v * 46);
      sImg.data[idx + 3] = 255;
      const rg = Math.round(145 + (1 - v) * 85);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rg;
      rImg.data[idx + 3] = 255;
    }
    sCtx.putImageData(sImg, 0, 0);
    rCtx.putImageData(rImg, 0, 0);

    const stoneMap = new THREE.CanvasTexture(stoneAlbCv);
    stoneMap.colorSpace = THREE.SRGBColorSpace;
    stoneMap.wrapS = stoneMap.wrapT = THREE.RepeatWrapping;
    const stoneNormal = heightToNormalTexture(THREE, stoneH, size, 3.2);
    const stoneRough = new THREE.CanvasTexture(stoneRoughCv);
    stoneRough.wrapS = stoneRough.wrapT = THREE.RepeatWrapping;

    // 2. Tarnished Antique Bronze / Gilded Brass
    const metalH = buildHeightMaps(size, (u, v) => {
      const brush = fbm(u * 4, v * 38, 4.1, 3);
      const pit = fbm(u * 12, v * 12, 13.4, 3);
      return brush * 0.65 + pit * 0.35;
    });
    const metalAlbCv = document.createElement('canvas');
    metalAlbCv.width = metalAlbCv.height = size;
    const mCtx = metalAlbCv.getContext('2d');
    const mImg = mCtx.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const v = metalH[i];
      const idx = i * 4;
      mImg.data[idx] = Math.round(150 + v * 65);
      mImg.data[idx + 1] = Math.round(112 + v * 58);
      mImg.data[idx + 2] = Math.round(52 + v * 32);
      mImg.data[idx + 3] = 255;
    }
    mCtx.putImageData(mImg, 0, 0);
    const bronzeMap = new THREE.CanvasTexture(metalAlbCv);
    bronzeMap.colorSpace = THREE.SRGBColorSpace;
    bronzeMap.wrapS = bronzeMap.wrapT = THREE.RepeatWrapping;
    const bronzeNormal = heightToNormalTexture(THREE, metalH, size, 1.8);

    // 3. Carved Dark Walnut Wood (for Wand)
    const woodH = buildHeightMaps(size, (u, v) => {
      const ring = Math.sin((u * 16 + fbm(u * 5, v * 3, 7.7, 3) * 3.5) * Math.PI);
      return 0.5 + 0.35 * ring + 0.15 * fbm(u * 24, v * 6, 2.3, 2);
    });
    const woodAlbCv = document.createElement('canvas');
    woodAlbCv.width = woodAlbCv.height = size;
    const wCtx = woodAlbCv.getContext('2d');
    const wImg = wCtx.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const v = woodH[i];
      const idx = i * 4;
      wImg.data[idx] = Math.round(38 + v * 46);
      wImg.data[idx + 1] = Math.round(22 + v * 26);
      wImg.data[idx + 2] = Math.round(14 + v * 16);
      wImg.data[idx + 3] = 255;
    }
    wCtx.putImageData(wImg, 0, 0);
    const woodMap = new THREE.CanvasTexture(woodAlbCv);
    woodMap.colorSpace = THREE.SRGBColorSpace;
    woodMap.wrapS = woodMap.wrapT = THREE.RepeatWrapping;
    const woodNormal = heightToNormalTexture(THREE, woodH, size, 2.2);

    // 4. Arcane Magic Rune Circle Texture
    const runeCv = document.createElement('canvas');
    runeCv.width = runeCv.height = 256;
    const rc = runeCv.getContext('2d');
    rc.clearRect(0, 0, 256, 256);
    rc.strokeStyle = '#ffffff';
    rc.lineWidth = 3;
    rc.beginPath(); rc.arc(128, 128, 114, 0, Math.PI * 2); rc.stroke();
    rc.lineWidth = 1.8;
    rc.beginPath(); rc.arc(128, 128, 96, 0, Math.PI * 2); rc.stroke();
    rc.beginPath(); rc.arc(128, 128, 62, 0, Math.PI * 2); rc.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      rc.save();
      rc.translate(128 + Math.cos(a) * 105, 128 + Math.sin(a) * 105);
      rc.rotate(a + Math.PI / 2);
      rc.beginPath();
      rc.moveTo(-4, -5); rc.lineTo(0, 5); rc.lineTo(4, -5);
      rc.moveTo(-3, 0); rc.lineTo(3, 0);
      rc.stroke();
      rc.restore();
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const x1 = 128 + Math.cos(a) * 96, y1 = 128 + Math.sin(a) * 96;
      const x2 = 128 + Math.cos(a + Math.PI * 2 / 3) * 96, y2 = 128 + Math.sin(a + Math.PI * 2 / 3) * 96;
      rc.beginPath(); rc.moveTo(x1, y1); rc.lineTo(x2, y2); rc.stroke();
    }
    const runeMap = new THREE.CanvasTexture(runeCv);

    // 5. Soft Radial Particle Glow Sprite
    const glowCv = document.createElement('canvas');
    glowCv.width = glowCv.height = 64;
    const gc = glowCv.getContext('2d');
    const grad = gc.createRadialGradient(32, 32, 1, 32, 32, 31);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.28, 'rgba(255,255,255,0.85)');
    grad.addColorStop(0.65, 'rgba(255,255,255,0.22)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    gc.fillStyle = grad;
    gc.fillRect(0, 0, 64, 64);
    const glowMap = new THREE.CanvasTexture(glowCv);

    return {
      stoneMap, stoneNormal, stoneRough,
      bronzeMap, bronzeNormal,
      woodMap, woodNormal,
      runeMap, glowMap
    };
  }

  function createEnvironmentMap(THREE, renderer) {
    // Procedural twilight/arcane studio equirectangular texture for crisp PBR metallic reflections
    const w = 256, h = 128;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#1a2d5a');
    grad.addColorStop(0.32, '#4a6ba8');
    grad.addColorStop(0.48, '#ffd49e');
    grad.addColorStop(0.55, '#2b2440');
    grad.addColorStop(1.0, '#0a0e1a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Bright specular key highlights for realistic metallic glints
    const addSpot = (cx, cy, r, color) => {
      const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, r);
      g.addColorStop(0, color);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    };
    addSpot(w * 0.25, h * 0.28, 34, 'rgba(255,240,210,0.95)');
    addSpot(w * 0.72, h * 0.34, 28, 'rgba(130,195,255,0.85)');
    addSpot(w * 0.50, h * 0.65, 24, 'rgba(255,150,80,0.45)');

    const eqTex = new THREE.CanvasTexture(cv);
    eqTex.mapping = THREE.EquirectangularReflectionMapping;
    eqTex.colorSpace = THREE.SRGBColorSpace;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envRT = pmrem.fromEquirectangular(eqTex);
    eqTex.dispose();
    pmrem.dispose();
    return envRT.texture;
  }

  function createGolem(THREE, tex) {
    const root = new THREE.Group();

    const stoneMat = new THREE.MeshStandardMaterial({
      map: tex.stoneMap,
      normalMap: tex.stoneNormal,
      roughnessMap: tex.stoneRough,
      roughness: 0.68,
      metalness: 0.22,
      envMapIntensity: 1.35
    });
    const darkArmorMat = new THREE.MeshStandardMaterial({
      map: tex.stoneMap,
      normalMap: tex.stoneNormal,
      color: 0x222a3d,
      roughness: 0.52,
      metalness: 0.38,
      envMapIntensity: 1.4
    });
    const bronzeMat = new THREE.MeshStandardMaterial({
      map: tex.bronzeMap,
      normalMap: tex.bronzeNormal,
      roughness: 0.26,
      metalness: 0.92,
      envMapIntensity: 1.6
    });
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xffb347,
      emissive: 0xff6b22,
      emissiveIntensity: 2.6,
      roughness: 0.14,
      metalness: 0.12
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0xfff0a0,
      emissive: 0xffcc44,
      emissiveIntensity: 3.2,
      roughness: 0.08
    });

    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    // Inner glowing arcane core suspended inside open chest ribs
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.19, 1), coreMat);
    core.position.set(0, 0.15, 0.18);
    bodyGroup.add(core);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.40, 0.28, 0.78, 8), stoneMat);
    torso.scale.set(1.18, 1, 0.82);
    torso.position.set(0, 0.14, 0);
    bodyGroup.add(torso);

    // Sculpted layered chest breastplate + recessed core frame
    const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.44, 0.34), darkArmorMat);
    chestPlate.position.set(0, 0.25, 0.04);
    bodyGroup.add(chestPlate);

    const chestBevel = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.34, 0.14, 6), bronzeMat);
    chestBevel.rotation.x = Math.PI / 2;
    chestBevel.position.set(0, 0.16, 0.19);
    bodyGroup.add(chestBevel);

    const chestTrim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.030, 10, 24), bronzeMat);
    chestTrim.position.set(0, 0.16, 0.26);
    bodyGroup.add(chestTrim);

    // Collar & waist belt plates
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.042, 8, 18), bronzeMat);
    collar.rotation.x = Math.PI / 2 + 0.18;
    collar.position.set(0, 0.50, 0.02);
    bodyGroup.add(collar);

    // Lower floating skirt / pelvis core
    const pelvis = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.46, 6), darkArmorMat);
    pelvis.rotation.x = Math.PI;
    pelvis.position.set(0, -0.39, 0);
    bodyGroup.add(pelvis);

    const pelvisRing = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.024, 8, 18), bronzeMat);
    pelvisRing.rotation.x = Math.PI / 2;
    pelvisRing.position.set(0, -0.22, 0);
    bodyGroup.add(pelvisRing);

    // Layered Shoulder Pauldrons
    [-1, 1].forEach(side => {
      const pGrp = new THREE.Group();
      pGrp.position.set(side * 0.62, 0.43, 0);
      pGrp.rotation.z = side * -0.22;
      const pauldron = new THREE.Mesh(new THREE.DodecahedronGeometry(0.23, 0), bronzeMat);
      pauldron.scale.set(1.18, 0.82, 1.02);
      pGrp.add(pauldron);
      const ridge = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.022, 8, 16, Math.PI), darkArmorMat);
      ridge.rotation.y = Math.PI / 2;
      ridge.position.y = 0.04;
      pGrp.add(ridge);
      bodyGroup.add(pGrp);
    });

    // Articulated floating arms with rune gauntlets & elbow joint crystals
    function makeArm(side) {
      const armPivot = new THREE.Group();
      armPivot.position.set(side * 0.74, 0.28, 0.05);

      const jointOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), coreMat);
      jointOrb.position.set(side * 0.03, -0.04, 0.02);
      armPivot.add(jointOrb);

      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.36, 6), stoneMat);
      upper.position.set(side * 0.06, -0.22, 0.06);
      upper.rotation.z = side * -0.18;
      armPivot.add(upper);

      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.026, 8, 16), bronzeMat);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.set(side * 0.10, -0.40, 0.12);
      armPivot.add(cuff);

      const fist = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.24), darkArmorMat);
      fist.position.set(side * 0.11, -0.54, 0.18);
      armPivot.add(fist);

      const knuckleOrb = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 10), coreMat);
      knuckleOrb.position.set(side * 0.11, -0.56, 0.31);
      armPivot.add(knuckleOrb);

      return armPivot;
    }

    const leftArm = makeArm(-1);
    const rightArm = makeArm(1);
    bodyGroup.add(leftArm, rightArm);

    // Attack telegraph orb between hands
    const castOrbMat = new THREE.MeshBasicMaterial({
      color: 0xff6e2e,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending
    });
    const castOrb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), castOrbMat);
    castOrb.position.set(0, 0.18, 0.62);
    castOrb.scale.setScalar(0.01);
    bodyGroup.add(castOrb);

    // Sculpted Helmeted Head with Horns & Visor
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.78, 0.04);
    const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.24, 0.36, 6), darkArmorMat);
    headGroup.add(helm);

    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.24, 0.34), bronzeMat);
    crest.position.set(0, 0.16, -0.02);
    headGroup.add(crest);

    [-1, 1].forEach(side => {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.24, 6), bronzeMat);
      horn.position.set(side * 0.18, 0.18, 0.02);
      horn.rotation.z = side * -0.45;
      headGroup.add(horn);
    });

    const visorBand = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.09, 0.12), stoneMat);
    visorBand.position.set(0, 0.02, 0.17);
    headGroup.add(visorBand);

    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 10), eyeMat);
    eyeL.position.set(-0.085, 0.02, 0.225);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.085;
    headGroup.add(eyeL, eyeR);
    bodyGroup.add(headGroup);

    // Ornate Halo behind back
    const halo = new THREE.Group();
    halo.position.set(0, 0.36, -0.28);
    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.032, 10, 36), bronzeMat);
    halo.add(haloRing);
    const haloInner = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.015, 8, 32), coreMat);
    halo.add(haloInner);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.OctahedronGeometry(0.072, 0), coreMat);
      spike.position.set(Math.cos(a) * 0.72, Math.sin(a) * 0.72, 0);
      halo.add(spike);
    }
    bodyGroup.add(halo);

    // Floating Rune Sigil Disc below
    const ringMat = new THREE.MeshBasicMaterial({
      map: tex.runeMap,
      color: 0xffb855,
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const runeDisc = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.75), ringMat);
    runeDisc.rotation.x = -Math.PI / 2;
    runeDisc.position.y = -0.82;
    root.add(runeDisc);

    // Orbiting stone shards
    const shards = [];
    for (let i = 0; i < 6; i++) {
      const sh = new THREE.Mesh(new THREE.TetrahedronGeometry(0.085, 0), stoneMat);
      root.add(sh);
      shards.push({ mesh: sh, phase: (i / 6) * Math.PI * 2, radius: 0.86 + (i % 2) * 0.16, yOff: ((i % 3) - 1) * 0.28 });
    }

    root.userData.parts = {
      bodyGroup, headGroup, leftArm, rightArm, core, halo, runeDisc, shards,
      castOrb, castOrbMat,
      stoneMat, bronzeMat, coreMat, eyeMat, ringMat
    };
    root.traverse((obj) => { if (obj.isMesh) obj.renderOrder = 2; });
    return root;
  }

  function createRivalAvatar(THREE, tex) {
    const root = new THREE.Group();
    const cloakMat = new THREE.MeshStandardMaterial({
      map: tex.stoneMap,
      normalMap: tex.stoneNormal,
      color: 0x262d4d,
      roughness: 0.65,
      metalness: 0.25
    });
    const trimMat = new THREE.MeshStandardMaterial({
      map: tex.bronzeMap,
      color: 0x99ccff,
      roughness: 0.28,
      metalness: 0.85
    });
    const maskGlow = new THREE.MeshStandardMaterial({
      color: 0x77ddff,
      emissive: 0x44aaff,
      emissiveIntensity: 2.4,
      roughness: 0.15
    });

    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const robe = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.46, 0.95, 10), cloakMat);
    robe.position.y = -0.05;
    bodyGroup.add(robe);

    const mantle = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.08, 8, 20), trimMat);
    mantle.rotation.x = Math.PI / 2;
    mantle.position.y = 0.42;
    bodyGroup.add(mantle);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.72, 0);
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), cloakMat);
    headGroup.add(hood);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.07, 0.12), maskGlow);
    visor.position.set(0, 0.01, 0.19);
    headGroup.add(visor);
    bodyGroup.add(headGroup);

    const wandPivot = new THREE.Group();
    wandPivot.position.set(0.45, 0.25, 0.22);
    const rWand = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.025, 0.55, 8), trimMat);
    rWand.rotation.x = Math.PI / 2;
    rWand.position.z = 0.25;
    wandPivot.add(rWand);
    const rTip = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), maskGlow);
    rTip.position.z = 0.54;
    wandPivot.add(rTip);
    bodyGroup.add(wandPivot);

    const runeMat = new THREE.MeshBasicMaterial({
      map: tex.runeMap,
      color: 0x66bbff,
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const runeDisc = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), runeMat);
    runeDisc.rotation.x = -Math.PI / 2;
    runeDisc.position.y = -0.68;
    root.add(runeDisc);

    root.userData.parts = {
      bodyGroup, headGroup, rightArm: wandPivot, leftArm: mantle,
      core: rTip, halo: mantle, runeDisc, shards: [],
      stoneMat: cloakMat, bronzeMat: trimMat, coreMat: maskGlow, eyeMat: maskGlow, ringMat: runeMat
    };
    root.traverse((obj) => { if (obj.isMesh) obj.renderOrder = 2; });
    return root;
  }

  function createWand(THREE, tex) {
    const wand = new THREE.Group();

    const woodMat = new THREE.MeshStandardMaterial({
      map: tex.woodMap,
      normalMap: tex.woodNormal,
      roughness: 0.44,
      metalness: 0.12,
      envMapIntensity: 1.3
    });
    const goldMat = new THREE.MeshStandardMaterial({
      map: tex.bronzeMap,
      normalMap: tex.bronzeNormal,
      color: 0xf4d37e,
      roughness: 0.22,
      metalness: 0.94,
      envMapIntensity: 1.7
    });
    const orbMat = new THREE.MeshStandardMaterial({
      color: 0xff9944,
      emissive: 0xff7a3c,
      emissiveIntensity: 2.3,
      roughness: 0.08,
      metalness: 0.18
    });

    // Shaft extending along +Y in wand-local space
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.026, 0.58, 16), woodMat);
    shaft.position.y = 0.29;
    wand.add(shaft);

    // Ornate carved metallic guard, inlaid grip bands & pommel
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.020, 0.0065, 10, 20), goldMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.56;
    wand.add(collar);

    [0.08, 0.14, 0.22, 0.42].forEach((gy, i) => {
      const r = 0.024 - i * 0.0028;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0042, 8, 18), goldMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = gy;
      wand.add(ring);
    });

    const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.031, 1), goldMat);
    pommel.position.y = 0.0;
    wand.add(pommel);

    // 4 Prongs holding the crystal
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const prong = new THREE.Mesh(new THREE.ConeGeometry(0.0055, 0.078, 6), goldMat);
      prong.position.set(Math.cos(a) * 0.021, 0.60, Math.sin(a) * 0.021);
      prong.rotation.z = Math.cos(a) * 0.26;
      prong.rotation.x = -Math.sin(a) * 0.26;
      wand.add(prong);
    }

    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.035, 1), orbMat);
    orb.position.y = 0.625;
    wand.add(orb);

    // Charge Rune Ring at Tip
    const chargeMat = new THREE.MeshBasicMaterial({
      map: tex.runeMap,
      color: 0xffaa44,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const chargeRing = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), chargeMat);
    chargeRing.position.y = 0.635;
    chargeRing.rotation.x = Math.PI / 2;
    wand.add(chargeRing);

    const tipAnchor = new THREE.Object3D();
    tipAnchor.position.set(0, 0.64, 0);
    wand.add(tipAnchor);

    wand.userData = { orb, orbMat, chargeRing, chargeMat, tipAnchor };
    return wand;
  }

  const FLOOR_Y = -1.65;

  function createFallbackArena(THREE, tex) {
    const group = new THREE.Group();

    // Twilight starry sky dome shader
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x070b1a) },
        midColor: { value: new THREE.Color(0x162244) },
        botColor: { value: new THREE.Color(0x090c16) }
      },
      vertexShader: `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 topColor, midColor, botColor;
        varying vec3 vPos;
        void main(){
          float h = normalize(vPos).y;
          vec3 col = h > 0.0 ? mix(midColor, topColor, pow(h, 0.65)) : mix(midColor, botColor, pow(-h, 0.5));
          gl_FragColor = vec4(col, 1.0);
        }`
    });
    group.add(new THREE.Mesh(new THREE.SphereGeometry(48, 24, 16), skyMat));

    // Starfield
    const starCount = 260;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(Math.random() * 0.85 + 0.1);
      const r = 38;
      starPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      starPos[i * 3 + 1] = r * Math.cos(ph);
      starPos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    group.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xcfe4ff, size: 0.18, transparent: true, opacity: 0.85 })));

    // Stone courtyard floor + faint glowing rune ring
    const floorMat = new THREE.MeshStandardMaterial({
      map: tex.stoneMap,
      normalMap: tex.stoneNormal,
      roughness: 0.88,
      metalness: 0.1,
      color: 0x262e42
    });
    tex.stoneMap.repeat.set(8, 8);
    tex.stoneNormal.repeat.set(8, 8);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 48), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR_Y;
    group.add(floor);

    const arenaRune = new THREE.Mesh(
      new THREE.PlaneGeometry(8.4, 8.4),
      new THREE.MeshBasicMaterial({
        map: tex.runeMap,
        color: 0x4b74c9,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      })
    );
    arenaRune.rotation.x = -Math.PI / 2;
    arenaRune.position.set(0, FLOOR_Y + 0.02, -3.2);
    group.add(arenaRune);

    // Distant ruined stone columns around perimeter
    const colMat = new THREE.MeshStandardMaterial({
      map: tex.stoneMap,
      normalMap: tex.stoneNormal,
      roughness: 0.82,
      metalness: 0.12,
      color: 0x3b445e
    });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.2;
      const dist = 14.2;
      const h = 3.8 + (i % 3) * 1.1;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.54, h, 8), colMat);
      col.position.set(Math.cos(a) * dist, FLOOR_Y + h / 2, Math.sin(a) * dist - 2.5);
      group.add(col);
    }

    return group;
  }

  function createVirtualBarriers(THREE, tex) {
    const barriers = [];
    const stoneMat = new THREE.MeshStandardMaterial({
      map: tex.stoneMap,
      normalMap: tex.stoneNormal,
      roughnessMap: tex.stoneRough,
      roughness: 0.72,
      metalness: 0.26,
      color: 0x3b4768,
      envMapIntensity: 1.25
    });
    const wallMat = new THREE.MeshStandardMaterial({
      map: tex.stoneMap,
      normalMap: tex.stoneNormal,
      roughnessMap: tex.stoneRough,
      roughness: 0.78,
      metalness: 0.20,
      color: 0x2e3752,
      envMapIntensity: 1.15
    });

    const configs = [
      { type: 'obstacle', label: '魔導岩', x: -1.15, z: -1.55, w: 0.96, h: 1.85, d: 0.56 },
      { type: 'obstacle', label: '魔導岩', x: 1.20, z: -1.85, w: 0.96, h: 1.85, d: 0.56 },
      { type: 'wall', label: '石壁', x: -2.75, z: -4.40, w: 2.20, h: 2.75, d: 0.48 },
      { type: 'wall', label: '石壁', x: 2.75, z: -4.40, w: 2.20, h: 2.75, d: 0.48 },
      { type: 'wall', label: '遺跡壁', x: 0.00, z: -6.90, w: 1.75, h: 2.45, d: 0.52 }
    ];

    configs.forEach((cfg, idx) => {
      const grp = new THREE.Group();
      grp.position.set(cfg.x, FLOOR_Y + cfg.h * 0.5, cfg.z);

      const mat = cfg.type === 'wall' ? wallMat : stoneMat;
      const body = new THREE.Mesh(new THREE.BoxGeometry(cfg.w, cfg.h, cfg.d), mat);
      grp.add(body);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(cfg.w + 0.08, 0.12, cfg.d + 0.08), mat);
      cap.position.y = cfg.h / 2 + 0.02;
      grp.add(cap);

      const base = new THREE.Mesh(new THREE.BoxGeometry(cfg.w + 0.12, 0.14, cfg.d + 0.12), mat);
      base.position.y = -cfg.h / 2 + 0.07;
      grp.add(base);

      const edgeMat = new THREE.MeshBasicMaterial({
        color: cfg.type === 'wall' ? 0x62a8ff : 0x5cc8ff,
        transparent: true,
        opacity: 0.38,
        blending: THREE.AdditiveBlending
      });
      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(cfg.w + 0.02, cfg.h + 0.02, cfg.d + 0.02)),
        edgeMat
      );
      grp.add(wire);

      const runeSize = Math.min(cfg.w, cfg.h) * 0.58;
      const runeFace = new THREE.Mesh(
        new THREE.PlaneGeometry(runeSize, runeSize),
        new THREE.MeshBasicMaterial({
          map: tex.runeMap,
          color: 0x62d4ff,
          transparent: true,
          opacity: 0.32,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      runeFace.position.set(0, 0.12, cfg.d / 2 + 0.01);
      grp.add(runeFace);

      grp.userData = {
        id: 'virtual-' + idx,
        type: cfg.type,
        width: cfg.w,
        height: cfg.h,
        depth: cfg.d,
        label: cfg.label,
        edgeMat,
        flashTimer: 0
      };
      barriers.push(grp);
    });
    return barriers;
  }

  // --- Blender GLB models (assets/golem.glb, assets/wand.glb) ---
  // Procedural models stay as the instant/offline fallback; when the GLB
  // loads, its meshes replace the procedural body inside the same root so
  // gameplay code (parts animation, distance/hit judgement) is untouched.
  function attachGLBModels(THREE, GLTFLoader, golem, wand, onWandLoaded) {
    const loader = new GLTFLoader();
    const done = { golem: false, wand: false };
    golem.userData.glbLoaded = false;
    wand.userData.glbLoaded = false;

    // Published build ships GLBs as base64 text (assets/*.glb.b64) because
    // the GitHub connector push is UTF-8 only; try the binary first, then decode.
    function loadGLB(url, onLoad, onErr) {
      loader.load(url, onLoad, undefined, () => {
        fetch(url + '.b64').then((r) => {
          if (!r.ok) throw new Error(r.status);
          return r.text();
        }).then((b64) => {
          const bin = atob(b64.replace(/\s/g, ''));
          const buf = new ArrayBuffer(bin.length);
          const view = new Uint8Array(buf);
          for (let i = 0; i < bin.length; i++) view[i] = bin.charCodeAt(i);
          loader.parse(buf, '', onLoad, onErr);
        }).catch(onErr);
      });
    }

    loadGLB('assets/golem.glb', (gltf) => {
      const model = gltf.scene;
      model.scale.setScalar(1.05);
      model.position.y = -0.20;
      const parts = golem.userData.parts;
      // drop procedural body meshes, keep cast orb / rune disc / shards (FX)
      [...parts.bodyGroup.children].forEach((c) => {
        if (c !== parts.castOrb) parts.bodyGroup.remove(c);
      });
      parts.bodyGroup.add(model);
      const byName = {};
      model.traverse((o) => {
        if (o.name) byName[o.name] = o;
        if (o.isMesh) {
          o.renderOrder = 2;
          if (o.material) {
            o.material.envMapIntensity = 1.1;
            // baked base color reads pale under scene lights; tint down
            if (o.material.name === 'ObsidianStone') o.material.color.setHex(0x5d6678);
            if (o.material.name === 'AntiqueBronze') o.material.color.setHex(0xb08d57);
          }
        }
      });
      if (byName.Arm_L) parts.leftArm = byName.Arm_L;
      if (byName.Arm_R) parts.rightArm = byName.Arm_R;
      if (byName.Head) parts.headGroup = byName.Head;
      if (byName.CoreCrystal) {
        byName.CoreCrystal.position.z += 0.40; // sit on chest front, not inside torso
        byName.CoreCrystal.scale.setScalar(0.55);
        parts.core = byName.CoreCrystal;
        parts.coreMat = byName.CoreCrystal.material;
      }
      if (byName.ArcaneHalo) parts.halo = byName.ArcaneHalo;
      if (byName.Eye_L) parts.eyeMat = byName.Eye_L.material;
      if (byName.TorsoArmor) parts.stoneMat = byName.TorsoArmor.material;
      if (byName.Pauldron_L) parts.bronzeMat = byName.Pauldron_L.material;
      golem.userData.glbLoaded = true;
      done.golem = true;
    }, (err) => console.warn('golem GLB load failed, procedural fallback kept', err));

    loadGLB('assets/wand.glb', (gltf) => {
      const model = gltf.scene;
      model.scale.setScalar(0.92);
      const keep = [wand.userData.chargeRing, wand.userData.tipAnchor];
      [...wand.children].forEach((c) => { if (!keep.includes(c)) wand.remove(c); });
      wand.add(model);
      model.traverse((o) => {
        if (o.isMesh && o.material) {
          o.material.envMapIntensity = 1.2;
          if (o.material.name === 'DarkWalnut') o.material.color.setHex(0x8a6a4f);
        }
        if (o.name === 'TipCrystal') {
          wand.userData.orb = o;
          wand.userData.orbMat = o.material;
        }
      });
      wand.userData.glbLoaded = true;
      done.wand = true;
      if (onWandLoaded) onWandLoaded();
    }, (err) => console.warn('wand GLB load failed, procedural fallback kept', err));

    return done;
  }

  global.MagicModels = {
    FLOOR_Y,
    createPBRTextureSet,
    createEnvironmentMap,
    createGolem,
    createRivalAvatar,
    createWand,
    createFallbackArena,
    createVirtualBarriers,
    attachGLBModels
  };
})(window);
