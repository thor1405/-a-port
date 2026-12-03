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
// stop 1 → 2 is longer: that is where the big bridge crosses the river
const STATION_Z = [-70, -200, -280, -360, -440, -520, -600];
const LATERAL = 24, DWELL = 25, END = STATION_Z[STATION_Z.length - 1] - 80;
STATIONS.forEach((s, i) => { s.z = STATION_Z[i]; s.knot = s.z + DWELL; });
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
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.38, 0.25, 0.34);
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

/* ---------------- world: raised viaduct with three tracks, gantries, skyline, particles ---------------- */
const TRACK_END = END - 140, DECK = 8, TRACKS = [-4.2, 0, 4.2], TRACK2 = -4.2, EDGE = 6.6;
const BRIDGE_Z = -135, BR_A = -96, BR_B = -174;          // big arched bridge between stop 1 and stop 2
const TUNNEL_A = -540, TUNNEL_B = -568;                   // tunnel between On Stage and the MBA
const HALL_A = 34, HALL_B = -34;                          // grand station hall where the journey starts
const inBridge = z => z < BR_A + 2 && z > BR_B - 2, inTunnel = z => z < TUNNEL_A + 2 && z > TUNNEL_B - 2;
const grid = new THREE.GridHelper(1600, 400, 0x1b3560, 0x10213f);
grid.material.transparent = true; grid.material.opacity = 0.38; grid.position.z = -300; scene.add(grid);

const rails = new Wire();
for (const cx of TRACKS) for (const dx of [-0.75, 0.75]) rails.seg(cx + dx, DECK + 0.15, 40, cx + dx, DECK + 0.15, TRACK_END);
scene.add(rails.build(GOLD, 0.9));
const sleepers = new Wire();
for (let z = 40; z > TRACK_END; z -= 1.2) for (const cx of TRACKS)
  sleepers.line([[cx - 1.2, DECK + 0.05, z], [cx + 1.2, DECK + 0.05, z], [cx + 1.2, DECK + 0.05, z - 0.3], [cx - 1.2, DECK + 0.05, z - 0.3]], true);
scene.add(sleepers.build(0x6f86b8, 0.35));

// viaduct: deck edges, railings and arched piers down to the ground
const via = new Wire();
for (const sd of [-1, 1]) {
  const x = sd * EDGE;
  via.seg(x, DECK, 40, x, DECK, TRACK_END); via.seg(x, DECK - 0.9, 40, x, DECK - 0.9, TRACK_END);
  via.seg(x, DECK + 1.1, 40, x, DECK + 1.1, TRACK_END);
  for (let z = 40; z > TRACK_END; z -= 2.5) via.seg(x, DECK, z, x, DECK + 1.1, z);
}
for (let z = 40; z > TRACK_END; z -= 14) {
  if (inBridge(z) || inBridge(z - 14) || inTunnel(z) || inTunnel(z - 14)) continue;
  for (const sd of [-1, 1]) {
    const x = sd * (EDGE - 0.4);
    via.box(1.6, DECK - 0.9, 1.6, x, 0, z);
    via.arc(x, DECK - 6.9, z - 7, 6, 'zy', 0, Math.PI, 28);
  }
  via.seg(-(EDGE - 0.4), DECK - 0.9, z, EDGE - 0.4, DECK - 0.9, z);
}
scene.add(via.build(0x9fb4e0, 0.4));

// overhead gantries spanning all three tracks + contact wires
const poles = new Wire();
for (let z = 30; z > TRACK_END; z -= 28) {
  if (inBridge(z) || inTunnel(z) || (z < HALL_A && z > HALL_B)) continue;
  for (const sd of [-1, 1]) {
    const x = sd * (EDGE - 0.3);
    poles.seg(x, DECK, z, x, DECK + 7, z); poles.seg(x - sd * 0.3, DECK, z, x - sd * 0.3, DECK + 7, z);
    for (let y = DECK; y < DECK + 6.6; y += 0.7) poles.seg(x, y, z, x - sd * 0.3, y + 0.7, z);
  }
  poles.seg(-(EDGE - 0.3), DECK + 7, z, EDGE - 0.3, DECK + 7, z); poles.seg(-(EDGE - 0.3), DECK + 6.4, z, EDGE - 0.3, DECK + 6.4, z);
  for (let x = -(EDGE - 0.3); x < EDGE - 0.4; x += 0.9) poles.line([[x, DECK + 6.4, z], [x + 0.45, DECK + 7, z], [x + 0.9, DECK + 6.4, z]]);
  for (const cx of TRACKS) poles.seg(cx, DECK + 6.4, z, cx, DECK + 5.9, z);
}
for (const cx of TRACKS) poles.seg(cx, DECK + 5.9, 30, cx, DECK + 5.9, TRACK_END);
scene.add(poles.build(GOLD, 0.35));

const sky = new Wire();
for (let i = 0; i < 300; i++) {
  const sd = Math.random() < 0.5 ? -1 : 1, w = 4 + Math.random() * 9, h = 4 + Math.random() * 28, d = 4 + Math.random() * 9;
  const x = sd * (40 + Math.random() * 90), z = 40 - Math.random() * (40 - TRACK_END);
  sky.box(w, h, d, x, 0, z);
  for (let y = 3; y < h; y += 3) sky.seg(x - sd * w / 2, y, z - d / 2, x - sd * w / 2, y, z + d / 2);
}
scene.add(sky.build(0x3a6bb5, 0.3));

const DUST = 2600, dpos = new Float32Array(DUST * 3);
for (let i = 0; i < DUST; i++) dpos.set([(Math.random() - 0.5) * 90, Math.random() * 24, 30 - Math.random() * (30 - TRACK_END)], i * 3);
const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
const dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xa9c2ff, size: 0.05, transparent: true, opacity: 0.4 })); scene.add(dust);

// soft bokeh texture + big round lights floating beside the tracks
const tc = document.createElement('canvas'); tc.width = tc.height = 128;
const cx = tc.getContext('2d'), gr = cx.createRadialGradient(64, 64, 0, 64, 64, 64);
gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(0.15, 'rgba(255,225,160,.55)'); gr.addColorStop(0.5, 'rgba(200,190,160,.12)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
cx.fillStyle = gr; cx.fillRect(0, 0, 128, 128);
const orbTex = new THREE.CanvasTexture(tc);
const orbs = [];
function addOrb(x, y, z, s, op = 0.3) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: orbTex, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false }));
  sp.position.set(x, y, z); sp.scale.setScalar(s); sp.userData.ph = Math.random() * 6;
  scene.add(sp); orbs.push(sp); return sp;
}
for (let i = 0; i < 80; i++) {
  const sd = Math.random() < 0.5 ? -1 : 1, near = i < 46, z = 30 - Math.random() * (30 - TRACK_END);
  if (near) addOrb(sd * (EDGE + 1 + Math.random() * 10), DECK - 3 + Math.random() * 8, z, 2.5 + Math.random() * 4);
  else addOrb(sd * (16 + Math.random() * 40), 1 + Math.random() * 12, z, 1.2 + Math.random() * 3);
}

// small round lights on the tracks: railing lamps, sparse track lights, and glowing streams on the bridge
const lightPts = [];
for (let z = 40; z > TRACK_END; z -= 7) for (const sd of [-1, 1]) lightPts.push(sd * (EDGE - 0.2), DECK + 1.25, z);
for (let z = 40; z > TRACK_END; z -= 9) for (const cx2 of TRACKS) lightPts.push(cx2 + (Math.random() < 0.5 ? -1 : 1) * 0.95, DECK + 0.25, z);
for (let z = BR_A; z > BR_B; z -= 0.9) for (const cx2 of TRACKS) for (const dx of [-0.95, 0.95])
  lightPts.push(cx2 + dx + (Math.random() - 0.5) * 0.2, DECK + 0.25 + Math.random() * 0.25, z + Math.random() * 0.5);
const lpG = new THREE.BufferGeometry(); lpG.setAttribute('position', new THREE.Float32BufferAttribute(lightPts, 3));
const trackLights = new THREE.Points(lpG, new THREE.PointsMaterial({ map: orbTex, color: 0xffe3b0, size: 0.6, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
scene.add(trackLights);

// speed streaks that rush past the window
const STREAKS = 320, stPos = new Float32Array(STREAKS * 6), stCol = new Float32Array(STREAKS * 6), stData = [];
const cGold = new THREE.Color(GOLD), cIce = new THREE.Color(ICE);
for (let i = 0; i < STREAKS; i++) {
  const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 14;
  stData.push({ x: Math.cos(a) * r, y: Math.max(0.3, DECK + 2.4 + Math.sin(a) * r * 0.6), z: -Math.random() * 120 });
  const c = Math.random() < 0.6 ? cIce : cGold;
  c.toArray(stCol, i * 6); new THREE.Color(0x000000).toArray(stCol, i * 6 + 3);
}
const stG = new THREE.BufferGeometry();
stG.setAttribute('position', new THREE.BufferAttribute(stPos, 3));
stG.setAttribute('color', new THREE.BufferAttribute(stCol, 3));
const streaks = new THREE.LineSegments(stG, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
streaks.frustumCulled = false;
scene.add(streaks);

// a passing train on the left-hand track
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
train.position.set(TRACK2, DECK, 0); train.visible = false; scene.add(train);
let trainZ = 0, trainNext = 6;

/* ---------------- the grand station hall where you board ---------------- */
const HA = new Wire(), HR = 15;
for (let z = HALL_A; z >= HALL_B; z -= 4) {
  HA.arc(0, DECK, z, HR, 'xy', 0, Math.PI, 56);
  if (Math.round(z) % 8 === 2) HA.arc(0, DECK, z, HR - 0.7, 'xy', 0.04, Math.PI - 0.04, 56);
  for (const sd of [-1, 1]) { HA.seg(sd * HR, 0, z, sd * HR, DECK, z); HA.seg(sd * (HR - 0.7), DECK - 0.5, z, sd * HR, DECK + 1.2, z); }
}
for (let k = 0; k <= 20; k++) { const a = k / 20 * Math.PI; HA.seg(Math.cos(a) * HR, DECK + Math.sin(a) * HR, HALL_A, Math.cos(a) * HR, DECK + Math.sin(a) * HR, HALL_B); }
HA.arc(0, DECK, HALL_A, HR + 0.8, 'xy', 0, Math.PI, 64); HA.arc(0, DECK, HALL_A, 5, 'xy', 0, Math.PI, 28);
for (let k = 1; k < 10; k++) { const a = k / 10 * Math.PI; HA.seg(Math.cos(a) * 5, DECK + Math.sin(a) * 5, HALL_A, Math.cos(a) * HR, DECK + Math.sin(a) * HR, HALL_A); }
HA.arc(0, DECK, HALL_B, HR + 0.8, 'xy', 0, Math.PI, 64); HA.arc(0, DECK, HALL_B, HR + 1.6, 'xy', 0, Math.PI, 64);
scene.add(HA.build(0xbfd0f0, 0.42));
const HP = new Wire();
for (const sd of [-1, 1]) {                                   // platforms + benches + departure boards
  HP.box(5.2, 0.9, HALL_A - HALL_B, sd * 9.6, DECK, 0);
  for (let z = HALL_A - 2; z > HALL_B; z -= 1.6) HP.seg(sd * 7.1, DECK + 0.9, z, sd * 7.1, DECK + 0.9, z - 0.8);
  for (let z = 24; z > HALL_B + 4; z -= 12) { HP.box(0.6, 0.5, 2.2, sd * 10.6, DECK + 0.9, z); HP.seg(sd * 10.9, DECK + 1.4, z - 1.1, sd * 10.9, DECK + 2.1, z - 1.1); HP.seg(sd * 10.9, DECK + 2.1, z - 1.1, sd * 10.9, DECK + 2.1, z + 1.1); HP.seg(sd * 10.9, DECK + 1.4, z + 1.1, sd * 10.9, DECK + 2.1, z + 1.1); }
  for (const z of [16, -8]) { HP.line([[sd * 9.6 - 1.6, DECK + 5.4, z], [sd * 9.6 + 1.6, DECK + 5.4, z], [sd * 9.6 + 1.6, DECK + 6.4, z], [sd * 9.6 - 1.6, DECK + 5.4 + 1, z]], true); HP.seg(sd * 9.6, DECK + 6.4, z, sd * 9.6, DECK + 9, z); }
}
scene.add(HP.build(GOLD, 0.55));
const hallClock = new THREE.Group(); hallClock.position.set(0, DECK + 10.5, -12); scene.add(hallClock);
const CK = new Wire().arc(0, 0, 0, 1.5, 'xy', 0, Math.PI * 2, 48).arc(0, 0, 0, 1.3, 'xy', 0, Math.PI * 2, 48).seg(0, 1.5, 0, 0, 4.5, 0);
for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; CK.seg(Math.cos(a) * 1.05, Math.sin(a) * 1.05, 0, Math.cos(a) * 1.25, Math.sin(a) * 1.25, 0); }
hallClock.add(CK.build(GOLD, 0.9));
const hourHand = new Wire().seg(0, 0, 0.02, 0, 0.65, 0.02).build(0xffffff, 1), minHand = new Wire().seg(0, 0, 0.02, 0, 1.0, 0.02).build(0xffffff, 1);
hallClock.add(hourHand, minHand);
for (let i = 0; i < 16; i++) { const sd = i % 2 ? 1 : -1; addOrb(sd * (6 + Math.random() * 7), DECK + 3 + Math.random() * 5, HALL_A - 4 - Math.random() * (HALL_A - HALL_B - 8), 3 + Math.random() * 3.5, 0.35); }

/* ---------------- extra scenery: stars, moon, mountains, trees, river + bridge, tunnel, birds ---------------- */
// stars on a dome that travels with you
const STARS = 1800, sPos = new Float32Array(STARS * 3);
for (let i = 0; i < STARS; i++) {
  const th = Math.random() * Math.PI * 2, ph = Math.random() * Math.PI * 0.48, r = 380;
  sPos.set([Math.cos(th) * Math.cos(ph) * r, 20 + Math.sin(ph) * r, Math.sin(th) * Math.cos(ph) * r], i * 3);
}
const starG = new THREE.BufferGeometry(); starG.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
const starMat = new THREE.PointsMaterial({ color: 0xfff3d6, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.85, fog: false, depthWrite: false });
const stars = new THREE.Points(starG, starMat); scene.add(stars);

// moon with a soft halo
const moon = new THREE.Group(); scene.add(moon);
const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: orbTex, color: 0xdfe8ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
moonGlow.scale.setScalar(70); moon.add(moonGlow);
const MW = new Wire().arc(0, 0, 0, 9, 'xy', 0, Math.PI * 2, 72).arc(0, 0, 0, 9.7, 'xy', 0, Math.PI * 2, 72);
[[-3, 2, 1.8], [2.5, -1.5, 1.2], [3.5, 3.5, 0.8], [-2, -4, 1.1], [0.5, 0.8, 0.6]].forEach(([mx, my, r]) => MW.arc(mx, my, 0, r, 'xy', 0, Math.PI * 2, 20));
const moonLines = MW.build(0xe8eeff, 0.8); moonLines.material.fog = false; moon.add(moonLines);

// wireframe mountain ranges on both horizons
const hAt = (x, z) => smooth((Math.abs(x) - 130) / 50) * (18 + 16 * Math.sin(z * 0.013 + x * 0.02) + 10 * Math.sin(z * 0.031 - x * 0.05) + 6 * Math.sin(z * 0.07 + x * 0.11));
const MT = new Wire();
for (const sd of [-1, 1]) {
  const xs = []; for (let x = 130; x <= 270; x += 14) xs.push(sd * x);
  for (let z = 60; z > TRACK_END - 240; z -= 12) {
    for (let i = 0; i < xs.length - 1; i++) MT.seg(xs[i], hAt(xs[i], z), z, xs[i + 1], hAt(xs[i + 1], z), z);
    for (const x of xs) MT.seg(x, hAt(x, z), z, x, hAt(x, z - 12), z - 12);
  }
}
const mountains = MT.build(0x7b6bc4, 0.3); mountains.material.fog = false; scene.add(mountains);

// trees below the viaduct
const TR = new Wire();
const blocked = (x, z) => STATIONS.some(s => Math.sign(x) === s.side && Math.abs(z - s.z) < 22)
  || (z < BR_A + 10 && z > BR_B - 10) || (z < TUNNEL_A + 12 && z > TUNNEL_B - 12) || (z < HALL_A + 4 && z > HALL_B - 4 && Math.abs(x) < 17);
for (let placed = 0, tries = 0; placed < 190 && tries < 6000; tries++) {
  const sd = Math.random() < 0.5 ? -1 : 1, x = sd * (10 + Math.random() * 28), z = 30 - Math.random() * (70 - TRACK_END);
  if (blocked(x, z)) continue;
  placed++;
  const h = 3 + Math.random() * 3.5;
  TR.seg(x, 0, z, x, h * 0.35, z);
  for (let k = 0; k < 3; k++) TR.geo(new THREE.ConeGeometry(h * (0.42 - k * 0.1), h * 0.45, 6), x, h * (0.45 + k * 0.2), z, 0, Math.random() * 3, 0);
}
scene.add(TR.build(0x7fd1a0, 0.42));

// the river under the big bridge
const WA = new Wire();
for (let zz = BR_B + 8; zz <= BR_A - 8; zz += 1.4) for (let x = -226; x < 220; x += 6) WA.seg(x, 0.03, zz, x + 2 + Math.random() * 2.5, 0.03, zz);
const river = WA.build(ICE, 0.45); scene.add(river);
const BK = new Wire();
for (const zz of [BR_B + 7, BR_A - 7]) {
  BK.seg(-220, 0.05, zz, 220, 0.05, zz);
  for (let x = -220; x < 220; x += 2.2) BK.seg(x, 0.05, zz, x + 0.3, 0.5 + Math.random() * 0.5, zz + (zz > BRIDGE_Z ? 0.3 : -0.3));
}
scene.add(BK.build(0x7fd1a0, 0.4));

// the big bridge: three bowstring arch spans over all tracks, gate towers and statues at both ends
const BR = new Wire(), SPAN = (BR_A - BR_B) / 3, RISE = 9, planes = [-EDGE, -2.1, 2.1, EDGE];
for (let s = 0; s < 3; s++) {
  const z0 = BR_A - s * SPAN, z1 = z0 - SPAN, N = 24;
  for (const x of planes) {
    const P = (u, h) => [x, DECK + h * 4 * u * (1 - u), z0 + (z1 - z0) * u];
    for (let i = 0; i < N; i++) {
      const u = i / N, v = (i + 1) / N;
      BR.line([P(u, RISE), P(v, RISE)]); BR.line([P(u, RISE - 1.3), P(v, RISE - 1.3)]); BR.line([P(u, i % 2 ? RISE : RISE - 1.3), P(v, i % 2 ? RISE - 1.3 : RISE)]);
    }
    for (let i = 2; i < N - 1; i += 2) { const q = P(i / N, RISE - 1.3); BR.seg(q[0], q[1], q[2], x, DECK, q[2]); }
    BR.seg(x, DECK, z0, x, DECK, z1);
  }
  for (let i = 4; i <= 20; i += 4) {
    const u = i / 24, y = DECK + RISE * 4 * u * (1 - u), zz = z0 + (z1 - z0) * u;
    for (let k = 0; k < planes.length - 1; k++) { BR.seg(planes[k], y, zz, planes[k + 1], y, zz); BR.seg(planes[k], y, zz, planes[k + 1], y - 1.3, zz - 1.2); }
  }
}
for (let k = 0; k <= 3; k++) BR.box(14.6, DECK - 0.9, 3, 0, 0, BR_A - k * SPAN);          // river piers
scene.add(BR.build(GOLD, 0.75));
const GT = new Wire();
for (const zEnd of [BR_A + 2, BR_B - 2]) {
  for (const sd of [-1, 1]) {
    const x = sd * 9.4;
    GT.box(3.4, DECK + 12, 3.4, x, 0, zEnd); GT.box(3.8, 0.4, 3.8, x, DECK + 12, zEnd); GT.pyramid(1.9, 5.5, x, DECK + 12.4, zEnd);
    GT.seg(x, DECK + 17.9, zEnd, x, DECK + 19.2, zEnd);
    for (const y of [DECK + 2, DECK + 7.5]) GT.archWin(x - sd * 1.72, y, zEnd, 1.2, 3);
    // statue on a pedestal: horse and rider
    const sx = sd * 14, y0 = DECK + 2.5;
    GT.box(3, y0, 3.4, sx, 0, zEnd); GT.box(3.4, 0.3, 3.8, sx, y0 - 0.3, zEnd);
    GT.box(0.9, 1.1, 2.6, sx, y0 + 1.1, zEnd);
    for (const lx of [-0.3, 0.3]) for (const lz of [-1, 1]) GT.seg(sx + lx, y0, zEnd + lz, sx + lx, y0 + 1.1, zEnd + lz);
    GT.seg(sx, y0 + 2.1, zEnd - 1.2, sx, y0 + 3, zEnd - 1.8); GT.box(0.4, 0.4, 0.9, sx, y0 + 2.8, zEnd - 2.1);
    GT.seg(sx, y0 + 1.9, zEnd + 1.3, sx, y0 + 0.9, zEnd + 1.8);
    GT.seg(sx, y0 + 2.2, zEnd - 0.2, sx, y0 + 3.5, zEnd - 0.2); GT.arc(sx, y0 + 3.8, zEnd - 0.2, 0.28, 'zy', 0, Math.PI * 2, 12);
    GT.seg(sx, y0 + 3.2, zEnd - 0.2, sx, y0 + 2.7, zEnd - 1); GT.seg(sx, y0 + 2.2, zEnd - 0.2, sx + sd * 0.4, y0 + 1.5, zEnd + 0.2);
  }
  GT.arc(0, DECK, zEnd, 9.4, 'xy', 0, Math.PI, 48); GT.arc(0, DECK, zEnd, 8.8, 'xy', 0, Math.PI, 48);
}
scene.add(GT.build(GOLD, 0.8));

// tunnel through a hill (the viaduct runs inside it), lit by passing lamps
const TU = new Wire(), TRAD = 9;
for (let zz = TUNNEL_A; zz >= TUNNEL_B; zz -= 2) {
  TU.arc(0, DECK - 1, zz, TRAD, 'xy', -0.15, Math.PI + 0.15, 32);
  for (const sd of [-1, 1]) TU.seg(sd * Math.cos(0.15) * TRAD, DECK - 1 - Math.sin(0.15) * TRAD, zz, sd * Math.cos(0.15) * TRAD, 0, zz);
}
for (let k = 0; k <= 12; k++) {
  const a = -0.15 + k / 12 * (Math.PI + 0.3);
  TU.seg(Math.cos(a) * TRAD, DECK - 1 + Math.sin(a) * TRAD, TUNNEL_A, Math.cos(a) * TRAD, DECK - 1 + Math.sin(a) * TRAD, TUNNEL_B);
}
scene.add(TU.build(0x8fa8d8, 0.45));
const PO = new Wire();
for (const zz of [TUNNEL_A, TUNNEL_B]) {
  for (const r of [TRAD + 0.6, TRAD + 1.2]) PO.arc(0, DECK - 1, zz, r, 'xy', -0.15, Math.PI + 0.15, 40);
  const dir = zz === TUNNEL_A ? 1 : -1;
  for (let k = 0; k < 5; k++) {
    const R = 24 + k * 6, pts = [];
    for (let i = 0; i <= 48; i++) { const a = i / 48 * Math.PI; pts.push([Math.cos(a) * R * 1.6, Math.sin(a) * R * 0.75, zz + dir * k * 1.5]); }
    PO.line(pts);
  }
}
for (let k = -5; k <= 5; k++) PO.seg(k * 7, Math.max(17, 30 - Math.abs(k) * 3), TUNNEL_A, k * 7, Math.max(17, 30 - Math.abs(k) * 3), TUNNEL_B);
scene.add(PO.build(GOLD, 0.6));
for (let zz = TUNNEL_A - 3; zz > TUNNEL_B; zz -= 6) for (const sd of [-1, 1]) {
  const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: orbTex, color: 0xffd2a0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
  lamp.position.set(sd * 7.6, DECK + 4.5, zz); lamp.scale.setScalar(1.1); scene.add(lamp);
}

// a flock of birds that keeps you company
const BIRDS = 22, bPos = new Float32Array(BIRDS * 12), birdOff = [];
for (let i = 0; i < BIRDS; i++) birdOff.push([(Math.random() - 0.5) * 18, (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 14, Math.random() * 6]);
const birdG = new THREE.BufferGeometry(); birdG.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
const birds = new THREE.LineSegments(birdG, new THREE.LineBasicMaterial({ color: 0xe8eeff, transparent: true, opacity: 0.7, fog: false }));
birds.frustumCulled = false; scene.add(birds);

// occasional shooting star
const shootG = new THREE.BufferGeometry(); shootG.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
const shoot = new THREE.LineSegments(shootG, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, fog: false }));
shoot.frustumCulled = false; scene.add(shoot);
let shootT = 99, shootNext = 4;
const shootA = new THREE.Vector3(), shootD = new THREE.Vector3();

function updateScenery(t, z, dt) {
  stars.position.z = z;
  starMat.opacity = 0.75 + Math.sin(t * 1.7) * 0.1;
  moon.position.set(-110, 120, z - 320);
  river.position.x = (t * 2.5) % 6;
  trackLights.material.opacity = 0.62 + Math.sin(t * 3) * 0.12;
  const now = new Date(), mins = now.getMinutes() + now.getSeconds() / 60, hrs = (now.getHours() % 12) + mins / 60;
  minHand.rotation.z = -mins / 60 * Math.PI * 2; hourHand.rotation.z = -hrs / 12 * Math.PI * 2;
  const bx = Math.sin(t * 0.06) * 40, by = DECK + 16 + Math.sin(t * 0.2) * 3, bz = z - 80 + Math.sin(t * 0.045) * 40;
  for (let i = 0; i < BIRDS; i++) {
    const o = birdOff[i], px = bx + o[0], py = by + o[1] + Math.sin(t * 0.8 + o[3]) * 0.6, pz = bz + o[2];
    const flap = Math.sin(t * 9 + o[3] * 3) * 0.5;
    bPos.set([px - 0.9, py + flap, pz, px, py, pz, px, py, pz, px + 0.9, py + flap, pz], i * 12);
  }
  birdG.attributes.position.needsUpdate = true;
  if (t > shootNext) {
    shootT = 0; shootNext = t + 5 + Math.random() * 8;
    shootA.set((Math.random() - 0.5) * 300, 140 + Math.random() * 80, z - 250 - Math.random() * 100);
    shootD.set((Math.random() < 0.5 ? -1 : 1) * 160, -70, 0);
  }
  shootT += dt;
  if (shootT < 0.9) {
    const k = shootT / 0.9, a = shoot.geometry.attributes.position.array;
    a[0] = shootA.x + shootD.x * k; a[1] = shootA.y + shootD.y * k; a[2] = shootA.z;
    const k2 = Math.max(0, k - 0.25);
    a[3] = shootA.x + shootD.x * k2; a[4] = shootA.y + shootD.y * k2; a[5] = shootA.z;
    shoot.geometry.attributes.position.needsUpdate = true;
    shoot.material.opacity = Math.sin(k * Math.PI);
  } else shoot.material.opacity = 0;
}

/* ---------------- stations: raised platform + self-drawing landmark ---------------- */
const anim = [];
const platforms = new Wire();
STATIONS.forEach(s => {
  const x0 = s.side * (EDGE + 1.5), Y = DECK;
  platforms.box(2.6, 0.9, 34, x0, Y, s.z + 6);
  for (let z = s.z - 10; z <= s.z + 22; z += 1.6) platforms.seg(x0 - s.side * 1.3, Y + 0.9, z, x0 - s.side * 1.3, Y + 0.9, z + 0.8);
  for (let z = s.z - 8; z <= s.z + 20; z += 8) {
    const lx = x0 + s.side * 0.9;
    platforms.seg(lx, Y + 0.9, z, lx, Y + 4.6, z); platforms.seg(lx, Y + 4.6, z, lx - s.side * 0.8, Y + 4.6, z);
    const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: orbTex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    lamp.position.set(lx - s.side * 0.8, Y + 4.4, z); lamp.scale.setScalar(0.6); scene.add(lamp);
  }
  platforms.seg(x0, Y + 0.9, s.knot - 2, x0, Y + 3.4, s.knot - 2); platforms.seg(x0, Y + 0.9, s.knot + 2, x0, Y + 3.4, s.knot + 2);
  platforms.rect(x0, Y + 3.4, s.knot, 4.6, 1.1); platforms.rect(x0, Y + 3.5, s.knot, 4.4, 0.9);
  // stairs from the platform down to the landmark
  for (let k = 0; k < 10; k++) platforms.seg(x0 + s.side * (1.3 + k * 0.9), Y - k * 0.8, s.z + 4, x0 + s.side * (1.3 + k * 0.9), Y - k * 0.8, s.z + 8);
  platforms.seg(x0 + s.side * 1.3, Y, s.z + 4, x0 + s.side * 10.3, Y - 8, s.z + 4); platforms.seg(x0 + s.side * 1.3, Y, s.z + 8, x0 + s.side * 10.3, Y - 8, s.z + 8);

  const g = new THREE.Group();
  const W = new Wire(), A = new Wire(), accent = new THREE.Color(s.color).getHex();
  s.build(g, W, A, anim, accent);
  s.extras = [...g.children];
  s.wMat = W.build(GOLD, 0.9); s.aMat = A.build(accent, 0.85);
  s.wN = s.wMat.geometry.attributes.position.count; s.aN = s.aMat.geometry.attributes.position.count;
  g.add(s.wMat, s.aMat);
  s.scan = new Wire().arc(0, 0, 0, 15, 'xz', 0, Math.PI * 2, 96).arc(0, 0, 0, 15.6, 'xz', 0, Math.PI * 2, 96).build(accent, 0);
  g.add(s.scan);
  s.wave = new Wire().arc(0, 0, 0, 1, 'xz', 0, Math.PI * 2, 96).arc(0, 0, 0, 0.92, 'xz', 0, Math.PI * 2, 96).build(accent, 0);
  s.wave.position.y = 0.1; s.waveT = 99; g.add(s.wave);
  g.position.set(s.side * LATERAL, 0, s.z);
  g.rotation.y = s.side > 0 ? Math.PI : 0;
  g.scale.setScalar(0.8);
  s.group = g;
  scene.add(g);
});
scene.add(platforms.build(GOLD, 0.45));

// The future: receding arches on the viaduct + a rising ring on the horizon
const fut = new Wire();
for (let k = 0; k < 8; k++) { fut.arc(0, DECK, END - 40 - k * 8, 9 + k * 0.8, 'xy', 0, Math.PI, 48); fut.arc(0, DECK, END - 40 - k * 8, 8.4 + k * 0.8, 'xy', 0, Math.PI, 48); }
for (const r of [22, 18, 14]) fut.arc(0, DECK + 10, TRACK_END - 20, r, 'xy', 0, Math.PI * 2, 96);
for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; fut.seg(Math.cos(a) * 23, DECK + 10 + Math.sin(a) * 23, TRACK_END - 20, Math.cos(a) * 27, DECK + 10 + Math.sin(a) * 27, TRACK_END - 20); }
fut.seg(-260, 0.2, TRACK_END - 18, 260, 0.2, TRACK_END - 18);
const future = fut.build(ICE, 0.85); scene.add(future);

/* ---------------- curves: the layout above is built straight, then bent along a gently winding route ---------------- */
const CURVE_Z0 = 90, CURVE_Z1 = -1400, CSTEP = 1, CN = Math.round((CURVE_Z0 - CURVE_Z1) / CSTEP) + 1;
// heading (radians) along the route: straight inside the station hall, then soft left/right bends
const routeHeading = z => smooth((-z - 25) / 70) * (0.2 * Math.sin(z * 0.011 + 0.4) + 0.09 * Math.sin(z * 0.029 + 1.3));
const cxT = new Float32Array(CN), czT = new Float32Array(CN), phT = new Float32Array(CN);
for (let i = 0, px = 0, pz = CURVE_Z0; i < CN; i++) {
  const ph = routeHeading(CURVE_Z0 - i * CSTEP);
  cxT[i] = px; czT[i] = pz; phT[i] = ph;
  px -= Math.sin(ph) * CSTEP; pz -= Math.cos(ph) * CSTEP;
}
const _bend = { x: 0, z: 0, ph: 0 };
// maps a point of the straight layout (x across the track, z along it) onto the curved route
function bend(x, z) {
  const f = (CURVE_Z0 - z) / CSTEP;
  let cx0, cz0, ph;
  if (f <= 0) { cx0 = 0; cz0 = z; ph = 0; }
  else if (f >= CN - 1) { ph = phT[CN - 1]; const over = (f - (CN - 1)) * CSTEP; cx0 = cxT[CN - 1] - Math.sin(ph) * over; cz0 = czT[CN - 1] - Math.cos(ph) * over; }
  else { const i = Math.floor(f), u = f - i; cx0 = cxT[i] + (cxT[i + 1] - cxT[i]) * u; cz0 = czT[i] + (czT[i + 1] - czT[i]) * u; ph = phT[i] + (phT[i + 1] - phT[i]) * u; }
  _bend.x = cx0 + x * Math.cos(ph); _bend.z = cz0 - x * Math.sin(ph); _bend.ph = ph;
  return _bend;
}
{
  const keepStraight = new Set([grid, stars, moon, birds, shoot, streaks, train]);
  for (const obj of [...scene.children]) {
    if (keepStraight.has(obj)) continue;
    const plain = obj.position.lengthSq() === 0 && obj.rotation.y === 0 && obj.scale.x === 1;
    if ((obj.isLineSegments || obj.isPoints || obj.isLine) && plain) {        // bend every vertex
      const a = obj.geometry.attributes.position.array;
      for (let i = 0; i < a.length; i += 3) { const b = bend(a[i], a[i + 2]); a[i] = b.x; a[i + 2] = b.z; }
      obj.geometry.attributes.position.needsUpdate = true;
      obj.geometry.computeBoundingSphere();
    } else {                                                                   // buildings, lamps, clock: move + turn as one piece
      const b = bend(obj.position.x, obj.position.z);
      obj.position.x = b.x; obj.position.z = b.z; obj.rotation.y += b.ph;
    }
  }
}
// the passing train is re-bent every frame as it moves along the curve
const trainParts = train.children.map(m => { m.frustumCulled = false; return { m, src: Float32Array.from(m.geometry.attributes.position.array) }; });
train.position.set(0, 0, 0);
function placeTrain(z0) {
  for (const { m, src } of trainParts) {
    const a = m.geometry.attributes.position.array;
    for (let i = 0; i < a.length; i += 3) { const b = bend(TRACK2 + src[i], z0 + src[i + 2]); a[i] = b.x; a[i + 1] = DECK + src[i + 1]; a[i + 2] = b.z; }
    m.geometry.attributes.position.needsUpdate = true;
  }
}

/* ---------------- sound: rumble, rail clacks, wind, passing train, station chime ---------------- */
class TrainAudio {
  constructor() { this.on = false; this.ctx = null; }
  init() {
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = ctx.createGain(); this.master.gain.value = 0; this.master.connect(ctx.destination);
    const len = ctx.sampleRate * 3;
    this.brown = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = this.brown.getChannelData(ch); let last = 0; for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; } }
    this.white = ctx.createBuffer(1, len, ctx.sampleRate);
    const wd = this.white.getChannelData(0); for (let i = 0; i < len; i++) wd[i] = Math.random() * 2 - 1;
    const loop = b => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.start(); return s; };
    this.rumbleF = ctx.createBiquadFilter(); this.rumbleF.type = 'lowpass'; this.rumbleF.frequency.value = 120;
    this.rumbleG = ctx.createGain(); this.rumbleG.gain.value = 0.12;
    loop(this.brown).connect(this.rumbleF).connect(this.rumbleG).connect(this.master);
    this.windF = ctx.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 700; this.windF.Q.value = 0.6;
    this.windG = ctx.createGain(); this.windG.gain.value = 0;
    loop(this.white).connect(this.windF).connect(this.windG).connect(this.master);
    this.hum = ctx.createGain(); this.hum.gain.value = 0.02;
    [55, 110.5].forEach(f => { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(this.hum); o.start(); });
    this.hum.connect(this.master);
    this.passF = ctx.createBiquadFilter(); this.passF.type = 'bandpass'; this.passF.Q.value = 0.8; this.passF.frequency.value = 500;
    this.passG = ctx.createGain(); this.passG.gain.value = 0;
    this.passP = ctx.createStereoPanner(); this.passP.pan.value = -0.7;
    loop(this.brown).connect(this.passF).connect(this.passG).connect(this.passP).connect(this.master);
    const ir = ctx.createBuffer(2, ctx.sampleRate * 2.2, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3); }
    this.verb = ctx.createConvolver(); this.verb.buffer = ir;
    const vg = ctx.createGain(); vg.gain.value = 0.35; this.verb.connect(vg).connect(this.master);
  }
  toggle(force) {
    if (!this.ctx) this.init();
    this.on = force ?? !this.on;
    this.ctx.resume();
    this.master.gain.setTargetAtTime(this.on ? 0.9 : 0, this.ctx.currentTime, 0.3);
    return this.on;
  }
  update(sp, close, approaching) {
    if (!this.on) return;
    const t = this.ctx.currentTime;
    this.rumbleF.frequency.setTargetAtTime(90 + sp * 260, t, 0.2);
    this.rumbleG.gain.setTargetAtTime(0.1 + sp * 0.5, t, 0.2);
    this.windG.gain.setTargetAtTime(sp * sp * 0.18, t, 0.3);
    this.windF.frequency.setTargetAtTime(500 + sp * 1400, t, 0.3);
    this.passG.gain.setTargetAtTime(close * close * 0.9, t, 0.08);
    this.passF.frequency.setTargetAtTime(350 + close * 700 + (approaching ? 300 : 0), t, 0.08);
  }
  clack(sp) {
    if (!this.on) return;
    const ctx = this.ctx, t0 = ctx.currentTime, gap = clamp(0.5 / (1 + sp * 6), 0.06, 0.25);
    for (let k = 0; k < 2; k++) {
      const t = t0 + k * gap;
      const src = ctx.createBufferSource(); src.buffer = this.white;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400 + Math.random() * 500; f.Q.value = 2;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.2 + sp * 0.3, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      const pan = ctx.createStereoPanner(); pan.pan.value = (Math.random() - 0.5) * 0.6;
      src.connect(f).connect(g).connect(pan).connect(this.master); src.start(t, Math.random() * 2, 0.12);
      const o = ctx.createOscillator(); o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
      const og = ctx.createGain(); og.gain.setValueAtTime(0.0001, t); og.gain.linearRampToValueAtTime(0.25 + sp * 0.3, t + 0.005); og.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      o.connect(og).connect(this.master); o.start(t); o.stop(t + 0.2);
    }
  }
  chime() {
    if (!this.on) return;
    const ctx = this.ctx, t0 = ctx.currentTime + 0.05;
    [[659.25, 0], [523.25, 0.42]].forEach(([f, d]) => [1, 2.01, 3.02].forEach((h, i) => {
      const t = t0 + d, o = ctx.createOscillator(); o.frequency.value = f * h;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.14 / (i * 2 + 1), t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      o.connect(g); g.connect(this.master); g.connect(this.verb); o.start(t); o.stop(t + 1.7);
    }));
  }
}
const audio = new TrainAudio();

/* ---------------- look around: drag (mouse / touch) or phone motion ---------------- */
const look = { yaw: 0, pitch: 0, drag: false, x: 0, y: 0, idle: 99, touch: false };
const gyro = { on: false, a0: null, b0: null, yaw: 0, pitch: 0 };
canvas.style.touchAction = 'pan-y';
canvas.addEventListener('pointerdown', e => {
  look.drag = true; look.x = e.clientX; look.y = e.clientY; look.touch = e.pointerType === 'touch';
  canvas.classList.add('grabbing'); document.getElementById('jLook')?.classList.add('used');
});
addEventListener('pointermove', e => {
  if (!look.drag) return;
  const dx = e.clientX - look.x, dy = e.clientY - look.y;
  look.x = e.clientX; look.y = e.clientY;
  look.yaw += dx * 0.005;
  if (!look.touch) look.pitch = clamp(look.pitch + dy * 0.004, -0.7, 0.6);
  look.idle = 0;
});
const endDrag = () => { look.drag = false; canvas.classList.remove('grabbing'); };
addEventListener('pointerup', endDrag); addEventListener('pointercancel', endDrag);
function onOrient(e) {
  if (e.alpha == null) return;
  if (gyro.a0 === null) { gyro.a0 = e.alpha; gyro.b0 = e.beta; }
  let da = e.alpha - gyro.a0; if (da > 180) da -= 360; if (da < -180) da += 360;
  gyro.yaw = clamp(da * Math.PI / 180, -2.8, 2.8);
  gyro.pitch = clamp((e.beta - gyro.b0) * Math.PI / 180, -0.6, 0.6);
}

/* ---------------- HUD / UI ---------------- */
const $ = id => document.getElementById(id);
const caption = $('jCaption'), intro = $('jIntro'), endEl = $('jEnd'), card = $('jCard'), yearEl = $('jYear'), speedEl = $('jSpeed'), nav = $('nav');
const track = $('jTrack'), flash = $('jFlash');
track.innerHTML = `<div class="jt-line"><i id="jFill"></i></div>` + STATIONS.map((s, i) =>
  `<button class="jt-stop" type="button" style="--c:${s.color};left:${i / (STATIONS.length - 1) * 100}%" data-i="${i}">
     <span class="jt-dot"></span><span class="jt-label"><em>0${i + 1}</em> ${s.short}</span></button>`).join('');
const fill = $('jFill'), stops = [...track.querySelectorAll('.jt-stop')];
const scrollRange = () => section.offsetHeight - innerHeight;
stops.forEach(b => b.addEventListener('click', () => { desire = stationP[+b.dataset.i]; }));   // the train rides there
$('jSkip').addEventListener('click', () => { releaseUntil = performance.now() + 2500; $('about').scrollIntoView({ behavior: 'smooth' }); });
const soundBtn = $('jSound');
const setSound = on => { soundBtn.querySelector('b').textContent = on ? 'ON' : 'OFF'; soundBtn.classList.toggle('on', on); };
soundBtn.addEventListener('click', () => setSound(audio.toggle()));
$('jBoard')?.addEventListener('click', () => { setSound(audio.toggle(true)); desire = Math.max(desire, stationP[0] * 0.6); });
const gyroBtn = $('jGyro');
gyroBtn?.addEventListener('click', async () => {
  if (gyro.on) { gyro.on = false; removeEventListener('deviceorientation', onOrient); gyroBtn.classList.remove('on'); return; }
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      if (await DeviceOrientationEvent.requestPermission() !== 'granted') return;
    }
    gyro.on = true; gyro.a0 = null; addEventListener('deviceorientation', onOrient); gyroBtn.classList.add('on');
  } catch (err) { console.warn('Motion look unavailable:', err); }
});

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

/* ---------------- quality levels: 2 = full, 1 = balanced, 0 = lite (e.g. Raspberry Pi) ---------------- */
const qualityBtn = $("jQuality"), perfNote = $("jPerf");
const UA = navigator.userAgent;
const gl = renderer.getContext();
const dbgInfo = gl.getExtension("WEBGL_debug_renderer_info");
const GPU = String(dbgInfo ? gl.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
const softwareGL = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(GPU);   // browser is not using the graphics card
const weakGPU = softwareGL || (/aarch64|armv7|armv8|Raspberry/i.test(UA) && !/Android|iPhone|iPad/i.test(UA));
const modest = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4 || matchMedia("(pointer: coarse)").matches;
let qMode = localStorage.getItem("journeyQuality") || "auto";      // auto | high | low
const startTier = () => (qMode === "high" ? 2 : qMode === "low" ? 0 : weakGPU ? 0 : modest ? 1 : 2);
let tier = startTier(), resScale = 1, useComposer = true;
function applyTier() {
  const dpr = devicePixelRatio || 1;
  renderer.setPixelRatio((tier === 2 ? Math.min(dpr, 1.25) : tier === 1 ? 1 : 0.7) * resScale);
  useComposer = tier >= 1;
  lens.enabled = tier === 2;
  dust.visible = tier >= 1;
  stG.setDrawRange(0, tier === 2 ? STREAKS * 2 : tier === 1 ? STREAKS : Math.floor(STREAKS / 2) * 2);
  orbs.forEach((o, i) => (o.visible = tier === 2 || i % 2 === 0));
  stars.geometry.setDrawRange(0, tier === 0 ? 700 : STARS);
  document.body.classList.toggle("lite", tier < 2);
  resize();
  if (qualityBtn) qualityBtn.querySelector("b").textContent = qMode === "auto" ? "AUTO" + (tier === 2 ? "" : tier === 1 ? " · MID" : " · LITE") : qMode.toUpperCase();
}
qualityBtn?.addEventListener("click", () => {
  qMode = qMode === "auto" ? "high" : qMode === "high" ? "low" : "auto";
  localStorage.setItem("journeyQuality", qMode);
  tier = startTier(); resScale = 1; fpsFrames = 0; fpsTime = -1.5;
  applyTier();
});
if (softwareGL && perfNote) perfNote.hidden = false;
$("jPerfClose")?.addEventListener("click", () => (perfNote.hidden = true));
applyTier();

// frame-rate watchdog: steps quality down automatically when the device cannot keep up
const fpsBox = /[?&]fps/.test(location.search) ? document.body.appendChild(Object.assign(document.createElement("div"), { className: "fps-box" })) : null;
let fpsFrames = 0, fpsTime = -1.5;   // first 1.5 s are warm-up
function watchFps(dt) {
  fpsTime += dt; if (fpsTime < 0) return;
  fpsFrames++;
  if (fpsTime < 2) return;
  const fps = fpsFrames / fpsTime;
  if (qMode === "auto") {
    if (fps < 42 && tier > 0) { tier--; applyTier(); }
    else if (fps < 30 && tier === 0 && resScale > 0.6) { resScale = resScale > 0.8 ? 0.75 : 0.55; applyTier(); }
  }
  if (fpsBox) fpsBox.textContent = Math.round(fps) + " FPS · " + ["lite", "mid", "full"][tier] + " · " + renderer.getPixelRatio().toFixed(2) + "x · " + GPU;
  fpsFrames = 0; fpsTime = 0;
}

let visible = true;
new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(section);

const backBtn = $("jBack");
let lastBack = false;
function lookBack() {
  const k = Math.round(look.yaw / (Math.PI * 2)) * Math.PI * 2;
  look.yaw = Math.cos(look.yaw) < 0 ? k : k + Math.PI;
  look.pitch = 0;
  $("jLook")?.classList.add("used");
}
backBtn?.addEventListener("click", lookBack);
addEventListener("keydown", e => {
  if (e.target.closest && e.target.closest("input, textarea")) return;
  if (e.key === "b" || e.key === "B") lookBack();
  else if (e.key === "ArrowLeft") { look.yaw += 0.35; $("jLook")?.classList.add("used"); }
  else if (e.key === "ArrowRight") { look.yaw -= 0.35; $("jLook")?.classList.add("used"); }
});

/* ---------------- loop ---------------- */
const clock = new THREE.Clock();
let t = 0, speed = 0, yaw = 0, pitch = 0, lastYear = '', lastSpeed = -1, pulse = 0, arrived = -1, shake = 0;
let zoom = 0, bank = 0, prevSpeed = 0, lean = 0, travelled = 0, bump = 0, trainClose = 0, trainApproach = false;
const targetP = () => clamp(-section.getBoundingClientRect().top / Math.max(1, scrollRange()), 0, 1);
const P_MAX_SPEED = 0.012;   // slow cruising speed: the full ride takes over a minute at top speed
let pVel = 0;
let p = targetP(), prevZ = zAt(p); // start where the page is (e.g. after a reload) without a speed spike

/* ---------------- the page waits for the train ----------------
   While you are inside the journey, scrolling only tells the train where to go (a short way ahead).
   The page itself moves exactly as far as the train has travelled, so it can't run ahead of the ride.
   Once the train reaches the last stop (or the first, going up), normal scrolling takes over again. */
let desire = p, ourScrollY = -1, releaseUntil = 0;
const LEAD = 0.12;                                   // how far ahead of the train scrolling can queue up
const secTop = () => section.offsetTop;
const engaged = () => performance.now() > releaseUntil && scrollY >= secTop() - 2 && scrollY <= secTop() + scrollRange() + 2;
function push(dp) {                                  // true when the journey takes the scroll input
  if (!engaged()) return false;
  if (dp > 0 && p >= 0.995 && desire >= 1) return false;   // ride finished: continue down the page
  if (dp < 0 && p <= 0.005 && desire <= 0) return false;   // back at the start: nothing to hold
  desire = clamp(desire + dp, Math.max(0, p - LEAD), Math.min(1, p + LEAD));
  return true;
}
addEventListener('wheel', e => {
  const px = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY;
  if (push(px / scrollRange())) e.preventDefault();
}, { passive: false });
let touchY = null;
addEventListener('touchstart', e => (touchY = e.touches[0].clientY), { passive: true });
addEventListener('touchend', () => (touchY = null), { passive: true });
addEventListener('touchmove', e => {
  if (touchY === null) return;
  const y = e.touches[0].clientY, dy = touchY - y; touchY = y;
  if (push(dy * 1.5 / scrollRange())) e.preventDefault();
}, { passive: false });
addEventListener('keydown', e => {
  const k = { ArrowDown: 0.012, ArrowUp: -0.012, PageDown: 0.05, PageUp: -0.05, ' ': e.shiftKey ? -0.05 : 0.05 }[e.key];
  if (k === undefined || (e.target.closest && e.target.closest('input, textarea, button, a'))) return;
  if (push(k)) e.preventDefault();
});
// links that leave the journey (Explore my profile, Contact, nav) release the hold for a moment
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a[href^="#"]');
  if (a && a.getAttribute('href') !== '#journey') releaseUntil = performance.now() + 2500;
});
// dragging the scrollbar: the train heads to where you dragged
addEventListener('scroll', () => {
  if (Math.abs(scrollY - ourScrollY) < 3) return;
  if (engaged()) desire = targetP();
}, { passive: true });

function frame() {
  requestAnimationFrame(frame);
  const r = section.getBoundingClientRect();
  nav && nav.classList.toggle('away', r.top <= 1 && r.bottom > innerHeight * 0.6);
  if (!visible) {                       // journey off-screen: keep the train in sync so coming back has no delay
    p = targetP(); desire = p; pVel = 0; prevZ = zAt(p); speed = 0;
    return;
  }
  const dt = Math.min(clock.getDelta(), 0.05);
  t += dt;
  // the train has momentum: it eases toward where you scrolled, with a top speed and gentle acceleration
  const target = desire;
  // critically damped motion: glides into speed and coasts to a stop with no sudden changes;
  // only when you are far ahead does the cruising speed gently rise so the train can catch up
  const lag = target - p;
  const vmax = P_MAX_SPEED + Math.max(0, Math.abs(lag) - 0.05) * 0.5;
  const want = clamp(lag * 0.5, -vmax, vmax);
  pVel += (want - pVel) * (1 - Math.exp(-dt * 2));
  p = clamp(p + pVel * dt, 0, 1);
  if (Math.abs(target - p) < 0.0015 && Math.abs(pVel) < 0.003) { p = target; pVel = 0; }   // settle exactly
  if (engaged()) {                     // the page follows the train, never the other way round
    const y = Math.round(secTop() + p * scrollRange());
    if (Math.abs(scrollY - y) > 1) { ourScrollY = y; scrollTo({ top: y, behavior: "instant" }); }
  }
  const z = zAt(p);
  const moved = Math.abs(z - prevZ);
  speed += (moved / Math.max(dt, 1e-3) - speed) * (1 - Math.exp(-dt * 2.5)); prevZ = z;
  const sp = reduced ? 0 : smooth(speed / 45);   // 0..1 "how fast are we going"
  travelled += moved;
  if (travelled > 12) { travelled %= 12; audio.clack(sp); } // rail joint every 12 m

  // stations: draw-in, glow, look-at, arrival
  let yawT = 0, pitchT = 0, near = -1, nearD = 1e9, zoomT = 0;
  STATIONS.forEach((s, i) => {
    const dz = z - s.knot;
    const w = Math.exp(-((dz / 28) ** 2));
    yawT += -s.side * 0.7 * w; zoomT = Math.max(zoomT, Math.exp(-((dz / 20) ** 2))); pitchT += -0.03 * w;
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
    audio.chime();
  }
  if (nearD > 30) arrived = -1;

  // on the bridge the view turns round by itself to look back at the first stop, then forward again
  const ub = clamp((BR_A - 4 - z) / (BR_A - BR_B - 8), 0, 1);
  const wb = ub > 0 && ub < 1 ? smooth(ub / 0.22) * smooth((1 - ub) / 0.22) : 0;
  if (wb > 0) {
    const gp = STATIONS[0].group.position, cw = bend(0, z);                 // world positions on the curved route
    const dx = gp.x - cw.x, dz = gp.z - cw.z, dist = Math.hypot(dx, dz);
    let yb = Math.atan2(-dx, -dz) - cw.ph; yb = Math.atan2(Math.sin(yb), Math.cos(yb));
    yawT = yawT * (1 - wb) + yb * wb;
    pitchT = pitchT * (1 - wb) + Math.atan2(7 - (DECK + 2.4), dist) * wb;
  }
  if (caption) caption.style.opacity = wb.toFixed(3);
  pulse *= 0.95;

  // passing train
  if (!reduced) {
    if (!train.visible && t > trainNext) { train.visible = true; trainZ = z - 320; }
    if (train.visible) {
      trainZ += dt * 85;
      placeTrain(trainZ);
      const close = Math.abs(trainZ + 45 - z);
      shake = Math.max(shake, close < 50 ? (1 - close / 50) * 0.7 : 0);
      trainClose = close < 90 ? 1 - close / 90 : 0; trainApproach = trainZ + 45 < z;
      if (trainZ > z + 40) { train.visible = false; trainClose = 0; trainNext = t + 10 + Math.random() * 8; }
    }
  }
  shake *= 0.9;

  // body physics: lean with acceleration, rail-joint bumps, breathing
  const accel = (speed - prevSpeed) / Math.max(dt, 1e-3); prevSpeed = speed;
  lean += (clamp(accel * 0.0006, -0.02, 0.02) - lean) * (1 - Math.exp(-dt * 1.5));
  bump *= 0.82;

  // where you look: auto look-out at stations + your own drag / phone motion
  const lookYaw = look.yaw + (gyro.on ? gyro.yaw : 0), lookPitch = look.pitch + (gyro.on ? gyro.pitch : 0);
  const free = clamp(Math.abs(Math.atan2(Math.sin(lookYaw), Math.cos(lookYaw))) / 0.6, 0, 1); // how far from "forward"
  const facingBack = Math.cos(lookYaw) < 0;
  if (facingBack !== lastBack) { lastBack = facingBack; backBtn && (backBtn.textContent = facingBack ? "Look ahead ↑" : "Look back ↺"); }
  yaw += (yawT * (1 - free) - mouse.x * 0.1 * (1 - free) + lookYaw - yaw) * 0.08;
  pitch += (pitchT * (1 - free) - mouse.y * 0.05 + lookPitch - pitch) * 0.08;

  const rattle = sp * 0.5 + shake;      // smooth carriage sway (no random jitter)
  const jx = Math.sin(t * 2.3) * 0.02 * rattle, jy = Math.sin(t * 3.1 + 1) * 0.012 * rattle;
  const curveAhead = bend(0, z - 3).ph, curveBehind = bend(0, z + 3).ph;
  const turnRate = (curveAhead - curveBehind) / 6;                           // how sharply the track bends here
  const cam = bend(Math.sin(t * 0.6) * 0.04 + jx, z);
  camera.position.set(cam.x,
    DECK + 2.4 + Math.sin(t * 1.6) * 0.008 + jy,
    cam.z);
  bank += (clamp(turnRate * 9, -0.06, 0.06) - bank) * 0.05;                 // lean into the bend
  camera.rotation.set(pitch - 0.02 + lean, yaw + cam.ph, bank + Math.sin(t * 0.9) * 0.004 + Math.sin(t * 1.7) * 0.002 * rattle);

  updateScenery(t, z, dt);
  audio.update(sp, trainClose, trainApproach);
  zoom += (zoomT * (1 - free) - zoom) * 0.04;                 // smooth zoom toward the arriving station
  const fov = baseFov + sp * 4 - pulse - zoom * 18;
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }

  // speed streaks
  const len = 0.5 + sp * 16;
  for (let i = 0; i < STREAKS; i++) {
    const d = stData[i];
    d.z += speed * dt * 0.8 + dt * 4;
    if (d.z > 4) d.z -= 124;
    const o = i * 6;
    let b = bend(d.x, z + d.z); stPos[o] = b.x; stPos[o + 1] = d.y; stPos[o + 2] = b.z;
    b = bend(d.x, z + d.z - len); stPos[o + 3] = b.x; stPos[o + 4] = d.y; stPos[o + 5] = b.z;
  }
  stG.attributes.position.needsUpdate = true;
  streaks.material.opacity = sp * 0.4;

  // post-processing intensity
  bloom.strength = 0.38 + sp * 0.1 + pulse * 0.3;
  lens.uniforms.amount.value = 0.0015 + sp * 0.005 + pulse * 0.003;
  lens.uniforms.vig.value = 0.45 + sp * 0.35;

  anim.forEach(f => f(t));
  orbs.forEach(o => (o.material.opacity = 0.14 + (Math.sin(t * 0.8 + o.userData.ph) + 1) * 0.1));
  future.material.opacity = 0.5 + Math.sin(t * 2) * 0.2 + smooth((p - 0.85) / 0.15) * 0.3;

  // HUD
  const passed = STATIONS.filter(s => z < s.knot + 40).length - 1;
  const year = STATIONS[Math.max(0, passed)].label;
  if (year !== lastYear) { yearEl.textContent = year; lastYear = year; }
  const kmh = Math.round(Math.min(160, speed * 9));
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

  if (useComposer) composer.render(); else renderer.render(scene, camera);
  watchFps(dt);
}
frame();
})().catch(err => console.warn('Journey disabled:', err));
