// Efectos del juego: vista 3D de los objetos recogidos, sustos aleatorios del cuarto y la puerta que se abre.
import * as THREE from 'three';

// ---------------------------------------------------------------- objetos recogidos (se ven girando frente a ti)
function modelo(tipo) {
  const g = new THREE.Group();
  const mat = (c, e = 0x000000) => new THREE.MeshLambertMaterial({ color: c, emissive: e });
  if (tipo === 'llavePeq') {
    const laton = mat(0xc9a14a, 0x2a1d06);
    const ojo = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0035, 8, 20), laton);
    ojo.position.x = -0.03;
    const cana = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.045, 8), laton);
    cana.rotation.z = Math.PI / 2; cana.position.x = 0.003;
    const d1 = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.009, 0.003), laton); d1.position.set(0.018, -0.006, 0);
    const d2 = d1.clone(); d2.position.x = 0.025; d2.scale.y = 0.7;
    g.add(ojo, cana, d1, d2);
  } else if (tipo === 'fusible') {
    const vidrio = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.035, 14), new THREE.MeshLambertMaterial({ color: 0xbfd0d8, emissive: 0x101418, transparent: true, opacity: 0.55 }));
    const metal = mat(0xb0b0a8, 0x151515);
    const t1 = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.01, 14), metal); t1.position.y = 0.021;
    const t2 = t1.clone(); t2.position.y = -0.021;
    const hilo = new THREE.Mesh(new THREE.CylinderGeometry(0.0006, 0.0006, 0.034, 4), mat(0x222222, 0x401000));
    g.add(vidrio, t1, t2, hilo);
    g.rotation.z = Math.PI / 2;
  } else if (tipo === 'llavePuerta') {
    const hierro = mat(0x5a5048, 0x120e0a);
    const ojo = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.005, 8, 22), hierro); ojo.position.x = -0.05;
    const cana = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.075, 8), hierro);
    cana.rotation.z = Math.PI / 2; cana.position.x = 0.006;
    const pal = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.018, 0.004), hierro); pal.position.set(0.036, -0.011, 0);
    g.add(ojo, cana, pal);
  }
  return g;
}

export function crearVisor(camera) {
  const raizVisor = new THREE.Group();
  raizVisor.position.set(0, -0.005, -0.2);
  camera.add(raizVisor);
  const luz = new THREE.PointLight(0xfff0d8, 0, 1.2, 2);   // existe siempre (no cambia los shaders), se prende al mostrar
  luz.position.set(0.1, 0.12, 0.05);
  camera.add(luz);
  const tarjeta = document.createElement('div');
  tarjeta.id = 'obtenido';
  document.body.appendChild(tarjeta);
  let actual = null, t = 0;
  return {
    mostrar(tipo, nombre, desc) {
      if (actual) raizVisor.remove(actual);
      actual = modelo(tipo);
      actual.traverse((o) => { if (o.isMesh) { o.renderOrder = 999; o.material.depthTest = false; o.material.fog = false; } });
      raizVisor.add(actual);
      t = 0;
      tarjeta.innerHTML = `<small>OBTUVISTE</small><b>${nombre}</b><span>${desc}</span>`;
      tarjeta.classList.remove('visible'); void tarjeta.offsetWidth; tarjeta.classList.add('visible');
    },
    actualizar(dt) {
      if (!actual) return;
      t += dt;
      actual.rotation.y += dt * 1.6;
      actual.position.y = Math.sin(t * 2) * 0.003;
      const a = Math.min(t / 0.4, 1) * Math.min(Math.max((3.6 - t) / 0.5, 0), 1);
      actual.scale.setScalar(0.6 + 0.4 * a);
      luz.intensity = 0.9 * a;
      if (t > 3.6) { raizVisor.remove(actual); actual = null; luz.intensity = 0; tarjeta.classList.remove('visible'); }
    },
  };
}

// ---------------------------------------------------------------- sustos aleatorios
export function crearSustos({ scene, camera, raiz, cajas, apagon, estado }) {
  const silla = scene.getObjectByName('silla_verde');
  const cortinas = []; raiz.traverse((o) => { if (/^ventana_.*cortina/.test(o.name)) cortinas.push(o); });
  const puertaPiezas = []; raiz.traverse((o) => { if (/^(puerta(?!_marco)|percha)/.test(o.name) && o.parent === raiz) puertaPiezas.push(o); });
  const activos = [];   // animaciones en curso: fn(t) -> true cuando terminan

  const frustum = new THREE.Frustum(), m = new THREE.Matrix4();
  function seVe(obj) {
    m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(m);
    return frustum.intersectsBox(new THREE.Box3().setFromObject(obj));
  }

  const SUSTOS = {
    silla() {          // la silla se gira cuando no la miras
      if (!silla || seVe(silla) || camera.position.distanceTo(silla.getWorldPosition(new THREE.Vector3())) < 1.3) return false;
      silla.rotation.y += (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.6);
      return true;
    },
    puerta() {         // algo empuja la puerta desde afuera
      const base = puertaPiezas.map((p) => p.position.x);
      let t = 0;
      activos.push((dt) => {
        t += dt;
        const k = t < 1.2 ? Math.sin(t * 45) * 0.004 * (1 - t / 1.2) : 0;
        puertaPiezas.forEach((p, i) => { p.position.x = base[i] + k; });
        return t >= 1.2;
      });
      return true;
    },
    cortinas() {       // las cortinas se mecen sin viento
      const base = cortinas.map((o) => o.quaternion.clone());
      const eje = new THREE.Vector3(1, 0, 0), q = new THREE.Quaternion();
      let t = 0;
      activos.push((dt) => {
        t += dt;
        cortinas.forEach((o, i) => { q.setFromAxisAngle(eje, Math.sin(t * 3 + i) * 0.06 * Math.max(0, 1 - t / 3)); o.quaternion.copy(base[i]).multiply(q); });
        return t >= 3;
      });
      return true;
    },
    apagon() { apagon(1.6 + Math.random()); return true; },
  };

  let proximo = 35, reloj = 0, ultimo = '';
  return {
    forzar: (k) => SUSTOS[k](),
    actualizar(dt) {
      for (let i = activos.length - 1; i >= 0; i--) if (activos[i](dt)) activos.splice(i, 1);
      if (estado.fin) return;
      reloj += dt;
      if (reloj > proximo) {
        const avance = [estado.llavePeq, estado.fusible, estado.teleOn, estado.llavePuerta].filter(Boolean).length;
        const opciones = Object.keys(SUSTOS).filter((k) => k !== ultimo);
        const k = opciones[Math.floor(Math.random() * opciones.length)];
        if (SUSTOS[k]()) { ultimo = k; reloj = 0; proximo = 40 - avance * 6 + Math.random() * 25; }
        else reloj = proximo - 3;   // reintenta en unos segundos
      }
    },
  };
}

// ---------------------------------------------------------------- la puerta se abre hacia la oscuridad
export function abrirPuerta(raiz, scene) {
  const piezas = []; raiz.traverse((o) => { if (/^(puerta(?!_marco)|percha|bata_colgada)/.test(o.name) && o.parent === raiz) piezas.push(o); });
  const hoja = raiz.getObjectByName('puerta');
  if (!hoja) return () => true;
  const b = new THREE.Box3().setFromObject(hoja);
  const pivote = new THREE.Group();
  pivote.position.set(b.max.x, 0, b.min.z);   // bisagras del lado de la esquina
  scene.add(pivote); pivote.updateMatrixWorld(true);
  for (const p of piezas) pivote.attach(p);
  let t = 0;
  return (dt) => { t += dt; pivote.rotation.y = 1.25 * (1 - Math.pow(1 - Math.min(t / 2.2, 1), 3)); return t >= 2.2; };
}
