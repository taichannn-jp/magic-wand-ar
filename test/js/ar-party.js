// Up to six players who type the same passphrase. The first one in holds the room and relays messages.
(function (g) {
  'use strict';
  const MAX = 6;
  const COLORS = ['#ffd76b', '#56d8ff', '#ff6e9c', '#86f5c2', '#c79bff', '#ff9a5c'];

  // "マホウ", "まほう" and " ま ほう" are the same passphrase.
  function normalizeWord(word) {
    return String(word || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase()
      .replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  }
  async function roomIdFor(word) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('magicwand-room:' + normalizeWord(word)));
    return 'mwar-' + [...new Uint8Array(bytes)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  const num = (v, lo, hi, d = 0) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
  const vec = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) ? v.map(x => num(x, -30, 30)) : null;
  const text = (v, n) => String(v == null ? '' : v).slice(0, n);

  function createParty({ THREE, scene, makeAvatar, hooks }) {
    const party = {
      peer: null, host: false, id: null, word: '', arena: 'camera', inMatch: false,
      players: new Map(), conns: new Map(), nextNo: 1, joined: false
    };
    const me = () => party.players.get(party.id);
    const others = () => [...party.players.values()].filter(p => p.id !== party.id);
    const fighters = () => [...party.players.values()].filter(p => p.playing);
    party.me = me;
    party.others = others;
    party.opponents = () => others().filter(p => p.playing && p.alive);
    party.aliveCount = () => fighters().filter(p => p.alive).length;
    party.color = id => COLORS[(id - 1) % COLORS.length];

    function addPlayer(id, name, extra) {
      const p = Object.assign({
        id, name: text(name, 8) || `魔法使い${id}`, ready: false, playing: false, alive: true, hp: 100,
        pos: new THREE.Vector3(0, 0, -4), target: new THREE.Vector3(0, 0, -4), crouching: false,
        seenPos: false, flash: 0, avatar: null, label: null, labelKey: ''
      }, extra);
      party.players.set(id, p);
      return p;
    }
    function removeAvatar(p) {
      if (p.avatar) scene.remove(p.avatar);
      if (p.label) { scene.remove(p.label); p.label.material.map.dispose(); p.label.material.dispose(); }
      p.avatar = p.label = null;
    }
    const roster = () => [...party.players.values()].map(p => ({ id: p.id, name: p.name, ready: p.ready, playing: p.playing, alive: p.alive, hp: p.hp }));
    function applyRoster(list) {
      const keep = new Set();
      for (const r of (Array.isArray(list) ? list.slice(0, MAX) : [])) {
        const id = num(r.id, 1, 999, 0);
        if (!id) continue;
        keep.add(id);
        const p = party.players.get(id) || addPlayer(id, r.name);
        p.name = text(r.name, 8); p.ready = !!r.ready; p.playing = !!r.playing;
        if (id !== party.id) { p.alive = !!r.alive; p.hp = num(r.hp, 0, 100, 100); }
      }
      for (const [id, p] of party.players) if (!keep.has(id)) { removeAvatar(p); party.players.delete(id); }
    }

    // --- transport ---
    let beat = null;
    const sendTo = (conn, msg) => { try { if (conn.open) conn.send(msg); } catch (_) {} };
    function broadcast(msg, except) {
      for (const [id, conn] of party.conns) if (id !== except) sendTo(conn, msg);
    }
    // Guests talk to the host; the host tells everyone.
    function send(msg) {
      if (!party.joined) return;
      msg.from = party.id;
      if (party.host) broadcast(msg);
      else sendTo(party.conns.get(1), msg);
    }
    function shareRoster() {
      broadcast({ type: 'roster', players: roster(), arena: party.arena, inMatch: party.inMatch });
      hooks.onRoster();
    }

    function newPeer(id) { return new g.Peer(id, { debug: 0 }); }

    // Returns once we are in the room, as holder or as guest.
    async function join(word, name) {
      leave();
      if (!normalizeWord(word)) throw new Error('word');
      if (typeof g.Peer === 'undefined' || !(g.crypto && g.crypto.subtle)) throw new Error('unsupported');
      party.word = text(word, 20);
      const roomId = await roomIdFor(word);
      for (let attempt = 0; attempt < 3; attempt++) {
        try { await hold(roomId, name); return; } catch (e) { if (e.type !== 'unavailable-id') throw e; }
        try { await visit(roomId, name); return; } catch (e) {
          if (e.message === 'full') throw e;
          await new Promise(r => setTimeout(r, 1500));
        }
      }
      throw new Error('network');
    }

    function hold(roomId, name) {
      return new Promise((resolve, reject) => {
        const peer = newPeer(roomId);
        const timer = setTimeout(() => { peer.destroy(); reject(new Error('network')); }, 12000);
        peer.on('open', () => {
          clearTimeout(timer);
          party.peer = peer; party.host = true; party.joined = true; party.id = 1; party.nextNo = 2;
          addPlayer(1, name);
          peer.on('connection', accept);
          peer.on('disconnected', () => { if (party.peer === peer) { try { peer.reconnect(); } catch (_) {} } });
          startHeartbeat();
          hooks.onRoster();
          resolve();
        });
        peer.on('error', (e) => { if (!party.joined) { clearTimeout(timer); peer.destroy(); reject(e); } });
      });
    }

    // A phone that was closed or fell asleep may never close its connection.
    function startHeartbeat() {
      let last = Date.now();
      beat = setInterval(() => {
        const now = Date.now();
        // If this phone itself was asleep, give everyone a fresh start.
        if (now - last > 6000) party.conns.forEach(c => { c.seen = now; });
        last = now;
        const limit = party.inMatch ? 10000 : 60000;
        party.conns.forEach(c => { if (now - c.seen > limit) { c.drop(); c.close(); } });
      }, 2000);
    }

    function accept(conn) {
      conn.seen = Date.now();
      conn.on('data', (msg) => {
        conn.seen = Date.now();
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'hello') {
          if (conn.playerId) return;
          if (party.players.size >= MAX) { sendTo(conn, { type: 'full' }); setTimeout(() => conn.close(), 500); return; }
          const id = party.nextNo++;
          conn.playerId = id;
          party.conns.set(id, conn);
          addPlayer(id, msg.name);
          sendTo(conn, { type: 'welcome', id });
          shareRoster();
          const field = hooks.hostField();
          if (field) sendTo(conn, Object.assign({ type: 'field', from: 1 }, field));
          return;
        }
        const id = conn.playerId;
        if (!id || !['ready', 'state', 'cast', 'hit', 'heal'].includes(msg.type)) return;
        msg.from = id;
        if (msg.type === 'ready') {
          const p = party.players.get(id);
          if (p) p.ready = !!msg.ready;
          const field = hooks.hostField();
          if (field) sendTo(conn, Object.assign({ type: 'field', from: 1 }, field));
          shareRoster();
          return;
        }
        broadcast(msg, id);
        receive(msg);
      });
      const gone = () => {
        const id = conn.playerId;
        if (!id || !party.conns.has(id)) return;
        party.conns.delete(id);
        const p = party.players.get(id);
        if (p) { hooks.toast(`${p.name}が抜けました`, 1600); removeAvatar(p); party.players.delete(id); }
        shareRoster();
        judge();
      };
      conn.drop = gone;
      conn.on('close', gone);
      conn.on('error', gone);
    }

    function visit(roomId, name) {
      return new Promise((resolve, reject) => {
        const peer = newPeer(undefined);
        let done = false;
        const fail = (err) => { if (!done) { done = true; clearTimeout(timer); peer.destroy(); reject(err); } };
        const timer = setTimeout(() => fail(new Error('network')), 12000);
        peer.on('error', fail);
        peer.on('open', () => {
          const conn = peer.connect(roomId, { reliable: true });
          conn.on('open', () => conn.send({ type: 'hello', name: text(name, 8) }));
          conn.on('data', (msg) => {
            if (!msg || typeof msg !== 'object') return;
            if (msg.type === 'full') return fail(new Error('full'));
            if (msg.type === 'welcome' && !done) {
              done = true; clearTimeout(timer);
              party.peer = peer; party.host = false; party.joined = true; party.id = num(msg.id, 2, 999, 2);
              party.conns.set(1, conn);
              addPlayer(party.id, name);
              beat = setInterval(() => sendTo(conn, { type: 'ping' }), 3000);
              conn.on('close', () => { if (party.conns.get(1) === conn) { leave(); hooks.onClosed(); } });
              resolve();
              return;
            }
            if (party.joined) receive(msg);
          });
        });
      });
    }

    function leave() {
      party.joined = false; party.host = false; party.inMatch = false;
      clearInterval(beat);
      party.players.forEach(removeAvatar);
      party.players.clear();
      const conns = [...party.conns.values()];
      party.conns.clear(); // cleared first, so that closing does not count as the host leaving
      conns.forEach(c => { try { c.close(); } catch (_) {} });
      if (party.peer) { try { party.peer.destroy(); } catch (_) {} party.peer = null; }
    }

    // --- messages ---
    function receive(msg) {
      const p = party.players.get(msg.from);
      if (msg.type === 'roster') {
        party.arena = msg.arena === 'virtual' ? 'virtual' : 'camera';
        party.inMatch = !!msg.inMatch;
        applyRoster(msg.players);
        hooks.onRoster();
      } else if (msg.type === 'field') {
        if (Array.isArray(msg.walls) && Number.isFinite(msg.ab)) {
          const pair = v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
          const kinds = ['scan', 'boundary', 'finger'];
          const walls = msg.walls.slice(0, 90).filter(w => w && pair(w.a) && pair(w.b))
            .map(w => ({ a: w.a.map(x => num(x, -30, 30)), b: w.b.map(x => num(x, -30, 30)), h: num(w.h, 0.2, 3, 1.1),
              t: num(w.t, 0.05, 8, 0.12), src: kinds.includes(w.src) ? w.src : 'finger' }));
          hooks.onField({ ab: num(msg.ab, 0.3, 30, 2), walls });
        }
      } else if (msg.type === 'start') {
        party.arena = msg.arena === 'virtual' ? 'virtual' : 'camera';
        begin(msg);
      } else if (msg.type === 'end') {
        finish(msg.board, text(msg.reason, 30));
      } else if (!p || msg.from === party.id) {
        return;
      } else if (msg.type === 'state') {
        const pos = vec(msg.pos);
        if (!pos) return;
        p.target.set(pos[0], pos[1], pos[2]);
        if (!p.seenPos) { p.pos.copy(p.target); p.seenPos = true; }
        p.hp = num(msg.hp, 0, 100, p.hp);
        p.crouching = !!msg.crouch;
      } else if (msg.type === 'cast') {
        const origin = vec(msg.origin), vel = vec(msg.vel);
        if (origin && vel) hooks.onShot({ castId: text(msg.castId, 12), spellId: text(msg.spellId, 8), origin, vel, from: msg.from, name: p.name });
      } else if (msg.type === 'hit') {
        p.hp = num(msg.hp, 0, 100, p.hp);
        if (p.hp <= 0 && p.alive) { p.alive = false; hooks.toast(`${p.name}が脱落`, 1500); }
        p.flash = 0.22;
        hooks.onRemoteHit({ castId: text(msg.castId, 12), victim: p, shooter: msg.shooter, spellId: text(msg.spellId, 8), dmg: num(msg.dmg, 0, 100), blocked: !!msg.blocked });
        judge();
      } else if (msg.type === 'heal') {
        p.hp = num(msg.hp, 0, 100, p.hp);
        hooks.onRemoteHeal(p);
      }
    }

    // --- match ---
    party.setArena = (arena) => {
      if (!party.host || party.inMatch) return;
      party.arena = arena;
      party.players.forEach(p => { p.ready = false; });
      shareRoster();
    };
    party.setReady = (ready) => {
      const p = me();
      if (!p) return;
      p.ready = ready;
      if (party.host) {
        const field = hooks.hostField();
        if (field) broadcast(Object.assign({ type: 'field', from: 1 }, field));
        shareRoster();
      } else { send({ type: 'ready', ready }); hooks.onRoster(); }
    };
    party.canStart = () => party.host && !party.inMatch && party.players.size >= 2 && [...party.players.values()].every(p => p.ready);
    party.start = () => {
      if (!party.canStart()) return;
      const msg = { type: 'start', arena: party.arena, ids: [...party.players.keys()] };
      broadcast(msg);
      begin(msg);
    };
    function begin(msg) {
      const ids = Array.isArray(msg.ids) ? msg.ids : [];
      if (!ids.includes(party.id)) return;
      party.inMatch = true;
      party.players.forEach(p => {
        p.playing = ids.includes(p.id);
        p.alive = true; p.hp = 100; p.flash = 0; p.seenPos = false;
      });
      hooks.onBegin({ arena: party.arena, index: ids.indexOf(party.id), count: ids.length });
    }

    function board() {
      return fighters().map(p => ({ id: p.id, name: p.name, hp: p.hp, alive: p.alive }))
        .sort((a, b) => (b.alive - a.alive) || (b.hp - a.hp));
    }
    // The room holder decides when a match is over.
    function judge() {
      if (party.host && party.inMatch && party.aliveCount() <= 1) end('決着');
    }
    function end(reason) {
      if (!party.host || !party.inMatch) return;
      const b = board();
      broadcast({ type: 'end', board: b, reason });
      finish(b, reason);
    }
    function finish(list, reason) {
      if (!party.inMatch) return;
      party.inMatch = false;
      const b = (Array.isArray(list) ? list.slice(0, MAX) : board())
        .map(r => ({ id: r.id, name: text(r.name, 8), hp: num(r.hp, 0, 100), alive: !!r.alive }));
      party.players.forEach(p => { p.ready = false; p.playing = false; if (p.avatar) { p.avatar.visible = false; p.label.visible = false; } });
      const best = b[0];
      const top = best ? b.filter(r => r.alive === best.alive && r.hp === best.hp) : [];
      const inTop = top.some(r => r.id === party.id);
      hooks.onEnd({
        win: inTop && top.length === 1, draw: inTop && top.length > 1, reason,
        lines: b.map((r, i) => `${i + 1}位 ${r.name} ${r.alive ? 'HP ' + Math.ceil(r.hp) : '脱落'}`)
      });
      if (party.host) shareRoster();
    }
    party.timeUp = () => end('時間切れ');
    party.finishLocal = () => finish(board(), '時間切れ');

    party.sendState = (s) => send(Object.assign({ type: 'state' }, s));
    party.sendCast = (c) => send(Object.assign({ type: 'cast' }, c));
    party.sendHeal = (hp) => { const p = me(); if (p) p.hp = hp; send({ type: 'heal', hp }); };
    party.sendHit = (h) => {
      const p = me();
      if (!p) return;
      p.hp = h.hp;
      if (h.hp <= 0) p.alive = false;
      send(Object.assign({ type: 'hit' }, h));
      judge();
    };

    // --- opponents on screen ---
    function drawLabel(p) {
      const key = `${p.name}|${Math.ceil(p.hp)}`;
      if (p.labelKey === key) return;
      p.labelKey = key;
      const c = p.label.material.map.image, x = c.getContext('2d');
      x.clearRect(0, 0, c.width, c.height);
      x.fillStyle = 'rgba(8,12,24,.7)';
      x.fillRect(0, 0, c.width, c.height);
      x.fillStyle = party.color(p.id);
      x.font = 'bold 30px sans-serif';
      x.textAlign = 'center';
      x.fillText(p.name, c.width / 2, 33);
      x.fillRect(12, 44, (c.width - 24) * p.hp / 100, 10);
      p.label.material.map.needsUpdate = true;
    }
    party.update = (dt, floorY, camera, time) => {
      for (const p of others()) {
        if (!p.playing || !p.seenPos) continue;
        if (!p.avatar) {
          p.avatar = makeAvatar();
          const c = document.createElement('canvas');
          c.width = 256; c.height = 64;
          p.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true }));
          p.label.scale.set(0.72, 0.18, 1);
          p.labelKey = '';
          scene.add(p.avatar, p.label);
        }
        // target.y is the height of their phone above the floor
        const h = p.target.y;
        const k = Math.min(1, dt * 8);
        p.pos.x += (p.target.x - p.pos.x) * k;
        p.pos.z += (p.target.z - p.pos.z) * k;
        p.pos.y += (floorY + h - 0.35 - p.pos.y) * k;
        p.avatar.visible = p.label.visible = p.alive;
        const drop = p.crouching ? 0.45 : 0;
        p.avatar.position.set(p.pos.x, floorY + 0.70 - drop, p.pos.z);
        p.avatar.lookAt(camera.position.x, p.avatar.position.y, camera.position.z);
        p.label.position.set(p.pos.x, floorY + 1.75 - drop, p.pos.z);
        const rp = p.avatar.userData.parts;
        rp.bodyGroup.position.y = Math.sin(time * 2.2 + p.id) * 0.04;
        rp.runeDisc.rotation.z += dt * 1.1;
        p.flash = Math.max(0, p.flash - dt);
        rp.stoneMat.emissive.setHex(0xffffff);
        rp.stoneMat.emissiveIntensity = p.flash * 2.5;
        drawLabel(p);
      }
    };
    // The opponent nearest to where the player is looking.
    party.focus = (camera) => {
      let best = null, bestScore = Infinity;
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      for (const p of party.opponents()) {
        if (!p.seenPos) continue;
        const score = fwd.angleTo(p.pos.clone().sub(camera.position));
        if (score < bestScore) { best = p; bestScore = score; }
      }
      return best;
    };

    party.join = join;
    party.leave = leave;
    return party;
  }

  g.MagicParty = { createParty, normalizeWord, roomIdFor, MAX, COLORS };
})(window);
