// Three.js 3D scenes: hero graduation cap + data ring, profile orb, MBA analytics chart.
// Loaded as a classic script (works from file://); Three.js comes in via the import map.
(async () => {
const THREE = await import('three');
const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const GOLD = 0xf2c46d, TEAL = 0x4fd1c5, NAVY = 0x18213d;
const mouse = { x: 0, y: 0 };
addEventListener('pointermove', e => {
  mouse.x = (e.clientX / innerWidth) * 2 - 1;
  mouse.y = (e.clientY / innerHeight) * 2 - 1;
}, { passive: true });

const ease = x => 1 - Math.pow(1 - x, 3);
const easeInOut = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const gold = (o = {}) => new THREE.MeshStandardMaterial({ color: GOLD, metalness: 0.9, roughness: 0.25, ...o });

/* ---------- helpers: pointer tracking + drag-to-spin with inertia ---------- */
function pointerOn(canvas) {
  const p = { ndc: new THREE.Vector2(9, 9), inside: false };
  canvas.addEventListener('pointermove', e => {
    const r = canvas.getBoundingClientRect();
    p.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    p.inside = true;
  });
  canvas.addEventListener('pointerleave', () => { p.inside = false; p.ndc.set(9, 9); });
  return p;
}
function dragSpin(canvas) {
  const st = { rx: 0, ry: 0, vx: 0, vy: 0, dragging: false, moved: 0, lx: 0, ly: 0 };
  canvas.addEventListener('pointerdown', e => { st.dragging = true; st.moved = 0; st.lx = e.clientX; st.ly = e.clientY; });
  const stop = () => (st.dragging = false);
  addEventListener('pointerup', stop); addEventListener('pointercancel', stop);
  addEventListener('pointermove', e => {
    if (!st.dragging) return;
    const dx = e.clientX - st.lx, dy = e.clientY - st.ly;
    st.lx = e.clientX; st.ly = e.clientY; st.moved += Math.abs(dx) + Math.abs(dy);
    st.vy = dx * 0.006; st.vx = dy * 0.004;
  });
  st.step = () => {
    st.ry += st.vy; st.rx = clamp(st.rx + st.vx, -0.6, 0.6);
    st.vy *= 0.93; st.vx *= 0.85;
    if (!st.dragging) st.rx *= 0.96; // tilt springs back
  };
  return st;
}

/* ---------- scene registry ---------- */
const scenes = [];
function addScene(canvas, setup) {
  if (!canvas) return;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  const s = { canvas, renderer, scene, camera, visible: false, onResize: null, w: 1, h: 1 };
  s.update = setup(s);
  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    s.w = w; s.h = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    s.onResize && s.onResize(w, h);
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  new IntersectionObserver(([e]) => (s.visible = e.isIntersecting)).observe(canvas);
  scenes.push(s);
}

/* ================= HERO ================= */
addScene(document.getElementById('hero3d'), s => {
  const { scene, camera, canvas } = s;
  camera.position.set(0, 0.6, 9);

  scene.add(new THREE.AmbientLight(0xffffff, 0.35));
  const key = new THREE.DirectionalLight(0xfff1d6, 2.2); key.position.set(4, 6, 5); scene.add(key);
  const rim = new THREE.PointLight(TEAL, 40, 20); rim.position.set(-5, -1, 3); scene.add(rim);

  const root = new THREE.Group(); scene.add(root);
  const spin = new THREE.Group(); root.add(spin);

  // Mortarboard
  const cap = new THREE.Group();
  const capMat = new THREE.MeshStandardMaterial({ color: NAVY, metalness: 0.35, roughness: 0.35, emissive: GOLD, emissiveIntensity: 0 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.09, 2.6), capMat); board.position.y = 0.32;
  const skull = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.02, 0.6, 64), capMat);
  const band = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.035, 12, 80), gold()); band.rotation.x = Math.PI / 2; band.position.y = -0.29;
  const button = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 24), gold()); button.position.y = 0.4;
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.22, 8), gold()); cord.rotation.z = Math.PI / 2; cord.position.set(0.62, 0.39, 0);
  const swing = new THREE.Group(); swing.position.set(1.24, 0.38, 0);
  const hang = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.75, 8), gold()); hang.position.y = -0.37;
  const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.45, 20), gold({ roughness: 0.5 })); tassel.position.y = -0.9;
  swing.add(hang, tassel);
  cap.add(board, skull, band, button, cord, swing);
  spin.add(cap);

  // Ring of animated bar-chart columns
  const ring = new THREE.Group(); ring.position.y = -1.3; spin.add(ring);
  const bars = [], N = 18, R = 3.1;
  const barGeo = new THREE.BoxGeometry(0.22, 1, 0.22); barGeo.translate(0, 0.5, 0);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const col = new THREE.Color(TEAL).lerp(new THREE.Color(GOLD), (Math.sin(a) + 1) / 2);
    const m = new THREE.Mesh(barGeo, new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.35, metalness: 0.5, roughness: 0.3 }));
    m.position.set(Math.cos(a) * R, 0, Math.sin(a) * R);
    m.userData = { phase: i * 0.6, boost: 0 };
    ring.add(m); bars.push(m);
  }
  const orbit = new THREE.Mesh(new THREE.TorusGeometry(R, 0.012, 8, 160), new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.45 }));
  orbit.rotation.x = Math.PI / 2; ring.add(orbit);
  const orbit2 = new THREE.Mesh(orbit.geometry, new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.18 }));
  orbit2.rotation.x = Math.PI / 2; orbit2.scale.setScalar(1.25); ring.add(orbit2);
  const OUTER = R * 1.25 + 0.2;

  // Floating data nodes (around the cap only, so they never cover the text)
  const nodes = [];
  for (let i = 0; i < 7; i++) {
    const n = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14 + Math.random() * 0.12, 0),
      new THREE.MeshStandardMaterial({ color: i % 2 ? GOLD : TEAL, wireframe: true }));
    const a = (i / 7) * Math.PI * 2;
    n.position.set(Math.cos(a) * 2.2, 1 + Math.sin(i * 1.7) * 1.2, Math.sin(a) * 2.2);
    n.userData = { base: n.position.y, sp: 0.5 + Math.random() };
    spin.add(n); nodes.push(n);
  }

  // Background particles
  const P = 1100, pos = new Float32Array(P * 3);
  for (let i = 0; i < P; i++) {
    const r = 6 + Math.random() * 10, t = Math.random() * Math.PI * 2, p = Math.acos(2 * Math.random() - 1);
    pos.set([r * Math.sin(p) * Math.cos(t), r * Math.cos(p) * 0.6, r * Math.sin(p) * Math.sin(t) - 6], i * 3);
  }
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffe2a8, size: 0.03, transparent: true, opacity: 0.6 }));
  scene.add(stars);

  // Confetti burst (on cap click)
  const C = 260, cpos = new Float32Array(C * 3), ccol = new Float32Array(C * 3), cvel = [];
  const palette = [new THREE.Color(GOLD), new THREE.Color(TEAL), new THREE.Color(0xffffff)];
  for (let i = 0; i < C; i++) { cvel.push(new THREE.Vector3()); palette[i % 3].toArray(ccol, i * 3); }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.BufferAttribute(cpos, 3));
  cg.setAttribute('color', new THREE.BufferAttribute(ccol, 3));
  const confetti = new THREE.Points(cg, new THREE.PointsMaterial({ size: 0.08, vertexColors: true, transparent: true, opacity: 0 }));
  root.add(confetti);
  let confT = 99, tossT = 99;
  function burst() {
    confT = 0;
    for (let i = 0; i < C; i++) {
      cpos.set([0, 0.6, 0], i * 3);
      const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 4;
      cvel[i].set(Math.cos(a) * sp, 3 + Math.random() * 5, Math.sin(a) * sp);
    }
    cg.attributes.position.needsUpdate = true;
  }

  // Layout: keep the 3D group inside the right part of the screen, clear of the text
  s.onResize = (w, h) => {
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
    const halfW = halfH * camera.aspect;
    if (w / h > 1.1) {
      const sc = Math.min(1, (halfW * 0.4) / OUTER, (halfH * 0.75) / OUTER);
      root.scale.setScalar(sc);
      root.position.set(halfW * 0.56, 0.1, 0);
    } else {
      const sc = Math.min(0.75, (halfW * 0.8) / OUTER);
      root.scale.setScalar(sc);
      root.position.set(0, halfH * 0.42, 0);
    }
  };

  const drag = dragSpin(canvas);
  const ptr = pointerOn(canvas);
  const ray = new THREE.Raycaster();
  let capGlow = 0;
  canvas.addEventListener('click', () => {
    if (drag.moved > 6) return;
    ray.setFromCamera(ptr.ndc, camera);
    if (ray.intersectObject(cap, true).length && tossT > 1.3) { tossT = 0; burst(); }
  });

  return (t, dt) => {
    drag.step();
    const sy = scrollY / innerHeight;

    // hover detection
    let capHit = false, barHit = null;
    if (ptr.inside) {
      ray.setFromCamera(ptr.ndc, camera);
      capHit = ray.intersectObject(cap, true).length > 0;
      barHit = capHit ? null : (ray.intersectObjects(bars, false)[0] || null);
    }
    canvas.style.cursor = capHit || barHit ? 'pointer' : drag.dragging ? 'grabbing' : 'grab';
    capGlow += ((capHit ? 1 : 0) - capGlow) * 0.12;
    capMat.emissiveIntensity = capGlow * 0.3;

    // graduation toss
    tossT += dt;
    const tp = Math.min(tossT / 1.3, 1);
    const jump = tossT < 1.3 ? Math.sin(Math.PI * tp) * 2.4 : 0;
    const flip = tossT < 1.3 ? easeInOut(tp) * Math.PI * 2 : 0;

    cap.position.y = Math.sin(t * 1.1) * 0.15 + jump;
    cap.rotation.set(0.38 + mouse.y * 0.15 + flip, 0.6 + t * 0.35 + mouse.x * 0.4, -0.08);
    cap.scale.setScalar(1 + capGlow * 0.06);
    swing.rotation.z = Math.sin(t * 2.2) * 0.18 + (tossT < 1.3 ? Math.sin(tossT * 14) * 0.5 : 0);
    swing.rotation.x = Math.cos(t * 1.7) * 0.1;

    spin.rotation.y = drag.ry;
    spin.rotation.x = drag.rx;
    ring.rotation.y = -t * 0.18 - sy * 1.5;

    bars.forEach(b => {
      b.userData.boost += ((barHit && barHit.object === b ? 1 : 0) - b.userData.boost) * 0.12;
      b.scale.y = 0.35 + (Math.sin(t * 1.6 + b.userData.phase) + 1) * 0.65 + b.userData.boost * 1.4;
      b.material.emissiveIntensity = 0.35 + b.userData.boost * 1.5;
    });
    nodes.forEach(n => { n.rotation.x += 0.01 * n.userData.sp; n.rotation.y += 0.013; n.position.y = n.userData.base + Math.sin(t * n.userData.sp) * 0.25; });

    confT += dt;
    if (confT < 2.6) {
      for (let i = 0; i < C; i++) {
        cvel[i].y -= 7 * dt; cvel[i].multiplyScalar(0.985);
        cpos[i * 3] += cvel[i].x * dt; cpos[i * 3 + 1] += cvel[i].y * dt; cpos[i * 3 + 2] += cvel[i].z * dt;
      }
      cg.attributes.position.needsUpdate = true;
    }
    confetti.material.opacity = confT < 2.6 ? 1 - confT / 2.6 : 0;

    stars.rotation.y = t * 0.02;
    camera.position.x += (mouse.x * 0.6 - camera.position.x) * 0.04;
    camera.position.y += (0.6 - mouse.y * 0.4 - camera.position.y) * 0.04;
    camera.lookAt(0, 0, 0);
    root.position.z = -sy * 2;
  };
});

/* ================= PROFILE ORB ================= */
addScene(document.getElementById('orb3d'), s => {
  const { scene, camera, canvas } = s;
  camera.position.set(0, 0, 7.2);
  scene.add(new THREE.AmbientLight(0xffffff, 0.4));
  const l = new THREE.PointLight(GOLD, 60, 30); l.position.set(3, 3, 4); scene.add(l);
  const l2 = new THREE.PointLight(TEAL, 40, 30); l2.position.set(-4, -2, 3); scene.add(l2);

  const orb = new THREE.Group(); scene.add(orb);
  const coreMat = new THREE.MeshPhysicalMaterial({ color: 0x1c2648, metalness: 0.2, roughness: 0.1, clearcoat: 1, emissive: GOLD, emissiveIntensity: 0 });
  const core = new THREE.Mesh(new THREE.SphereGeometry(1.25, 64, 64), coreMat);
  const shellMat = new THREE.MeshBasicMaterial({ color: GOLD, wireframe: true, transparent: true, opacity: 0.35 });
  const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(1.75, 1), shellMat);
  orb.add(core, shell);

  const rings = [];
  [[2.3, 0.3, 0, GOLD], [2.6, -0.9, 0.6, TEAL], [2.9, 1.2, -0.4, 0xffffff]].forEach(([r, rx, rz, c], i) => {
    const g = new THREE.Group(); g.rotation.set(rx, 0, rz);
    g.add(new THREE.Mesh(new THREE.TorusGeometry(r, 0.012, 8, 200), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.5 })));
    const sat = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 24), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.8 }));
    g.add(sat);
    g.userData = { r, speed: 0.5 + i * 0.25, ang: i * 2 };
    orb.add(g); rings.push(g);
  });

  const drag = dragSpin(canvas);
  const ptr = pointerOn(canvas);
  const ray = new THREE.Raycaster();
  let hover = 0, boost = 0, pulse = 0, hueT = 0;
  canvas.addEventListener('click', () => { if (drag.moved < 6) { boost = 6; pulse = 1; hueT += 1; } });

  return (t, dt) => {
    drag.step();
    let hit = false;
    if (ptr.inside) { ray.setFromCamera(ptr.ndc, camera); hit = ray.intersectObject(shell).length > 0; }
    canvas.style.cursor = hit ? 'pointer' : drag.dragging ? 'grabbing' : 'grab';
    hover += ((hit ? 1 : 0) - hover) * 0.1;
    boost *= 0.95; pulse *= 0.92;

    shell.rotation.y = t * 0.25; shell.rotation.x = t * 0.12;
    shell.scale.setScalar(1 + hover * 0.12 + pulse * 0.25);
    shellMat.opacity = 0.35 + hover * 0.3;
    shellMat.color.setHex(hueT % 2 ? TEAL : GOLD);
    coreMat.emissiveIntensity = hover * 0.15 + pulse * 0.5;
    core.scale.setScalar(1 + Math.sin(t * 2) * 0.02);

    rings.forEach(g => {
      g.userData.ang += dt * g.userData.speed * (1 + hover * 1.5 + boost);
      g.children[1].position.set(Math.cos(g.userData.ang) * g.userData.r, Math.sin(g.userData.ang) * g.userData.r, 0);
    });
    orb.rotation.y += ((mouse.x * 0.5 + drag.ry) - orb.rotation.y) * 0.08;
    orb.rotation.x += ((mouse.y * 0.3 + drag.rx) - orb.rotation.x) * 0.08;
  };
});

/* ================= MBA ANALYTICS CHART ================= */
addScene(document.getElementById('mba3d'), s => {
  const { scene, camera, canvas } = s;
  camera.position.set(5.5, 4.2, 8.5);
  camera.lookAt(0, 1.4, 0);
  scene.add(new THREE.AmbientLight(0xffffff, 0.4));
  const d = new THREE.DirectionalLight(0xffffff, 2); d.position.set(3, 8, 6); scene.add(d);
  const p = new THREE.PointLight(TEAL, 30, 20); p.position.set(-4, 2, 2); scene.add(p);

  const chart = new THREE.Group(); scene.add(chart);
  const grid = new THREE.GridHelper(8, 16, GOLD, 0x334066);
  grid.material.transparent = true; grid.material.opacity = 0.35; chart.add(grid);

  const LABELS = ['Market Research', 'Consumer Insight', 'Data Analysis', 'Branding', 'Strategy', 'Growth'];
  const H = [1.0, 1.6, 1.35, 2.2, 2.75, 3.5];
  const bars = H.map((h, i) => {
    const geo = new THREE.BoxGeometry(0.62, 1, 0.62); geo.translate(0, 0.5, 0);
    const col = new THREE.Color(TEAL).lerp(new THREE.Color(GOLD), i / (H.length - 1));
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: col, metalness: 0.55, roughness: 0.25, emissive: col, emissiveIntensity: 0.15 }));
    m.position.x = -2.5 + i; m.scale.y = 0.001; m.userData = { i, boost: 0 };
    chart.add(m); return m;
  });

  const pts = H.map((h, i) => new THREE.Vector3(-2.5 + i, h + 0.45, 0));
  const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 0.045, 10, false),
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: GOLD, emissiveIntensity: 0.9 }));
  const tubeCount = tube.geometry.index.count; tube.geometry.setDrawRange(0, 0); chart.add(tube);
  const dots = pts.map(v => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 20), gold({ emissive: GOLD, emissiveIntensity: 0.6 })); m.position.copy(v); m.scale.setScalar(0.001); chart.add(m); return m; });
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.36, 20), gold({ emissive: GOLD, emissiveIntensity: 0.5 }));
  arrow.position.copy(pts[pts.length - 1]).add(new THREE.Vector3(0.2, 0.25, 0)); arrow.rotation.z = -0.6; arrow.scale.setScalar(0.001); chart.add(arrow);

  // Donut whose slices pop out on hover
  const donut = new THREE.Group(); donut.position.set(-2.4, 3.4, -1.4); scene.add(donut);
  const slices = [];
  let a0 = 0;
  [[0.42, GOLD], [0.33, TEAL], [0.25, 0x8892b0]].forEach(([f, c]) => {
    const arc = f * Math.PI * 2 - 0.06;
    const seg = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.2, 20, 80, arc), new THREE.MeshStandardMaterial({ color: c, metalness: 0.5, roughness: 0.3, emissive: c, emissiveIntensity: 0 }));
    seg.rotation.z = a0; seg.userData = { mid: a0 + arc / 2, boost: 0 };
    a0 += f * Math.PI * 2; donut.add(seg); slices.push(seg);
  });

  // Tooltip + replay
  const wrap = canvas.parentElement;
  const tip = document.createElement('div'); tip.className = 'chart-tip'; wrap.appendChild(tip);
  let progress = 0;
  wrap.querySelector('.replay')?.addEventListener('click', () => (progress = 0));

  const drag = dragSpin(canvas);
  const ptr = pointerOn(canvas);
  const ray = new THREE.Raycaster();
  const v = new THREE.Vector3();

  return (t, dt) => {
    drag.step();
    if (progress < 1) progress = Math.min(1, progress + dt * (reduced ? 10 : 0.45));

    let hitBar = null, hitSlice = null;
    if (ptr.inside) {
      ray.setFromCamera(ptr.ndc, camera);
      hitBar = ray.intersectObjects(bars, false)[0]?.object || null;
      if (!hitBar) hitSlice = ray.intersectObjects(slices, false)[0]?.object || null;
    }
    canvas.style.cursor = hitBar || hitSlice ? 'pointer' : drag.dragging ? 'grabbing' : 'grab';

    bars.forEach((b, i) => {
      b.userData.boost += ((b === hitBar ? 1 : 0) - b.userData.boost) * 0.15;
      const local = ease(clamp(progress * 1.6 - i * 0.1, 0, 1));
      b.scale.y = Math.max(0.001, H[i] * local * (1 + Math.sin(t * 2 + i) * 0.025) + b.userData.boost * 0.35);
      b.scale.x = b.scale.z = 1 + b.userData.boost * 0.12;
      b.material.emissiveIntensity = 0.15 + b.userData.boost * 0.8 - (hitBar && b !== hitBar ? 0.1 : 0);
    });
    const lp = ease(clamp(progress * 1.4 - 0.3, 0, 1));
    tube.geometry.setDrawRange(0, Math.floor((tubeCount * lp) / 3) * 3);
    dots.forEach((dd, i) => dd.scale.setScalar(lp * pts.length > i ? 1 + Math.sin(t * 3 + i) * 0.15 : 0.001));
    arrow.scale.setScalar(lp > 0.97 ? 1 : 0.001);

    chart.rotation.y = Math.sin(t * 0.3) * 0.3 + mouse.x * 0.15 + drag.ry;
    chart.rotation.x = drag.rx * 0.5;

    slices.forEach(sl => {
      sl.userData.boost += ((sl === hitSlice ? 1 : 0) - sl.userData.boost) * 0.15;
      const o = sl.userData.boost * 0.25;
      sl.position.set(Math.cos(sl.userData.mid) * o, Math.sin(sl.userData.mid) * o, 0);
      sl.material.emissiveIntensity = sl.userData.boost * 0.5;
    });
    donut.rotation.x = 0.9 + Math.sin(t * 0.8) * 0.1;
    donut.rotation.y = hitSlice ? donut.rotation.y : donut.rotation.y + dt * 0.6;
    donut.position.y = 3.4 + Math.sin(t * 1.2) * 0.12;

    // tooltip follows the hovered bar
    if (hitBar) {
      hitBar.getWorldPosition(v); v.y += hitBar.scale.y + 0.25; v.project(camera);
      tip.innerHTML = `<b>${LABELS[hitBar.userData.i]}</b><span>MBA focus area</span>`;
      tip.style.transform = `translate(${(v.x + 1) / 2 * s.w}px, ${(1 - v.y) / 2 * s.h}px) translate(-50%, -110%)`;
      tip.classList.add('show');
    } else tip.classList.remove('show');
  };
});

/* ================= SUIT: tailor's mannequin that "suits up" ================= */
addScene(document.getElementById('suit3d'), s => {
  const { scene, camera, canvas } = s;
  camera.position.set(0, -0.2, 8.4);
  camera.lookAt(0, -0.55, 0);
  scene.add(new THREE.AmbientLight(0xffffff, 0.45));
  const keyL = new THREE.DirectionalLight(0xfff0d8, 2.4); keyL.position.set(3, 5, 6); scene.add(keyL);
  const rimL = new THREE.PointLight(TEAL, 40, 20); rimL.position.set(-4, 2, -3); scene.add(rimL);
  const fillL = new THREE.PointLight(GOLD, 18, 20); fillL.position.set(4, -1, 3); scene.add(fillL);

  const smooth = (e0, e1, x) => { const k = clamp((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k); };
  const easeOutBack = x => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };

  // Torso profile (radius, height) of the dress form
  const samp = new THREE.SplineCurve([
    new THREE.Vector2(0.92, -1.6), new THREE.Vector2(0.86, -1.1), new THREE.Vector2(0.78, -0.55),
    new THREE.Vector2(0.86, 0.0), new THREE.Vector2(0.98, 0.45), new THREE.Vector2(1.02, 0.85),
    new THREE.Vector2(0.9, 1.12), new THREE.Vector2(0.55, 1.32), new THREE.Vector2(0.3, 1.42)
  ]).getPoints(240);
  const rAt = y => {
    for (let i = 1; i < samp.length; i++) if (samp[i].y >= y) {
      const a = samp[i - 1], b = samp[i], k = (y - a.y) / ((b.y - a.y) || 1);
      return a.x + (b.x - a.x) * k;
    }
    return samp[samp.length - 1].x;
  };
  // Builds a curved fabric panel wrapped around the torso between two angles
  function panel(y0, y1, phiA, phiB, rOff, NY = 70, NP = 40) {
    const pos = [], idx = [];
    for (let j = 0; j <= NY; j++) {
      const y = y0 + (y1 - y0) * j / NY, a = phiA(y), b = phiB(y), r = rAt(y) + rOff(y);
      for (let i = 0; i <= NP; i++) { const ph = a + (b - a) * i / NP; pos.push(Math.sin(ph) * r, y, Math.cos(ph) * r); }
    }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NP; i++) {
      const a = j * (NP + 1) + i, b = a + NP + 1; idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  }

  const fig = new THREE.Group(); scene.add(fig);
  const body = new THREE.Group(); body.scale.set(1, 1, 0.68); fig.add(body);

  // Dress form: shirt, neck, finial, stand
  const shirtMat = new THREE.MeshPhysicalMaterial({ color: 0xf4f1ea, roughness: 0.55, sheen: 0.5, sheenColor: 0xffffff });
  body.add(new THREE.Mesh(new THREE.LatheGeometry(samp.map(p => new THREE.Vector2(p.x * 0.985, p.y)), 72), shirtMat));
  const collarOff = y => 0.03;
  body.add(new THREE.Mesh(panel(1.2, 1.46, () => 0.06, () => 0.62, collarOff, 10, 12), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.5, side: THREE.DoubleSide })));
  body.add(new THREE.Mesh(panel(1.2, 1.46, () => -0.62, () => -0.06, collarOff, 10, 12), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.5, side: THREE.DoubleSide })));
  const linen = new THREE.MeshStandardMaterial({ color: 0xe6d8bf, roughness: 0.8 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.45, metalness: 0.1 });
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.45, 40), linen); neck.position.y = 1.6; body.add(neck);
  const neckCap = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.27, 0.08, 40), wood); neckCap.position.y = 1.86; body.add(neckCap);
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.08, 24, 24), gold()); finial.position.y = 1.96; fig.add(finial);
  const hipPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.93, 0.93, 0.06, 64), wood); hipPlate.position.y = -1.62; body.add(hipPlate);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.45, 16), gold()); pole.position.y = -2.35; fig.add(pole);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.82, 0.1, 64), wood); base.position.y = -3.1; fig.add(base);

  // Blazer
  const blazerMat = new THREE.MeshPhysicalMaterial({ color: 0x1d2b4f, roughness: 0.72, sheen: 0.7, sheenRoughness: 0.5, sheenColor: 0x8899cc, side: THREE.DoubleSide });
  const lapelMat = new THREE.MeshPhysicalMaterial({ color: 0x15203b, roughness: 0.3, sheen: 1, sheenColor: 0xffffff, side: THREE.DoubleSide });
  const gap = y => (y < -0.4 ? 0.03 + smooth(-0.4, -1.45, y) * 0.35 : 0.03 + smooth(-0.4, 1.2, y) * 0.62);
  const bOff = y => 0.05 + smooth(1.1, 1.36, y) * 0.05;
  const lapW = y => {
    const k = clamp((y + 0.4) / 1.72, 0, 1);
    return (0.04 + 0.36 * Math.sin(Math.PI * Math.pow(k, 0.9))) * (k > 0.8 && k < 0.87 ? 0.5 : 1);
  };
  const lOff = y => bOff(y) + 0.025 + lapW(y) * 0.06;

  function makeHalf(sign) {
    const h = new THREE.Group();
    const A = sign > 0 ? gap : y => -Math.PI, B = sign > 0 ? () => Math.PI : y => -gap(y);
    h.add(new THREE.Mesh(panel(-1.45, 1.36, A, B, bOff), blazerMat));
    const LA = sign > 0 ? gap : y => -gap(y) - lapW(y), LB = sign > 0 ? y => gap(y) + lapW(y) : y => -gap(y);
    h.add(new THREE.Mesh(panel(-0.4, 1.32, LA, LB, lOff, 60, 8), lapelMat));
    // sleeve + shoulder + shirt cuff
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.25, 2.2, 32), blazerMat);
    sleeve.position.set(sign * 1.12, -0.05, 0); sleeve.rotation.z = sign * 0.07; h.add(sleeve);
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.27, 32, 24), blazerMat);
    shoulder.position.set(sign * 1.06, 0.95, 0); shoulder.scale.set(1, 0.8, 1); h.add(shoulder);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 32), shirtMat);
    cuff.position.set(sign * 1.2, -1.18, 0); cuff.rotation.z = sign * 0.07; h.add(cuff);
    body.add(h);
    return h;
  }
  const right = makeHalf(1), left = makeHalf(-1);

  // Accessories: buttons, pocket square, lapel pin
  const pops = [];
  [-0.45, -0.85].forEach(y => {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.04, 24), gold({ roughness: 0.3 }));
    b.rotation.x = Math.PI / 2; b.position.set(0, y, rAt(y) + 0.1); body.add(b); pops.push(b);
  });
  const php = -0.9, phy = 0.22, phr = rAt(phy) + 0.07;
  const pocket = new THREE.Group(); pocket.position.set(Math.sin(php) * phr, phy, Math.cos(php) * phr); pocket.rotation.y = php;
  const welt = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.03), lapelMat);
  const square = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.2, 3), new THREE.MeshPhysicalMaterial({ color: GOLD, roughness: 0.35, sheen: 1, sheenColor: 0xffffff }));
  square.position.y = 0.1; square.rotation.y = 0.5;
  const square2 = square.clone(); square2.position.set(0.1, 0.08, 0); square2.scale.setScalar(0.75);
  pocket.add(welt, square, square2); left.add(pocket); pops.push(pocket);
  const pinY = 0.72, pinP = gap(pinY) + 0.14, pinR = rAt(pinY) + 0.12;
  const pin = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.018, 12, 32), gold());
  pin.position.set(Math.sin(pinP) * pinR, pinY, Math.cos(pinP) * pinR); pin.rotation.y = pinP; right.add(pin); pops.push(pin);

  // Gold "tailoring" scan ring + spiral sparkles
  const scan = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.015, 8, 120), new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0 }));
  scan.rotation.x = Math.PI / 2; fig.add(scan);
  const SP = 140, spPos = new Float32Array(SP * 3);
  for (let i = 0; i < SP; i++) { const k = i / SP, a = k * Math.PI * 10; spPos.set([Math.cos(a) * 1.8, -2.8 + k * 4.8, Math.sin(a) * 1.8], i * 3); }
  const spG = new THREE.BufferGeometry(); spG.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
  const sparkles = new THREE.Points(spG, new THREE.PointsMaterial({ color: 0xffe2a8, size: 0.05, transparent: true, opacity: 0.55 }));
  fig.add(sparkles);

  // Interaction: colour swatches, replay, drag, hover
  const target = new THREE.Color(0x1d2b4f);
  document.querySelectorAll('.swatch').forEach(b => b.addEventListener('click', () => {
    target.set(b.dataset.color);
    document.querySelectorAll('.swatch').forEach(x => x.classList.toggle('active', x === b));
  }));
  let suitT = 0;
  const replay = () => (suitT = 0);
  canvas.parentElement.querySelector('.suit-replay')?.addEventListener('click', replay);
  const drag = dragSpin(canvas);
  const ptr = pointerOn(canvas);
  const ray = new THREE.Raycaster();
  canvas.addEventListener('click', () => { if (drag.moved < 6 && suitT > 2.4) replay(); });
  let hover = 0;

  return (t, dt) => {
    drag.step();
    suitT += reduced ? 10 : dt;

    // halves fly in from the sides and wrap closed
    const e1 = easeOutBack(clamp(suitT / 1.3, 0, 1));
    const off = 1 - e1;
    right.position.set(off * 4.2, off * 0.6, 0); right.rotation.y = off * 1.3;
    left.position.set(-off * 4.2, off * 0.6, 0); left.rotation.y = -off * 1.3;
    pops.forEach((m, i) => m.scale.setScalar(Math.max(0.001, easeOutBack(clamp((suitT - 1.25 - i * 0.18) / 0.45, 0, 1)))));

    const sp = clamp((suitT - 0.2) / 1.6, 0, 1);
    scan.position.y = 1.7 - sp * 3.4;
    scan.material.opacity = Math.sin(sp * Math.PI) * 0.9;
    scan.scale.setScalar(rAt(clamp(scan.position.y, -1.6, 1.42)) / 1.45 + 0.35);
    sparkles.rotation.y = t * 0.4;

    blazerMat.color.lerp(target, 0.08);
    lapelMat.color.copy(blazerMat.color).multiplyScalar(0.72);

    let hit = false;
    if (ptr.inside) { ray.setFromCamera(ptr.ndc, camera); hit = ray.intersectObject(fig, true).length > 0; }
    hover += ((hit ? 1 : 0) - hover) * 0.1;
    canvas.style.cursor = hit ? 'pointer' : drag.dragging ? 'grabbing' : 'grab';
    rimL.intensity = 40 + hover * 60;

    fig.rotation.y += ((Math.sin(t * 0.5) * 0.35 + mouse.x * 0.3 + drag.ry) - fig.rotation.y) * 0.08;
    fig.rotation.x = drag.rx * 0.4;
    fig.position.y = Math.sin(t * 1.2) * 0.05;
  };
});

/* ---------- render loop (only visible canvases) ---------- */
const clock = new THREE.Clock();
let t = 0;
function loop() {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!reduced) t += dt;
  for (const s of scenes) {
    if (!s.visible) continue;
    s.update(t, dt);
    s.renderer.render(s.scene, s.camera);
  }
  requestAnimationFrame(loop);
}
loop();
})().catch(err => console.warn('3D scenes disabled:', err));
