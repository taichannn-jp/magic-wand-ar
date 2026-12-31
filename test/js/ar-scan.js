// "Look around once" → stills with their directions → the two networks → walls, furniture, occluders.
(function (g) {
  'use strict';
  const G = g.MagicGeometry, D = 180 / Math.PI;
  const SECTORS = 16;

  function createScanner({ field, video, onChange }) {
    let worker = null, ready = null, waiting = new Map(), shots = [], previous = null;
    const state = { phase: 'idle', note: '', shots: 0, loading: '', result: null };
    const tell = (patch) => { Object.assign(state, patch); onChange(state); };

    function load() {
      if (ready) return ready;
      worker = new Worker('js/ar-scan-worker.js', { type: 'module' });
      ready = new Promise((resolve, reject) => {
        const fail = (message) => { ready = null; worker.terminate(); worker = null; reject(new Error(message)); waiting.forEach(w => w.reject(new Error(message))); waiting.clear(); };
        worker.onerror = () => fail('load');
        worker.onmessage = ({ data }) => {
          if (data.type === 'loading') tell({ loading: `認識の準備 ${data.mb}/${data.total}MB` });
          else if (data.type === 'ready') { tell({ loading: '' }); resolve(data.device); }
          else if (data.type === 'frame') { waiting.get(data.id).resolve(data); waiting.delete(data.id); }
          else if (data.type === 'error') {
            const w = waiting.get(data.id);
            if (w) { w.reject(new Error(data.message)); waiting.delete(data.id); }
            else fail(data.message);
          }
        };
        worker.postMessage({ type: 'load' });
      });
      return ready;
    }

    function start() {
      shots = []; previous = null;
      tell({ phase: 'looking', shots: 0, result: null, note: '' });
      load().catch(() => tell({ phase: 'idle', note: '認識を読み込めませんでした。通信を確かめてもう一度' }));
    }
    function cancel() { shots = []; tell({ phase: 'idle', shots: 0, note: '' }); }

    // Called every frame while looking around. Keeps a still when the phone faces a new way and is not swinging.
    function update(now) {
      if (state.phase !== 'looking' || video.readyState < 2 || !video.videoWidth) return;
      const quat = field.quat();
      if (!quat) return;
      const fwd = G.rotate(quat, [0, 0, -1]);
      const heading = G.headingOf(quat) * D, pitch = Math.asin(Math.max(-1, Math.min(1, fwd[1]))) * D;
      let speed = 999;
      if (previous) {
        const dot = previous.fwd[0] * fwd[0] + previous.fwd[1] * fwd[1] + previous.fwd[2] * fwd[2];
        speed = Math.acos(Math.max(-1, Math.min(1, dot))) * D / Math.max(0.001, (now - previous.now) / 1000);
      }
      if (previous && now - previous.now < 100) return;
      previous = { fwd, now };
      // The floor has to be in the picture: the lower edge must look at least 20 degrees down.
      const highest = field.verticalFov(video) / 2 - 20;
      const note = pitch > highest ? 'もう少し下へ向けて。床が映るように' : pitch < -55 ? 'もう少し上へ向けて' : speed > 35 ? 'もっとゆっくり' : '';
      if (note !== state.note) tell({ note });
      if (note) return;
      const apart = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
      // Neighbours must share part of the view, so that a still without floor can borrow their scale.
      if (shots.some(s => apart(s.heading, heading) < 21)) return;
      const k = 640 / Math.max(video.videoWidth, video.videoHeight);
      const w = Math.round(video.videoWidth * k), h = Math.round(video.videoHeight * k);
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(video, 0, 0, w, h);
      shots.push({ w, h, rgba: ctx.getImageData(0, 0, w, h).data.buffer, quat, longFov: field.longFov, heading });
      tell({ shots: shots.length });
      if (shots.length >= SECTORS) finish();
    }

    function ask(shot, id) {
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        worker.postMessage({ type: 'frame', id, w: shot.w, h: shot.h, rgba: shot.rgba }, [shot.rgba]);
      });
    }

    async function finish() {
      if (state.phase !== 'looking') return;
      if (shots.length < 2) { tell({ note: '向きを変えながら、もう少し見回して' }); return; }
      const mine = shots;
      tell({ phase: 'thinking', note: '' });
      try {
        await load();
        const frames = [];
        for (let i = 0; i < mine.length; i++) {
          tell({ note: `読み取っています ${i + 1}/${mine.length}` });
          const res = await ask(mine[i], i);
          if (shots !== mine) return; // cancelled meanwhile
          frames.push({ w: mine[i].w, h: mine[i].h, quat: mine[i].quat, longFov: mine[i].longFov, depth: res.depth, label: res.label });
        }
        apply(frames);
      } catch (_) {
        if (shots === mine) tell({ phase: 'idle', note: '読み取れませんでした。もう一度試してください' });
      }
    }

    function apply(frames) {
      const R = g.MagicRoom;
      const measured = R.heightFromCeiling(frames);
      if (measured && !field.shared) field.setPhoneHeight(measured);
      const room = R.buildRoom(frames, field.camPos, field.phoneHeight);
      if (!room.ok) {
        tell({ phase: 'idle', note: '床が足りませんでした。床が映るように、少し下へ向けて見回して' });
        return;
      }
      field.walls = field.walls.filter(w => w.src === 'finger').concat(room.walls);
      field.scanMeshes = room.fits.map(f => R.occluderMesh(frames[f.index], field.camPos, field.phoneHeight, f.fit));
      tell({ phase: 'done', note: '', result: { size: room.size, obstacles: room.obstacles, used: room.used, height: field.phoneHeight, measured: !!measured } });
    }

    return { start, finish, cancel, update, apply, state, SECTORS, get shots() { return shots.length; } };
  }

  g.MagicScan = { createScanner };
})(window);
