// First-person train journey through Alice's timeline. Scrolling moves the train forward;
// each station's wireframe landmark draws itself as you approach and passes by the window.
(async () => {
const canvas = document.getElementById('journey3d');
const section = document.getElementById('journey');
if (!canvas || !section) return;

const THREE = await import('three');
const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }, { ShaderPass }] = await Promise.all([
  import('three/addons/postprocessing/EffectComposer.js'),
  import('three/addons/postprocessing/RenderPass.js'),
  import('three/addons/postprocessing/UnrealBloomPass.js'),
  import('three/addons/postprocessing/OutputPass.js'),
  import('three/addons/postprocessing/ShaderPass.js'),
]);

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const GOLD = 0xf2c46d, ICE = 0xbfd9ff, BG = 0x04060b;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------------- wireframe builder: collects line segments into one geometry ---------------- */
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
class Wire {
  constructor() { this.p = []; }
  geo(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, thresh = 25) {
    const e = new THREE.EdgesGeometry(g, thresh);
    e.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(1, 1, 1)));
    const a = e.attributes.position.array;
    for (let i = 0; i < a.length; i++) this.p.push(a[i]);
    g.dispose(); e.dispose();
    return this;
  }
  box(sx, sy, sz, x = 0, y = 0, z = 0) { return this.geo(new THREE.BoxGeometry(sx, sy, sz), x, y + sy / 2, z); }
  seg(a, b, c, d, e, f) { this.p.push(a, b, c, d, e, f); return this; }
  line(pts, closed = false) {
    const n = pts.length - 1 + (closed ? 1 : 0);
    for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; this.p.push(a[0], a[1], a[2], b[0], b[1], b[2]); }
    return this;
  }
  // plane 'zy' = facade facing +x, 'xz' = horizontal, 'xy' = facing the camera
  arc(cx, cy, cz, r, plane = 'zy', a0 = 0, a1 = Math.PI * 2, n = 32) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * i / n, c = Math.cos(a), s = Math.sin(a);
      pts.push(plane === 'zy' ? [cx, cy + s * r, cz + c * r] : plane === 'xz' ? [cx + c * r, cy, cz + s * r] : [cx + c * r, cy + s * r, cz]);
    }
    return this.line(pts);
  }
  rect(x, y, z, w, h) { return this.line([[x, y, z - w / 2], [x, y, z + w / 2], [x, y + h, z + w / 2], [x, y + h, z - w / 2]], true); }
  // window with frame, cross mullions and sill
  win(x, y, z, w, h) {
    this.rect(x, y, z, w, h).rect(x, y + 0.1, z, w - 0.2, h - 0.2);
    this.seg(x, y, z, x, y + h, z).seg(x, y + h * 0.62, z - w / 2, x, y + h * 0.62, z + w / 2);
    return this.seg(x, y - 0.12, z - w / 2 - 0.15, x, y - 0.12, z + w / 2 + 0.15);
  }
  archWin(x, y, z, w, h) {
    const yc = y + h - w / 2;
    this.line([[x, yc, z - w / 2], [x, y, z - w / 2], [x, y, z + w / 2], [x, yc, z + w / 2]]);
    return this.arc(x, yc, z, w / 2, 'zy', 0, Math.PI, 16);
  }
  // gothic window with tracery: double frame, centre mullion, transom and a small rose in the head
  gothicWin(x, y, z, w, h) {
    this.archWin(x, y, z, w, h).archWin(x, y + 0.12, z, w - 0.24, h - 0.2);
    const yc = y + h - w / 2;
    this.seg(x, y, z, x, yc, z).seg(x, y + (yc - y) * 0.5, z - w / 2, x, y + (yc - y) * 0.5, z + w / 2);
    return this.arc(x, yc + w * 0.12, z, w * 0.18, 'zy', 0, Math.PI * 2, 12);
  }
  pyramid(hw, h, x, y, z) { return this.geo(new THREE.ConeGeometry(hw * Math.SQRT2, h, 4), x, y + h / 2, z, 0, Math.PI / 4); }
  prism(base, h, depth) {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-base / 2, 0), new THREE.Vector2(base / 2, 0), new THREE.Vector2(0, h)]), { depth, bevelEnabled: false });
    g.translate(0, 0, -depth / 2);
    return g;
  }
  gable(d, h, len, x, y, z, tiles = 0) {
    this.geo(this.prism(d, h, len), x, y, z);
    for (let k = 1; k <= tiles; k++) { // roof courses on both slopes
      const f = k / (tiles + 1);
      for (const sd of [-1, 1]) this.seg(x + sd * d / 2 * (1 - f), y + h * f, z - len / 2, x + sd * d / 2 * (1 - f), y + h * f, z + len / 2);
    }
    return this;
  }
  dome(cx, cy, cz, r, rings = 6, mer = 16) {
    for (let k = 0; k < rings; k++) { const ph = k / rings * Math.PI / 2; this.arc(cx, cy + Math.sin(ph) * r, cz, Math.cos(ph) * r, 'xz', 0, Math.PI * 2, 40); }
    for (let m = 0; m < mer; m++) {
      const th = m / mer * Math.PI * 2, pts = [];
      for (let i = 0; i <= 12; i++) { const ph = i / 12 * Math.PI / 2; pts.push([cx + Math.cos(ph) * r * Math.cos(th), cy + Math.sin(ph) * r, cz + Math.cos(ph) * r * Math.sin(th)]); }
      this.line(pts);
    }
    return this;
  }
  lathe(prof, mer = 16) {
    prof.forEach(([r, y]) => this.arc(0, y, 0, r, 'xz', 0, Math.PI * 2, 40));
    for (let m = 0; m < mer; m++) { const th = m / mer * Math.PI * 2; this.line(prof.map(([r, y]) => [Math.cos(th) * r, y, Math.sin(th) * r])); }
    return this;
  }
  pinnacle(x, y, z, h = 1.8, r = 0.35) {
    this.geo(new THREE.ConeGeometry(r, h, 4), x, y + h / 2, z, 0, Math.PI / 4);
    return this.seg(x, y + h, z, x, y + h + 0.35, z);
  }
  build(color, opacity = 1) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
  }
}

/* ---------------- landmarks (local space: facade faces +x, ground at y = 0) ---------------- */
function school(g, W, A, anim, accent) {
  W.box(6, 6, 18); W.box(6.2, 0.3, 18.2, 0, 2.9, 0); // floor band
  W.gable(6.6, 2.6, 18.6, 0, 6, 0, 5);
  W.box(4.4, 10, 4.4, 1.2, 0, 0); W.box(4.6, 0.3, 4.6, 1.2, 6, 0); W.pyramid(2.6, 3.6, 1.2, 10, 0);
  W.seg(1.2, 13.6, 0, 1.2, 15, 0);
  const fx = 3.42;
  W.arc(fx, 8, 0, 1, 'zy', 0, Math.PI * 2, 36); W.arc(fx, 8, 0, 0.85, 'zy', 0, Math.PI * 2, 36);
  for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; W.seg(fx, 8 + Math.sin(a) * 0.72, Math.cos(a) * 0.72, fx, 8 + Math.sin(a) * 0.85, Math.cos(a) * 0.85); }
  W.seg(fx, 8, 0, fx, 8.65, 0); W.seg(fx, 8, 0, fx, 8, 0.5);
  W.archWin(fx, 0, 0, 1.8, 3.2); W.archWin(fx, 0, 0, 1.4, 2.9); W.seg(fx, 0, 0, fx, 2.2, 0);
  for (let i = 0; i < 3; i++) W.box(0.5, 0.18, 2.8 - i * 0.3, 3.65 + (2 - i) * 0.5, i * 0.18, 0);
  for (const z of [-7.6, -5.4, -3.2, 3.2, 5.4, 7.6]) for (const y of [1.1, 3.7]) A.win(3.02, y, z, 1.2, 1.6);
  W.seg(5, 0, -11, 5, 10, -11);
  const flag = new Wire().line([[0, 0, 0], [0, 0, 2.6], [0, -1.6, 2.6], [0, -1.6, 0]], true).seg(0, -0.8, 0, 0, -0.8, 2.6).build(accent);
  flag.position.set(5, 10, -11); g.add(flag);
  anim.push(t => (flag.rotation.y = Math.sin(t * 2) * 0.3));
  for (const z of [-13, 13, -16, 16]) { W.geo(new THREE.ConeGeometry(1.4, 3.4, 7), 4, 3.2, z); W.geo(new THREE.ConeGeometry(1.0, 2.4, 7), 4, 4.6, z); W.seg(4, 0, z, 4, 1.5, z); }
  for (let z = -10; z <= 10; z += 1) A.seg(6, 0, z, 6, 1.1, z);
  A.seg(6, 1, -10, 6, 1, 10); A.seg(6, 0.5, -10, 6, 0.5, 10);
}

function leadership(g, W, A, anim, accent) {
  const H = 11;
  for (const z of [-8, 8]) {
    W.box(1.4, H, 1.4, 0, 0, z);
    for (let y = 0; y < H - 1; y += 1.1) for (const x of [0.7, -0.7]) { W.seg(x, y, z - 0.7, x, y + 1.1, z + 0.7); W.seg(x, y, z + 0.7, x, y + 1.1, z - 0.7); }
    for (let y = 1.1; y < H; y += 1.1) W.line([[-0.7, y, z - 0.7], [0.7, y, z - 0.7], [0.7, y, z + 0.7], [-0.7, y, z + 0.7]], true);
  }
  W.box(1.4, 1.4, 17.4, 0, H, 0);
  for (let z = -8; z < 8; z += 0.8) for (const x of [0.7, -0.7]) W.line([[x, H, z], [x, H + 1.4, z + 0.4], [x, H, z + 0.8]]);
  W.box(7, 1, 15, -1.5, 0, 0); for (let z = -7; z <= 7; z += 1) W.seg(2, 1, z, 2, 0, z);
  for (let i = 0; i < 3; i++) W.box(0.5, 0.33 * (3 - i), 4, 2.25 + i * 0.5, 0, 0);
  A.rect(0.75, H - 4.4, 0, 9, 3); A.rect(0.75, H - 4.2, 0, 8.6, 2.6);
  A.seg(0.75, H - 1.4, -4.5, 0.75, H, -4.5); A.seg(0.75, H - 1.4, 4.5, 0.75, H, 4.5);
  const by = i => H - 0.6 - Math.sin(i / 24 * Math.PI) * 1.8, bunt = [];
  for (let i = 0; i <= 24; i++) {
    const z = -8 + i * 16 / 24;
    bunt.push([0.8, by(i), z]);
    if (i < 24) A.line([[0.8, by(i), z], [0.8, (by(i) + by(i + 1)) / 2 - 0.7, z + 1 / 3], [0.8, by(i + 1), z + 2 / 3]]);
  }
  A.line(bunt);
  for (const z of [-6, -3, 0, 3, 6]) {
    W.geo(new THREE.CylinderGeometry(0.35, 0.5, 0.9, 10), 0.7, H - 0.6, z);
    const beam = new Wire().geo(new THREE.ConeGeometry(2.6, 9, 12, 1, true), 0, -4.5, 0).build(accent, 0.2);
    beam.position.set(0.7, H - 1, z); g.add(beam);
    anim.push(t => (beam.rotation.x = Math.sin(t * 0.9 + z) * 0.3));
  }
  for (let k = 0; k < 3; k++) { // recycling loop (Agnothon — wealth out of waste)
    const a1 = k * 2.094 + 1.85;
    A.arc(1, 4, 13, 1.6, 'zy', k * 2.094 + 0.25, a1, 14);
    const tx = 4 + Math.sin(a1) * 1.6, tz = 13 + Math.cos(a1) * 1.6;
    A.line([[1, tx + 0.45, tz], [1, tx, tz], [1, tx, tz + 0.45]]);
  }
  A.seg(1, 0, 13, 1, 2.4, 13);
  for (const z of [-11, -12.5]) { W.seg(1, 0, z, 1, 7, z); A.line([[1, 7, z], [1, 6.3, z + 1.3], [1, 5.6, z]]); }
}

function preUniversity(g, W, A) {
  W.box(7.4, 0.4, 17, 1, 0, 0); W.box(6.8, 0.4, 16.2, 0.8, 0.4, 0); W.box(6.2, 0.4, 15.4, 0.6, 0.8, 0);
  for (let z = -6; z <= 6.01; z += 2.4) {
    W.geo(new THREE.CylinderGeometry(0.36, 0.42, 5.6, 16), 2.6, 4.0, z, 0, 0, 0, 10); // fluted shaft
    W.box(1, 0.25, 1, 2.6, 1.2, z); W.box(1, 0.25, 1, 2.6, 6.8, z);                 // base + capital
  }
  W.box(1.6, 0.9, 15, 2.6, 7.05, 0); W.box(1.8, 0.2, 15.4, 2.6, 7.95, 0);
  for (let z = -7.3; z <= 7.3; z += 0.5) W.box(0.12, 0.18, 0.2, 3.45, 7.75, z);       // dentils
  W.geo(W.prism(15, 2.4, 1.6), 2.6, 8.15, 0, 0, Math.PI / 2, 0);
  W.geo(W.prism(12.4, 1.8, 0.2), 3.42, 8.4, 0, 0, Math.PI / 2, 0);
  W.arc(3.44, 9.2, 0, 0.5, 'zy', 0, Math.PI * 2, 24);
  W.box(8, 9, 22, -3, 0, 0); W.box(8.3, 0.4, 22.3, -3, 8.6, 0);
  for (const z of [-4.8, -2.4, 0, 2.4, 4.8]) { A.archWin(1.02, 1.2, z, 1.2, 2.6); A.seg(1.02, 1.2, z, 1.02, 3.2, z); A.win(1.02, 5, z, 1.2, 1.6); }
  for (const z of [-10, 10]) for (const y of [1.5, 5]) A.win(1.02, y, z, 1.4, 2);
  W.geo(new THREE.CylinderGeometry(3.4, 3.4, 1.2, 24), -3, 9.6, 0, 0, 0, 0, 10);
  W.dome(-3, 10.2, 0, 3.2); W.box(1, 1.4, 1, -3, 13.4, 0); W.seg(-3, 14.8, 0, -3, 16.2, 0);
  W.arc(-3, 16.2, 0, 0.25, 'xy', 0, Math.PI * 2, 12);
}

function awards(g, W, A, anim, accent) {
  W.box(5, 2.2, 5); W.box(4.2, 0.6, 4.2, 0, 2.2, 0); W.box(5.3, 0.15, 5.3, 0, 2.05, 0);
  A.rect(2.52, 0.5, 0, 3.4, 1.2);
  const T = new Wire().lathe([[1.2, 0], [1.2, 0.5], [0.8, 0.6], [0.55, 0.8], [0.38, 1.8], [0.5, 2.2], [0.6, 2.5], [1.2, 2.8], [1.7, 3.2], [2.1, 4], [2.3, 5], [2.4, 6.6], [2.15, 6.6]], 20);
  for (const sd of [1, -1]) {
    T.arc(0, 5, sd * 2.3, 1.1, 'zy', sd > 0 ? -Math.PI / 2 : Math.PI / 2, sd > 0 ? Math.PI / 2 : Math.PI * 1.5, 18);
    T.arc(0, 5, sd * 2.3, 0.8, 'zy', sd > 0 ? -Math.PI / 2 : Math.PI / 2, sd > 0 ? Math.PI / 2 : Math.PI * 1.5, 18);
  }
  for (const r of [1.4, 1.0]) {
    const star = [];
    for (let k = 0; k < 10; k++) { const rr = k % 2 ? r * 0.43 : r, a = Math.PI / 2 + k * Math.PI / 5; star.push([0, 9 + Math.sin(a) * rr, Math.cos(a) * rr]); }
    T.line(star, true);
  }
  const trophy = T.build(GOLD); trophy.position.y = 2.8; g.add(trophy);
  anim.push(t => (trophy.rotation.y = t * 0.5));
  const R = new Wire().arc(0, 0, 0, 2.4, 'zy', 0, Math.PI * 2, 48).arc(0, 0, 0, 2.1, 'zy', 0, Math.PI * 2, 48).arc(0, 0, 0, 0.5, 'zy');
  for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; R.arc(0, Math.sin(a) * 1.35, Math.cos(a) * 1.35, 0.5, 'zy', 0, Math.PI * 2, 18); }
  const reel = R.build(accent); reel.position.set(1, 3.6, 8.5); g.add(reel);
  anim.push(t => (reel.rotation.x = t * 0.8));
  A.seg(1, 0, 7, 1, 1.4, 8.5); A.seg(1, 0, 10, 1, 1.4, 8.5);
  for (let i = 0; i < 5; i++) {
    const z = 11.5 + i * 1.5; A.rect(1, 0.3, z, 1.3, 1.1);
    for (const dz of [-0.45, 0, 0.45]) { A.rect(1, 0.12, z + dz, 0.2, 0.1); A.rect(1, 1.48, z + dz, 0.2, 0.1); }
  }
  W.box(0.4, 2.2, 3, 0.5, 0, -8.5); W.geo(new THREE.BoxGeometry(0.4, 0.5, 3), 0.5, 2.75, -8.2, 0.35, 0, 0);
  for (let z = -9.6; z < -7; z += 0.5) A.seg(0.72, 2.2, z, 0.72, 1.7, z + 0.35);
  for (const y of [0.6, 1.1, 1.6]) A.seg(0.72, y, -9.7, 0.72, y, -7.3);
}

function stAgnes(g, W, A) {
  W.box(7, 8, 28); W.box(7.3, 0.3, 28.3, 0, 4.1, 0); W.box(7.4, 0.4, 28.4, 0, 7.8, 0);
  W.gable(7.6, 3.2, 28.6, 0, 8, 0, 6);
  for (let z = -13.6; z <= 13.6; z += 1.7) W.pinnacle(3.7, 8.2, z, 1.2, 0.22);            // roofline pinnacles
  W.box(5.6, 17, 5.6, 1.2, 0, 0); for (const y of [8, 12.6, 17]) W.box(5.9, 0.3, 5.9, 1.2, y - 0.3, 0);
  W.geo(new THREE.ConeGeometry(3, 11, 8), 1.2, 22.5, 0);
  for (let y = 18.2; y < 27.5; y += 1.1) W.arc(1.2, y, 0, 3 * (1 - (y - 17) / 11), 'xz', Math.PI / 2, Math.PI / 2 + Math.PI * 2, 8); // spire courses
  W.seg(1.2, 28, 0, 1.2, 30, 0); W.seg(1.2, 29.3, -0.6, 1.2, 29.3, 0.6);
  for (const x of [-1.4, 3.8]) for (const z of [-2.6, 2.6]) W.pinnacle(x, 17, z, 3, 0.4);
  const fx = 4.02;
  A.arc(fx, 10.3, 0, 1.6, 'zy', 0, Math.PI * 2, 40); A.arc(fx, 10.3, 0, 1.35, 'zy', 0, Math.PI * 2, 40); A.arc(fx, 10.3, 0, 0.5, 'zy', 0, Math.PI * 2, 20);
  for (let k = 0; k < 12; k++) {
    const a = k / 12 * Math.PI * 2;
    A.seg(fx, 10.3 + Math.sin(a) * 0.5, Math.cos(a) * 0.5, fx, 10.3 + Math.sin(a) * 1.35, Math.cos(a) * 1.35);
    A.arc(fx, 10.3 + Math.sin(a + 0.26) * 1.05, Math.cos(a + 0.26) * 1.05, 0.16, 'zy', 0, Math.PI * 2, 8);
  }
  for (const z of [-1.2, 1.2]) A.gothicWin(fx, 13.2, z, 1.1, 2.8);                     // belfry
  W.archWin(fx, 0, 0, 2.8, 5.4); W.archWin(fx, 0, 0, 2.3, 5); W.archWin(fx, 0, 0, 1.8, 4.6); W.seg(fx, 0, 0, fx, 3.7, 0);
  for (const z of [-12.6, -10.2, -7.8, -5.4, 5.4, 7.8, 10.2, 12.6]) { A.gothicWin(3.52, 0.9, z, 1.3, 2.9); A.gothicWin(3.52, 4.7, z, 1.3, 2.7); }
  for (const z of [-14, -11.4, -9, -6.6, 6.6, 9, 11.4, 14]) {
    W.box(0.8, 7, 0.6, 3.9, 0, z); W.box(0.5, 1.5, 0.6, 4.55, 0, z);
    W.line([[4.3, 7, z], [5.2, 4, z], [5.2, 0, z]]);                                    // flying buttress
    W.pinnacle(3.9, 7, z, 1.8, 0.35);
  }
}

function stage(g, W, A, anim, accent) {
  W.box(9, 1.2, 20); for (let z = -9.5; z <= 9.5; z += 1) W.seg(4.5, 0, z, 4.5, 1.2, z);
  const arches = [[-4, 9], [-3, 8.5], [-2, 8], [-1, 7.4], [0, 6.9], [1, 6.4], [2, 5.9]];
  arches.forEach(([x, r]) => W.arc(x, 1.2, 0, r, 'zy', 0, Math.PI, 48));
  for (let k = 0; k <= 16; k++) { const a = k / 16 * Math.PI; W.line(arches.map(([x, r]) => [x, 1.2 + Math.sin(a) * r, Math.cos(a) * r])); }
  A.box(1.2, 0.5, 10, -1.2, 1.2, 0); A.box(1.2, 1, 10, -2.4, 1.2, 0); A.box(1.2, 1.5, 10, -3.6, 1.2, 0);
  for (let z = -4.5; z <= 4.5; z += 1) for (const [x, h] of [[-1.2, 1.7], [-2.4, 2.2], [-3.6, 2.7]]) A.seg(x, h, z, x, h + 0.9, z); // choir
  W.seg(3, 1.2, 0, 3, 3, 0); W.seg(3, 3, 0, 3.4, 3.4, 0); W.seg(3, 1.2, 0, 3.4, 1.2, 0.4); W.seg(3, 1.2, 0, 3.4, 1.2, -0.4);
  for (const z of [-8.6, 8.6]) {
    W.box(1.2, 2.6, 1.4, 3.6, 1.2, z); W.box(1.2, 1.8, 1.4, 3.6, 3.8, z);
    A.arc(4.22, 2.2, z, 0.45, 'zy', 0, Math.PI * 2, 20); A.arc(4.22, 2.2, z, 0.2, 'zy', 0, Math.PI * 2, 12); A.arc(4.22, 3.2, z, 0.25, 'zy', 0, Math.PI * 2, 14);
    A.arc(4.22, 4.7, z, 0.4, 'zy', 0, Math.PI * 2, 18);
  }
  for (let i = 0; i < 9; i++) {
    const N = new Wire().arc(0, 0, 0, 0.38, 'zy', 0, Math.PI * 2, 18).arc(0, 0, 0, 0.2, 'zy', 0, Math.PI * 2, 10);
    N.seg(0, 0, 0.36, 0, 1.5, 0.36); N.line([[0, 1.5, 0.36], [0, 1.05, 0.8], [0, 0.85, 0.75]]);
    if (i % 2) { N.arc(0, 0, 1.2, 0.38, 'zy', 0, Math.PI * 2, 18); N.seg(0, 0, 1.56, 0, 1.5, 1.56); N.seg(0, 1.5, 0.36, 0, 1.5, 1.56); }
    const note = N.build(accent); g.add(note);
    const z0 = -8 + i * 2, ph = i * 0.29;
    anim.push(t => {
      const k = (t * 0.25 + ph) % 1;
      note.position.set(2.5, 6 + k * 8, z0 + Math.sin(t + i) * 0.6);
      note.rotation.x = Math.sin(t * 1.5 + i) * 0.3;
      note.material.opacity = Math.sin(k * Math.PI);
    });
  }
}

function mba(g, W, A, anim, accent) {
  W.box(9, 24, 9, -2, 0, -7); W.box(9.4, 0.5, 9.4, -2, 24, -7); W.box(4, 2, 4, -2, 24.5, -7);
  for (let y = 1.2; y < 24; y += 1.2) A.seg(2.52, y, -11.5, 2.52, y, -2.5);
  for (let z = -11.5; z <= -2.4; z += 0.75) A.seg(2.52, 0, z, 2.52, 24, z);
  for (let y = 2.4; y < 24; y += 2.4) W.line([[2.5, y, -11.5], [2.5, y, -2.5], [-6.5, y, -2.5]]);
  W.seg(-2, 26.5, -7, -2, 31, -7); A.arc(-2, 24.55, -7, 1.4, 'xz', 0, Math.PI * 2, 24);
  W.box(8, 9, 16, -1, 0, 6); W.box(8.4, 0.4, 16.4, -1, 9, 6);
  for (let y = 1.5; y < 9; y += 1.5) A.seg(3.02, y, -2, 3.02, y, 14);
  for (let z = -2; z <= 14; z += 1) A.seg(3.02, 0, z, 3.02, 9, z);
  W.box(3, 0.3, 6, 4.4, 4, 6); W.seg(5.6, 0, 3.4, 5.6, 4, 3.4); W.seg(5.6, 0, 8.6, 5.6, 4, 8.6);
  A.rect(3.04, 0, 6, 2.4, 3.2); A.seg(3.04, 0, 6, 3.04, 3.2, 6);
  const hs = [2, 3.2, 2.8, 4.4, 5.6, 6.8];
  hs.forEach((h, i) => { A.box(1, h, 1, 7.5, 0, -4 + i * 1.8); for (let y = 1; y < h; y += 1) A.seg(8, y, -4.5 + i * 1.8, 8, y, -3.5 + i * 1.8); });
  A.line(hs.map((h, i) => [7.5, h + 0.7, -4 + i * 1.8]));
  hs.forEach((h, i) => A.arc(7.5, h + 0.7, -4 + i * 1.8, 0.15, 'zy', 0, Math.PI * 2, 10));
  const C = new Wire();
  C.geo(new THREE.BoxGeometry(6, 0.3, 6), 0, 0.6, 0); C.geo(new THREE.BoxGeometry(5.4, 0.05, 5.4), 0, 0.78, 0);
  C.geo(new THREE.CylinderGeometry(2, 2.3, 1.4, 16), 0, -0.3, 0, 0, 0, 0, 15);
  C.seg(0, 0.75, 0, 3, 0.75, 0); C.seg(3, 0.75, 0, 3, -1.8, 0);
  C.geo(new THREE.ConeGeometry(0.35, 1, 8), 3, -2.2, 0);
  for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; C.seg(3, -1.8, 0, 3 + Math.cos(a) * 0.3, -2.9, Math.sin(a) * 0.3); }
  const cap = C.build(GOLD); g.add(cap);
  const ring = new Wire().arc(0, 0, 0, 6, 'xz', 0, Math.PI * 2, 72).arc(0, 0, 0, 6.6, 'xz', 0, Math.PI * 2, 72).build(accent, 0.6); g.add(ring);
  anim.push(t => {
    cap.position.set(-2, 35 + Math.sin(t) * 0.5, -7); cap.rotation.y = t * 0.5;
    ring.position.set(-2, 32.5 + Math.sin(t) * 0.5, -7); ring.rotation.y = -t * 0.3; ring.scale.setScalar(1 + Math.sin(t * 2) * 0.05);
  });
}

/* ---------------- timeline data ---------------- */
const STATIONS = [
  { short: 'School', label: '2020', title: 'Ladyhill Girls High School', sub: 'Secondary Education (Class X) · KSEEB, Mangalore',
    lines: ['Scored 89.6% in Class X', 'Student Cabinet member, 2019–20', 'Best Talented Student award, 2020'], color: '#f2c46d', side: 1, build: school },
  { short: 'Leadership', label: '2021–22', title: 'Stepping up to lead', sub: 'St Agnes College',
    lines: ['Commerce Secretary — departmental events & student–faculty liaison', 'Agnothon — inter-collegiate “Wealth out of Waste”', 'Exordium — intra-collegiate Event Head', 'La Fête — French Fiesta'], color: '#ff8fa3', side: -1, build: leadership },
  { short: 'Pre-University', label: '2022', title: 'Pre-University (Class XII)', sub: 'State Board, Mangalore',
    lines: ['Scored 93.8% in Class XII'], color: '#8fc8ff', side: 1, build: preUniversity },
  { short: 'Awards', label: '2022', title: 'Recognition', sub: 'St Agnes College (Autonomous)',
    lines: ['Best Outgoing Student — academics, leadership & contribution', 'Best Video Editor — first place for visual storytelling'], color: '#ffd479', side: -1, build: awards },
  { short: 'St Agnes', label: '2022–25', title: 'BCom — ACCA', sub: 'St Agnes College (Autonomous), Mangalore',
    lines: ['Graduated in 2025 with 8.4 / 10', 'Commerce degree with the ACCA professional track'], color: '#9be3b5', side: 1, build: stAgnes },
  { short: 'On Stage', label: '2024–25', title: 'Music & events', sub: 'Choir, festivals & concerts',
    lines: ['Choir Secretary, Student Cabinet 2024–25', 'Vibranza 2024 — inter-collegiate event coordinator', 'Tiara · Swar Symphony 2025 — event coordinator'], color: '#ff9f6e', side: -1, build: stage },
  { short: 'MBA', label: '2027', title: 'MBA — Marketing & Business Analytics', sub: 'St Joseph Engineering College, Mangalore',
    lines: ['Ongoing · current score 8.6 / 10', 'Marketing strategy meets business analytics'], color: '#4fd1c5', side: 1, build: mba },
];
const GAP = 80, FIRST = -70, LATERAL = 24, DWELL = 25, END = FIRST - (STATIONS.length - 1) * GAP - 80;
STATIONS.forEach((s, i) => { s.z = FIRST - i * GAP; s.knot = s.z + DWELL; });
const knots = [6, ...STATIONS.map(s => s.knot), END];
const SEG = knots.length - 1;
const stationP = STATIONS.map((_, i) => (i + 1) / SEG);
function zAt(p) {
  const f = clamp(p, 0, 1) * SEG, i = Math.min(Math.floor(f), SEG - 1), u = f - i;
  const io = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  return knots[i] + (knots[i + 1] - knots[i]) * (u * 0.3 + io * 0.7); // slows down at every station
}

/* ---------------- renderer, scene, post-processing ---------------- */
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(BG);
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(BG, 0.0095);
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
camera.rotation.order = 'YXZ';
let baseFov = 60;

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.25, 0.28);
composer.addPass(bloom);
// speed lens: chromatic split toward the edges + vignette
const lens = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, amount: { value: 0 }, vig: { value: 0.5 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float amount; uniform float vig; varying vec2 vUv;
    void main(){
      vec2 d = vUv - 0.5; vec2 o = d * amount * length(d) * 2.0;
      vec3 c = vec3(texture2D(tDiffuse, vUv + o).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - o).b);
      float v = smoothstep(0.95, 0.25, length(d * vec2(1.0, 0.85)) * (1.0 + vig));
      gl_FragColor = vec4(c * mix(1.0, v, 0.65), 1.0);
    }`,
});
composer.addPass(lens);
composer.addPass(new OutputPass());

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false); composer.setSize(w, h);
  camera.aspect = w / h; baseFov = w / h < 1 ? 78 : 60; camera.fov = baseFov; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas);
resize();

/* ---------------- world: ground grid, tracks, poles, skyline, particles ---------------- */
const TRACK_END = END - 140, TRACK2 = -8.5;
const grid = new THREE.GridHelper(1600, 400, 0x1b3560, 0x10213f);
grid.material.transparent = true; grid.material.opacity = 0.38; grid.position.z = -300; scene.add(grid);

const rails = new Wire();
for (const x of [-0.75, 0.75, TRACK2 - 0.75, TRACK2 + 0.75]) rails.seg(x, 0.15, 30, x, 0.15, TRACK_END);
scene.add(rails.build(GOLD, 0.9));
const sleepers = new Wire();
for (let z = 30; z > TRACK_END; z -= 1.2) for (const cx of [0, TRACK2]) sleepers.line([[cx - 1.2, 0.05, z], [cx + 1.2, 0.05, z], [cx + 1.2, 0.05, z - 0.3], [cx - 1.2, 0.05, z - 0.3]], true);
scene.add(sleepers.build(0x6f86b8, 0.4));

const poles = new Wire();
for (let z = 20; z > TRACK_END; z -= 14) for (const sd of [-1, 1]) {
  poles.seg(sd * 3.2, 0, z, sd * 3.2, 6.6, z); poles.seg(sd * 3.2, 6.2, z, sd * 0.4, 6.2, z); poles.seg(sd * 3.2, 5.2, z, sd * 2.2, 6.2, z);
  poles.seg(sd * 3.2 - 0.15, 0, z, sd * 3.2 - 0.15, 6.6, z);
  for (let y = 0.6; y < 6.4; y += 0.6) poles.seg(sd * 3.2, y, z, sd * 3.2 - 0.15, y + 0.6, z);
}
poles.seg(0, 5.9, 20, 0, 5.9, TRACK_END); poles.seg(0, 6.2, 20, 0, 6.2, TRACK_END);
for (let z = 20; z > TRACK_END; z -= 3.5) poles.seg(0, 5.9, z, 0, 6.2, z); // catenary droppers
scene.add(poles.build(GOLD, 0.35));

const sky = new Wire();
for (let i = 0; i < 300; i++) {
  const sd = Math.random() < 0.5 ? -1 : 1, w = 4 + Math.random() * 9, h = 4 + Math.random() * 28, d = 4 + Math.random() * 9;
  const x = sd * (36 + Math.random() * 90), z = 40 - Math.random() * (40 - TRACK_END);
  sky.box(w, h, d, x, 0, z);
  for (let y = 3; y < h; y += 3) sky.seg(x - sd * w / 2, y, z - d / 2, x - sd * w / 2, y, z + d / 2); // floor lines facing the track
}
scene.add(sky.build(0x3a6bb5, 0.3));

const DUST = 2600, dpos = new Float32Array(DUST * 3);
for (let i = 0; i < DUST; i++) dpos.set([(Math.random() - 0.5) * 90, Math.random() * 22, 30 - Math.random() * (30 - TRACK_END)], i * 3);
const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
scene.add(new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xa9c2ff, size: 0.05, transparent: true, opacity: 0.4 })));

// soft bokeh orbs
const tc = document.createElement('canvas'); tc.width = tc.height = 128;
const cx = tc.getContext('2d'), gr = cx.createRadialGradient(64, 64, 0, 64, 64, 64);
gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(0.15, 'rgba(255,225,160,.55)'); gr.addColorStop(0.5, 'rgba(200,190,160,.12)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
cx.fillStyle = gr; cx.fillRect(0, 0, 128, 128);
const orbTex = new THREE.CanvasTexture(tc);
const orbs = [];
for (let i = 0; i < 70; i++) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: orbTex, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
  const sd = Math.random() < 0.5 ? -1 : 1;
  sp.position.set(sd * (12 + Math.random() * 40), 0.8 + Math.random() * 9, 20 - Math.random() * (20 - TRACK_END));
  sp.scale.setScalar(1.2 + Math.random() * 3.5);
  sp.userData.ph = Math.random() * 6;
  scene.add(sp); orbs.push(sp);
}

// speed streaks that rush past the window
const STREAKS = 320, stPos = new Float32Array(STREAKS * 6), stCol = new Float32Array(STREAKS * 6), stData = [];
const cGold = new THREE.Color(GOLD), cIce = new THREE.Color(ICE);
for (let i = 0; i < STREAKS; i++) {
  const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 14;
  stData.push({ x: Math.cos(a) * r, y: Math.max(0.3, 2.4 + Math.sin(a) * r * 0.6), z: -Math.random() * 120 });
  const c = Math.random() < 0.6 ? cIce : cGold;
  c.toArray(stCol, i * 6); new THREE.Color(0x000000).toArray(stCol, i * 6 + 3); // fade tail
}
const stG = new THREE.BufferGeometry();
stG.setAttribute('position', new THREE.BufferAttribute(stPos, 3));
stG.setAttribute('color', new THREE.BufferAttribute(stCol, 3));
const streaks = new THREE.LineSegments(stG, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
streaks.frustumCulled = false;
scene.add(streaks);

// a passing train on the neighbouring track
const TW = new Wire(), TA = new Wire();
for (let c = 0; c < 6; c++) {
  const z0 = c * 15.5;
  TW.box(3, 3.6, 14.5, 0, 0.6, z0 + 7.25);
  TW.seg(1.5, 1.6, z0, 1.5, 1.6, z0 + 14.5); TW.seg(1.5, 3.4, z0, 1.5, 3.4, z0 + 14.5);
  for (let w = 1.2; w < 13.5; w += 1.6) TA.rect(1.52, 2.1, z0 + w + 0.6, 1.1, 1);
  for (const dz of [2.5, 12]) { TW.arc(1.5, 0.6, z0 + dz - 0.6, 0.5, 'zy', 0, Math.PI * 2, 12); TW.arc(1.5, 0.6, z0 + dz + 0.6, 0.5, 'zy', 0, Math.PI * 2, 12); }
}
TW.line([[1.5, 0.6, 0], [1.5, 3.2, -2.5], [-1.5, 3.2, -2.5], [-1.5, 0.6, 0]]); TW.seg(1.5, 3.2, -2.5, 1.5, 4.2, 0); TW.seg(-1.5, 3.2, -2.5, -1.5, 4.2, 0);
TA.arc(0, 1.4, -1.6, 0.35, 'xy', 0, Math.PI * 2, 12);
const train = new THREE.Group(); train.add(TW.build(GOLD, 0.85), TA.build(ICE, 0.9));
train.position.x = TRACK2; train.visible = false; scene.add(train);
let trainZ = 0, trainNext = 6;

/* ---------------- stations: platform + self-drawing landmark ---------------- */
const anim = [];
const platforms = new Wire();
STATIONS.forEach(s => {
  const x0 = s.side * 3.9;
  platforms.box(2.6, 0.9, 34, x0, 0, s.z + 6);
  for (let z = s.z - 10; z <= s.z + 22; z += 1.6) platforms.seg(x0 - s.side * 1.3, 0.9, z, x0 - s.side * 1.3, 0.9, z + 0.8); // edge markings
  for (let z = s.z - 8; z <= s.z + 20; z += 8) {
    const lx = x0 + s.side * 0.9;
    platforms.seg(lx, 0.9, z, lx, 4.6, z); platforms.seg(lx, 4.6, z, lx - s.side * 0.8, 4.6, z);
    const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: orbTex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    lamp.position.set(lx - s.side * 0.8, 4.4, z); lamp.scale.setScalar(0.6); scene.add(lamp);
  }
  platforms.seg(x0, 0.9, s.knot - 2, x0, 3.4, s.knot - 2); platforms.seg(x0, 0.9, s.knot + 2, x0, 3.4, s.knot + 2);
  platforms.rect(x0, 3.4, s.knot, 4.6, 1.1); platforms.rect(x0, 3.5, s.knot, 4.4, 0.9);

  const g = new THREE.Group();
  const W = new Wire(), A = new Wire(), accent = new THREE.Color(s.color).getHex();
  s.build(g, W, A, anim, accent);
  s.extras = [...g.children];                         // animated parts appear once the building is drawn
  s.wMat = W.build(GOLD, 0.9); s.aMat = A.build(accent, 0.85);
  s.wN = s.wMat.geometry.attributes.position.count; s.aN = s.aMat.geometry.attributes.position.count;
  g.add(s.wMat, s.aMat);
  // blueprint scan ring that rises while the landmark draws itself
  s.scan = new Wire().arc(0, 0, 0, 15, 'xz', 0, Math.PI * 2, 96).arc(0, 0, 0, 15.6, 'xz', 0, Math.PI * 2, 96).build(accent, 0);
  g.add(s.scan);
  // arrival shockwave on the ground
  s.wave = new Wire().arc(0, 0, 0, 1, 'xz', 0, Math.PI * 2, 96).arc(0, 0, 0, 0.92, 'xz', 0, Math.PI * 2, 96).build(accent, 0);
  s.wave.position.y = 0.1; s.waveT = 99; g.add(s.wave);
  g.position.set(s.side * LATERAL, 0, s.z);
  g.rotation.y = s.side > 0 ? Math.PI : 0;
  g.scale.setScalar(0.8);
  s.group = g;
  scene.add(g);
});
scene.add(platforms.build(GOLD, 0.45));

// The future: receding arches + a rising ring on the horizon
const fut = new Wire();
for (let k = 0; k < 8; k++) { fut.arc(0, 0, END - 40 - k * 8, 9 + k * 0.8, 'xy', 0, Math.PI, 48); fut.arc(0, 0, END - 40 - k * 8, 8.4 + k * 0.8, 'xy', 0, Math.PI, 48); }
for (const r of [22, 18, 14]) fut.arc(0, 10, TRACK_END - 20, r, 'xy', 0, Math.PI * 2, 96);
for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; fut.seg(Math.cos(a) * 23, 10 + Math.sin(a) * 23, TRACK_END - 20, Math.cos(a) * 27, 10 + Math.sin(a) * 27, TRACK_END - 20); }
fut.seg(-260, 0.2, TRACK_END - 18, 260, 0.2, TRACK_END - 18);
const future = fut.build(ICE, 0.85); scene.add(future);

/* ---------------- HUD / UI ---------------- */
const $ = id => document.getElementById(id);
const intro = $('jIntro'), endEl = $('jEnd'), card = $('jCard'), yearEl = $('jYear'), speedEl = $('jSpeed'), nav = $('nav');
const track = $('jTrack'), flash = $('jFlash');
track.innerHTML = `<div class="jt-line"><i id="jFill"></i></div>` + STATIONS.map((s, i) =>
  `<button class="jt-stop" type="button" style="--c:${s.color};left:${i / (STATIONS.length - 1) * 100}%" data-i="${i}">
     <span class="jt-dot"></span><span class="jt-label"><em>0${i + 1}</em> ${s.short}</span></button>`).join('');
const fill = $('jFill'), stops = [...track.querySelectorAll('.jt-stop')];
const scrollRange = () => section.offsetHeight - innerHeight;
const scrollToP = p => scrollTo({ top: section.offsetTop + p * scrollRange(), behavior: 'smooth' });
stops.forEach(b => b.addEventListener('click', () => scrollToP(stationP[+b.dataset.i])));
$('jSkip').addEventListener('click', () => $('about').scrollIntoView({ behavior: 'smooth' }));

let shown = -1;
function showCard(i) {
  if (i === shown) return;
  shown = i;
  const s = STATIONS[i];
  card.style.setProperty('--c', s.color);
  card.classList.toggle('right', s.side < 0);
  card.innerHTML = `<span class="jc-no">Station 0${i + 1} · ${s.label}</span><h3>${s.title}</h3><p class="jc-sub">${s.sub}</p><ul>${s.lines.map(l => `<li>${l}</li>`).join('')}</ul>`;
  card.classList.remove('enter'); void card.offsetWidth; card.classList.add('enter');
}

const mouse = { x: 0, y: 0 };
addEventListener('pointermove', e => { mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });

let visible = true;
new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(section);

/* ---------------- loop ---------------- */
const clock = new THREE.Clock();
let t = 0, speed = 0, yaw = 0, pitch = 0, lastYear = '', lastSpeed = -1, pulse = 0, arrived = -1, shake = 0;
const targetP = () => clamp(-section.getBoundingClientRect().top / Math.max(1, scrollRange()), 0, 1);
let p = targetP(), prevZ = zAt(p); // start where the page is (e.g. after a reload) without a speed spike

function frame() {
  requestAnimationFrame(frame);
  const r = section.getBoundingClientRect();
  nav && nav.classList.toggle('away', r.top <= 1 && r.bottom > innerHeight * 0.6);
  if (!visible) return;
  const dt = Math.min(clock.getDelta(), 0.05);
  t += dt;
  p += (targetP() - p) * Math.min(1, dt * 5.5);
  const z = zAt(p);
  speed += (Math.abs(z - prevZ) / Math.max(dt, 1e-3) - speed) * 0.1; prevZ = z;
  const sp = reduced ? 0 : smooth(speed / 45);   // 0..1 "how fast are we going"

  // stations: draw-in, glow, look-at, arrival
  let yawT = 0, pitchT = 0, near = -1, nearD = 1e9;
  STATIONS.forEach((s, i) => {
    const dz = z - s.knot;
    const w = Math.exp(-((dz / 28) ** 2));
    yawT += -s.side * 0.55 * w; pitchT += 0.14 * w;
    if (Math.abs(dz) < nearD) { nearD = Math.abs(dz); near = i; }

    const b = smooth(1 - (dz - 18) / 115);           // 0 far ahead → 1 when close
    s.wMat.geometry.setDrawRange(0, Math.floor(s.wN * b / 2) * 2);
    s.aMat.geometry.setDrawRange(0, Math.floor(s.aN * smooth(b * 1.25 - 0.25) / 2) * 2);
    s.extras.forEach(o => (o.visible = b > 0.9));
    s.scan.position.y = b * 38;
    s.scan.material.opacity = b > 0.01 && b < 0.99 ? Math.sin(b * Math.PI) * 0.9 : 0;

    const glow = Math.exp(-((dz / 50) ** 2));
    s.wMat.material.opacity = 0.45 + 0.4 * glow; s.aMat.material.opacity = 0.35 + 0.5 * glow;

    s.waveT += dt;
    const wk = s.waveT / 1.8;
    s.wave.scale.setScalar(1 + wk * 45);
    s.wave.material.opacity = wk < 1 ? (1 - wk) * 0.9 : 0;
  });
  if (nearD < 5 && near !== arrived) {           // arrival: shockwave + flash
    arrived = near; pulse = 1; STATIONS[near].waveT = 0;
    flash.style.setProperty('--c', STATIONS[near].color);
    flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
  }
  if (nearD > 30) arrived = -1;
  pulse *= 0.95;

  // passing train
  if (!reduced) {
    if (!train.visible && t > trainNext) { train.visible = true; trainZ = z - 320; }
    if (train.visible) {
      trainZ += dt * 85;
      train.position.z = trainZ;
      const close = Math.abs(trainZ + 45 - z);
      shake = Math.max(shake, close < 50 ? (1 - close / 50) * 0.7 : 0);
      if (trainZ > z + 40) { train.visible = false; trainNext = t + 10 + Math.random() * 8; }
    }
  }
  shake *= 0.9;

  // camera
  yaw += (yawT - mouse.x * 0.14 - yaw) * 0.06;
  pitch += (pitchT - mouse.y * 0.06 - pitch) * 0.06;
  const rattle = sp + shake;
  camera.position.set(
    Math.sin(t * 0.6) * 0.05 + (Math.random() - 0.5) * 0.03 * rattle,
    2.4 + Math.sin(t * 19) * 0.02 * rattle + Math.sin(t * 1.3) * 0.02 + (Math.random() - 0.5) * 0.03 * rattle,
    z);
  camera.rotation.set(pitch - 0.02, yaw, Math.sin(t * 7) * 0.003 * rattle);
  const fov = baseFov + sp * 14 - pulse * 3;
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }

  // speed streaks
  const len = 0.5 + sp * 16;
  for (let i = 0; i < STREAKS; i++) {
    const d = stData[i];
    d.z += speed * dt * 0.8 + dt * 4;
    if (d.z > 4) d.z -= 124;
    const o = i * 6;
    stPos[o] = d.x; stPos[o + 1] = d.y; stPos[o + 2] = z + d.z;
    stPos[o + 3] = d.x; stPos[o + 4] = d.y; stPos[o + 5] = z + d.z - len;
  }
  stG.attributes.position.needsUpdate = true;
  streaks.material.opacity = sp * 0.85;

  // post-processing intensity
  bloom.strength = 0.5 + sp * 0.35 + pulse * 0.7;
  lens.uniforms.amount.value = 0.0015 + sp * 0.018 + pulse * 0.008;
  lens.uniforms.vig.value = 0.45 + sp * 0.35;

  anim.forEach(f => f(t));
  orbs.forEach(o => (o.material.opacity = 0.18 + (Math.sin(t * 0.8 + o.userData.ph) + 1) * 0.14));
  future.material.opacity = 0.5 + Math.sin(t * 2) * 0.2 + smooth((p - 0.85) / 0.15) * 0.3;

  // HUD
  const passed = STATIONS.filter(s => z < s.knot + 40).length - 1;
  const year = STATIONS[Math.max(0, passed)].label;
  if (year !== lastYear) { yearEl.textContent = year; lastYear = year; }
  const kmh = Math.round(Math.min(180, speed * 4));
  if (kmh !== lastSpeed) { speedEl.textContent = kmh; lastSpeed = kmh; }
  intro.style.opacity = clamp(1 - p * 16, 0, 1);
  intro.style.transform = `translateY(${-p * 600}px)`;
  endEl.style.opacity = clamp((p - 0.93) / 0.05, 0, 1);
  endEl.style.pointerEvents = p > 0.95 ? 'auto' : 'none';
  const cardO = clamp(1 - (nearD - 10) / 18, 0, 1);
  if (cardO > 0.01) showCard(near);
  card.style.opacity = cardO;
  card.style.transform = `translateY(${(1 - cardO) * 24}px)`;
  const fp = clamp((p - stationP[0]) / (stationP[stationP.length - 1] - stationP[0]), 0, 1);
  fill.style.width = fp * 100 + '%';
  stops.forEach((b, i) => { b.classList.toggle('passed', p >= stationP[i] - 0.02); b.classList.toggle('current', i === near && nearD < 20); });

  composer.render();
}
frame();
})().catch(err => console.warn('Journey disabled:', err));
