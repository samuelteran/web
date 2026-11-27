import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { crearJuego } from './juego.js';
import { crearAudio } from './audio.js';
import { crearFisica } from './fisica.js';

const sonido = crearAudio();

// ---------------------------------------------------------------- configuración
const CUARTO = { x0: -1.51, x1: 1.51, z0: -2.11, z1: 2.11 }; // interior (three: z = -y de Blender)
const RADIO = 0.17;          // radio del jugador
const OJOS = 1.48;           // altura de la vista
const VEL = 1.25, VEL_CORRER = 2.3;
const ajustes = { brillo: 1, sensibilidad: 1, calidad: 'auto' };
// Celular: sin antialias por hardware (es lo más caro en pantallas de alta densidad), sin filtros CSS
// sobre el lienzo y con la sombra del foco recalculada cada pocos cuadros.
const ES_MOVIL = matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const CALIDADES = {
  alta: { prMax: 2, prIni: 1, sombraFoco: true, sombraCada: 1, polvo: 280 },
  media: { prMax: 1.25, prIni: 0.75, sombraFoco: true, sombraCada: 3, polvo: 140 },
  baja: { prMax: 0.85, prIni: 0.7, sombraFoco: false, sombraCada: 6, polvo: 50 },
};
try { Object.assign(ajustes, JSON.parse(localStorage.getItem('samsroom_ajustes') || '{}')); } catch (e) { }
const guardarAjustes = () => { try { localStorage.setItem('samsroom_ajustes', JSON.stringify(ajustes)); } catch (e) { } };

// ---------------------------------------------------------------- render
const renderer = new THREE.WebGLRenderer({ antialias: !ES_MOVIL, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1));
if (ES_MOVIL) document.body.classList.add('movil');
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
scene.fog = new THREE.FogExp2(0x050304, 0.035);

const camera = new THREE.PerspectiveCamera(82, innerWidth / innerHeight, 0.03, 40);
camera.position.set(-0.6, OJOS, -1.3);
camera.rotation.order = 'YXZ';
camera.rotation.y = Math.PI * 0.92; // mirando hacia la cama

const ambiente = new THREE.AmbientLight(0x2a2a34, 1.8);
const hemisferio = new THREE.HemisphereLight(0x48506a, 0x2a1810, 0.7);
scene.add(ambiente, hemisferio);
// Nivel de luz según el avance: al principio se ven los detalles; con cada objeto clave el cuarto se oscurece.
const NIVELES = [
  { exp: 1.25, amb: 1.8, hemi: 0.7, foco: 5.0, niebla: 0.035 },
  { exp: 1.12, amb: 1.4, hemi: 0.55, foco: 4.4, niebla: 0.045 },
  { exp: 1.02, amb: 1.1, hemi: 0.42, foco: 3.9, niebla: 0.055 },
  { exp: 0.95, amb: 0.85, hemi: 0.32, foco: 3.5, niebla: 0.065 },
  { exp: 0.9, amb: 0.6, hemi: 0.22, foco: 3.2, niebla: 0.08 },
];
const luzActual = { ...NIVELES[0] };

// el foco colgante: luz cálida, tenue, que parpadea (única sombra que se recalcula)
const luzFoco = new THREE.PointLight(0xffa255, 3.2, 8, 1.5);
luzFoco.castShadow = true;
luzFoco.shadow.mapSize.set(512, 512);
luzFoco.shadow.bias = -0.002;
luzFoco.shadow.radius = 3;
scene.add(luzFoco);

// luz de luna por las ventanas: sombra calculada una sola vez (la escena no se mueve)
const lunas = [];
function luna(pos, objetivo) {
  const l = new THREE.SpotLight(0x6f8cc8, 6, 9, 0.6, 0.6, 1.2);
  l.position.set(...pos);
  l.target.position.set(...objetivo);
  l.castShadow = true;
  l.shadow.mapSize.set(512, 512);
  l.shadow.bias = -0.001;
  l.shadow.autoUpdate = false;
  scene.add(l, l.target);
  lunas.push(l);
}
luna([-0.1, 2.8, -3.6], [-0.1, 0, -0.6]);   // ventana norte (cortina verde)
luna([-3.2, 3.0, 0.0], [-0.2, 0, 0.1]);     // ventana oeste (cortina rosa)

// halo cálido alrededor del foco (reemplaza al bloom, cuesta casi nada)
const halo = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,190,120,1)'); gr.addColorStop(0.25, 'rgba(255,140,60,.45)'); gr.addColorStop(1, 'rgba(255,120,40,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
  s.scale.set(0.5, 0.5, 1);
  return s;
})();

// brillo azulado de la tele
const luzTele = new THREE.PointLight(0x4f7dff, 0, 2.2, 2);
scene.add(luzTele);

// polvo flotando en la luz del foco (puntos baratos, se mueven con el aire)
const polvo = (() => {
  const N = 280, pos = new Float32Array(N * 3), fase = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 2.8; pos[i * 3 + 1] = 0.3 + Math.random() * 2.3; pos[i * 3 + 2] = (Math.random() - 0.5) * 4;
    fase[i] = Math.random() * 100;
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,230,190,1)'); gr.addColorStop(1, 'rgba(255,230,190,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
  const mat = new THREE.PointsMaterial({ size: 0.014, map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.5,
    depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffd9a8 });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false;
  scene.add(pts);
  return { pts, pos, fase, N, mat };
})();
function moverPolvo(dt, brillo) {
  const { pos, fase, N } = polvo;
  for (let i = 0; i < N; i++) {
    const k = i * 3, f = fase[i] += dt;
    pos[k] += Math.sin(f * 0.31) * 0.012 * dt; pos[k + 2] += Math.cos(f * 0.27) * 0.012 * dt;
    pos[k + 1] += (Math.sin(f * 0.19) * 0.01 - 0.004) * dt;
    if (pos[k + 1] < 0.2) pos[k + 1] = 2.5;
  }
  polvo.pts.geometry.attributes.position.needsUpdate = true;
  polvo.mat.opacity = 0.45 * brillo;
}

// resolución adaptable: más nítido si el equipo va sobrado, más liviano si le cuesta
const resolucion = { pr: 1, max: 1, nivel: 'alta', acum: 0, cuadros: 0, lentos: 0, cuadro: 0 };
function aplicarCalidad(nivel) {
  const c = CALIDADES[nivel];
  resolucion.nivel = nivel;
  resolucion.max = Math.min(devicePixelRatio, c.prMax);
  resolucion.pr = Math.min(resolucion.max, c.prIni * Math.min(devicePixelRatio, 1.5));
  renderer.setPixelRatio(resolucion.pr);
  if (luzFoco.castShadow !== c.sombraFoco) { luzFoco.castShadow = c.sombraFoco; scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); }); }
  luzFoco.shadow.autoUpdate = false; luzFoco.shadow.needsUpdate = true;
  polvo.pts.geometry.setDrawRange(0, c.polvo);
}
function ajustarResolucion(dt) {
  // sombra del foco: se recalcula cada N cuadros (el foco se mece despacio, no se nota)
  if (luzFoco.castShadow && ++resolucion.cuadro % CALIDADES[resolucion.nivel].sombraCada === 0) luzFoco.shadow.needsUpdate = true;
  resolucion.acum += dt; resolucion.cuadros++;
  if (resolucion.acum < 2) return;
  const medio = resolucion.acum / resolucion.cuadros;
  resolucion.acum = 0; resolucion.cuadros = 0;
  let pr = resolucion.pr;
  if (medio < 1 / 52 && pr < resolucion.max) pr = Math.min(resolucion.max, pr + 0.15);
  else if (medio > 1 / 30) pr = Math.max(0.55, pr - 0.15);
  if (pr !== resolucion.pr) { resolucion.pr = pr; renderer.setPixelRatio(pr); }
  // en automático: si va lento aun con la resolución al mínimo, baja un nivel de calidad
  if (ajustes.calidad === 'auto' && medio > 1 / 28 && pr <= 0.6) {
    if (++resolucion.lentos >= 2 && resolucion.nivel !== 'baja') { aplicarCalidad(resolucion.nivel === 'alta' ? 'media' : 'baja'); resolucion.lentos = 0; }
  } else resolucion.lentos = 0;
}
aplicarCalidad(ajustes.calidad === 'auto' ? (ES_MOVIL ? 'media' : 'alta') : ajustes.calidad);

// grano de película: textura de ruido fija que se mueve por CSS
{
  const c = document.getElementById('grano'), g = c.getContext('2d'), img = g.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) { const v = Math.random() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  g.putImageData(img, 0, 0);
}

// ---------------------------------------------------------------- cargar la habitación
const tiempos = {};
const cajas = [];          // obstáculos (cajas 2D en XZ)
let vidrioFoco = null, filamento = null, pivoteFoco = null, listo = false, juego = null, pausado = false, fisica = null;
const inicio = document.getElementById('inicio');

new GLTFLoader().load('habitacion.glb', async (gltf) => {
  tiempos.glb = performance.now();
  const raiz = gltf.scene;
  raiz.updateMatrixWorld(true);
  const piezasFoco = [];
  const cache = new Map();
  // Materiales livianos (Lambert; Phong solo para lo brillante) con:
  //  - oclusión ambiental horneada en Blender (aoMap, segundo UV): también oscurece un poco la luz directa;
  //  - relieve usando la misma textura como bumpMap (no se descarga nada extra).
  const nombreBase = (n) => (n || '').replace(/\.\d+$/, '');
  const RELIEVE = [[/^pared/, 1.4], [/^piso/, 0.7], [/^techo/, 1.0], [/madera/, 0.6], [/colcha|frazada|almohada|tela|bata|colchon/, 1.0],
                   [/^puerta$/, 0.7], [/^carton/, 0.8], [/^libro/, 0.5], [/^zocalo/, 0.5], [/plastico|cesto|basurero/, 0.3]];
  const conAO = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>',
      '#include <aomap_fragment>\n#ifdef USE_AOMAP\n reflectedLight.directDiffuse *= mix( 1.0, ambientOcclusion, 0.6 );\n#endif');
  };
  const aLambert = (s) => {
    if (cache.has(s)) return cache.get(s);
    const nombre = nombreBase(s.name);
    const brillante = s.roughness !== undefined && s.roughness < 0.5 && !/^(foco_|espejo)/.test(nombre);
    const props = {
      name: nombre, map: s.map, color: s.color, emissive: s.emissive, emissiveMap: s.emissiveMap,
      emissiveIntensity: s.emissiveIntensity, side: s.side, alphaTest: s.alphaTest, transparent: s.transparent,
      aoMap: s.aoMap, aoMapIntensity: 1,
    };
    const m = brillante
      ? new THREE.MeshPhongMaterial({ ...props, shininess: 18 + (0.5 - s.roughness) * 120, specular: new THREE.Color(0.12, 0.11, 0.1).multiplyScalar(1.4 - s.roughness) })
      : new THREE.MeshLambertMaterial(props);
    const r = RELIEVE.find(([re]) => re.test(nombre));
    if (r && s.map) { m.bumpMap = s.map; m.bumpScale = r[1]; }
    if (m.aoMap) { m.onBeforeCompile = conAO; m.customProgramCacheKey = () => 'ao-directo'; }
    cache.set(s, m);
    return m;
  };
  raiz.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.material = aLambert(o.material);
      const m = o.material;
      if (m && m.map) m.map.anisotropy = 8;
      if (m && m.name === 'foco_vidrio') { vidrioFoco = m; o.castShadow = false; }
      if (m && m.name === 'foco_filamento') { filamento = m; o.castShadow = false; }
      if (m && m.name === 'ventana_noche') { o.castShadow = false; o.receiveShadow = false; }
      if (m && (m.name === 'silla_respaldo' || m.name === 'mapa_mundo' || m.name === 'espejo_marco')) {
        m.alphaTest = 0.5; m.transparent = false; m.side = THREE.DoubleSide;
      }
      if (/cortina/.test(o.name)) { m.side = THREE.DoubleSide; o.castShadow = false; }
    }
    if (/^foco_/.test(o.name)) piezasFoco.push(o);
    if (o.userData && o.userData.colision === 1) {
      const b = new THREE.Box3().setFromObject(o);
      // la mesa roja: te bloquea a ti, pero el cesto y la pelota caben debajo (solo choca la tabla de arriba)
      if (o.name === 'mesa2') b.min.y = Math.max(b.min.y, b.max.y - 0.09);
      if (b.min.y < 1.2) cajas.push(b);
    }
  });
  scene.add(raiz);

  // el foco cuelga de un pivote en la roseta del techo para que se mezca
  const bulbo = raiz.getObjectByName('foco_bombilla');
  const roseta = raiz.getObjectByName('foco_roseta');
  if (bulbo && roseta) {
    const bb = new THREE.Box3().setFromObject(roseta);
    pivoteFoco = new THREE.Group();
    pivoteFoco.position.set((bb.min.x + bb.max.x) / 2, bb.max.y, (bb.min.z + bb.max.z) / 2);
    scene.add(pivoteFoco);
    pivoteFoco.updateMatrixWorld(true);
    for (const p of piezasFoco) if (p !== roseta && p.isMesh) pivoteFoco.attach(p);
    const cb = new THREE.Box3().setFromObject(bulbo).getCenter(new THREE.Vector3());
    luzFoco.position.copy(pivoteFoco.worldToLocal(cb.clone()));
    luzFoco.position.y -= 0.02;
    pivoteFoco.add(luzFoco);
    halo.position.copy(luzFoco.position);
    pivoteFoco.add(halo);
  } else {
    luzFoco.position.set(0, 2.1, 0);
  }

  const tele = raiz.getObjectByName('tele');
  if (tele) {
    const tb = new THREE.Box3().setFromObject(tele);
    luzTele.position.set((tb.min.x + tb.max.x) / 2, (tb.min.y + tb.max.y) / 2, tb.max.z + 0.35);
  }

  fisica = crearFisica({ scene, raiz, cajas, radioJugador: RADIO, sonido: sonido.fx });
  juego = crearJuego({
    scene, camera, raiz, luzFoco, luzTele, cajas, fisica, sonido: sonido.fx,
    agachar: () => { agacharT = 0; },
    apagon: (s) => { if (s > 0.8 && apagon <= 0) sonido.fx.apagon(); apagon = Math.max(apagon, s); },
    enApagon: () => apagon > 0,
    tinteFoco: (hex) => { luzFoco.color.set(hex); halo.material.color.set(hex); if (vidrioFoco) vidrioFoco.emissive.set(hex); },
    pausar: (si) => {
      pausado = si;
      if (si) { if (controles.isLocked) controles.unlock(); for (const k in teclas) teclas[k] = false; }
      else capturar();
    },
  });

  // compilar los shaders antes de mostrar (evita el tirón del primer cuadro)
  try { await renderer.compileAsync(scene, camera); } catch (e) { renderer.compile(scene, camera); }
  tiempos.compilado = performance.now();
  for (const l of lunas) l.shadow.needsUpdate = true;
  scene.traverse((o) => { if (o.isMesh && o.material.map) renderer.initTexture(o.material.map); });
  tiempos.texturas = performance.now();
  renderer.render(scene, camera); // primer cuadro (y sombras) detrás del título
  tiempos.primerCuadro = performance.now();
  listo = true;
  inicio.classList.remove('cargando');
}, undefined, (e) => { console.error('no se pudo cargar habitacion.glb', e); });

// ---------------------------------------------------------------- controles
const controles = new PointerLockControls(camera, document.body);
const esTactil = matchMedia('(pointer: coarse)').matches;
let jugando = false, sinCaptura = false, empezado = false;
// ---- menú de pausa (Esc, o el botón ❚❚ en el celular)
const pausaEl = document.getElementById('pausa');
function mostrarPausa() {
  jugando = false;
  if (!empezado) { inicio.style.display = 'flex'; return; }
  pausaEl.classList.add('visible');
}
const deslizador = (id, clave) => {
  const el = document.getElementById(id);
  el.value = ajustes[clave];
  el.addEventListener('input', () => { ajustes[clave] = +el.value; controles.pointerSpeed = ajustes.sensibilidad; guardarAjustes(); });
};
deslizador('ajBrillo', 'brillo');
{
  const sel = document.getElementById('ajCalidad');
  sel.value = ajustes.calidad;
  sel.addEventListener('change', () => {
    ajustes.calidad = sel.value; guardarAjustes();
    aplicarCalidad(sel.value === 'auto' ? (ES_MOVIL ? 'media' : 'alta') : sel.value);
  });
}
deslizador('ajSens', 'sensibilidad');
for (const [id, clave] of [['ajMusica', 'musica'], ['ajEfectos', 'efectos']]) {
  const el = document.getElementById(id);
  el.value = sonido.volumen[clave];
  el.addEventListener('input', () => sonido.setVolumen(clave, +el.value));
}
for (const b of pausaEl.querySelectorAll('.pestanas button')) {
  b.addEventListener('click', () => {
    pausaEl.querySelectorAll('.pestanas button').forEach((x) => x.classList.toggle('activa', x === b));
    pausaEl.querySelectorAll('section').forEach((s) => { s.hidden = s.id !== 'p-' + b.dataset.p; });
  });
}
controles.pointerSpeed = ajustes.sensibilidad;
document.getElementById('continuar').addEventListener('click', () => entrar());
document.getElementById('reiniciar').addEventListener('click', () => location.reload());
document.getElementById('btnPausa').addEventListener('click', (e) => { e.stopPropagation(); if (jugando && !juego?.uiAbierta()) mostrarPausa(); });
document.addEventListener('pointerlockerror', () => { sinCaptura = true; });
const capturar = () => { if (!esTactil && !sinCaptura) { try { controles.lock(); } catch (e) { sinCaptura = true; } } };

// Entrar: se oculta el título y se juega aunque el navegador no permita capturar el ratón.
// Si la captura funciona, el ratón mira libremente; si no, se mira arrastrando con el clic.
function entrar() {
  if (!listo) return;
  jugando = true;
  empezado = true;
  inicio.style.display = 'none';
  pausaEl.classList.remove('visible');
  juego?.empezar();
  sonido.iniciar();
  mostrarTutorial();
  capturar(); // si no se puede capturar el ratón: arrastrar para mirar
}
inicio.addEventListener('click', entrar);

// ---- tutorial la primera vez que se juega (distinto en celular y en PC)
const tuto = document.getElementById('tuto');
function mostrarTutorial() {
  let visto = false;
  try { visto = localStorage.getItem('samsroom_tuto') === '1'; } catch (e) { }
  if (visto) return;
  tuto.querySelector('.filas').innerHTML = (esTactil ? [
    ['◎', 'Mueve el pulgar izquierdo: aparece una palanca donde toques. Empújala a fondo para correr.'],
    ['⇆', 'Desliza el dedo en la mitad derecha para mirar alrededor.'],
    ['☝', 'Toca un objeto (o el botón USAR) para examinarlo. Camina contra la silla, el cesto o la pelota para empujarlos.'],
    ['❚❚', 'Arriba al centro: pausa, brillo, música y controles.'],
  ] : [
    ['W A S D', 'Caminar (Shift para correr).'],
    ['Ratón', 'Mirar alrededor. Si no se captura, mantén el clic y arrastra.'],
    ['E · clic', 'Examinar lo que apuntas. Camina contra la silla, el cesto o la pelota para empujarlos.'],
    ['Esc', 'Pausa: brillo, sensibilidad, música y controles.'],
  ]).map(([a, b]) => `<div class="fila"><span class="ico">${a}</span><span>${b}</span></div>`).join('');
  tuto.querySelector('.seguir').textContent = esTactil ? 'toca para empezar' : 'clic o cualquier tecla para empezar';
  tuto.classList.add('visible');
}
function cerrarTutorial() {
  if (!tuto.classList.contains('visible')) return;
  tuto.classList.remove('visible');
  try { localStorage.setItem('samsroom_tuto', '1'); } catch (e) { }
}
tuto.addEventListener('click', (e) => { e.stopPropagation(); cerrarTutorial(); });
tuto.addEventListener('touchend', (e) => { e.preventDefault(); e.stopPropagation(); cerrarTutorial(); });
controles.addEventListener('lock', () => { jugando = true; inicio.style.display = 'none'; });
controles.addEventListener('unlock', () => { if (juego?.uiAbierta()) return; mostrarPausa(); });

// mirar arrastrando (respaldo cuando no hay captura del ratón)
let arrastrando = false, recorrido = 0;
renderer.domElement.addEventListener('mousedown', () => {
  if (!jugando || pausado) return;
  if (controles.isLocked) { juego?.interactuar(); return; }   // con el ratón capturado, clic = examinar
  arrastrando = true; recorrido = 0;
  capturar();
});
addEventListener('mouseup', () => {
  if (arrastrando && recorrido < 6 && !controles.isLocked) juego?.interactuar();  // clic sin arrastrar = examinar
  arrastrando = false;
});
addEventListener('mousemove', (e) => {
  if (!jugando || controles.isLocked || !arrastrando) return;
  recorrido += Math.abs(e.movementX) + Math.abs(e.movementY);
  camera.rotation.y -= e.movementX * 0.004 * ajustes.sensibilidad;
  camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x - e.movementY * 0.004 * ajustes.sensibilidad, -1.4, 1.4);
});

const teclas = {};
addEventListener('keydown', (e) => {
  teclas[e.code] = true;
  if (tuto.classList.contains('visible') && /^(Key[WASDE]|Arrow|Enter|Space|Escape)/.test(e.code)) cerrarTutorial();
  if (!jugando && listo && (e.code === 'Enter' || e.code === 'Space')) entrar();
  if (jugando && !pausado && e.code === 'KeyE' && !e.repeat) juego?.interactuar();
  if (e.code === 'Escape' && jugando && !controles.isLocked && !juego?.uiAbierta()) mostrarPausa();   // sin captura del ratón
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', (e) => { teclas[e.code] = false; });
addEventListener('blur', () => { for (const k in teclas) teclas[k] = false; });

// táctil: palanca a la izquierda, arrastrar a la derecha para mirar
const tactil = { x: 0, y: 0, id: null, mirarId: null, lx: 0, ly: 0 };
if (esTactil) {
  const palanca = document.getElementById('palanca'), perilla = document.getElementById('perilla');
  const zona = document.getElementById('tactil');
  zona.addEventListener('touchstart', (e) => {
    for (const t of e.changedTouches) {
      if (t.clientX < innerWidth * 0.45 && tactil.id === null) {
        tactil.id = t.identifier; tactil.bx = t.clientX; tactil.by = t.clientY;
        palanca.style.left = `${t.clientX - 60}px`; palanca.style.top = `${t.clientY - 60}px`; palanca.style.bottom = 'auto';
        palanca.classList.add('activa');
      }
      else if (tactil.mirarId === null) { tactil.mirarId = t.identifier; tactil.lx = t.clientX; tactil.ly = t.clientY; tactil.mov = 0; tactil.t0 = performance.now(); }
    }
  });
  zona.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === tactil.id) {
        let dx = (t.clientX - tactil.bx) / 50, dy = (t.clientY - tactil.by) / 50;
        const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
        tactil.x = dx; tactil.y = dy;
        perilla.style.transform = `translate(${dx * 40}px, ${dy * 40}px)`;
      } else if (t.identifier === tactil.mirarId) {
        tactil.mov += Math.abs(t.clientX - tactil.lx) + Math.abs(t.clientY - tactil.ly);
        camera.rotation.y -= (t.clientX - tactil.lx) * 0.005 * ajustes.sensibilidad;
        camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x - (t.clientY - tactil.ly) * 0.005 * ajustes.sensibilidad, -1.4, 1.4);
        tactil.lx = t.clientX; tactil.ly = t.clientY;
      }
    }
  }, { passive: false });
  zona.addEventListener('touchend', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === tactil.id) {
        tactil.id = null; tactil.x = tactil.y = 0; perilla.style.transform = '';
        palanca.style.left = palanca.style.top = palanca.style.bottom = ''; palanca.classList.remove('activa');
      }
      if (t.identifier === tactil.mirarId) {
        if (tactil.mov < 10 && performance.now() - tactil.t0 < 350 && jugando && !pausado) juego?.interactuar();  // toque corto = examinar
        tactil.mirarId = null;
      }
    }
  });
}

// ---------------------------------------------------------------- colisiones
function libre(x, z) {
  if (x < CUARTO.x0 + RADIO || x > CUARTO.x1 - RADIO || z < CUARTO.z0 + RADIO || z > CUARTO.z1 - RADIO) return false;
  for (const b of cajas) {
    const cx = THREE.MathUtils.clamp(x, b.min.x, b.max.x), cz = THREE.MathUtils.clamp(z, b.min.z, b.max.z);
    if ((x - cx) ** 2 + (z - cz) ** 2 < RADIO * RADIO) return false;
  }
  return true;
}

// ---------------------------------------------------------------- bucle
const reloj = new THREE.Clock();
let t = 0, bob = 0, apagon = 0, agacharT = 9, senoAnt = 0;
const adelante = new THREE.Vector3(), derecha = new THREE.Vector3();
const velJ = new THREE.Vector2(), objetivoV = new THREE.Vector2();
const AGACHAR = 1.5;   // segundos que dura agacharse a mirar algo bajo

function parpadeo(dt) {
  // parpadeo irregular + apagones breves de vez en cuando
  let f = 0.85 + 0.1 * Math.sin(t * 13.1) * Math.sin(t * 7.3) + (Math.random() - 0.5) * 0.08;
  if (apagon > 0) { apagon -= dt; f = Math.random() < 0.35 ? 0.6 : 0.03; }
  else if (Math.random() < 0.0025) apagon = 0.15 + Math.random() * 0.6;
  return Math.max(f, 0);
}

function animar() {
  requestAnimationFrame(animar);
  const dt = Math.min(reloj.getDelta(), 0.05);
  t += dt;

  const f = parpadeo(dt);
  if (juego) {
    const e = juego.estado, nivel = [e.llavePeq, e.fusible, e.teleOn, e.llavePuerta].filter(Boolean).length;
    const obj = NIVELES[nivel], k = Math.min(dt * 0.6, 1);
    for (const c in luzActual) luzActual[c] += (obj[c] - luzActual[c]) * k;
    renderer.toneMappingExposure = luzActual.exp * ajustes.brillo;
    ambiente.intensity = luzActual.amb; hemisferio.intensity = luzActual.hemi;
    scene.fog.density = luzActual.niebla;
  }
  luzFoco.intensity = luzActual.foco * f;
  if (vidrioFoco) vidrioFoco.emissiveIntensity = 3.2 * f;
  if (filamento) filamento.emissiveIntensity = 8 * f;
  halo.material.opacity = 0.85 * f;
  if (pivoteFoco) {
    pivoteFoco.rotation.x = Math.sin(t * 0.9) * 0.035 + Math.sin(t * 0.37) * 0.02;
    pivoteFoco.rotation.z = Math.cos(t * 0.71) * 0.03;
  }
  luzTele.intensity = 0.18 + 0.12 * Math.random();

  // entrada -> velocidad deseada; la velocidad real acelera y frena suave
  objetivoV.set(0, 0);
  if (jugando && !pausado) {
    let mx = 0, mz = 0;
    if (teclas.KeyW || teclas.ArrowUp) mz += 1;
    if (teclas.KeyS || teclas.ArrowDown) mz -= 1;
    if (teclas.KeyD || teclas.ArrowRight) mx += 1;
    if (teclas.KeyA || teclas.ArrowLeft) mx -= 1;
    mx += tactil.x; mz -= tactil.y;
    const l = Math.hypot(mx, mz);
    if (l > 0.05) {
      const correr = teclas.ShiftLeft || teclas.ShiftRight || Math.hypot(tactil.x, tactil.y) > 0.92;
      const vel = (correr ? VEL_CORRER : VEL) * Math.min(l, 1) / Math.max(l, 1) * (agacharT < AGACHAR ? 0.3 : 1);
      camera.getWorldDirection(adelante); adelante.y = 0; adelante.normalize();
      derecha.crossVectors(adelante, camera.up).normalize();
      objetivoV.set((adelante.x * mz + derecha.x * mx) * vel, (adelante.z * mz + derecha.z * mx) * vel);
    }
  }
  velJ.lerp(objetivoV, 1 - Math.exp(-dt * (objetivoV.lengthSq() > velJ.lengthSq() ? 9 : 12)));
  const rapidez = velJ.length();
  if (rapidez > 0.01) {
    const p = camera.position, dx = velJ.x * dt, dz = velJ.y * dt;
    if (libre(p.x + dx, p.z)) p.x += dx; else velJ.x *= 0.3;
    if (libre(p.x, p.z + dz)) p.z += dz; else velJ.y *= 0.3;
  }
  if (fisica) { fisica.actualizar(dt, camera.position, velJ); fisica.separar(camera.position); }
  // cabeceo al caminar (con pasos), respiración en reposo y agacharse
  bob += dt * rapidez * 5.2;
  const seno = Math.sin(bob);
  if (senoAnt > -0.92 && seno <= -0.92 && rapidez > 0.4) sonido.fx.paso();
  senoAnt = seno;
  agacharT += dt;
  const agacho = agacharT < AGACHAR ? Math.sin(Math.PI * agacharT / AGACHAR) ** 0.6 : 0;
  camera.position.y = OJOS + seno * 0.028 * Math.min(rapidez / VEL, 1.4) + Math.sin(t * 1.7) * 0.004 - agacho * 0.75;
  if (juego) {
    const e = juego.estado;
    sonido.setTension(e.fin ? 0 : [e.llavePeq, e.fusible, e.teleOn, e.llavePuerta].filter(Boolean).length * 0.24);
  }
  juego?.actualizar(dt);
  moverPolvo(dt, f * (luzActual.foco / 5));
  ajustarResolucion(dt);
  renderer.render(scene, camera);
}
animar();

function ajustarVista() {
  camera.aspect = innerWidth / innerHeight;
  const hfov = 88 * Math.PI / 180;
  camera.fov = camera.aspect >= 1.2 ? 82 : Math.min(105, 2 * Math.atan(Math.tan(hfov / 2) / camera.aspect) * 180 / Math.PI);
  camera.updateProjectionMatrix();
}
ajustarVista();
addEventListener('resize', () => {
  ajustarVista();
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

window.__hab = { scene, camera, luzFoco, cajas, renderer, tiempos, sonido, resolucion, get juego() { return juego; }, get fisica() { return fisica; } };
