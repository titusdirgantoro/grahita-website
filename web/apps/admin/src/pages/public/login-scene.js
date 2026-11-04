// Animation ported from the supplied HTML; visual formulas preserved.
export function mountScene(THREE, lifecycle) {
 const addEventListener = lifecycle.onWindow;
 const requestAnimationFrame = lifecycle.frame;
  function SCENE(K){
    const { scene, camera, ptr, C, ease } = K;
    scene.fog = new THREE.Fog(0x0b0a26, 15, 34);
    scene.add(new THREE.AmbientLight(0x8a70ff, 0.55));
    const key = new THREE.DirectionalLight(0xffffff, 0.6); key.position.set(4, 8, 6); scene.add(key);
    const gold = new THREE.PointLight(C.yellow, 1.4, 16); scene.add(gold);

    const world = new THREE.Group(); scene.add(world);
    const grid = new THREE.GridHelper(46, 46, 0x6a3cc0, 0x241452);
    grid.material.transparent = true; grid.material.opacity = 0.42; grid.position.y = -3; world.add(grid);

    // proyektor di lantai + kerucut cahaya
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.65, 0.2, 48), new THREE.MeshStandardMaterial({ color:0x1d1046, metalness:.6, roughness:.35 }));
    pad.position.set(0, -3.05, -1.4); world.add(pad);
    const padRing = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.045, 10, 80), new THREE.MeshBasicMaterial({ color:C.yellow }));
    padRing.rotation.x = Math.PI / 2; padRing.position.set(0, -2.93, -1.4); padRing.material.transparent = true; padRing.material.opacity = .55; world.add(padRing);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 1.3, 5.6, 48, 1, true),
      new THREE.MeshBasicMaterial({ color:C.purple2, transparent:true, opacity:0.07, side:THREE.DoubleSide, depthWrite:false, blending:THREE.AdditiveBlending }));
    cone.position.set(0, -0.2, -1.4); world.add(cone);

    // panel dasbor (tekstur kanvas beranimasi, tanpa angka)
    function rr(g, x, y, w, h, r){ g.beginPath(); g.moveTo(x+r,y); g.lineTo(x+w-r,y); g.quadraticCurveTo(x+w,y,x+w,y+r); g.lineTo(x+w,y+h-r); g.quadraticCurveTo(x+w,y+h,x+w-r,y+h); g.lineTo(x+r,y+h); g.quadraticCurveTo(x,y+h,x,y+h-r); g.lineTo(x,y+r); g.quadraticCurveTo(x,y,x+r,y); g.closePath(); }
    const defs = [
      { kind:'line',  title:'Tren pesanan' },
      { kind:'bars',  title:'Laporan cabang' },
      { kind:'donut', title:'Katalog' },
      { kind:'map',   title:'Peta cabang' },
      { kind:'rows',  title:'Invoice' },
      { kind:'area',  title:'Ringkasan' }
    ];
    const mapDots = []; for (let i = 0; i < 70; i++) mapDots.push([Math.random(), Math.random()]);
    const panels = defs.map((d, k) => {
      const c = document.createElement('canvas'); c.width = 512; c.height = 320;
      const tex = new THREE.CanvasTexture(c); tex.anisotropy = 4;
      const mat = new THREE.MeshBasicMaterial({ map:tex, transparent:true, opacity:.94, side:THREE.DoubleSide, depthWrite:false });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 2.06), mat);
      world.add(mesh);
      const col = k % 3, row = Math.floor(k / 3), a = (col - 1) * 0.42, R = 8, CZ = 7;
      return { ...d, g:c.getContext('2d'), tex, mat, mesh, seed:k * 1.37, hover:0, spin:0, spinT:0,
               base:new THREE.Vector3(Math.sin(a) * R, (0.5 - row) * 2.4 + 0.55, CZ - Math.cos(a) * R), rotY:-a, dir:new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)) };
    });
    function draw(p, t){
      const g = p.g, W = 512, H = 320;
      g.clearRect(0, 0, W, H);
      rr(g, 4, 4, W - 8, H - 8, 22);
      g.fillStyle = 'rgba(36,18,86,.66)'; g.fill();
      g.lineWidth = 3; g.strokeStyle = p.hover > .3 ? 'rgba(254,219,3,.95)' : 'rgba(203,184,242,.5)'; g.stroke();
      g.fillStyle = '#fedb03'; g.beginPath(); g.arc(34, 38, 7, 0, 7); g.fill();
      g.fillStyle = '#efe9ff'; g.font = '600 23px "Plus Jakarta Sans Variable", system-ui, sans-serif'; g.fillText(p.title, 52, 46);
      g.fillStyle = 'rgba(203,184,242,.35)'; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(W - 74 + i * 20, 38, 5, 0, 7); g.fill(); }
      const x0 = 30, y0 = 78, w = W - 60, h = H - 108;
      if (p.kind === 'line' || p.kind === 'area') {
        g.strokeStyle = 'rgba(203,184,242,.14)'; g.lineWidth = 1;
        for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(x0, y0 + h * i / 4); g.lineTo(x0 + w, y0 + h * i / 4); g.stroke(); }
        g.beginPath();
        let lx = 0, ly = 0;
        for (let i = 0; i <= 44; i++) {
          const x = x0 + w * i / 44;
          const v = .5 + .26 * Math.sin(i * .42 + t * 1.5 + p.seed) + .12 * Math.sin(i * 1.3 - t * 2.2) + (p.kind === 'area' ? i / 44 * .15 - .08 : 0);
          const y = y0 + h * (1 - v);
          i ? g.lineTo(x, y) : g.moveTo(x, y); lx = x; ly = y;
        }
        if (p.kind === 'area') {
          g.lineTo(x0 + w, y0 + h); g.lineTo(x0, y0 + h); g.closePath();
          const grd = g.createLinearGradient(0, y0, 0, y0 + h); grd.addColorStop(0, 'rgba(254,219,3,.55)'); grd.addColorStop(1, 'rgba(254,219,3,0)');
          g.fillStyle = grd; g.fill();
        } else { g.strokeStyle = '#fedb03'; g.lineWidth = 4; g.lineJoin = 'round'; g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(lx, ly, 7, 0, 7); g.fill(); }
      } else if (p.kind === 'bars') {
        const n = 9, bw = w / n * .62;
        for (let i = 0; i < n; i++) {
          const v = .25 + .65 * Math.abs(Math.sin(i * 1.7 + t * 1.1 + p.seed));
          const x = x0 + i * w / n + (w / n - bw) / 2;
          g.fillStyle = i === n - 1 ? '#fedb03' : (i % 2 ? '#8f6bd9' : '#cbb8f2');
          rr(g, x, y0 + h * (1 - v), bw, h * v, 6); g.fill();
        }
      } else if (p.kind === 'donut') {
        const segs = [.34, .26, .22, .18], cols = ['#fedb03', '#6a3cc0', '#cbb8f2', '#8f6bd9'];
        let a = t * .6; const cx = x0 + 95, cy = y0 + h / 2;
        g.lineWidth = 30;
        segs.forEach((s, i) => { g.strokeStyle = cols[i]; g.beginPath(); g.arc(cx, cy, 74, a, a + s * Math.PI * 2 - .05); g.stroke(); a += s * Math.PI * 2; });
        cols.forEach((c, i) => { g.fillStyle = c; rr(g, x0 + 220, y0 + 22 + i * 44, 24, 24, 6); g.fill(); g.fillStyle = 'rgba(239,233,255,.35)'; rr(g, x0 + 258, y0 + 28 + i * 44, 150 - i * 22, 12, 6); g.fill(); });
      } else if (p.kind === 'map') {
        g.fillStyle = 'rgba(203,184,242,.35)';
        mapDots.forEach(d => { g.beginPath(); g.arc(x0 + d[0] * w, y0 + d[1] * h, 2.6, 0, 7); g.fill(); });
        const hub = [x0 + w * .3, y0 + h * .62];
        [[.08,.2],[.55,.35],[.72,.7],[.9,.45],[.45,.85],[.2,.9]].forEach((d, i) => {
          const x = x0 + d[0] * w, y = y0 + d[1] * h;
          g.strokeStyle = 'rgba(254,219,3,.45)'; g.lineWidth = 2; g.beginPath(); g.moveTo(hub[0], hub[1]); g.quadraticCurveTo((hub[0] + x) / 2, Math.min(hub[1], y) - 40, x, y); g.stroke();
          const f = (t * .8 + i * .17) % 1;
          g.strokeStyle = `rgba(254,219,3,${1 - f})`; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 6 + f * 16, 0, 7); g.stroke();
          g.fillStyle = '#fedb03'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill();
        });
        g.fillStyle = '#fff'; g.beginPath(); g.arc(hub[0], hub[1], 8, 0, 7); g.fill();
      } else if (p.kind === 'rows') {
        const hi = Math.floor(t * 1.1) % 5;
        for (let i = 0; i < 5; i++) {
          const y = y0 + 4 + i * 40;
          g.fillStyle = i === hi ? 'rgba(254,219,3,.22)' : 'rgba(239,233,255,.06)'; rr(g, x0, y, w, 32, 8); g.fill();
          g.fillStyle = 'rgba(239,233,255,.45)'; rr(g, x0 + 14, y + 11, 150 - (i % 3) * 25, 10, 5); g.fill();
          g.fillStyle = 'rgba(239,233,255,.25)'; rr(g, x0 + 230, y + 11, 90, 10, 5); g.fill();
          g.fillStyle = i <= hi ? '#fedb03' : 'rgba(203,184,242,.4)'; g.beginPath(); g.arc(x0 + w - 22, y + 16, 9, 0, 7); g.fill();
        }
      }
      p.tex.needsUpdate = true;
    }

    // partikel data naik
    const P = 320, pp = new Float32Array(P * 3), pv = new Float32Array(P), pc = new Float32Array(P * 3);
    const cy = new THREE.Color(C.yellow), cl = new THREE.Color(C.lav);
    for (let i = 0; i < P; i++) { pp[i*3] = (Math.random() - .5) * 26; pp[i*3+1] = -3 + Math.random() * 10; pp[i*3+2] = (Math.random() - .5) * 14 - 2; pv[i] = .2 + Math.random() * .5;
      const c = Math.random() < .5 ? cy : cl; pc[i*3] = c.r; pc[i*3+1] = c.g; pc[i*3+2] = c.b; }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3)); pg.setAttribute('color', new THREE.BufferAttribute(pc, 3));
    world.add(new THREE.Points(pg, new THREE.PointsMaterial({ size:.06, vertexColors:true, transparent:true, opacity:.7, depthWrite:false })));

    let frameN = 0;
    const look = new THREE.Vector3(), ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    return {
      resize(w, h, wide){ camera.fov = wide ? 40 : 56; world.position.x = wide ? -4.5 : 0; world.position.y = wide ? .35 : 3.4; world.scale.setScalar(wide ? .88 : .5); },
      click(){ panels.forEach((p, i) => p.spinT += Math.PI * 2); },
      login(){ panels.forEach((p, i) => setTimeout(() => p.spinT += Math.PI * 2, i * 90)); },
      update(t, dt, m){
        camera.position.set(ptr.sx * 1.4, 0.9 - ptr.sy * 1.1, 13.5);
        look.set(world.position.x * .45, .4 + world.position.y * .4, 0); camera.lookAt(look);
        world.rotation.set(ptr.sy * .14, ptr.sx * .5, 0);
        scene.updateMatrixWorld();
        const redraw = (frameN++ % 2) === 0;
        panels.forEach((p, i) => {
          const f = ptr.active ? Math.max(0, 1 - K.screenDist(p.mesh) / .2) : 0;
          p.hover += (f - p.hover) * Math.min(1, dt * 10);
          p.spin += (p.spinT - p.spin) * Math.min(1, dt * 3.5);
          const intro = ease((t - .2 - i * .1) / .9);
          p.mesh.position.copy(p.base).addScaledVector(p.dir, p.hover * 1.1 + (1 - intro) * -3);
          p.mesh.position.y += Math.sin(t * 1.1 + p.seed) * .12 * m;
          p.mesh.rotation.set(Math.sin(t * .7 + p.seed) * .04 * m, p.rotY + p.spin, 0);
          p.mesh.scale.setScalar(Math.max(.001, intro * (1 + p.hover * .08 + ptr.pulse * .04)));
          p.mat.opacity = .9 * intro + p.hover * .1;
          if (redraw || p.hover > .05) draw(p, t * (m || .0));
        });
        padRing.scale.setScalar(1 + Math.sin(t * 3) * .03 * m + ptr.pulse * .3);
        cone.material.opacity = .07 + ptr.pulse * .12 + Math.sin(t * 2) * .015 * m;
        for (let i = 0; i < P; i++) { pp[i*3+1] += pv[i] * dt * m * (1 + ptr.pulse * 4); if (pp[i*3+1] > 7) pp[i*3+1] = -3; }
        pg.attributes.position.needsUpdate = true;
        ndc.set(ptr.sx, -ptr.sy); ray.setFromCamera(ndc, camera);
        gold.position.copy(ray.ray.at(9, look.clone()));
        gold.intensity = (ptr.active ? 1.4 : .6) + ptr.pulse * 2;
      }
    };
  }


  /* =========================================================
     THREE.JS — kerangka bersama
     ========================================================= */
  (function(){
    const canvas = document.getElementById('scene');
    if (typeof THREE === 'undefined') { document.documentElement.classList.add('no-webgl'); return; }
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:true, powerPreference:'high-performance' }); }
    catch (e) { document.documentElement.classList.add('no-webgl'); return; }
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene(); lifecycle.manageScene(scene, renderer);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 120);
    const ptr = { x:0, y:0, sx:0, sy:0, active:false, pulse:0 };
    addEventListener('pointermove', e => { ptr.x = e.clientX / innerWidth * 2 - 1; ptr.y = e.clientY / innerHeight * 2 - 1; ptr.active = true; }, { passive:true });
    lifecycle.onDocument('pointerleave', () => ptr.active = false);
    addEventListener('blur', () => ptr.active = false);
    const tmp = new THREE.Vector3();
    const K = {
      scene, camera, renderer, ptr, reduceMotion, wide:true,
      C:{ yellow:0xfedb03, yellowDeep:0xe0b800, purple:0x4d2980, purple2:0x6a3cc0, lav:0xcbb8f2 },
      ease: t => 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 3),
      now: () => performance.now() / 1000,
      screenDist(obj){ obj.getWorldPosition(tmp); tmp.project(camera); return Math.hypot((tmp.x - ptr.x) * camera.aspect, tmp.y + ptr.y); },
      screenPos(obj, out){ obj.getWorldPosition(out); return out.project(camera); },
      radialTex(rgb, a0){
        const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
        const grd = g.createRadialGradient(128,128,6,128,128,128);
        grd.addColorStop(0,`rgba(${rgb},${a0})`); grd.addColorStop(.5,`rgba(${rgb},${a0*.35})`); grd.addColorStop(1,`rgba(${rgb},0)`);
        g.fillStyle = grd; g.fillRect(0,0,256,256); return new THREE.CanvasTexture(c);
      },
      markTex: null
    };
    K.markTex = new THREE.TextureLoader().load('/holographic/login-image-1.png'); K.markTex.anisotropy = 4; lifecycle.onCleanup(() => K.markTex.dispose());
    const S = SCENE(K);
    function resize(){
      const w = innerWidth, h = innerHeight;
      renderer.setSize(w, h, false); camera.aspect = w / h; K.wide = w > 980;
      if (S.resize) S.resize(w, h, K.wide);
      camera.updateProjectionMatrix();
    }
    addEventListener('resize', resize); resize();
    addEventListener('pointerdown', e => { if (e.target.closest('.card, a, button, input, label')) return; ptr.pulse = 1; if (S.click) S.click(); });
    addEventListener('grahita:login', () => { ptr.pulse = 1; if (S.login) S.login(); });
    addEventListener('grahita:key', () => { if (S.key) S.key(); });
    const clock = new THREE.Clock();
    let lastT = 0, running = true;
    function frame(){
      const t = reduceMotion ? 20 : clock.getElapsedTime(), m = reduceMotion ? 0 : 1;
      const dt = reduceMotion ? 0.016 : Math.min(Math.max(t - lastT, 0), 0.05); lastT = t;
      const k = 1 - Math.pow(0.0006, dt);
      const tx = ptr.active ? ptr.x : 0, ty = ptr.active ? ptr.y : 0;
      ptr.sx += (tx - ptr.sx) * k; ptr.sy += (ty - ptr.sy) * k;
      ptr.pulse *= Math.pow(0.05, dt);
      S.update(t, dt, m);
      renderer.render(scene, camera);
    }
    function loop(){ if (!running) return; frame(); requestAnimationFrame(loop); }
    lifecycle.onDocument('visibilitychange', () => {
      if (document.hidden) running = false;
      else if (!running) { running = true; lastT = clock.getElapsedTime(); requestAnimationFrame(loop); }
    });
    requestAnimationFrame(() => { canvas.classList.add('ready'); loop(); });
  })();
  
}
