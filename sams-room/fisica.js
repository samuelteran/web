// Física ligera: objetos livianos que se empujan al caminar contra ellos (silla, cesto, basurero)
// y una pelota que rueda, rebota y se puede tirar del librero.
import * as THREE from 'three';

const CUARTO = { x0: -1.51, x1: 1.51, z0: -2.11, z1: 2.11 };
const GRAVEDAD = 9.8;
// nombre, radio, peso (más peso = cuesta más moverlo), rozamiento, es pelota
const OBJETOS = [
  ['silla_verde', 0.28, 1.4, 6, false],
  ['cesto_ropa_sucia', 0.23, 1.0, 7, false],
  ['basurero', 0.13, 0.6, 6, false],
  ['pelota', 0.11, 0.25, 0.7, true],
];

export function crearFisica({ scene, raiz, cajas, radioJugador, sonido }) {
  const dinamicos = [];
  for (const [nombre, r, peso, roce, pelota] of OBJETOS) {
    const obj = raiz.getObjectByName(nombre);
    if (!obj) continue;
    obj.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(obj), c = b.getCenter(new THREE.Vector3());
    // quitar su caja fija: ahora es un objeto que se mueve
    const i = cajas.findIndex((k) => k.min.distanceTo(b.min) < 0.03 && k.max.distanceTo(b.max) < 0.03);
    if (i >= 0) cajas.splice(i, 1);
    // pivote en la base (o el centro, para la pelota) para poder moverlo y girarlo
    const pivote = new THREE.Group();
    pivote.position.set(c.x, pelota ? c.y : b.min.y, c.z);
    scene.add(pivote); pivote.updateMatrixWorld(true);
    pivote.attach(obj);
    dinamicos.push({ nombre, obj, pivote, r, peso, roce, pelota, vel: new THREE.Vector2(), vy: 0, quieto: pelota && b.min.y > 0.2,
                     inclina: 0, altura: b.max.y - b.min.y });
  }
  const porNombre = (n) => dinamicos.find((d) => d.nombre === n);
  const eje = new THREE.Vector3(), q = new THREE.Quaternion();
  let ultimoGolpe = 0;

  function golpe(f) {
    const t = performance.now();
    if (t - ultimoGolpe > 120) { ultimoGolpe = t; sonido?.golpe(Math.min(1, f)); }
  }
  // ¿sobre qué está apoyado? (el piso o la parte de arriba de un mueble)
  function soporte(d) {
    const p = d.pivote.position;
    let s = 0;
    for (const b of cajas) {
      if (p.x > b.min.x && p.x < b.max.x && p.z > b.min.z && p.z < b.max.z && b.max.y <= p.y - d.r + 0.03) s = Math.max(s, b.max.y);
    }
    return s;
  }
  function chocarConCajas(d) {
    const p = d.pivote.position;
    const abajo = d.pelota ? p.y - d.r : p.y, arriba = abajo + (d.pelota ? 2 * d.r : d.altura);
    for (const b of cajas) {
      if (b.max.y <= abajo + 0.01 || b.min.y >= arriba) continue;   // pasa por encima o por debajo
      const cx = THREE.MathUtils.clamp(p.x, b.min.x, b.max.x), cz = THREE.MathUtils.clamp(p.z, b.min.z, b.max.z);
      let nx = p.x - cx, nz = p.z - cz; const dist = Math.hypot(nx, nz);
      if (dist >= d.r) continue;
      if (dist < 1e-5) { nx = 1; nz = 0; } else { nx /= dist; nz /= dist; }
      p.x += nx * (d.r - dist); p.z += nz * (d.r - dist);
      const vn = d.vel.x * nx + d.vel.y * nz;
      if (vn < 0) { const rebote = d.pelota ? 1.6 : 1.0; d.vel.x -= rebote * vn * nx; d.vel.y -= rebote * vn * nz; if (-vn > 0.4) golpe(-vn * 0.6); }
    }
    // paredes
    for (const [eje1, min, max] of [['x', CUARTO.x0, CUARTO.x1], ['z', CUARTO.z0, CUARTO.z1]]) {
      const k = eje1 === 'x' ? 'x' : 'y';
      if (p[eje1] < min + d.r) { p[eje1] = min + d.r; if (d.vel[k] < 0) { if (-d.vel[k] > 0.4) golpe(-d.vel[k] * 0.6); d.vel[k] *= d.pelota ? -0.6 : 0; } }
      if (p[eje1] > max - d.r) { p[eje1] = max - d.r; if (d.vel[k] > 0) { if (d.vel[k] > 0.4) golpe(d.vel[k] * 0.6); d.vel[k] *= d.pelota ? -0.6 : 0; } }
    }
  }

  /** Avanza la simulación. jugador = posición de la cámara, velJ = velocidad del jugador (Vector2 en XZ). */
  function actualizar(dt, jugador, velJ) {
    for (const d of dinamicos) {
      const p = d.pivote.position;
      // el jugador empuja
      const dx = p.x - jugador.x, dz = p.z - jugador.z, dist = Math.hypot(dx, dz), minD = radioJugador + d.r;
      const alcanza = !d.pelota || p.y - d.r < 1.0;   // la pelota en el librero queda fuera del cuerpo
      if (alcanza && dist < minD && dist > 1e-4) {
        const nx = dx / dist, nz = dz / dist, pen = minD - dist;
        p.x += nx * pen; p.z += nz * pen;
        const empuje = Math.max(0, velJ.x * nx + velJ.y * nz);
        const v = (d.pelota ? 1.5 : 0.9) * empuje / Math.sqrt(d.peso);
        d.vel.x = nx * v; d.vel.y = nz * v; d.quieto = false;
        if (!d.pelota && empuje > 0.3 && Math.random() < dt * 6) sonido?.arrastre();
        d.inclina = Math.min(0.12, d.inclina + empuje * dt * 0.6);
      }
      if (d.quieto) continue;
      // caída (la pelota del librero)
      if (d.pelota) {
        const base = soporte(d);
        if (p.y - d.r > base + 0.001 || d.vy > 0) {
          d.vy -= GRAVEDAD * dt; p.y += d.vy * dt;
          if (p.y - d.r < base) { p.y = base + d.r; if (d.vy < -0.8) golpe(-d.vy * 0.3); d.vy = -d.vy * 0.45; if (Math.abs(d.vy) < 0.4) d.vy = 0; }
        }
      }
      // movimiento con rozamiento
      p.x += d.vel.x * dt; p.z += d.vel.y * dt;
      d.vel.multiplyScalar(Math.exp(-d.roce * dt));
      chocarConCajas(d);
      // pelota rueda; muebles se tambalean un poco al empujarlos
      const vel = d.vel.length();
      if (d.pelota && vel > 0.01) {
        eje.set(d.vel.y, 0, -d.vel.x).normalize();
        q.setFromAxisAngle(eje, vel * dt / d.r);
        d.obj.quaternion.premultiply(q);
      }
      if (!d.pelota) {
        d.inclina *= Math.exp(-5 * dt);
        d.pivote.rotation.x = Math.sin(performance.now() * 0.03) * d.inclina * 0.25;
        d.pivote.rotation.z = Math.cos(performance.now() * 0.027) * d.inclina * 0.25;
      }
    }
    // objetos entre sí
    for (let i = 0; i < dinamicos.length; i++) for (let j = i + 1; j < dinamicos.length; j++) {
      const a = dinamicos[i], b = dinamicos[j], pa = a.pivote.position, pb = b.pivote.position;
      if (Math.abs((a.pelota ? pa.y - a.r : pa.y) - (b.pelota ? pb.y - b.r : pb.y)) > 0.5) continue;
      const dx = pb.x - pa.x, dz = pb.z - pa.z, dist = Math.hypot(dx, dz), minD = a.r + b.r;
      if (dist < minD && dist > 1e-4) {
        const nx = dx / dist, nz = dz / dist, pen = (minD - dist) / 2;
        pa.x -= nx * pen; pa.z -= nz * pen; pb.x += nx * pen; pb.z += nz * pen;
        const rel = (b.vel.x - a.vel.x) * nx + (b.vel.y - a.vel.y) * nz;
        if (rel < 0) {
          const imp = -rel * 0.9;
          a.vel.x -= nx * imp * b.peso / (a.peso + b.peso); a.vel.y -= nz * imp * b.peso / (a.peso + b.peso);
          b.vel.x += nx * imp * a.peso / (a.peso + b.peso); b.vel.y += nz * imp * a.peso / (a.peso + b.peso);
          a.quieto = b.quieto = false;
          if (imp > 0.3) golpe(imp * 0.5);
        }
      }
    }
  }

  /** Si el objeto no pudo moverse (por ejemplo, quedó contra la pared), el jugador no lo atraviesa. */
  function separar(jugador) {
    for (const d of dinamicos) {
      const p = d.pivote.position;
      if (d.pelota && p.y - d.r > 1.0) continue;
      const dx = jugador.x - p.x, dz = jugador.z - p.z, dist = Math.hypot(dx, dz), minD = radioJugador + d.r;
      if (dist < minD && dist > 1e-4) { jugador.x += dx / dist * (minD - dist); jugador.z += dz / dist * (minD - dist); }
    }
  }

  /** Empujón con E/toque en la dirección en que miras. */
  function empujar(nombre, dir, fuerza) {
    const d = porNombre(nombre);
    if (!d) return;
    d.vel.x += dir.x * fuerza / Math.sqrt(d.peso); d.vel.y += dir.y * fuerza / Math.sqrt(d.peso);
    if (d.pelota && d.quieto) d.vy = 0.8;
    d.quieto = false; d.inclina = 0.12;
    if (!d.pelota) sonido?.arrastre();
  }

  return { actualizar, separar, empujar, dinamicos };
}
