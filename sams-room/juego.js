// Dinámica "buscar objetos clave": despiertas encerrado y debes encontrar la forma de salir.
//
// Cadena de pistas:
//   espejo (nota: "busca donde duermes") -> cama (llave pequeña) -> ropero (fusible)
//   -> CPU/tele (se enciende: "¿QUÉ DÍA LO DEJASTE ENTRAR?") -> calendario (13 de noviembre)
//   -> caja con candado bajo el escritorio (1311) -> llave de la puerta (el cuarto se vuelve rojizo) -> puerta.
import * as THREE from 'three';
import { crearVisor, crearSustos, abrirPuerta } from './efectos.js';

const CODIGO = '1311';
const ALCANCE = 1.8;   // distancia máxima para examinar
const TACTIL = matchMedia('(pointer: coarse)').matches;

export function crearJuego(ctx) {
  const { scene, camera, raiz, luzFoco, luzTele, cajas } = ctx;
  const estado = { llavePeq: false, fusible: false, teleOn: false, vioCalendario: false, llavePuerta: false,
                   fin: false, leyoEspejo: false };
  const inicioT = performance.now();
  let ui = null;          // 'candado' | 'final' | null
  let objetivoActual = null;
  const conteo = {};      // cuántas veces se examinó cada cosa (para variar textos)

  // ---------------------------------------------------------------- interfaz
  const $ = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; };
  const hud = $(`<div id="juego">
      <div id="mira"></div>
      <div id="objetivo"></div>
      <div id="pista"></div>
      <div id="ayuda">${matchMedia('(pointer: coarse)').matches
        ? 'Palanca izquierda: caminar · Arrastra a la derecha: mirar · Toca o USAR: examinar'
        : 'W A S D caminar · ratón mirar (o arrastra con clic) · E o clic examinar · Shift correr'}</div>
      <div id="accion"></div>
      <div id="mensaje"></div>
      <div id="inventario"></div>
      <button id="btnUsar">USAR</button>
    </div>`);
  document.body.appendChild(hud);
  const elObjetivo = hud.querySelector('#objetivo'), elAccion = hud.querySelector('#accion'),
        elMensaje = hud.querySelector('#mensaje'), elInv = hud.querySelector('#inventario'),
        elPista = hud.querySelector('#pista'), elAyuda = hud.querySelector('#ayuda');
  let tSinAvance = 0;
  hud.querySelector('#btnUsar').addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); interactuar(); });

  let colaMsg = [], msgHasta = 0;
  function decir(...textos) {
    colaMsg.push(...textos);
    if (colaMsg.length > 2) { colaMsg = colaMsg.slice(-2); msgHasta = 0; }   // si se acumulan, mostrar lo más reciente
    if (performance.now() > msgHasta) siguienteMsg();
  }
  function siguienteMsg() {
    const t = colaMsg.shift();
    if (!t) { elMensaje.classList.remove('visible'); return; }
    elMensaje.textContent = t;
    elMensaje.classList.add('visible');
    msgHasta = performance.now() + 1800 + t.length * 55;
  }

  const INV = { llavePeq: 'llave pequeña', fusible: 'fusible', llavePuerta: 'llave de la puerta' };
  function pintarInventario() {
    elInv.innerHTML = Object.entries(INV).filter(([k]) => estado[k]).map(([, v]) => `<span>${v}</span>`).join('');
  }
  function objetivo() {
    let o = 'Encuentra la forma de salir.';
    if (estado.llavePeq && !estado.fusible) o = 'Una llave pequeña… ¿qué abrirá?';
    if (estado.fusible) o = 'Un fusible. Algo en este cuarto no tiene corriente.';
    if (estado.teleOn) o = '¿Qué día lo dejaste entrar?';
    if (estado.llavePuerta) o = 'Sal de aquí.';
    if (o !== objetivoActual) {
      objetivoActual = o;
      tSinAvance = 0; elPista.classList.remove('visible');
      elObjetivo.classList.remove('nuevo'); void elObjetivo.offsetWidth; elObjetivo.classList.add('nuevo');
      elObjetivo.textContent = o;
    }
  }
  function variar(clave, textos) { const n = conteo[clave] = (conteo[clave] || 0) + 1; return textos[Math.min(n - 1, textos.length - 1)]; }

  // ---------------------------------------------------------------- objetos del juego
  if (!camera.parent) scene.add(camera);
  const visor = crearVisor(camera);
  const sustos = crearSustos({ scene, camera, raiz, cajas, apagon: ctx.apagon, estado });
  let animPuerta = null;
  const bata = raiz.getObjectByName('bata_colgada');
  const puertaPiezas = [];
  raiz.traverse((o) => { if (/^puerta/.test(o.name) && o.parent === raiz) puertaPiezas.push(o); });

  // pantalla de la tele (estática + mensaje)
  const tele = raiz.getObjectByName('tele');
  const lienzo = document.createElement('canvas'); lienzo.width = 256; lienzo.height = 144;
  const g = lienzo.getContext('2d');
  const texTele = new THREE.CanvasTexture(lienzo); texTele.colorSpace = THREE.SRGBColorSpace;
  const pantalla = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.47), new THREE.MeshBasicMaterial({ map: texTele, toneMapped: false }));
  pantalla.visible = false;
  if (tele) {
    // La caja de la tele incluye la base, que sobresale: se mide la superficie real del vidrio con un rayo
    // y se ajusta la estática al tamaño de la pantalla (antes quedaba unos 6 cm por delante).
    const tb = new THREE.Box3().setFromObject(tele);
    const cx = (tb.min.x + tb.max.x) / 2, rc = new THREE.Raycaster(), atras = new THREE.Vector3(0, 0, -1);
    const golpe = (x, y) => { rc.set(new THREE.Vector3(x, y, tb.max.z + 1), atras); return rc.intersectObject(tele, true)[0]; };
    const centro = golpe(cx, tb.max.y - 0.25);
    const zVidrio = centro ? centro.point.z : tb.max.z;
    let yMin = tb.max.y, yMax = tb.min.y;
    for (let y = tb.min.y; y <= tb.max.y; y += 0.01) {
      const h = golpe(cx, y);
      if (h && Math.abs(h.point.z - zVidrio) < 0.004) { yMin = Math.min(yMin, y); yMax = Math.max(yMax, y); }
    }
    if (yMax <= yMin) { yMin = tb.max.y - 0.5; yMax = tb.max.y - 0.02; }
    const alto = (yMax - yMin) - 0.03, ancho = Math.min(tb.max.x - tb.min.x - 0.05, alto * 16 / 9 + 0.02);
    pantalla.geometry.dispose();
    pantalla.geometry = new THREE.PlaneGeometry(ancho, alto);
    pantalla.position.set(cx, (yMin + yMax) / 2, zVidrio + 0.003);
    scene.add(pantalla);
  }
  function pintarTele(t) {
    const img = g.createImageData(256, 144);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 120; img.data[i] = v * 0.8; img.data[i + 1] = v * 0.85; img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    if (Math.sin(t * 2.3) > -0.6) {
      g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, 48, 256, 50);
      g.fillStyle = '#e8e0d0'; g.font = 'bold 13px Georgia'; g.textAlign = 'center';
      g.fillText('¿QUÉ DÍA LO DEJASTE ENTRAR?', 128 + (Math.random() - 0.5) * 2, 70);
      g.font = '12px Georgia'; g.fillText('DD · MM', 128, 88);
    }
    texTele.needsUpdate = true;
  }

  const dirMirada = new THREE.Vector3();
  function empujar(nombre, fuerza) {
    camera.getWorldDirection(dirMirada); dirMirada.y = 0; dirMirada.normalize();
    ctx.fisica?.empujar(nombre, { x: dirMirada.x, y: dirMirada.z }, fuerza);
  }

  // ---------------------------------------------------------------- qué pasa al examinar cada cosa
  const H = {
    espejo: () => {
      estado.leyoEspejo = true;
      decir(variar('espejo', [
        'La nota dice "YOU CAN!". Debajo, con otra letra, alguien escribió: «busca donde duermes».',
        '«busca donde duermes». La letra no es tuya.',
      ]));
    },
    cama: () => {
      ctx.agachar();
      if (!estado.llavePeq) {
        estado.llavePeq = true; pintarInventario();
        ctx.sonido?.recoger(); visor.mostrar('llavePeq', 'Llave pequeña', 'Fría. Demasiado pequeña para la puerta.');
        ctx.apagon(1.0);
        decir('Metes la mano debajo de la cama… algo frío. Una llave pequeña.', 'Por un segundo sentiste que otra mano la soltaba.');
      } else decir(variar('cama', ['Solo polvo debajo de la cama.', 'No mires debajo otra vez.', 'Nada. Nada. Nada.']));
    },
    ropero: () => {
      if (!estado.llavePeq) return decir(variar('roperoC', ['El ropero está cerrado. La cerradura es diminuta.', 'Cerrado. Por dentro algo se apoya contra la puerta.']));
      if (!estado.fusible) {
        estado.fusible = true; pintarInventario();
        ctx.sonido?.recoger(); visor.mostrar('fusible', 'Fusible', 'Viejo, de vidrio. Todavía está tibio.');
        ctx.apagon(1.4);
        return decir('La llave pequeña gira. Entre la ropa hay un fusible viejo, todavía tibio.');
      }
      decir(variar('ropero', ['Solo ropa. Huele a humedad.', 'La ropa está acomodada como si alguien la hubiera usado hace poco.']));
    },
    cpu: () => {
      if (estado.teleOn) return decir('La pantalla insiste: «¿QUÉ DÍA LO DEJASTE ENTRAR?»');
      if (!estado.fusible) return decir(variar('cpu', ['La tele y el CPU están muertos. Al CPU le falta un fusible.', 'Sin corriente. Falta el fusible.']));
      estado.teleOn = true; pantalla.visible = true; luzTele.userData.on = true;
      ctx.apagon(0.6);
      ctx.sonido?.tele(true);
      decir('Pones el fusible. La tele se enciende sola…');
    },
    puertaTexto: () => {
      if (estado.llavePuerta) return terminar();
      decir(variar('puerta', ['Cerrada con llave. Del otro lado no se oye nada.', 'Empujas. No cede.', 'Cerrada. Alguien la cerró desde adentro.']));
    },
    calendario: () => {
      estado.vioCalendario = true;
      decir(estado.teleOn ? 'Noviembre. El 13 está encerrado en rojo, marcado con tanta fuerza que rompió el papel.' : 'Noviembre. Hay un día encerrado en rojo: el 13.');
    },
    caja0: () => abrirCandado(),
    caja1: () => (ctx.agachar(), decir(variar('caja1', ['Cables, papeles viejos y una foto tuya durmiendo. ¿Quién la tomó?', 'Ya no quieres ver esa foto.']))),
    cajaAlta: () => decir('Cajas viejas. Están demasiado altas.'),
    librero: () => leer('Diario', [
      '<i>9 de noviembre.</i> Otra vez los golpes en la ventana. Tres, siempre tres.',
      '<i>12 de noviembre.</i> Ya no tocan. Ahora dicen mi nombre. Con mi voz.',
      '<i>13 de noviembre.</i> No aguanté más y abrí. No había nadie. Cerré la ventana y me di la vuelta.',
      '<span class="borron">no se fue no se fue no se fue</span>',
    ]),
    pelota: () => { empujar('pelota', 1.8); decir(variar('pelota', ['La empujas. Rebota… y el eco tarda demasiado en apagarse.', 'Rueda sola un poco más de lo que debería.'])); },
    cesto: () => { empujar('cesto_ropa_sucia', 0.9); decir('Ropa sucia. Huele a tierra mojada.'); },
    basurero: () => { empujar('basurero', 0.9); decir('Papeles arrugados. Todos dicen lo mismo: «déjame entrar».'); },
    diana: () => decir('Faltan todos los dardos. Los agujeros apuntan al centro… y a la puerta.'),
    mapaMundo: () => decir('Alguien rayó todos los continentes menos uno.'),
    notaSam: () => leer('Nota en la pared', [
      'Bienvenido a mi habitación, de hecho, es así en la vida real. Si estás aquí, es porque te encerré.',
      'Trata de salir, busca la manera, yo debo estar bebiendo por ahí.',
      '<span style="display:block;text-align:right">-Sam</span>',
    ]),
    mapaCiudad: () => decir('Un mapa de la ciudad. Tu calle está tachada.'),
    poster: () => decir('Plano de Cochabamba. Hay una X roja… justo sobre esta casa.'),
    silla: () => { empujar('silla_verde', 0.8); decir(variar('silla', ['La silla está tibia, como si alguien se acabara de levantar.', 'Sigue tibia.'])); },
    mesaRoja: () => decir('La mesa roja tiene rayones: trece líneas.'),
    ventana: () => decir(variar('ventana', ['Afuera no se ve ninguna luz. Ni una.', 'Por un instante algo tapó la luna.', 'La ventana no abre.'])),
    tele: () => H.cpu(),
    bata: () => (estado.llavePuerta ? H.puertaTexto() : decir('La bata cuelga de la puerta. Desde la cama parece alguien parado.')),
    colchon: () => decir('Un colchón parado contra la pared. Detrás hay rasguños.'),
  };
  const REGLAS = [
    [/^espejo/, 'espejo', 'espejo'], [/^cama$/, 'cama', 'mirar debajo de la cama'], [/^ropero$/, 'ropero', 'ropero'],
    [/^cpu$/, 'cpu', 'CPU'], [/^tele$/, 'tele', 'tele'], [/^(puerta|percha)/, 'puertaTexto', 'puerta'],
    [/^bata_colgada$/, 'bata', 'puerta'], [/^calendario$/, 'calendario', 'calendario'],
    [/^caja_carton0$/, 'caja0', 'caja con candado'], [/^caja_carton1$/, 'caja1', 'caja'], [/^caja_carton[234]$/, 'cajaAlta', 'cajas'],
    [/^librero$/, 'librero', 'librero'], [/^pelota$/, 'pelota', 'pelota'], [/^cesto/, 'cesto', 'cesto de ropa'],
    [/^basurero$/, 'basurero', 'basurero'], [/^diana$/, 'diana', 'diana'], [/^mapa_mundo$/, 'mapaMundo', 'mapa'],
    [/^portapapeles$/, 'notaSam', 'nota'], [/^mapa_ciudad$/, 'mapaCiudad', 'mapa'], [/^poster/, 'poster', 'póster'], [/^silla/, 'silla', 'silla'],
    [/^mesa2$/, 'mesaRoja', 'mesa'], [/^ventana_/, 'ventana', 'ventana'], [/^colchon/, 'colchon', 'colchón'],
  ];
  function regla(obj) {
    for (let o = obj; o && o !== scene; o = o.parent) {
      for (const r of REGLAS) if (r[0].test(o.name)) return r;
    }
    return null;
  }

  // ---------------------------------------------------------------- apuntar y examinar
  const ray = new THREE.Raycaster(); ray.far = ALCANCE;
  const centro = new THREE.Vector2(0, 0);
  const objetivosRay = [raiz, pantalla, ...(ctx.fisica ? ctx.fisica.dinamicos.map((d) => d.pivote) : [])];
  let apuntado = null, apuntadoObj = null, cuadro = 0, resaltado = null;
  const btnUsar = hud.querySelector('#btnUsar');
  const BRILLO = new THREE.Color(0x2a1a0c);
  // ilumina un poco el objeto apuntado (con su propia copia del material para no afectar a otros)
  function resaltar(obj) {
    if (obj === resaltado) return;
    const tocar = (o, on) => {
      if (!o || !o.isMesh || o === pantalla) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (!o.userData.propio) {
        o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
        o.userData.propio = true;
        o.userData.emisivo = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => (m.emissive ? m.emissive.clone() : null));
      }
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m, i) => {
        if (!m.emissive || /^(foco_|ventana_noche)/.test(m.name)) return;
        m.emissive.copy(o.userData.emisivo[i]); if (on) m.emissive.add(BRILLO);
      });
    };
    tocar(resaltado, false); tocar(obj, true);
    resaltado = obj;
  }
  const elMira = hud.querySelector('#mira');
  function apuntar() {
    ray.setFromCamera(centro, camera);
    const hits = ray.intersectObjects(objetivosRay, true);
    const h = hits.find((x) => x.object.visible && !/^(foco_|zocalo|viga|cumbrera|techo|piso|pared|mesa1|lampara)/.test(x.object.name));
    const nuevo = h ? regla(h.object) : null;
    apuntadoObj = h ? h.object : null;
    // las paredes tapan lo que está detrás
    if (hits[0] && /^pared|^techo|^piso/.test(hits[0].object.name) && (!h || hits[0].distance < h.distance)) { apuntado = null; }
    else apuntado = nuevo;
    if (pantalla.visible && h && h.object === pantalla) apuntado = REGLAS.find((r) => r[1] === 'cpu');
    elAccion.textContent = apuntado ? `${TACTIL ? '' : 'E · '}${apuntado[2]}` : '';
    elAccion.classList.toggle('visible', !!apuntado);
    elMira.classList.toggle('activa', !!apuntado);
    btnUsar.classList.toggle('listo', !!apuntado);
    resaltar(apuntado ? apuntadoObj : null);
  }
  function interactuar() {
    if (ui || estado.fin || !apuntado) return;
    H[apuntado[1]](apuntadoObj);
    objetivo();
  }

  // ---------------------------------------------------------------- hojas para leer (diario)
  const nota = $(`<div id="nota"><div class="papel"><h3></h3><div class="texto"></div><p class="cerrar">${TACTIL ? 'toca para cerrar' : 'E · clic para cerrar'}</p></div></div>`);
  document.body.appendChild(nota);
  let notaAbierta = 0;
  let notaTitulo = '';
  function leer(titulo, parrafos) {
    notaTitulo = titulo;
    ctx.sonido?.papel();
    ui = 'nota'; notaAbierta = performance.now();
    nota.querySelector('h3').textContent = titulo;
    nota.querySelector('.texto').innerHTML = parrafos.map((x) => `<p>${x}</p>`).join('');
    nota.classList.add('visible');
    ctx.pausar(true);
  }
  function cerrarNota() {
    if (ui !== 'nota' || performance.now() - notaAbierta < 300) return;
    ui = null; nota.classList.remove('visible'); ctx.pausar(false);
    if (notaTitulo === 'Diario' && !conteo.diario) { conteo.diario = 1; decir('El 13 de noviembre… lo dejaste entrar.'); }
  }
  nota.addEventListener('click', cerrarNota);
  addEventListener('keydown', (e) => { if (ui === 'nota' && /^(KeyE|Escape|Enter|Space)$/.test(e.code)) cerrarNota(); });

  // ---------------------------------------------------------------- candado de 4 números
  const candado = $(`<div id="candado"><div class="caja">
      <p>Una caja con un candado de cuatro números.</p>
      <div class="ruedas">${[0, 1, 2, 3].map((i) => `<div class="rueda" data-i="${i}"><button data-d="1">▲</button><span>0</span><button data-d="-1">▼</button></div>`).join('')}</div>
      <div class="botones"><button id="probar">Probar</button><button id="cerrar">Dejarla</button></div>
      <p class="pista">${TACTIL ? 'Toca ▲ ▼ para cambiar cada número' : 'Teclas: números para escribir · Enter probar · Esc salir'}</p>
    </div></div>`);
  document.body.appendChild(candado);
  const digitos = [0, 0, 0, 0];
  let cursor = 0;
  const spans = [...candado.querySelectorAll('.rueda span')];
  const pintarCandado = () => spans.forEach((s, i) => { s.textContent = digitos[i]; s.classList.toggle('activo', i === cursor); });
  candado.querySelectorAll('.rueda button').forEach((b) => b.addEventListener('click', () => {
    const i = +b.parentElement.dataset.i; digitos[i] = (digitos[i] + +b.dataset.d + 10) % 10; cursor = i; pintarCandado(); ctx.sonido?.clic();
  }));
  candado.querySelector('#probar').addEventListener('click', probarCodigo);
  candado.querySelector('#cerrar').addEventListener('click', cerrarCandado);
  function abrirCandado() {
    ctx.agachar();
    if (estado.llavePuerta) return decir('La caja está vacía. En el fondo, rayado: «gracias».');
    ui = 'candado'; cursor = 0; pintarCandado();
    candado.classList.add('visible');
    ctx.pausar(true);
  }
  function cerrarCandado() {
    ui = null; candado.classList.remove('visible');
    ctx.pausar(false);
  }
  function probarCodigo() {
    if (digitos.join('') === CODIGO) {
      cerrarCandado();
      ctx.sonido?.abrirCandado();
      estado.llavePuerta = true; pintarInventario(); objetivo();
      ctx.sonido?.recoger(); visor.mostrar('llavePuerta', 'Llave de la puerta', 'Pesada. Tiene rasguños, como si alguien la hubiera mordido.');
      decir('El candado se abre. Dentro está la llave de la puerta.');
      setTimeout(() => { ctx.apagon(1.6); ctx.tinteFoco(0xff5530); }, 2200);   // el cuarto se vuelve rojizo
    } else {
      ctx.sonido?.error();
      const c = candado.querySelector('.caja'); c.classList.remove('mal'); void c.offsetWidth; c.classList.add('mal');
    }
  }
  addEventListener('keydown', (e) => {
    if (ui !== 'candado') return;
    if (/^Digit\d$|^Numpad\d$/.test(e.code)) { digitos[cursor] = +e.code.slice(-1); cursor = (cursor + 1) % 4; pintarCandado(); ctx.sonido?.clic(); }
    else if (e.code === 'ArrowLeft') { cursor = (cursor + 3) % 4; pintarCandado(); }
    else if (e.code === 'ArrowRight') { cursor = (cursor + 1) % 4; pintarCandado(); }
    else if (e.code === 'ArrowUp') { digitos[cursor] = (digitos[cursor] + 1) % 10; pintarCandado(); }
    else if (e.code === 'ArrowDown') { digitos[cursor] = (digitos[cursor] + 9) % 10; pintarCandado(); }
    else if (e.code === 'Enter') probarCodigo();
    else if (e.code === 'Escape') cerrarCandado();
  });

  // ---------------------------------------------------------------- final
  const final = $(`<div id="final"><div>
      <h2>ESCAPASTE</h2><p class="tiempo"></p><p>…pero al cerrar la puerta, el foco sigue encendido detrás de ti.</p>
      <button id="otraVez">Jugar de nuevo</button></div></div>`);
  document.body.appendChild(final);
  final.querySelector('#otraVez').addEventListener('click', () => location.reload());
  function terminar() {
    estado.fin = true; ui = 'final';
    elAccion.classList.remove('visible');
    decir('La llave gira. La puerta se abre sola…');
    ctx.sonido?.crujido();
    animPuerta = abrirPuerta(raiz, scene);   // la puerta se abre hacia la oscuridad
    const s = Math.round((performance.now() - inicioT) / 1000);
    final.querySelector('.tiempo').textContent = `Tiempo: ${Math.floor(s / 60)} min ${s % 60} s`;
    setTimeout(() => { hud.style.display = 'none'; final.classList.add('visible'); ctx.pausar(true); }, 3400);
  }

  // ---------------------------------------------------------------- bucle
  let tt = 0;
  function actualizar(dt) {
    tt += dt;
    visor.actualizar(dt);
    sustos.actualizar(dt);
    if (animPuerta && animPuerta(dt)) animPuerta = null;
    if (!ui && conteo.__inicio) {
      tSinAvance += dt;
      if (tSinAvance > 100 && !elPista.classList.contains('visible')) { elPista.textContent = pista(); elPista.classList.add('visible'); }
    }
    if (++cuadro % 4 === 0 && !ui) apuntar();
    if (performance.now() > msgHasta && elMensaje.classList.contains('visible')) siguienteMsg();
    if (pantalla.visible && cuadro % 3 === 0) pintarTele(tt);
    if (estado.teleOn) luzTele.intensity = 0.8 + 0.5 * Math.random();
  }

  function pista() {
    if (estado.llavePuerta) return 'Pista: la puerta, junto a la esquina del espejo.';
    if (estado.teleOn) return 'Pista: el calendario (o el diario del librero) y la caja con candado bajo el escritorio.';
    if (estado.fusible) return 'Pista: el CPU, junto a la tele.';
    if (estado.llavePeq) return 'Pista: el ropero tiene una cerradura diminuta.';
    if (estado.leyoEspejo) return 'Pista: mira debajo de la cama.';
    return 'Pista: lee la nota del espejo.';
  }

  objetivo();
  return {
    actualizar, interactuar,
    uiAbierta: () => !!ui,
    empezar: () => { if (!conteo.__inicio) { conteo.__inicio = 1; elAyuda.classList.add('visible'); setTimeout(() => elAyuda.classList.remove('visible'), 14000); decir('Despiertas. La puerta está cerrada con llave.', 'El foco no deja de parpadear.'); } },
    estado, sustos,
  };
}
