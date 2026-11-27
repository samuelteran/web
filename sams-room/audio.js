// Música y efectos generados en el navegador (WebAudio, sin archivos: todo es original).
// La música es ambiental: un colchón de acordes en re menor, un bajo grave y una cajita de música
// que toca notas sueltas. Con setTension(0..1) se vuelve más densa e inquietante.

const NOTA = (n) => 440 * Math.pow(2, (n - 69) / 12);   // MIDI -> Hz
// acordes (MIDI): Dm(add9), Bb, Gm, A sus4 -> A
const ACORDES = [[50, 57, 62, 64, 65], [46, 53, 58, 62, 65], [43, 50, 55, 58, 62], [45, 52, 57, 62, 64]];
const CAJITA = [74, 77, 79, 81, 84, 86, 89];   // re fa sol la do re fa (agudo)

export function crearAudio() {
  let ctx = null, maestro, busMusica, busEfectos, reverb, filtroPad;
  const vol = { musica: 0.6, efectos: 0.8 };
  try { Object.assign(vol, JSON.parse(localStorage.getItem('samsroom_audio') || '{}')); } catch (e) { }
  let tension = 0, acorde = 0, proxAcorde = 0, proxNota = 0, proxLatido = 0, ruidoBuf = null, estatica = null;

  function iniciar() {
    if (ctx) { ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 4;
    maestro = ctx.createGain(); maestro.gain.value = 0.9;
    maestro.connect(comp).connect(ctx.destination);
    busMusica = ctx.createGain(); busEfectos = ctx.createGain();
    busMusica.connect(maestro); busEfectos.connect(maestro);
    aplicarVolumen();
    // reverberación: respuesta al impulso hecha de ruido que decae
    reverb = ctx.createConvolver();
    const largo = ctx.sampleRate * 3.2, ir = ctx.createBuffer(2, largo, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < largo; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / largo, 2.6); }
    reverb.buffer = ir;
    const ret = ctx.createGain(); ret.gain.value = 0.55;
    reverb.connect(ret).connect(busMusica);
    // filtro del colchón (se abre con la tensión)
    filtroPad = ctx.createBiquadFilter(); filtroPad.type = 'lowpass'; filtroPad.frequency.value = 520; filtroPad.Q.value = 0.7;
    filtroPad.connect(busMusica); filtroPad.connect(reverb);
    // ruido para efectos
    ruidoBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = ruidoBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // bajo grave continuo con respiración lenta
    const bajo = ctx.createOscillator(); bajo.type = 'sine'; bajo.frequency.value = NOTA(38);
    const gb = ctx.createGain(); gb.gain.value = 0.12;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07; const gl = ctx.createGain(); gl.gain.value = 0.06;
    lfo.connect(gl).connect(gb.gain); bajo.connect(gb).connect(busMusica); bajo.start(); lfo.start();
    proxAcorde = ctx.currentTime + 0.2; proxNota = ctx.currentTime + 3;
    setInterval(programar, 200);
  }

  function aplicarVolumen() {
    if (!ctx) return;
    busMusica.gain.setTargetAtTime(vol.musica * 0.55, ctx.currentTime, 0.2);
    busEfectos.gain.setTargetAtTime(vol.efectos, ctx.currentTime, 0.1);
  }

  // ------------------------------------------------------------ música
  function pad(t, notas, dur) {
    for (const n of notas) {
      for (const det of [-7, 6]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = NOTA(n); o.detune.value = det;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.028, t + dur * 0.35);
        g.gain.linearRampToValueAtTime(0.022, t + dur * 0.8); g.gain.linearRampToValueAtTime(0, t + dur * 1.15);
        o.connect(g).connect(filtroPad); o.start(t); o.stop(t + dur * 1.2);
      }
    }
  }
  function cajita(t, n, fuerza = 1) {
    const f = NOTA(n);
    for (const [mult, amp, dec] of [[1, 0.09, 1.6], [2.01, 0.03, 0.6], [3.98, 0.015, 0.3]]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * mult;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp * fuerza, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
      o.connect(g); g.connect(busMusica); g.connect(reverb); o.start(t); o.stop(t + dec + 0.05);
    }
  }
  function latido(t) {
    for (const [dt, a] of [[0, 1], [0.26, 0.7]]) {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(70, t + dt); o.frequency.exponentialRampToValueAtTime(38, t + dt + 0.18);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t + dt);
      g.gain.exponentialRampToValueAtTime(0.35 * a * tension, t + dt + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.25);
      o.connect(g).connect(busMusica); o.start(t + dt); o.stop(t + dt + 0.3);
    }
  }
  function programar() {
    if (!ctx || ctx.state !== 'running') return;
    const ahora = ctx.currentTime, horizonte = ahora + 0.5;
    filtroPad.frequency.setTargetAtTime(520 + tension * 900, ahora, 1.5);
    while (proxAcorde < horizonte) {
      const dur = 8 - tension * 2;
      const notas = [...ACORDES[acorde % ACORDES.length]];
      if (tension > 0.5) notas.push(notas[2] + 1);          // segunda menor: disonancia
      pad(proxAcorde, notas, dur);
      acorde++; proxAcorde += dur;
    }
    while (proxNota < horizonte) {
      const n = CAJITA[Math.floor(Math.random() * CAJITA.length)];
      const desafinada = Math.random() < 0.12 + tension * 0.2 ? (Math.random() < 0.5 ? -1 : 1) : 0;
      cajita(proxNota, n + desafinada, 0.8 + Math.random() * 0.4);
      if (Math.random() < 0.35) cajita(proxNota + 0.32, n - (Math.random() < 0.5 ? 3 : 5), 0.6);
      proxNota += 1.6 + Math.random() * (3.5 - tension * 1.5);
    }
    if (tension > 0.7) while (proxLatido < horizonte) { latido(Math.max(proxLatido, ahora)); proxLatido = Math.max(proxLatido, ahora) + 1.25 - (tension - 0.7); }
  }

  // ------------------------------------------------------------ efectos
  function ruido(t, dur, tipo, frec, q, amp, destino = busEfectos) {
    const s = ctx.createBufferSource(); s.buffer = ruidoBuf;
    const f = ctx.createBiquadFilter(); f.type = tipo; f.frequency.value = frec; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(amp, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(destino); s.start(t, Math.random()); s.stop(t + dur + 0.05);
    return { f, g };
  }
  function tono(t, frec, dur, amp, tipo = 'sine', hasta = null) {
    const o = ctx.createOscillator(); o.type = tipo; o.frequency.setValueAtTime(frec, t);
    if (hasta) o.frequency.exponentialRampToValueAtTime(hasta, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(amp, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(busEfectos); o.start(t); o.stop(t + dur + 0.05);
  }
  const listo = () => ctx && ctx.state === 'running';
  const fx = {
    paso() { if (listo()) ruido(ctx.currentTime, 0.12, 'lowpass', 380 + Math.random() * 120, 0.8, 0.22); },
    recoger() { if (!listo()) return; const t = ctx.currentTime; tono(t, NOTA(81), 1.2, 0.12); tono(t + 0.09, NOTA(88), 1.4, 0.08); },
    clic() { if (listo()) tono(ctx.currentTime, 1900 + Math.random() * 300, 0.04, 0.08, 'square'); },
    abrirCandado() { if (!listo()) return; const t = ctx.currentTime; tono(t, 1300, 0.05, 0.1, 'square'); tono(t + 0.12, 900, 0.06, 0.12, 'square'); tono(t + 0.2, NOTA(76), 0.9, 0.06, 'triangle'); },
    error() { if (listo()) tono(ctx.currentTime, 110, 0.35, 0.12, 'sawtooth', 80); },
    golpe(fuerza = 1) { if (!listo()) return; const t = ctx.currentTime; tono(t, 95, 0.25, 0.25 * fuerza, 'sine', 45); ruido(t, 0.08, 'lowpass', 600, 1, 0.12 * fuerza); },
    arrastre() { if (listo()) ruido(ctx.currentTime, 0.25, 'bandpass', 260 + Math.random() * 80, 3, 0.1); },
    papel() { if (listo()) ruido(ctx.currentTime, 0.35, 'highpass', 2500, 0.7, 0.07); },
    apagon() { if (!listo()) return; const t = ctx.currentTime; tono(t, 60, 0.5, 0.08, 'sawtooth'); ruido(t, 0.3, 'bandpass', 3000, 2, 0.05); },
    crujido() {   // puerta
      if (!listo()) return; const t = ctx.currentTime;
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(180, t); o.frequency.linearRampToValueAtTime(95, t + 1.8);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 9;
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.13, t + 0.3); g.gain.linearRampToValueAtTime(0, t + 2);
      o.connect(f).connect(g).connect(busEfectos); o.start(t); o.stop(t + 2.1);
    },
    tele(encender) {   // estática de la tele encendida (bucle suave)
      if (!listo()) return;
      if (encender && !estatica) {
        const s = ctx.createBufferSource(); s.buffer = ruidoBuf; s.loop = true;
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 4000; f.Q.value = 0.5;
        const g = ctx.createGain(); g.gain.value = 0.025;
        s.connect(f).connect(g).connect(busEfectos); s.start(); estatica = s;
      }
    },
  };

  return {
    iniciar, fx,
    setTension: (v) => { tension = Math.max(0, Math.min(1, v)); },
    volumen: vol,
    setVolumen(clave, v) { vol[clave] = v; aplicarVolumen(); try { localStorage.setItem('samsroom_audio', JSON.stringify(vol)); } catch (e) { } },
    pausar(si) { if (!ctx) return; si ? ctx.suspend() : ctx.resume(); },
  };
}
