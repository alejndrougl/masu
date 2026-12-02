import { useCallback, useEffect, useRef, useState } from 'react';
import { PaintEngine, type LayerInfo, type Rgb, type SavedProject } from './gl/engine';
import { T } from './i18n';
import { CanvasInput } from './input';
import { MEDIA, MEDIA_ORDER, type MediumId } from './media';
import { makePaper, PAPER_ORDER, type PaperId } from './papers';
import { TUBOS } from './tubos';
import { loadProject, loadReference, saveProject } from './reference';

type Pop = null | 'medio' | 'color' | 'lienzo' | 'capas';
/** Versión publicada sola (GitHub Pages): no hay Masu al lado al que volver. */
const SOLO = import.meta.env.VITE_TALLER_SOLO === '1';
const SIZES = { chico: [1600, 1200], mediano: [2048, 1536], grande: [2732, 2048] } as const;
type SizeId = keyof typeof SIZES;
const sizeOf = (w: number, h: number) => (Object.keys(SIZES) as SizeId[]).find((k) => SIZES[k][0] === w && SIZES[k][1] === h);

const hex = (c: Rgb) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
function hsvToRgb(h: number, s: number, v: number): Rgb {
  const f = (n: number) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [Math.round(f(5) * 255), Math.round(f(3) * 255), Math.round(f(1) * 255)];
}
function rgbToHsv([r, g, b]: Rgb): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [((h / 6) + 1) % 1, mx ? d / mx : 0, mx];
}

function Icon({ d, fill }: { d: string; fill?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={fill ? 'ic f' : 'ic'}>
      <path d={d} />
    </svg>
  );
}
const IC = {
  pincel: 'M20.5 3.5L11 13M9.3 12C6.9 12.2 5.5 13.7 5.2 15.6 5 17.1 4.3 18.2 2.5 19c2.4 1.6 6 1.3 8.1-.6 1.6-1.5 1.7-3.4.4-4.6z',
  dedo: 'M8 21c-2-2-3-4-3-6.5V9a1.5 1.5 0 013 0v3V4.5a1.5 1.5 0 013 0V11V3.5a1.5 1.5 0 013 0V11v-6a1.5 1.5 0 013 0v9c0 4-2 7-6 7z',
  borrar: 'M4 15l8-8 7 7-6 6H8zM9 20h11',
  deshacer: 'M9 7L4 12l5 5M4 12h10a6 6 0 010 12',
  rehacer: 'M15 7l5 5-5 5M20 12H10a6 6 0 000 12',
  gotero: 'M14 4l6 6-2 2-6-6zM13 7l-8 8v4h4l8-8',
  volver: 'M15 5l-7 7 7 7',
  capas: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  ojo: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  ojo_no: 'M3 3l18 18M10.6 6.1A10 10 0 0112 6c6 0 10 6 10 6a17 17 0 01-3.2 3.8M6.6 6.6C3.8 8.4 2 12 2 12s4 6 10 6c1.6 0 3-.4 4.3-1',
};

export function Taller() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<PaintEngine | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [pop, setPop] = useState<Pop>(null);
  const [medium, setMedium] = useState<MediumId>('oleo');
  const [lastPaint, setLastPaint] = useState<MediumId>('oleo');
  const [size, setSize] = useState(28);
  const [load, setLoad] = useState(0.9);
  const [water, setWater] = useState(0.2);
  const [color, setColor] = useState<Rgb>([32, 44, 140]);
  const [recent, setRecent] = useState<Rgb[]>([]);
  const [clean, setClean] = useState(true);
  const [picking, setPicking] = useState(false);
  const [tilt, setTilt] = useState<[number, number]>([0, 0]);
  const [showWet, setShowWet] = useState(false);
  const [relief, setRelief] = useState(1);
  const [lightAz, setLightAz] = useState(-2.3);
  const [paper, setPaper] = useState<PaperId>('lino');
  const [canvasSize, setCanvasSize] = useState<SizeId>(() => (navigator.maxTouchPoints > 1 ? 'chico' : 'mediano'));
  const [refImg, setRefImg] = useState<ImageBitmap | null>(null);
  const [refWin, setRefWin] = useState(false);
  const [refAlpha, setRefAlpha] = useState(0);
  const [history, setHistory] = useState({ undo: false, redo: false });
  const [physicsOpen, setPhysicsOpen] = useState(() => window.innerWidth >= 1000);
  const [layers, setLayers] = useState<LayerInfo[]>([]);
  const [maxLayers, setMaxLayers] = useState(8);
  // primero se busca el cuadro guardado en el dispositivo; el motor se crea con su tamaño
  const [boot, setBoot] = useState(false);
  const pending = useRef<(SavedProject & { paper: string }) | null>(null);
  useEffect(() => {
    void loadProject().then((p) => {
      const k = p && sizeOf(p.w, p.h);
      if (p && k) {
        pending.current = p;
        setCanvasSize(k);
        if ((PAPER_ORDER as string[]).includes(p.paper)) setPaper(p.paper as PaperId);
      }
      setBoot(true);
    });
  }, []);
  const live = useRef({ medium, size, load, water, color, clean, picking });
  live.current = { medium, size, load, water, color, clean, picking };
  const simRef = useRef(MEDIA.acuarela.sim);

  // Motor: se crea de nuevo al cambiar el tamaño del lienzo.
  useEffect(() => {
    if (!boot) return;
    const cv = canvasRef.current!;
    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = Math.round(cv.clientWidth * dpr);
      cv.height = Math.round(cv.clientHeight * dpr);
    };
    fit();
    let engine: PaintEngine;
    try {
      const [w, h] = SIZES[canvasSize];
      engine = new PaintEngine(cv, w, h);
      engine.warmUp();
    } catch (e) {
      setFailed(String((e as Error).message));
      return;
    }
    engineRef.current = engine;
    engine.layerName = (n) => `${T.capa} ${n}`;
    engine.clearAll();
    engine.onHistory = () => { setHistory({ undo: engine.canUndo(), redo: engine.canRedo() }); setLayers(engine.layerList()); };
    engine.setPaper(makePaper(paper));
    const saved = pending.current;
    pending.current = null;
    if (saved) engine.load(saved);
    engine.onHistory();
    engine.changed = false;
    setMaxLayers(engine.maxLayers);
    engine.fitView();
    const input = new CanvasInput(cv, engine, {
      brush: () => ({ radius: live.current.size, spacing: MEDIA[live.current.medium].spacing }),
      begin: () => {
        const l = live.current;
        const m = MEDIA[l.medium];
        if (m.water > 0 || m.waterFromSlider > 0) simRef.current = m.sim;
        engine.beginStroke({ medium: m, size: l.size, color: l.color, load: l.load, water: l.water, clean: l.clean });
        setPop(null);
      },
      end: () => engine.endStroke(),
      pick: (x, y) => {
        const c = engine.pick(x, y);
        setColor(c);
        setPicking(false);
      },
      undo: () => engine.undoStep(),
      redo: () => engine.redoStep(),
      picking: () => live.current.picking,
      viewChanged: () => {},
    });
    const ro = new ResizeObserver(() => { fit(); engine.dirty = true; });
    ro.observe(cv);
    let raf = 0;
    let prev = performance.now();
    const loop = (t: number) => {
      const dt = Math.min(0.1, (t - prev) / 1000);
      prev = t;
      engine.step(dt, simRef.current);
      if (engine.dirty) engine.render();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    void loadReference().then((img) => img && setRefImg(img));
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      input.destroy();
      engine.destroy();
      engineRef.current = null;
    };
  }, [canvasSize, boot]); // eslint-disable-line react-hooks/exhaustive-deps

  // Guardado en el dispositivo: cada 45 s si hubo cambios y al salir o cambiar de app.
  const paperRef = useRef(paper);
  paperRef.current = paper;
  useEffect(() => {
    let saving = false;
    const save = () => {
      const e = engineRef.current;
      if (!e || !e.changed || saving) return;
      saving = true;
      try { void saveProject({ ...e.serialize(), paper: paperRef.current }).finally(() => { saving = false; }); } catch { saving = false; }
    };
    const id = window.setInterval(save, 45000);
    const onHide = () => { if (document.visibilityState === 'hidden') save(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', save);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', save); };
  }, []);

  const eng = engineRef.current;
  useEffect(() => { engineRef.current?.setPaper(makePaper(paper)); }, [paper]);
  useEffect(() => { const e = engineRef.current; if (e) { e.gravity = tilt; } }, [tilt]);
  useEffect(() => { const e = engineRef.current; if (e) { e.showWet = showWet; e.relief = relief; e.light.azimuth = lightAz; e.refAlpha = refAlpha; e.dirty = true; } }, [showWet, relief, lightAz, refAlpha]);
  useEffect(() => { engineRef.current?.setReference(refImg); }, [refImg, eng]);

  const chooseColor = useCallback((c: Rgb) => {
    setColor(c);
    setRecent((r) => [c, ...r.filter((x) => hex(x) !== hex(c))].slice(0, 10));
    if (MEDIA[live.current.medium].charge === 0) setMedium(lastPaint);
  }, [lastPaint]);

  const chooseMedium = (id: MediumId) => {
    setMedium(id);
    // la acuarela no se pinta sobre tela: si el soporte es lienzo, pasa a papel de acuarela
    if ((id === 'acuarela' || id === 'tinta_aguada') && (paper === 'lino' || paper === 'algodon')) setPaper('acuarela_fino');
    if (MEDIA[id].charge > 0) setLastPaint(id);
    setPop(null);
  };

  // Atajos de teclado (Windows): B pincel, S difuminar, E borrar, I gotero, [ ] tamaño, Ctrl+Z.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, select, textarea')) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) engineRef.current?.redoStep(); else engineRef.current?.undoStep(); return; }
      if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); engineRef.current?.redoStep(); return; }
      if (k === 'b') chooseMedium(lastPaint);
      else if (k === 's') chooseMedium('difuminador');
      else if (k === 'e') chooseMedium('borrador');
      else if (k === 'i') setPicking((p) => !p);
      else if (k === '[') setSize((s) => Math.max(2, Math.round(s / 1.15)));
      else if (k === ']') setSize((s) => Math.min(400, Math.round(s * 1.15)));
      else if (k === 'escape') setPop(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const save = async () => {
    const e = engineRef.current;
    if (!e) return;
    const blob = await e.exportBlob();
    const file = new File([blob], `taller-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`, { type: 'image/png' });
    const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
    if (nav.canShare?.({ files: [file] }) && navigator.maxTouchPoints > 1) {
      try { await navigator.share({ files: [file] }); return; } catch { /* cancelado: se descarga */ }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };

  const openRef = async (f: File | undefined) => {
    if (!f) return;
    const img = await createImageBitmap(f);
    setRefImg(img);
    setRefWin(true);
  };

  const m = MEDIA[medium];
  const usesWater = m.waterFromSlider > 0;

  if (failed) {
    return (
      <main className="taller fallo">
        <p>{T.sin_webgl}</p>
        <p className="detalle">{failed}</p>
        {!SOLO && <a className="boton" href="./index.html">{T.volver_t}</a>}
      </main>
    );
  }

  return (
    <main className="taller">
      <canvas ref={canvasRef} className={`lienzo${picking ? ' gotero' : ''}`} aria-label={T.lienzo} />

      <header className="barra">
        <div className="barra-izq">
          <a className="sello" href={SOLO ? 'https://github.com/alejndrougl/masu' : './index.html'} title={SOLO ? 'Masu (GitHub)' : T.volver_t}>
            <span aria-hidden>升</span>
            <span>{T.volver}</span>
          </a>
          <button type="button" className="txt" aria-expanded={pop === 'lienzo'} onClick={() => setPop(pop === 'lienzo' ? null : 'lienzo')}>{T.lienzo}</button>
          <button type="button" className="txt" aria-pressed={refWin} onClick={() => setRefWin(!refWin)} disabled={!refImg}>{T.referencia}</button>
        </div>
        <div className="barra-der">
          <button type="button" className="herr" aria-pressed={m.charge > 0 && !m.erase} aria-expanded={pop === 'medio'} title={T.pincel} onClick={() => (MEDIA[medium].charge > 0 ? setPop(pop === 'medio' ? null : 'medio') : chooseMedium(lastPaint))}>
            <Icon d={IC.pincel} />
            <span>{T.medio[m.charge > 0 ? medium : lastPaint]}</span>
          </button>
          <button type="button" className="herr" aria-pressed={medium === 'difuminador' || medium === 'agua'} title={T.medio.difuminador} onClick={() => chooseMedium('difuminador')}>
            <Icon d={IC.dedo} />
          </button>
          <button type="button" className="herr" aria-pressed={medium === 'borrador'} title={T.medio.borrador} onClick={() => chooseMedium('borrador')}>
            <Icon d={IC.borrar} />
          </button>
          <button type="button" className="herr" aria-expanded={pop === 'capas'} title={T.capas} onClick={() => setPop(pop === 'capas' ? null : 'capas')}>
            <Icon d={IC.capas} />
          </button>
          <button type="button" className="muestra" aria-expanded={pop === 'color'} title={T.color} style={{ ['--c' as string]: hex(color) }} onClick={() => setPop(pop === 'color' ? null : 'color')} />
        </div>
      </header>

      <aside className="riel" aria-label={T.pincel}>
        <label className="vslider" title={T.tamano_pincel}>
          <span>{T.tamano_pincel}</span>
          <input type="range" min={0} max={1} step={0.001} value={Math.log(size / 2) / Math.log(200)} onChange={(e) => setSize(Math.round(2 * 200 ** +e.target.value))} />
          <output>{size}</output>
        </label>
        <label className="vslider" title={T.carga}>
          <span>{T.carga}</span>
          <input type="range" min={0.05} max={1} step={0.01} value={load} onChange={(e) => setLoad(+e.target.value)} />
          <output>{Math.round(load * 100)}</output>
        </label>
        {usesWater && (
          <label className="vslider agua" title={T.agua}>
            <span>{T.agua}</span>
            <input type="range" min={0} max={1} step={0.01} value={water} onChange={(e) => setWater(+e.target.value)} />
            <output>{Math.round(water * 100)}</output>
          </label>
        )}
        <button type="button" className="redondo" title={T.deshacer} disabled={!history.undo} onClick={() => engineRef.current?.undoStep()}><Icon d={IC.deshacer} /></button>
        <button type="button" className="redondo" title={T.rehacer} disabled={!history.redo} onClick={() => engineRef.current?.redoStep()}><Icon d={IC.rehacer} /></button>
        <button type="button" className="redondo" aria-pressed={picking} title={T.gotero_t} onClick={() => setPicking(!picking)}><Icon d={IC.gotero} /></button>
      </aside>

      <aside className={`fisica${physicsOpen ? '' : ' cerrada'}`} aria-label={T.fisica} hidden={pop === 'medio' || pop === 'color' || pop === 'capas'}>
        <button type="button" className="fisica-titulo" aria-expanded={physicsOpen} onClick={() => setPhysicsOpen(!physicsOpen)}>{T.fisica}</button>
        {physicsOpen && (
          <div className="fisica-cuerpo">
            <div className="grupo" title={T.inclinar_t}>
              <span className="rotulo">{T.inclinar}</span>
              <div className="rosa" role="group" aria-label={T.inclinar}>
                {[[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]].map(([x, y]) => {
                  const g: [number, number] = x === 0 && y === 0 ? [0, 0] : [x * 0.35 / Math.hypot(x, y), y * 0.35 / Math.hypot(x, y)];
                  const on = Math.abs(tilt[0] - g[0]) < 1e-3 && Math.abs(tilt[1] - g[1]) < 1e-3;
                  return (
                    <button key={`${x},${y}`} type="button" aria-pressed={on} title={x === 0 && y === 0 ? T.plano : T.inclinar} onClick={() => setTilt(g)}>
                      {x === 0 && y === 0 ? <span className="punto" /> : <span className="flecha" style={{ transform: `rotate(${Math.atan2(y, x)}rad)` }} />}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="fila">
              <button type="button" className="boton" title={T.secar_t} onClick={() => engineRef.current?.dryAll()}>{T.secar}</button>
              <button type="button" className="boton" title={T.mojar_t} onClick={() => engineRef.current?.wetAll()}>{T.mojar}</button>
            </div>
            <label className="interruptor"><input type="checkbox" checked={showWet} onChange={(e) => setShowWet(e.target.checked)} /> {T.humedad}</label>
            <label className="interruptor" title={T.limpio_t}><input type="checkbox" checked={clean} onChange={(e) => setClean(e.target.checked)} /> {T.limpio}</label>
            <label className="hslider"><span>{T.relieve}</span><input type="range" min={0} max={2} step={0.05} value={relief} onChange={(e) => setRelief(+e.target.value)} /></label>
            <label className="hslider"><span>{T.luz}</span><input type="range" min={-Math.PI} max={Math.PI} step={0.05} value={lightAz} onChange={(e) => setLightAz(+e.target.value)} /></label>
          </div>
        )}
      </aside>

      {pop === 'medio' && (
        <section className="pop pop-medio" aria-label={T.medios}>
          <ul>
            {MEDIA_ORDER.filter((id) => MEDIA[id].charge > 0).map((id) => (
              <li key={id}>
                <button type="button" aria-pressed={medium === id} onClick={() => chooseMedium(id)}>
                  <strong>{T.medio[id]}</strong>
                  <span>{T.medio_nota[id]}</span>
                </button>
              </li>
            ))}
            <li>
              <button type="button" aria-pressed={medium === 'agua'} onClick={() => chooseMedium('agua')}>
                <strong>{T.medio.agua}</strong>
                <span>{T.medio_nota.agua}</span>
              </button>
            </li>
          </ul>
        </section>
      )}

      {pop === 'capas' && (
        <section className="pop pop-capas" aria-label={T.capas}>
          <ul className="capas">
            {layers.map((l) => (
              <li key={l.id} className={l.active ? 'activa' : ''}>
                <button type="button" className="capa-nombre" aria-pressed={l.active} onClick={() => engineRef.current?.setActive(l.id)}>{l.name}</button>
                <button type="button" className="redondo chico" aria-pressed={!l.visible} title={T.visible} aria-label={T.visible} onClick={() => engineRef.current?.setLayerProps(l.id, { visible: !l.visible })}>
                  <Icon d={l.visible ? IC.ojo : IC.ojo_no} />
                </button>
                {l.active && (
                  <label className="hslider capa-op"><span>{T.opacidad} {Math.round(l.opacity * 100)}</span>
                    <input type="range" min={0} max={1} step={0.01} value={l.opacity} onChange={(e) => engineRef.current?.setLayerProps(l.id, { opacity: +e.target.value })} />
                  </label>
                )}
              </li>
            ))}
          </ul>
          <div className="capas-acciones">
            <button type="button" className="boton" disabled={layers.length >= maxLayers} title={layers.length >= maxLayers ? T.max_capas : undefined} onClick={() => engineRef.current?.addLayer()}>{T.nueva_capa}</button>
            <button type="button" className="boton" disabled={layers.length >= maxLayers} onClick={() => engineRef.current?.duplicateLayer()}>{T.duplicar}</button>
            <button type="button" className="boton" disabled={layers[layers.length - 1]?.active} onClick={() => engineRef.current?.mergeDown()}>{T.combinar}</button>
            <button type="button" className="boton" disabled={layers[0]?.active} onClick={() => engineRef.current?.moveLayer(1)}>{T.subir}</button>
            <button type="button" className="boton" disabled={layers[layers.length - 1]?.active} onClick={() => engineRef.current?.moveLayer(-1)}>{T.bajar}</button>
            <button type="button" className="boton peligro" disabled={layers.length <= 1} onClick={() => engineRef.current?.removeLayer()}>{T.borrar_capa}</button>
          </div>
          <p className="nota">{T.capas_nota}</p>
        </section>
      )}

      {pop === 'color' && <ColorPop color={color} recent={recent} onChange={chooseColor} />}

      {pop === 'lienzo' && (
        <section className="pop pop-lienzo" aria-label={T.lienzo}>
          <label className="campo"><span>{T.nuevo}</span>
            <select value={canvasSize} onChange={(e) => { setCanvasSize(e.target.value as SizeId); setPop(null); }}>
              {(Object.keys(SIZES) as SizeId[]).map((k) => <option key={k} value={k}>{T.tam_n[k]}</option>)}
            </select>
          </label>
          <label className="campo"><span>{T.papel}</span>
            <select value={paper} onChange={(e) => setPaper(e.target.value as PaperId)}>
              {PAPER_ORDER.map((k) => <option key={k} value={k}>{T.papel_n[k]}</option>)}
            </select>
          </label>
          <label className="campo archivo"><span>{T.abrir_ref}</span><input type="file" accept="image/*" onChange={(e) => void openRef(e.target.files?.[0])} /></label>
          {refImg && (
            <>
              <label className="hslider"><span>{T.calco}</span><input type="range" min={0} max={0.8} step={0.02} value={refAlpha} onChange={(e) => setRefAlpha(+e.target.value)} /></label>
              <button type="button" className="boton" onClick={() => { setRefImg(null); setRefWin(false); setRefAlpha(0); }}>{T.quitar_ref}</button>
            </>
          )}
          <button type="button" className="boton primario" onClick={() => void save()}>{T.exportar}</button>
          <p className="nota">{T.guardado_local}</p>
          <button type="button" className="boton peligro" onClick={() => { if (confirm(T.limpiar_seguro)) engineRef.current?.clearAll(); setPop(null); }}>{T.limpiar}</button>
        </section>
      )}

      {refWin && refImg && <RefWindow img={refImg} onClose={() => setRefWin(false)} />}
    </main>
  );
}

function ColorPop({ color, recent, onChange }: { color: Rgb; recent: Rgb[]; onChange: (c: Rgb) => void }) {
  const [hsv, setHsv] = useState(() => rgbToHsv(color));
  const sq = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = sq.current!;
    const x = c.getContext('2d')!;
    const w = c.width, h = c.height;
    const img = x.createImageData(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const [r, g, b] = hsvToRgb(hsv[0], i / (w - 1), 1 - j / (h - 1));
      const k = (j * w + i) * 4;
      img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b; img.data[k + 3] = 255;
    }
    x.putImageData(img, 0, 0);
  }, [hsv[0]]); // eslint-disable-line react-hooks/exhaustive-deps
  const drag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.buttons === 0 && e.type === 'pointermove') return;
    const r = e.currentTarget.getBoundingClientRect();
    const s = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const v = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    const n: [number, number, number] = [hsv[0], s, v];
    setHsv(n);
    onChange(hsvToRgb(...n));
  };
  return (
    <section className="pop pop-color" aria-label={T.color}>
      <div className="sv">
        <canvas ref={sq} width={128} height={128} aria-label={T.color} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag(e); }} onPointerMove={drag} />
        <span className="cursor" style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%` }} />
      </div>
      <label className="hslider matiz"><span>{T.matiz}</span>
        <input type="range" min={0} max={1} step={0.002} value={hsv[0]} onChange={(e) => { const n: [number, number, number] = [+e.target.value, hsv[1], hsv[2]]; setHsv(n); onChange(hsvToRgb(...n)); }} />
      </label>
      <h2>{T.tubos}</h2>
      <ul className="tubos">
        {TUBOS.map((t) => (
          <li key={t.name}><button type="button" title={t.name} aria-label={t.name} style={{ ['--c' as string]: hex(t.rgb) }} onClick={() => { setHsv(rgbToHsv(t.rgb)); onChange(t.rgb); }} /></li>
        ))}
      </ul>
      {recent.length > 0 && (
        <>
          <h2>{T.recientes}</h2>
          <ul className="tubos">
            {recent.map((c) => <li key={hex(c)}><button type="button" aria-label={hex(c)} style={{ ['--c' as string]: hex(c) }} onClick={() => { setHsv(rgbToHsv(c)); onChange(c); }} /></li>)}
          </ul>
        </>
      )}
      <MixPalette color={color} onPick={(c) => { setHsv(rgbToHsv(c)); onChange(c); }} />
    </section>
  );
}

/** Paleta para mezclar: un lienzo pequeño con el mismo motor; el gotero toma la mezcla. */
function MixPalette({ color, onPick }: { color: Rgb; onPick: (c: Rgb) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const engine = useRef<PaintEngine | null>(null);
  const [pickMode, setPickMode] = useState(false);
  const live = useRef({ color, pickMode });
  live.current = { color, pickMode };
  useEffect(() => {
    const cv = ref.current!;
    cv.width = cv.clientWidth * Math.min(2, devicePixelRatio || 1);
    cv.height = cv.clientHeight * Math.min(2, devicePixelRatio || 1);
    let e: PaintEngine;
    try { e = new PaintEngine(cv, 640, 360); } catch { return; }
    engine.current = e;
    e.setPaper(makePaper('liso'));
    e.relief = 0.6;
    e.fitView();
    const input = new CanvasInput(cv, e, {
      brush: () => ({ radius: 22, spacing: MEDIA.oleo.spacing }),
      begin: () => e.beginStroke({ medium: MEDIA.oleo, size: 22, color: live.current.color, load: 0.9, water: 0, clean: false }),
      end: () => e.endStroke(),
      pick: (x, y) => { onPick(e.pick(x, y)); setPickMode(false); },
      undo: () => e.undoStep(),
      redo: () => e.redoStep(),
      picking: () => live.current.pickMode,
      viewChanged: () => {},
    });
    let raf = 0;
    const loop = () => { e.step(1 / 60, MEDIA.oleo.sim); if (e.dirty) e.render(); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); input.destroy(); e.destroy(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mezcla">
      <div className="mezcla-cab">
        <h2 title={T.paleta_t}>{T.paleta}</h2>
        <button type="button" className="redondo chico" aria-pressed={pickMode} title={T.gotero} onClick={() => setPickMode(!pickMode)}><Icon d={IC.gotero} /></button>
        <button type="button" className="txt" onClick={() => engine.current?.clearAll()}>{T.paleta_limpiar}</button>
      </div>
      <canvas ref={ref} className={pickMode ? 'gotero' : ''} aria-label={T.paleta} />
    </div>
  );
}

function RefWindow({ img, onClose }: { img: ImageBitmap; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [pos, setPos] = useState({ x: 24, y: 120 });
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  useEffect(() => {
    const c = ref.current!;
    const w = 280, h = Math.round((280 * img.height) / img.width);
    c.width = w * 2; c.height = h * 2;
    c.style.height = `${h}px`;
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  }, [img]);
  return (
    <section
      className="ventana-ref"
      style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }}
      aria-label={T.ver_ref}
    >
      <div
        className="ventana-cab"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y }; }}
        onPointerMove={(e) => drag.current && setPos({ x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy })}
        onPointerUp={() => { drag.current = null; }}
      >
        <span>{T.referencia}</span>
        <button type="button" className="txt" aria-label={T.cerrar} onClick={onClose}>×</button>
      </div>
      <canvas ref={ref} aria-label={T.referencia} />
    </section>
  );
}
