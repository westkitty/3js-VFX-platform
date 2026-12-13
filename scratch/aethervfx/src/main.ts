import * as THREE from 'three';
import { FIXED_DT, MAX_BRANCHES, SpellSimulation, validatePerformanceRecording, type Branch, type PerformanceEvent } from './sim';

const sim = new SpellSimulation(18472);
const canvas = document.querySelector<HTMLCanvasElement>('#arena')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.setClearColor(0x080d1a, 0);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b17);
scene.fog = new THREE.FogExp2(0x080d1c, 0.0045);
scene.add(new THREE.AmbientLight(0x7385b8, 1.2));
const thresholdLight = new THREE.PointLight(0x68e8df, 15, 55, 2); thresholdLight.position.set(0, 7, 8); scene.add(thresholdLight);
// First-person viewpoint looking through the standing spell field from its observatory threshold.
const camera = new THREE.PerspectiveCamera(46, 1.5, 0.1, 180);
camera.position.set(0, 0, 20); camera.rotation.order = 'YXZ'; camera.lookAt(0, 0, 0); scene.add(camera);
let yaw = 0, pitch = 0;

const colors = [0x70f6e6, 0xffd06f, 0xa897ff, 0xff81bd, 0x8cbcff, 0xc1ff8c, 0xff976f, 0x85d7ff];
const mat = (color: number, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: false, blending: opacity < 1 ? THREE.AdditiveBlending : THREE.NormalBlending });
const circle = (radius: number, segments = 64) => new THREE.CircleGeometry(radius, segments);

// Camera-mounted sleeve, hand and focus crystal provide a real first-person casting reference.
const wizardRig = new THREE.Group(); camera.add(wizardRig);
const robeMat = new THREE.MeshBasicMaterial({ color: 0x22284a, depthTest: false, toneMapped: false });
const gloveMat = new THREE.MeshBasicMaterial({ color: 0xc9b9a0, depthTest: false, toneMapped: false });
const shaftMat = new THREE.MeshBasicMaterial({ color: 0x574a3f, depthTest: false, toneMapped: false });
const goldMat = new THREE.MeshBasicMaterial({ color: 0xd0ad66, depthTest: false, toneMapped: false });
const crystalMat = new THREE.MeshBasicMaterial({ color: 0x77fff0, depthTest: false, toneMapped: false });
const addRod = (start: THREE.Vector3, end: THREE.Vector3, radiusTop: number, radiusBottom: number, material: THREE.Material) => {
  const direction = end.clone().sub(start); const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, direction.length(), 9), material);
  mesh.position.copy(start).add(end).multiplyScalar(.5); mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), direction.normalize()); mesh.renderOrder = 10; wizardRig.add(mesh); return mesh;
};
addRod(new THREE.Vector3(.54,-.85,-.85),new THREE.Vector3(.48,-.35,-1.48),.17,.24,robeMat);
const castingHand = new THREE.Mesh(new THREE.SphereGeometry(.16,12,10),gloveMat);castingHand.position.set(.47,-.33,-1.48);castingHand.scale.set(.9,.8,.72);castingHand.renderOrder=11;wizardRig.add(castingHand);
addRod(new THREE.Vector3(.48,-.4,-1.5),new THREE.Vector3(.17,.25,-2.15),.045,.075,shaftMat);
addRod(new THREE.Vector3(.34,-.1,-1.86),new THREE.Vector3(.29,.0,-1.96),.09,.09,goldMat);
const focusCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(.14,1),crystalMat);focusCrystal.position.set(.17,.25,-2.17);focusCrystal.renderOrder=12;wizardRig.add(focusCrystal);
const crystalHalo = new THREE.Mesh(new THREE.SphereGeometry(.22,12,10),new THREE.MeshBasicMaterial({color:0x63e6dc,transparent:true,opacity:.18,depthTest:false,depthWrite:false,toneMapped:false}));crystalHalo.position.copy(focusCrystal.position);crystalHalo.renderOrder=9;wizardRig.add(crystalHalo);
addRod(new THREE.Vector3(-.48,-.9,-.9),new THREE.Vector3(-.38,-.55,-1.35),.18,.23,robeMat);
const offHand = new THREE.Mesh(new THREE.SphereGeometry(.15,12,10),gloveMat);offHand.position.set(-.37,-.53,-1.37);offHand.scale.set(.9,.8,.72);offHand.renderOrder=11;wizardRig.add(offHand);
let spellKick = 0;
const focusOrigin = new THREE.Object3D();focusOrigin.position.copy(focusCrystal.position);wizardRig.add(focusOrigin);wizardRig.scale.setScalar(.25);wizardRig.position.set(.2,-.4,-2.25);

// Persistent arena geometry: one bounded grid and four target indicator assemblies.
const gridPositions: number[] = [];
for (let x = -12; x <= 12; x += 1) { gridPositions.push(x, -8, -0.2, x, 8, -0.2); }
for (let y = -8; y <= 8; y += 1) { gridPositions.push(-12, y, -0.2, 12, y, -0.2); }
const gridGeometry = new THREE.BufferGeometry(); gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gridPositions, 3));
scene.add(new THREE.LineSegments(gridGeometry, new THREE.LineBasicMaterial({ color: 0x405078, transparent: true, opacity: 0.18 })));
const borderPoints = [new THREE.Vector3(-12,-8,-.15),new THREE.Vector3(12,-8,-.15),new THREE.Vector3(12,8,-.15),new THREE.Vector3(-12,8,-.15)];
const border = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(borderPoints), new THREE.LineBasicMaterial({ color: 0x7885ba, transparent:true, opacity:.42 })); scene.add(border);
const runePositions = [-9.7,-6.3,-2,2,6.3,9.7];
for (const x of runePositions) {
  const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x,-8,-.1),new THREE.Vector3(x,8,-.1)]);
  scene.add(new THREE.Line(g,new THREE.LineDashedMaterial({color:0x8c83d3,transparent:true,opacity:.12,dashSize:.14,gapSize:.34})));
  (scene.children[scene.children.length - 1] as THREE.Line).computeLineDistances();
}

// A sparse physical frame and distant points of light turn the flat spell plane into an inhabited threshold.
const stone = new THREE.MeshStandardMaterial({ color: 0x202943, metalness: 0.58, roughness: 0.52 });
const brass = new THREE.MeshStandardMaterial({ color: 0x687b9d, metalness: 0.8, roughness: 0.3, emissive: 0x101b31 });
const arch = new THREE.Mesh(new THREE.TorusGeometry(13.45, 0.075, 8, 144, Math.PI), brass);
arch.position.set(0, 0, -2.2); arch.rotation.z = Math.PI / 2; scene.add(arch);
for (const side of [-1, 1]) {
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 17.2, 10), stone);
  pillar.position.set(side * 13.35, 0, -2.1); scene.add(pillar);
  const crown = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.4, 0.7), brass);
  crown.position.set(side * 13.35, 8.55, -2.1); scene.add(crown);
  const foot = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.55, 0.85), brass);
  foot.position.set(side * 13.35, -8.65, -2.1); scene.add(foot);
}
const starPositions: number[] = [];
for (let i = 0; i < 520; i++) {
  const a = i * 2.399963; const radius = 14 + ((i * 37) % 290) / 10;
  starPositions.push(Math.cos(a) * radius, Math.sin(a) * radius * 0.68, -15 - ((i * 19) % 180) / 10);
}
const starGeometry = new THREE.BufferGeometry(); starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
scene.add(new THREE.Points(starGeometry, new THREE.PointsMaterial({ color: 0x93b8e9, size: 0.09, transparent: true, opacity: 0.55, sizeAttenuation: true, depthWrite: false })));

// A physical observatory continues beyond the spell plane: a tiled causeway, repeated vault ribs,
// carved side piers, a distant gate, and an enormous moon give the player real depth and scale.
scene.add(new THREE.HemisphereLight(0x9cb9e8, 0x111322, 0.72));
const floorMaterial = new THREE.MeshStandardMaterial({ color: 0x131b2d, metalness: 0.32, roughness: 0.82, emissive: 0x090e1c, emissiveIntensity: 0.32, side: THREE.DoubleSide });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 120), floorMaterial);
floor.rotation.x = -Math.PI / 2; floor.position.set(0, -8.92, -28); scene.add(floor);
const tileMaterials = [0x1a2237, 0x202943, 0x171f34].map(color => new THREE.MeshStandardMaterial({ color, metalness: 0.38, roughness: 0.76, emissive: 0x070b16, emissiveIntensity: 0.22 }));
const tileGeometry = new THREE.BoxGeometry(4.75, 0.12, 7.72);
for (let row = 0; row < 12; row++) {
  const z = 16 - row * 7.9;
  for (let col = -3; col <= 3; col++) {
    if (Math.abs(col) === 3 && row > 2) continue;
    const tile = new THREE.Mesh(tileGeometry, tileMaterials[(row * 3 + col + 9) % tileMaterials.length]);
    tile.position.set(col * 4.82, -8.83, z); scene.add(tile);
  }
}
const causewayMaterial = new THREE.MeshStandardMaterial({ color: 0x38425e, metalness: 0.72, roughness: 0.35, emissive: 0x101b35, emissiveIntensity: 0.32 });
for (const side of [-1, 1]) {
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 96), causewayMaterial);
  rail.position.set(side * 10.1, -8.65, -27); scene.add(rail);
  for (const z of [10, -8, -26, -44]) {
    const pier = new THREE.Group(); pier.position.set(side * 14.35, -0.9, z); scene.add(pier);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.48, 15.4, 10), stone); pier.add(shaft);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.92, 0.6, 10), brass); foot.position.y = -7.65; pier.add(foot);
    const capital = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.52, 0.62, 10), brass); capital.position.y = 7.55; pier.add(capital);
    const inset = new THREE.Mesh(new THREE.BoxGeometry(0.12, 8.5, 0.18), new THREE.MeshBasicMaterial({ color: side < 0 ? 0x5bbed0 : 0x8271cc, transparent: true, opacity: 0.48 }));
    inset.position.set(-side * 0.31, 0, 0.3); pier.add(inset);
  }
}
// Perspective-scaled ribs repeat into the dark, visibly establishing the hall's vanishing point.
const ribGeometry = new THREE.TorusGeometry(13.15, 0.105, 8, 112, Math.PI);
for (const [z, scale] of [[-8, 1], [-24, 0.88], [-43, 0.74], [-65, 0.62]] as const) {
  const rib = new THREE.Mesh(ribGeometry, new THREE.MeshStandardMaterial({ color: 0x3d496b, metalness: 0.78, roughness: 0.3, emissive: 0x172243, emissiveIntensity: 0.65 }));
  rib.position.set(0, 0, z); rib.rotation.z = Math.PI / 2; rib.scale.setScalar(scale); scene.add(rib);
}
// Recessed floor sigils and the tiled center path lead from the player toward the spell plane.
const floorSigilMaterial = new THREE.MeshBasicMaterial({ color: 0x6576ac, transparent: true, opacity: 0.16, side: THREE.DoubleSide });
for (const z of [7, -12, -33, -56]) {
  const sigil = new THREE.Mesh(new THREE.TorusGeometry(z === 7 ? 4.8 : 6.2, 0.028, 5, 96), floorSigilMaterial);
  sigil.rotation.x = Math.PI / 2; sigil.position.set(0, -8.745, z); scene.add(sigil);
}
const seamPositions: number[] = [];
for (let x = -30; x <= 30; x += 4.82) seamPositions.push(x, -8.755, 31, x, -8.755, -86);
for (let z = 28; z >= -86; z -= 7.9) seamPositions.push(-31, -8.755, z, 31, -8.755, z);
const seamGeometry = new THREE.BufferGeometry(); seamGeometry.setAttribute('position', new THREE.Float32BufferAttribute(seamPositions, 3));
scene.add(new THREE.LineSegments(seamGeometry, new THREE.LineBasicMaterial({ color: 0x7382aa, transparent: true, opacity: 0.1 })));
// A great gate behind the resonator field and a distant moon make the arena part of a larger place.
const gate = new THREE.Group(); gate.position.set(0, 0, -52); scene.add(gate);
// The gate is cut from a solid, beveled bulkhead. Its dark inner seal is gameplay state, not decoration.
const bulkheadShape = new THREE.Shape(); bulkheadShape.absarc(0, 0, 15.3, 0, Math.PI * 2, false);
const aperture = new THREE.Path(); aperture.absarc(0, 0, 9.35, 0, Math.PI * 2, true); bulkheadShape.holes.push(aperture);
const bulkhead = new THREE.Mesh(new THREE.ExtrudeGeometry(bulkheadShape, { depth: 0.72, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: 0.08, bevelThickness: 0.08 }), new THREE.MeshStandardMaterial({ color: 0x181e31, metalness: 0.62, roughness: 0.68, emissive: 0x080d1b, emissiveIntensity: 0.34 }));
bulkhead.position.z = -0.92; gate.add(bulkhead);
for (const [radius, tube, color] of [[9.45, 0.18, 0x647daf], [8.8, 0.045, 0x7be9df], [8.15, 0.035, 0xa68aff]] as const) {
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 128), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: tube > 0.1 ? 0.2 : 0.52, blending: THREE.AdditiveBlending, depthWrite: false }));
  gate.add(hoop);
}
const gateSealMaterial = new THREE.MeshBasicMaterial({ color: 0x080b16, transparent: true, opacity: 0.96, side: THREE.DoubleSide, depthWrite: true });
const gateSeal = new THREE.Mesh(new THREE.CircleGeometry(9.3, 128), gateSealMaterial); gateSeal.position.z = 0.2; gate.add(gateSeal);
// Beyond the sealed aperture hangs a world large enough to dwarf the observatory's own gate.
const farWorldCanvas = document.createElement('canvas'); farWorldCanvas.width = 768; farWorldCanvas.height = 384;
const farWorldContext = farWorldCanvas.getContext('2d')!; farWorldContext.fillStyle = '#131b31'; farWorldContext.fillRect(0, 0, farWorldCanvas.width, farWorldCanvas.height);
let textureSeed = 0x4a37d1; const textureRandom = () => { textureSeed = (textureSeed * 1664525 + 1013904223) >>> 0; return textureSeed / 0x100000000; };
for (let i = 0; i < 24; i++) {
  const x = textureRandom() * farWorldCanvas.width, y = textureRandom() * farWorldCanvas.height, radius = 16 + textureRandom() * 90;
  const gradient = farWorldContext.createRadialGradient(x, y, 0, x, y, radius);
  const tint = i % 5 === 0 ? '111, 143, 185' : i % 3 === 0 ? '111, 82, 150' : '51, 91, 137';
  gradient.addColorStop(0, `rgba(${tint}, ${0.3 + textureRandom() * 0.22})`); gradient.addColorStop(1, 'rgba(4, 8, 19, 0)');
  farWorldContext.fillStyle = gradient; farWorldContext.beginPath(); farWorldContext.ellipse(x, y, radius * 1.8, radius * (.48 + textureRandom() * .5), textureRandom() * Math.PI, 0, Math.PI * 2); farWorldContext.fill();
}
// Large irregular strata and a few bright fractures keep the hidden world legible at gameplay scale.
for (let region = 0; region < 9; region++) {
  const cx = 32 + textureRandom() * (farWorldCanvas.width - 64), cy = 28 + textureRandom() * (farWorldCanvas.height - 56);
  const rx = 24 + textureRandom() * 62, ry = 12 + textureRandom() * 34, phase = textureRandom() * Math.PI * 2;
  farWorldContext.beginPath();
  for (let point = 0; point <= 18; point++) {
    const angle = point / 18 * Math.PI * 2, wobble = 0.72 + textureRandom() * 0.48;
    const px = cx + Math.cos(angle + phase) * rx * wobble, py = cy + Math.sin(angle + phase) * ry * wobble;
    if (point === 0) farWorldContext.moveTo(px, py); else farWorldContext.lineTo(px, py);
  }
  farWorldContext.closePath(); farWorldContext.fillStyle = region % 3 === 0 ? 'rgba(107, 129, 172, 0.34)' : 'rgba(62, 91, 137, 0.38)'; farWorldContext.fill();
  farWorldContext.strokeStyle = 'rgba(170, 191, 218, 0.38)'; farWorldContext.lineWidth = 1.6; farWorldContext.stroke();
}
for (let scar = 0; scar < 4; scar++) {
  const startX = 56 + textureRandom() * 620, startY = 28 + textureRandom() * 320;
  farWorldContext.beginPath(); farWorldContext.moveTo(startX, startY);
  for (let segment = 0; segment < 5; segment++) {
    const x = startX + (textureRandom() - 0.5) * 100, y = startY + (segment + 1) * (textureRandom() - 0.35) * 25;
    farWorldContext.quadraticCurveTo(startX + (textureRandom() - 0.5) * 110, startY + segment * 16, x, y);
  }
  farWorldContext.strokeStyle = 'rgba(208, 178, 160, 0.42)'; farWorldContext.lineWidth = 2.3; farWorldContext.stroke();
}
for (let y = 10; y < farWorldCanvas.height; y += 9) {
  farWorldContext.beginPath();
  for (let x = 0; x <= farWorldCanvas.width; x += 8) {
    const wave = Math.sin(x * .012 + y * .027) * 6 + Math.sin(x * .031 - y * .016) * 3;
    if (x === 0) farWorldContext.moveTo(x, y + wave); else farWorldContext.lineTo(x, y + wave);
  }
  farWorldContext.strokeStyle = y % 5 === 0 ? 'rgba(150, 190, 220, 0.25)' : 'rgba(130, 122, 188, 0.18)'; farWorldContext.lineWidth = y % 4 === 0 ? 1.6 : 0.9; farWorldContext.stroke();
}
for (let i = 0; i < 620; i++) {
  const x = textureRandom() * farWorldCanvas.width, y = textureRandom() * farWorldCanvas.height, alpha = .1 + textureRandom() * .18;
  farWorldContext.fillStyle = `rgba(${i % 4 === 0 ? '183, 164, 207' : '148, 179, 208'}, ${alpha})`; farWorldContext.fillRect(x, y, .7 + textureRandom() * 1.8, .7 + textureRandom() * 1.8);
}
const farWorldTexture = new THREE.CanvasTexture(farWorldCanvas); farWorldTexture.colorSpace = THREE.SRGBColorSpace;
const farWorld = new THREE.Mesh(new THREE.SphereGeometry(32, 64, 48), new THREE.MeshStandardMaterial({ color: 0xf4f5ff, map: farWorldTexture, metalness: 0.08, roughness: 0.94, emissive: 0x354968, emissiveIntensity: 0.58 }));
farWorld.position.set(0, 1.2, -120); scene.add(farWorld);
const farAtmosphere = new THREE.Mesh(new THREE.SphereGeometry(33.2, 40, 28), new THREE.MeshBasicMaterial({ color: 0x6079b8, transparent: true, opacity: 0.055, blending: THREE.AdditiveBlending, depthWrite: false }));
farAtmosphere.position.copy(farWorld.position); scene.add(farAtmosphere);
const farOrbit = new THREE.Mesh(new THREE.TorusGeometry(37, 0.085, 7, 144), new THREE.MeshBasicMaterial({ color: 0x809acb, transparent: true, opacity: 0.46, depthWrite: false }));
farOrbit.position.copy(farWorld.position); farOrbit.rotation.set(0.64, -0.18, 0.24); scene.add(farOrbit);
const moonMaterial = new THREE.MeshStandardMaterial({ color: 0x56659d, metalness: 0.18, roughness: 0.9, emissive: 0x273666, emissiveIntensity: 0.42 });
const moon = new THREE.Mesh(new THREE.IcosahedronGeometry(5.3, 5), moonMaterial); moon.position.set(-18, 16, -105); scene.add(moon);
const moonAura = new THREE.Mesh(new THREE.SphereGeometry(5.75, 32, 20), new THREE.MeshBasicMaterial({ color: 0x586dc3, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false })); moonAura.position.copy(moon.position); scene.add(moonAura);
const moonOrbit = new THREE.Mesh(new THREE.TorusGeometry(6.9, 0.045, 6, 128), new THREE.MeshBasicMaterial({ color: 0x7a9eda, transparent: true, opacity: 0.34, depthWrite: false })); moonOrbit.position.copy(moon.position); moonOrbit.rotation.set(0.72, 0.15, -0.28); scene.add(moonOrbit);
for (const side of [-1, 1]) {
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.45, 1), new THREE.MeshStandardMaterial({ color: side < 0 ? 0x49c8cf : 0x9674e7, metalness: 0.34, roughness: 0.24, emissive: side < 0 ? 0x13505f : 0x311d63, emissiveIntensity: 1.25, transparent: true, opacity: 0.82 }));
  crystal.position.set(side * 10.8, 2.1, -13); crystal.scale.set(0.78, 1.5, 0.72); crystal.rotation.set(0.22 * side, 0.3 * side, 0.14 * side); scene.add(crystal);
  const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), new THREE.MeshBasicMaterial({ color: side < 0 ? 0x67e8de : 0xb39aff }));
  lantern.position.set(side * 12.7, 5.1, -9); scene.add(lantern);
  const light = new THREE.PointLight(side < 0 ? 0x47d9df : 0x946aff, 4.2, 17, 2.2); light.position.copy(lantern.position); scene.add(light);
}

interface TargetVisual { group: THREE.Group; core: THREE.Mesh; ring: THREE.Mesh; ringMaterial: THREE.MeshBasicMaterial; halo: THREE.Mesh; telegraph: THREE.Line; telegraphPosition: THREE.BufferAttribute; telegraphDistance: THREE.BufferAttribute; label: THREE.Sprite; material: THREE.MeshBasicMaterial }
const targetVisuals = new Map<string, TargetVisual>();
const targetPalette: Record<string, number> = { Cinder: 0xff7b73, Tide: 0x62d9ff, Gale: 0xc18bff, Aether: 0x7dffe1 };
interface GateLock { ringMaterial: THREE.MeshBasicMaterial; coreMaterial: THREE.MeshBasicMaterial }
const gateLocks = new Map<string, GateLock>();
sim.targets.forEach((target, index) => {
  const angle = Math.PI / 2 - index * Math.PI / 2; const color = targetPalette[target.id];
  const ringMaterial = new THREE.MeshBasicMaterial({ color: 0x626b83, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.07, 7, 36), ringMaterial);
  ring.position.set(Math.cos(angle) * 8.95, Math.sin(angle) * 8.95, 0.28); gate.add(ring);
  const coreMaterial = new THREE.MeshBasicMaterial({ color: 0x78839a, transparent: true, opacity: 0.2, depthWrite: false });
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), coreMaterial);
  core.position.set(ring.position.x, ring.position.y, 0.3); gate.add(core);
  gateLocks.set(target.id, { ringMaterial, coreMaterial });
});
const makeLabel = (text: string, color: string) => {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const ctx = c.getContext('2d')!;
  ctx.font = '600 22px monospace'; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.fillText(text,128,39);
  const tex = new THREE.CanvasTexture(c); const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })); s.scale.set(2.8,.7,1); return s;
};
for (const t of sim.targets) {
  const color = targetPalette[t.id]; const group = new THREE.Group(); scene.add(group);
  const haloMat = new THREE.MeshBasicMaterial({ color, transparent:true, opacity:.1, side:THREE.DoubleSide, blending:THREE.AdditiveBlending, depthWrite:false });
  const halo = new THREE.Mesh(circle(t.radius * 1.8), haloMat); halo.position.z=-.01; group.add(halo);
  const ringMaterial = new THREE.MeshBasicMaterial({color,transparent:true,opacity:.72,side:THREE.DoubleSide,depthWrite:false}); const ring = new THREE.Mesh(new THREE.RingGeometry(t.radius*.77,t.radius,64), ringMaterial); group.add(ring);
  const dimensionalRim = new THREE.Mesh(new THREE.TorusGeometry(t.radius * .86, .045, 7, 48), new THREE.MeshStandardMaterial({ color, metalness: .72, roughness: .24, emissive: color, emissiveIntensity: .48 })); dimensionalRim.position.z=.04; group.add(dimensionalRim);
  const coreMat = new THREE.MeshBasicMaterial({color,transparent:true,opacity:.56,depthWrite:false}); const core = new THREE.Mesh(new THREE.SphereGeometry(t.radius*.4,20,14),coreMat); core.position.z=.07; group.add(core);
  const crown = new THREE.Mesh(new THREE.OctahedronGeometry(t.radius*.15,1),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.8})); crown.position.set(0,t.radius*1.22,.08); group.add(crown);
  const telegraphGeom = new THREE.BufferGeometry();
  const telegraphPosition = new THREE.BufferAttribute(new Float32Array(6),3).setUsage(THREE.DynamicDrawUsage);
  const telegraphDistance = new THREE.BufferAttribute(new Float32Array(2),1).setUsage(THREE.DynamicDrawUsage);
  telegraphGeom.setAttribute('position',telegraphPosition);telegraphGeom.setAttribute('lineDistance',telegraphDistance);
  const telegraph = new THREE.Line(telegraphGeom,new THREE.LineDashedMaterial({color,transparent:true,opacity:.48,dashSize:.12,gapSize:.1})); scene.add(telegraph);
  const label=makeLabel(`${t.id.toUpperCase()} · ${t.required}E`, new THREE.Color(color).getStyle()); label.position.set(0,-t.radius-0.5,.1); group.add(label);
  targetVisuals.set(t.id,{group,core,ring,ringMaterial,halo,telegraph,telegraphPosition,telegraphDistance,label,material:coreMat});
}

interface TrailVisual { line: THREE.Line; attr: THREE.BufferAttribute; head: THREE.Mesh; aura: THREE.Mesh; selection: THREE.Mesh; label: THREE.Sprite; material: THREE.LineBasicMaterial }
const trailPool: TrailVisual[] = [];
for (let i=0;i<MAX_BRANCHES;i++) {
  const positions = new Float32Array(84*3); const geom = new THREE.BufferGeometry(); const attr = new THREE.BufferAttribute(positions,3); attr.setUsage(THREE.DynamicDrawUsage); geom.setAttribute('position',attr); geom.setDrawRange(0,0);
  const material = new THREE.LineBasicMaterial({color:colors[i],transparent:true,opacity:.9,linewidth:1.5,blending:THREE.AdditiveBlending,depthWrite:false});
  const line = new THREE.Line(geom,material); scene.add(line);
  const head = new THREE.Mesh(circle(.13,16),mat(colors[i])); head.position.z=.35; scene.add(head);
  const aura = new THREE.Mesh(circle(.35,24),mat(colors[i],.16)); aura.position.z=.25; scene.add(aura);
  const selection = new THREE.Mesh(new THREE.RingGeometry(.4,.44,32),new THREE.MeshBasicMaterial({color:0xf0efff,transparent:true,opacity:.85,side:THREE.DoubleSide,depthWrite:false}));selection.position.z=.3;scene.add(selection);
  const label=makeLabel(`BRANCH ${i+1}`,new THREE.Color(colors[i]).getStyle());label.scale.set(1.5,.38,1);label.position.z=.42;scene.add(label);
  trailPool.push({line,attr,head,aura,selection,label,material});
}

const particleGeo = new THREE.SphereGeometry(.045,6,6);
interface Particle { mesh: THREE.Mesh; vx:number; vy:number; life:number; max:number }
const particles: Particle[] = [];
for(let i=0;i<84;i++){const mesh=new THREE.Mesh(particleGeo,new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending}));scene.add(mesh);particles.push({mesh,vx:0,vy:0,life:0,max:0});}
interface EventPulse { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; life: number; duration: number; radius: number }
const pulseGeometry=new THREE.RingGeometry(.9,1,48);const pulsePool:EventPulse[]=[];
for(let i=0;i<12;i++){const material=new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,depthWrite:false});const mesh=new THREE.Mesh(pulseGeometry,material);mesh.position.z=.33;mesh.visible=false;scene.add(mesh);pulsePool.push({mesh,material,life:0,duration:0,radius:1});}
sim.onEffect=(x,y,strength)=>{
  const count=sim.reducedMotion?8:Math.min(28,Math.round(12+strength*9));
  let emitted=0;
  for(const p of particles){if(p.life>0)continue;const a=sim.rng.next()*Math.PI*2;const speed=.6+sim.rng.next()*2.5*strength;p.mesh.position.set(x,y,.4+sim.rng.next()*.2);p.vx=Math.cos(a)*speed;p.vy=Math.sin(a)*speed;p.max=.35+sim.rng.next()*.6;p.life=p.max;(p.mesh.material as THREE.MeshBasicMaterial).color.setHex(colors[Math.floor(sim.rng.next()*colors.length)]);p.mesh.scale.setScalar(.8+sim.rng.next()*1.4);(p.mesh.material as THREE.MeshBasicMaterial).opacity=.9;emitted++;if(emitted>=count)break;}
  const pulse=pulsePool.find(p=>p.life<=0);if(pulse){pulse.life=pulse.duration=sim.reducedMotion ? 0.26 : 0.66 + strength * 0.12;pulse.radius=.7+strength*1.05;pulse.material.color.setHex(strength<.8?0xffd06f:strength<1.1?0x9caeff:0xf7f3ff);pulse.material.opacity=.85;pulse.mesh.position.set(x,y,.33);pulse.mesh.scale.setScalar(.1);pulse.mesh.visible=true;}
};

const $=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const scoreEl=$('score'),chainEl=$('chain'),precisionEl=$('precision'),efficiencyEl=$('efficiency'),timeEl=$('time'),countEl=$('branchCount'),energyEl=$('energyTotal'),targetCountEl=$('targetCount'),targetList=$('targetList'),branchList=$('branchList'),perfEl=$('perf'),center=$('centerMessage'),toast=$('toast');
let toastTimer=0;const notify=(text:string)=>{toast.textContent=text;toast.classList.add('show');window.clearTimeout(toastTimer);toastTimer=window.setTimeout(()=>toast.classList.remove('show'),1450);};
const timeText=(seconds:number)=>{const n=Math.ceil(seconds);return `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;};
let lastUiTick=-1;let renderedBranchSignature:string|null=null;let renderedTargetRows=false;let aimSound=false;let audioContext:AudioContext|null=null;let audioGain:GainNode|null=null;const frameSamples:number[]=[];
function playTone(frequency=690){if(!aimSound)return;try{if(!audioContext)audioContext=new AudioContext();if(!audioGain){audioGain=audioContext.createGain();audioGain.connect(audioContext.destination);}audioGain.gain.value=Number(($('volume') as HTMLInputElement).value)*.08;const oscillator=audioContext.createOscillator();oscillator.type='sine';oscillator.frequency.value=frequency;oscillator.connect(audioGain);oscillator.start();oscillator.stop(audioContext.currentTime+.12);}catch{}}
function drawHud(force=false){
  if(!force&&lastUiTick===sim.tick)return;lastUiTick=sim.tick;
  scoreEl.textContent=String(sim.score).padStart(6,'0');chainEl.textContent=`×${sim.chain}`;precisionEl.textContent=sim.activations.length?`${Math.round(sim.precision/sim.activations.length*100)}%`:'—';efficiencyEl.textContent=`${Math.round(sim.efficiency)}%`;timeEl.textContent=sim.mode==='practice'?'∞':timeText(sim.remaining);targetCountEl.textContent=`${sim.targets.filter(t=>t.activated).length} / ${sim.targets.length}`;countEl.textContent=`${sim.activeCount} / 8`;energyEl.textContent=sim.remainingEnergy.toFixed(1);
  $('timeProgress').style.width=sim.mode==='practice'?'100%':`${sim.remaining/120*100}%`;($('castButton') as HTMLButtonElement).disabled=sim.hasCast||sim.finished;($('slowToggle') as HTMLInputElement).checked=sim.slowPractice;($('assistToggle') as HTMLInputElement).checked=sim.aimAssist;($('motionToggle') as HTMLInputElement).checked=sim.reducedMotion;
  if(!renderedTargetRows){targetList.innerHTML=sim.targets.map(t=>`<div class="target-row" data-target="${t.id}"><span class="target-dot" style="color:#${targetPalette[t.id].toString(16)}"></span><span>${t.id}</span><small>${t.required}E</small></div>`).join('');renderedTargetRows=true;}
  sim.targets.forEach((t,i)=>targetList.children[i]?.classList.toggle('done',t.activated));
  const live=sim.branches.filter(b=>b.alive);const emptyState=sim.finished?'finished':sim.hasCast?'spent':'empty';const signature=`${live.map(b=>b.id).join(',')}|${live.length?'live':emptyState}`;
  if(signature!==renderedBranchSignature){renderedBranchSignature=signature;if(!live.length)branchList.innerHTML=`<div class="empty-state">${sim.finished?'No active branches':sim.hasCast?'Trajectory spent · R to reset':'Cast to begin your performance'}</div>`;else branchList.innerHTML=live.map(b=>`<button class="branch-row" data-id="${b.id}" data-energy-display="${Math.round(b.energy)}" aria-label="Select branch ${b.id}, ${Math.floor(b.energy)} energy"><span class="branch-index">${String(b.id).padStart(2,'0')}</span><span class="branch-meta"><span class="branch-name">BRANCH ${b.id}</span><span class="energy-bar"><span class="energy-fill" style="display:block;width:${Math.max(0,b.energy)}%"></span></span></span><span class="energy-number">${b.energy.toFixed(0)}E</span></button>`).join('');branchList.querySelectorAll<HTMLButtonElement>('.branch-row').forEach(el=>el.onclick=()=>{sim.selectedId=Number(el.dataset.id);drawHud(true);});}
  for(const b of live){const el=branchList.querySelector<HTMLButtonElement>(`[data-id="${b.id}"]`);if(!el)continue;el.classList.toggle('selected',b.id===sim.selectedId);el.querySelector('.branch-name')!.textContent=`${b.id===sim.selectedId?'SELECTED':'BRANCH'} ${b.id}`;if(el.dataset.energyDisplay!==String(Math.round(b.energy))){el.dataset.energyDisplay=String(Math.round(b.energy));el.setAttribute('aria-label',`Select branch ${b.id}, ${Math.floor(b.energy)} energy`);el.querySelector<HTMLElement>('.energy-fill')!.style.width=`${Math.max(0,b.energy)}%`;el.querySelector<HTMLElement>('.energy-number')!.textContent=`${b.energy.toFixed(0)}E`;}}
  perfEl.textContent=frameSamples.length?`${SpellSimulation.percentile(frameSamples,.95).toFixed(1)} ms`:'—';
  if(sim.finished){$('app').classList.add('finished');center.textContent=`TIME · ${sim.score.toLocaleString()} POINTS · ${sim.activations.length} ACTIVATIONS`;}
  else if(sim.hasCast&&sim.activeCount===0)center.textContent=sim.liveTargets.length===0?'ALL FOUR ANSWERED · GATE OPEN':'CAST SPENT · R TO RESET';
}

let lastGateCharge = -1;
function syncGateToResonators(){
  const charged = sim.targets.reduce((count, target) => count + Number(target.activated), 0);
  if (charged === lastGateCharge) return;
  lastGateCharge = charged;
  gateSeal.visible = charged < sim.targets.length;
  gateSeal.scale.setScalar(Math.max(0.035, 1 - charged * 0.24));
  gateSealMaterial.opacity = 0.96 * (1 - charged / sim.targets.length);
  for (const target of sim.targets) {
    const lock = gateLocks.get(target.id)!; const color = targetPalette[target.id];
    lock.ringMaterial.color.setHex(target.activated ? color : 0x626b83);
    lock.ringMaterial.opacity = target.activated ? 0.86 : 0.32;
    lock.coreMaterial.color.setHex(target.activated ? color : 0x78839a);
    lock.coreMaterial.opacity = target.activated ? 0.92 : 0.2;
  }
}

function syncVisuals(time:number){
  syncGateToResonators();
  for(const t of sim.targets){const v=targetVisuals.get(t.id)!;const answered=t.activated;v.group.position.set(t.activationX??t.x,t.activationY??t.y,0);v.group.visible=true;v.core.scale.setScalar(answered||sim.reducedMotion?1:.8+Math.sin(time*3+t.phase)*.1);v.ring.rotation.z=answered||sim.reducedMotion?0:time*.22;v.material.color.setHex(answered?0xaab8d7:targetPalette[t.id]);v.material.opacity=answered?.16:.4;v.ringMaterial.color.setHex(answered?0x8e9ab4:targetPalette[t.id]);v.ringMaterial.opacity=answered?.38:.72;(v.halo.material as THREE.MeshBasicMaterial).opacity=answered?.025:sim.reducedMotion ? 0.08 : 0.08 + 0.04 * Math.sin(time*2+t.phase);
    const vx=-Math.sin(time*t.speed+t.phase)*t.orbit*t.speed;const vy=Math.cos(time*t.speed*1.27+t.phase)*t.orbit*1.14*t.speed*1.27;const positions=v.telegraphPosition.array as Float32Array;positions[0]=t.x;positions[1]=t.y;positions[2]=-.08;positions[3]=t.x+vx*.65;positions[4]=t.y+vy*.65;positions[5]=-.08;v.telegraphPosition.needsUpdate=true;(v.telegraphDistance.array as Float32Array)[1]=Math.hypot(vx,vy)*.65;v.telegraphDistance.needsUpdate=true;v.telegraph.visible=!t.activated;
  }
  const live=sim.branches.filter(b=>b.alive);
  trailPool.forEach((v,i)=>{const b=live[i];if(!b){v.line.visible=v.head.visible=v.aura.visible=v.selection.visible=v.label.visible=false;return;}v.line.visible=v.head.visible=v.aura.visible=v.label.visible=true;const n=Math.min(84,b.trail.length);for(let j=0;j<n;j++){const p=b.trail[b.trail.length-n+j];v.attr.array[j*3]=p[0];v.attr.array[j*3+1]=p[1];v.attr.array[j*3+2]=.2;}v.attr.needsUpdate=true;v.line.geometry.setDrawRange(0,n);v.material.opacity=.25+.65*Math.min(1,b.energy/70);v.head.position.set(b.x,b.y,.35);v.aura.position.set(b.x,b.y,.25);const energyScale=.7+Math.min(1,b.energy/100)*.75;v.aura.scale.setScalar(energyScale);v.selection.position.set(b.x,b.y,.31);v.selection.visible=b.id===sim.selectedId;v.label.position.set(b.x,b.y+.6,.42);v.label.visible=b.id===sim.selectedId;});
}

function updateTransientVfx(dt:number){if(dt<=0)return;for(const pulse of pulsePool){if(pulse.life<=0)continue;pulse.life=Math.max(0,pulse.life-dt);const progress=1-pulse.life/pulse.duration;pulse.mesh.scale.setScalar(.1+pulse.radius*progress);pulse.material.opacity=Math.max(0,Math.sin(Math.PI*(.12+.78*progress))*.72);if(pulse.life===0){pulse.mesh.visible=false;pulse.material.opacity=0;}}for(const p of particles){if(p.life<=0)continue;p.life=Math.max(0,p.life-dt);p.mesh.position.x+=p.vx*dt;p.mesh.position.y+=p.vy*dt;const decay=Math.pow(.985,dt*60);p.vx*=decay;p.vy*=decay;(p.mesh.material as THREE.MeshBasicMaterial).opacity=Math.max(0,p.life/p.max);}}

let viewport={left:0,bottom:0,width:1,height:1};
function resize(){
  const w=window.innerWidth,h=window.innerHeight;renderer.setSize(w,h,false);renderer.setPixelRatio(Math.min(1.5,window.devicePixelRatio||1));
  const ratio=1.5,cssW=Math.min(w,h*ratio),cssH=cssW/ratio,top=(h-cssH)/2;
  viewport={left:(w-cssW)/2,bottom:h-top-cssH,width:cssW,height:cssH};camera.aspect=viewport.width/viewport.height;camera.updateProjectionMatrix();
}
window.addEventListener('resize',resize);resize();
const raycaster=new THREE.Raycaster();const pointerNdc=new THREE.Vector2();const movementKeys=new Set<string>();
function planeHit(origin:THREE.Vector3,direction:THREE.Vector3){
  const distance=-origin.z/direction.z;
  const point=direction.z<-.015&&distance>0?origin.clone().addScaledVector(direction,distance):origin.clone().addScaledVector(direction,24);
  return{x:THREE.MathUtils.clamp(point.x,-11.7,11.7),y:THREE.MathUtils.clamp(point.y,-7.7,7.7)};
}
function screenToWorld(clientX:number,clientY:number){
  const rect=canvas.getBoundingClientRect(),top=rect.height-(viewport.bottom+viewport.height);
  pointerNdc.set(((clientX-viewport.left)/viewport.width)*2-1,1-((clientY-top)/viewport.height)*2);
  raycaster.setFromCamera(pointerNdc,camera);return planeHit(raycaster.ray.origin,raycaster.ray.direction);
}
function crosshairPoint(){raycaster.setFromCamera(new THREE.Vector2(0,0),camera);return planeHit(raycaster.ray.origin,raycaster.ray.direction);}
function wandPoint(){camera.updateMatrixWorld(true);const origin=focusOrigin.getWorldPosition(new THREE.Vector3()),direction=camera.getWorldDirection(new THREE.Vector3());return planeHit(origin,direction);}
function selectNearest(x:number,y:number):Branch|undefined{return sim.branches.filter(b=>b.alive).map(b=>({b,d:Math.hypot(b.x-x,b.y-y)})).sort((a,c)=>a.d-c.d)[0]?.b;}
function cast(point=crosshairPoint()){
  const origin=wandPoint(),angle=Math.atan2(point.y-origin.y,point.x-origin.x);
  if(!sim.cast({x:origin.x,y:origin.y,angle})){notify(sim.activeCount?'Only one initial cast per performance':'Cast unavailable');return;}
  spellKick=1;center.textContent='';drawHud(true);playTone(520);
}
function split(){if(!sim.split())notify(sim.activeCount>=MAX_BRANCHES?'Branch limit reached':'Select an active branch with at least 10 energy');else{notify('Split · 7 energy operation cost');drawHud(true);playTone(790);}}
function merge(){if(!sim.merge())notify('No compatible branch within merge range');else{notify('Merged · 5% energy operation loss');drawHud(true);playTone(440);}}
$('castButton').addEventListener('click',()=>cast());$('splitButton').addEventListener('click',split);$('mergeButton').addEventListener('click',merge);$('resetButton').addEventListener('click',()=>{sim.reset(sim.mode);$('app').classList.remove('paused','finished');center.textContent='';notify('Performance reset');drawHud();});
$('arcadeMode').addEventListener('click',()=>{sim.reset('arcade');$('app').classList.remove('paused','finished');center.textContent='';$('arcadeMode').classList.add('active');$('practiceMode').classList.remove('active');drawHud();});
$('practiceMode').addEventListener('click',()=>{sim.reset('practice');$('app').classList.remove('paused','finished');center.textContent='PRACTICE · NO TIME LIMIT';$('practiceMode').classList.add('active');$('arcadeMode').classList.remove('active');drawHud();});
function togglePause(){if(sim.finished)return;sim.paused=!sim.paused;$('app').classList.toggle('paused',sim.paused);}
$('pauseButton').addEventListener('click',togglePause);
$('slowToggle').addEventListener('change',e=>sim.setSetting('slowPractice',(e.target as HTMLInputElement).checked));$('assistToggle').addEventListener('change',e=>sim.setSetting('aimAssist',(e.target as HTMLInputElement).checked));$('motionToggle').addEventListener('change',e=>sim.setSetting('reducedMotion',(e.target as HTMLInputElement).checked));
const setAudio=(enabled:boolean)=>{aimSound=enabled;($('audioToggle') as HTMLInputElement).checked=enabled;$('soundToggle').innerHTML=enabled?'♫ <span>ON</span>':'♫ <span>OFF</span>';};$('soundToggle').addEventListener('click',()=>setAudio(!aimSound));$('audioToggle').addEventListener('change',e=>setAudio((e.target as HTMLInputElement).checked));$('volume').addEventListener('input',e=>{if(audioGain)audioGain.gain.value=Number((e.target as HTMLInputElement).value)*.08;});
function cycleSelection(direction:number){const live=sim.branches.filter(b=>b.alive);if(!live.length)return;let i=live.findIndex(b=>b.id===sim.selectedId);i=(i+direction+live.length)%live.length;sim.selectedId=live[i].id;drawHud(true);}
const focusButton=$<HTMLButtonElement>('focusButton');
focusButton.addEventListener('click',()=>{if('requestPointerLock'in canvas)canvas.requestPointerLock();else notify('Mouse capture is not available in this browser');});
document.addEventListener('pointerlockchange',()=>{const focused=document.pointerLockElement===canvas;$('app').classList.toggle('in-focus',focused);focusButton.hidden=focused;if(focused){focusButton.blur();canvas.focus({preventScroll:true});}else movementKeys.clear();});
document.addEventListener('pointerlockerror',()=>notify('Could not capture mouse · use click-to-aim instead'));
canvas.addEventListener('contextmenu',e=>e.preventDefault());
let pointerDown=false,lastAimTick=-10;
canvas.addEventListener('pointerdown',e=>{
  if(sim.paused||sim.finished)return;
  if(document.pointerLockElement===canvas){const p=crosshairPoint();if(!sim.hasCast)cast(p);else if(sim.selected)sim.aim(p.x,p.y);return;}
  canvas.setPointerCapture(e.pointerId);pointerDown=true;const p=screenToWorld(e.clientX,e.clientY);
  if(!sim.hasCast)cast(p);else{const near=selectNearest(p.x,p.y);if(near&&Math.hypot(near.x-p.x,near.y-p.y)<1.35)sim.selectedId=near.id;if(sim.selected)sim.aim(p.x,p.y);}
  drawHud(true);
});
canvas.addEventListener('pointermove',e=>{
  if(document.pointerLockElement===canvas){yaw=THREE.MathUtils.clamp(yaw-e.movementX*.0022,-1.1,1.1);pitch=THREE.MathUtils.clamp(pitch-e.movementY*.0022,-.58,.58);camera.rotation.set(pitch,yaw,0,'YXZ');if(!sim.paused&&sim.hasCast&&sim.selected&&sim.tick-lastAimTick>=4){const p=crosshairPoint();sim.aim(p.x,p.y);lastAimTick=sim.tick;}return;}
  if(!pointerDown||!sim.selected)return;if(sim.tick-lastAimTick>=4){const p=screenToWorld(e.clientX,e.clientY);sim.aim(p.x,p.y);lastAimTick=sim.tick;}
});
canvas.addEventListener('pointerup',()=>pointerDown=false);canvas.addEventListener('pointercancel',()=>pointerDown=false);
window.addEventListener('keydown',e=>{
  const target=e.target as HTMLElement;if(target.matches('input,textarea,select,[contenteditable="true"]')||(target.matches('button,summary')&&(e.code==='Space'||e.code==='Enter')))return;
  if(['KeyW','KeyA','KeyS','KeyD'].includes(e.code)){movementKeys.add(e.code);e.preventDefault();return;}
  if(e.code==='Space'){e.preventDefault();cast();}else if(e.key.toLowerCase()==='q')cycleSelection(-1);else if(e.key.toLowerCase()==='e')cycleSelection(1);else if(e.key.toLowerCase()==='f')split();else if(e.key.toLowerCase()==='m')merge();
  else if(e.key.toLowerCase()==='r'){sim.reset(sim.mode);$('app').classList.remove('paused','finished');center.textContent='';drawHud();}
  else if(e.key==='Escape'){if(document.pointerLockElement===canvas)document.exitPointerLock();else if(sim.paused)togglePause();else if(pointerDown||(sim.selected&&sim.selected.desiredAngle!==null)){pointerDown=false;sim.cancel();notify('Aim cancelled');}else togglePause();}
  else if(e.key==='ArrowLeft'){e.preventDefault();sim.turn(-1);}else if(e.key==='ArrowRight'){e.preventDefault();sim.turn(1);}else if(e.key==='ArrowUp'){e.preventDefault();sim.boost(1);}else if(e.key==='ArrowDown'){e.preventDefault();sim.boost(-1);}
});
window.addEventListener('keyup',e=>movementKeys.delete(e.code));window.addEventListener('blur',()=>movementKeys.clear());
$('exportButton').addEventListener('click',()=>{const data=JSON.stringify(sim.exportEvents(),null,2);const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`aethervfx-performance-${sim.seed}-${Date.now()}.json`;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);notify('Performance event JSON exported');});
$('importFile').addEventListener('change',async e=>{
  const input=e.target as HTMLInputElement;const file=input.files?.[0];if(!file)return;
  try{
    if(file.size>8_000_000)throw new Error('Event recording exceeds 8 MB');
    const data:unknown=JSON.parse(await file.text());
    if(!validatePerformanceRecording(data,sim.seed))throw new Error('Invalid or incompatible event recording');
    const recording=data;sim.loadReplay(recording.events,recording.settings,recording.mode);
    $('arcadeMode').classList.toggle('active',recording.mode==='arcade');$('practiceMode').classList.toggle('active',recording.mode==='practice');
    ($('slowToggle') as HTMLInputElement).checked=sim.slowPractice;($('assistToggle') as HTMLInputElement).checked=sim.aimAssist;($('motionToggle') as HTMLInputElement).checked=sim.reducedMotion;
    $('app').classList.remove('paused','finished');center.textContent='REPLAY · INPUT EVENTS';notify('Deterministic event replay started');drawHud(true);
  }catch{notify('Could not read AetherVFX event JSON');}finally{input.value='';}
});

let lastFrame=performance.now(),accumulator=0;function animate(now:number){
  const frameStart=performance.now();requestAnimationFrame(animate);const wallDelta=Math.min(.1,(now-lastFrame)/1000);lastFrame=now;let visualDelta=0;
  if(!sim.paused&&!sim.finished){
    const forward=Number(movementKeys.has('KeyW'))-Number(movementKeys.has('KeyS')),strafe=Number(movementKeys.has('KeyD'))-Number(movementKeys.has('KeyA'));
    if(forward||strafe){const move=3.2*wallDelta;camera.position.x+=(Math.cos(yaw)*strafe-Math.sin(yaw)*forward)*move;camera.position.z+=(-Math.sin(yaw)*strafe-Math.cos(yaw)*forward)*move;camera.position.x=THREE.MathUtils.clamp(camera.position.x,-6,6);camera.position.z=THREE.MathUtils.clamp(camera.position.z,12,31);}
    accumulator+=wallDelta;let steps=0;while(accumulator>=FIXED_DT&&steps<8){visualDelta+=sim.step();accumulator-=FIXED_DT;steps++;}if(steps===8)accumulator=0;
  }
  spellKick=Math.max(0,spellKick-wallDelta*3.5);wizardRig.position.set(.2+Math.sin(now*.0014)*.012,-.4+(sim.reducedMotion?0:Math.sin(now*.002)*.014+spellKick*.035),-2.25+spellKick*.14);wizardRig.rotation.z=sim.reducedMotion?0:Math.sin(now*.0013)*.008;focusCrystal.rotation.y=sim.reducedMotion?0:now*.0005;crystalMat.color.setHex(spellKick>.35?0xe3fff9:0x77fff0);
  updateTransientVfx(visualDelta);syncVisuals(sim.clock.simulationTime);drawHud();renderer.setScissorTest(true);renderer.setViewport(viewport.left,viewport.bottom,viewport.width,viewport.height);renderer.setScissor(viewport.left,viewport.bottom,viewport.width,viewport.height);renderer.render(scene,camera);frameSamples.push(performance.now()-frameStart);if(frameSamples.length>600)frameSamples.shift();}
requestAnimationFrame(animate);drawHud();
