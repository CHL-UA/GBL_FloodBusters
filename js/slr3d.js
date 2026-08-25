// ══════════════════════════════════════════════════════════════
// SLR 3D POPUP, low-poly buildings + a rising translucent water
// plane, shown once when the real sea-level-rise event fires
// (see app.js's showSeaLevelRiseModal). Host screen only; this
// script is never loaded by vote.html.
//
// Adapted from a standalone looping demo into a one-shot, state-
// driven popup: water starts below the buildings and rises once to
// the new baseline (no auto-loop back down), then stays there while
// the "Got it" button (already part of the existing seaLevelRiseModal
// markup) closes the popup and continues the game.
//
// Technique (buildings, facade textures, camera/lighting, water
// plane) is reused as given. Water levels start below the
// buildings' base and rise to roughly their foundation line, per the
// "water must not sit above ground before flooding" rule.
// ══════════════════════════════════════════════════════════════

const SLR3D_OLD_LEVEL = -0.4;
const SLR3D_NEW_LEVEL = 1.6;

let slr3dScene = null, slr3dCamera = null, slr3dRenderer = null, slr3dWater = null, slr3dGroup = null;
let slr3dRaf = null, slr3dClock = null;
let slr3dCurW = SLR3D_OLD_LEVEL, slr3dTgtW = SLR3D_OLD_LEVEL;
let slr3dReduced = false;

function slr3dIsAvailable() {
  if (typeof THREE === 'undefined') return false;
  try {
    const testCanvas = document.createElement('canvas');
    const gl = testCanvas.getContext('webgl') || testCanvas.getContext('experimental-webgl');
    return !!gl;
  } catch (e) {
    return false;
  }
}

function slr3dFacade(base, lit, dark) {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 64, 128);
  for (let y = 12; y < 116; y += 20) for (let x = 8; x < 58; x += 18) {
    g.fillStyle = Math.random() < 0.55 ? lit : dark; g.fillRect(x, y, 10, 12);
  }
  const t = new THREE.CanvasTexture(cv);
  return new THREE.MeshStandardMaterial({ map: t, roughness: .92 });
}

function slr3dAddBuildings(group) {
  const facs = [slr3dFacade('#7FA9BB', '#FFD98A', '#123f5c'), slr3dFacade('#6E9BAD', '#FFD98A', '#123f5c'), slr3dFacade('#8FB7C7', '#FFE1A8', '#0B3D5C')];
  const B = [[-4, -1, 2.4, 4.5], [-1, -2, 2.6, 6.5], [2, -1, 2.2, 3.6], [4.2, 0.5, 2, 5.2], [-3, 2, 2.2, 3.2], [1, 2, 2.4, 4]];
  B.forEach((b, i) => {
    const [x, z, s, h] = b;
    const m = new THREE.Mesh(new THREE.BoxGeometry(s, h, s), facs[i % facs.length]);
    m.position.set(x, h / 2, z); group.add(m);
    if (i % 2 === 0) {
      const roof = new THREE.Mesh(new THREE.ConeGeometry(s * 0.82, s * 0.7, 4), new THREE.MeshStandardMaterial({ color: 0xE77C63, roughness: .9 }));
      roof.position.set(x, h + s * 0.33, z); roof.rotation.y = Math.PI / 4; group.add(roof);
    }
  });
}

function slr3dInit(canvas) {
  slr3dReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); }
  catch (e) { return false; }
  renderer.setClearColor(0x0A2233, 1); // sky, matches --canvas-solid
  renderer.shadowMap.enabled = false;
  const W = () => canvas.clientWidth || canvas.parentElement.clientWidth || 800;
  const H = () => canvas.clientHeight || 420;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(W(), H(), false);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, W() / H(), 0.1, 200);
  camera.position.set(0, 7, 15); camera.lookAt(0, 2, 0);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8fa9b8, 1.0));
  const sun = new THREE.DirectionalLight(0xfff2d5, 0.9); sun.position.set(8, 14, 6); scene.add(sun);

  const group = new THREE.Group(); scene.add(group);
  group.add(new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 1, 40), new THREE.MeshStandardMaterial({ color: 0xEAD9B8, roughness: 1 })).translateY(-0.5));
  slr3dAddBuildings(group);

  slr3dCurW = SLR3D_OLD_LEVEL; slr3dTgtW = SLR3D_OLD_LEVEL;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(120, 120),
    new THREE.MeshStandardMaterial({ color: 0x4A7BC8, transparent: true, opacity: 0.8, roughness: 0.25, metalness: 0.1 })); // water, matches --sapphire
  water.rotation.x = -Math.PI / 2; water.position.y = slr3dCurW; scene.add(water);

  slr3dScene = scene; slr3dCamera = camera; slr3dRenderer = renderer; slr3dWater = water; slr3dGroup = group;
  slr3dClock = new THREE.Clock();

  window.addEventListener('resize', slr3dHandleResize);
  return true;
}

function slr3dHandleResize() {
  if (!slr3dRenderer || !slr3dCamera) return;
  const canvas = slr3dRenderer.domElement;
  const W = canvas.clientWidth || canvas.parentElement.clientWidth || 800;
  const H = canvas.clientHeight || 420;
  slr3dRenderer.setSize(W, H, false);
  slr3dCamera.aspect = W / H;
  slr3dCamera.updateProjectionMatrix();
}

function slr3dLoop() {
  if (!slr3dRenderer) return;
  const t = slr3dClock.getElapsedTime();
  if (!slr3dReduced) {
    slr3dGroup.rotation.y = Math.sin(t * 0.2) * 0.4; // gentle ambient sway
    slr3dCurW += (slr3dTgtW - slr3dCurW) * 0.05; // smooth rise
    slr3dWater.position.y = slr3dCurW + Math.sin(t * 1.4) * 0.03; // idle bob
  }
  // Under reduced-motion, slr3dShow() already snapped curW straight to the
  // target level and there's nothing left to tween, this branch just
  // keeps rendering a static frame, no continuous motion at all.
  slr3dRenderer.render(slr3dScene, slr3dCamera);
  slr3dRaf = requestAnimationFrame(slr3dLoop);
}

// Shows the popup and rises the water once from below the buildings to
// the new baseline, no auto-loop back down, this is a one-time event.
// Under prefers-reduced-motion, the level change is instant with no
// animated transition at all, not just a shorter delay before one.
function slr3dShow(canvas) {
  if (!slr3dRenderer) {
    if (!slr3dInit(canvas)) return false;
  } else {
    slr3dCurW = SLR3D_OLD_LEVEL; slr3dTgtW = SLR3D_OLD_LEVEL;
    slr3dWater.position.y = slr3dCurW;
    slr3dHandleResize();
  }
  cancelAnimationFrame(slr3dRaf);
  slr3dClock.start();
  if (slr3dReduced) {
    slr3dCurW = SLR3D_NEW_LEVEL; slr3dTgtW = SLR3D_NEW_LEVEL;
    slr3dWater.position.y = slr3dCurW;
  } else {
    setTimeout(() => { slr3dTgtW = SLR3D_NEW_LEVEL; }, 700);
  }
  slr3dLoop();
  return true;
}

function slr3dStop() {
  cancelAnimationFrame(slr3dRaf);
  slr3dRaf = null;
}
