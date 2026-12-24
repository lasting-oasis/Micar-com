import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DefaultLoadingManager } from 'three';
import { StudioSponsor } from './StudioSponsor';
import '@micar/brand/tokens.css';
import './studio.css';
import { fleet, paint, views } from './models';
import { GarageScene } from '../world/GarageScene';
import { STOCK_CFG, TUNE_DEF } from '../world/data';
import { carMeshes } from '../scene/car/carMeshes';
import { setAssetBase } from '../world/strip/district';

// The static site ships just the ten Studio meshes in its own subdirectory.
// World can reuse its installed rentals and decoder at the server root.
const onSite = import.meta.env.MODE === 'pages';
if (onSite) setAssetBase('./');

// Earlier models share IDs with some current production cars. In this isolated
// document only, direct their URLs to the archived files, leaving rentals alone.
const earlier = new Set(fleet.map(c => '/cars/' + c.earlier + '.glb'));
DefaultLoadingManager.setURLModifier(url =>
  earlier.has(url.split('?')[0]) ? '/studio' + url : url
);
const params = new URLSearchParams(location.search);
const embedded = !onSite && window.frameElement?.closest('dialog.studio-dialog') != null;
const fromGarage = onSite && params.get('from') === 'garage';

function Studio() {
  const [es, setEs] = useState((params.get('lang') || navigator.language).startsWith('es'));
  const tr = (en: string, esp: string) => es ? esp : en;
  const back = onSite ? '../?lang=' + tr('en', 'es') + (fromGarage ? '#/garage' : '') : '/?app=game';
  const backLabel = !onSite ? tr('Back to game', 'Volver al juego')
    : fromGarage ? tr('Back to Garage', 'Volver al Garaje') : tr('Back to MiCar', 'Volver a MiCar');
  const [car, setCar] = useState(() => fleet.find(c => c.key === params.get('car')) ?? fleet.find(c => c.key === 'ronin')!);
  const [color, setColor] = useState(paint[0]);
  const [view, setView] = useState(views[0][0]);
  const [early, setEarly] = useState(false);
  const [shown, setShown] = useState('');
  const [photoError, setPhotoError] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<GarageScene | null>(null);
  const id = early ? car.earlier : car.current;
  // Invalidate the export button on the same render as a selection, before any
  // loading effect runs. A late response can never export a different car.
  const selection = id + color[0];
  const ready = shown === selection;
  const failed = shown === 'error';

  useEffect(() => {
    document.documentElement.lang = tr('en', 'es');
    document.title = tr('MiCar Studio · Explore five cars in 3D', 'MiCar Studio · Explore cinco autos en 3D');
  }, [es]);

  useEffect(() => {
    const el = canvas.current!;
    const fail = () => setShown('error');
    el.addEventListener('webglcontextlost', fail);
    try { scene.current = new GarageScene(el, true); } catch { fail(); }
    return () => {
      el.removeEventListener('webglcontextlost', fail);
      scene.current?.dispose();
    };
  }, []);

  useEffect(() => {
    const sc = scene.current;
    if (!sc || sc.renderer.getContext().isContextLost()) return;
    let active = true;
    setShown('');
    setPhotoError(false);
    // Never label a generic fallback shape as the requested mesh.
    const timer = window.setTimeout(() => { active = false; setShown('error'); }, 18000);
    carMeshes().when(id).then(mesh => {
      if (!active || sc.renderer.getContext().isContextLost()) return;
      clearTimeout(timer);
      if (!mesh || mesh.id !== id) throw new Error('Missing studio model');
      sc.setCar(car.bodyStyle, { ...STOCK_CFG, color: color[0] }, TUNE_DEF, id);
      sc.turn(0);
      setShown(selection);
    }).catch(() => { if (active) setShown('error'); });
    return () => { active = false; clearTimeout(timer); };
  }, [car, id, color, selection]);

  useEffect(() => {
    if (!embedded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) window.frameElement?.closest('dialog')?.close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const pose = (v: string) => { scene.current?.pose(v); setView(v); };
  useEffect(() => { pose(views[0][0]); }, []);

  async function save() {
    try {
      const blob = await scene.current!.photo();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'MiCar-' + car.key + (early ? '-earlier' : '-rebuild') + '.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      setPhotoError(false);
    } catch { setPhotoError(true); }
  }

  return <>
    {!embedded && <header className="studio-bar">
      <a href={back}><span aria-hidden="true">←</span> {backLabel}</a>
      <StudioSponsor es={es} />
    </header>}
    <main>
      <div className="intro">
        <div><small>MiCar World &nbsp; / &nbsp; {tr('The Strip', 'La Pista')}</small>
          <h1>MiCar <i>Studio</i></h1></div>
        <div className="instructions">
          {!embedded && <div className="languages" role="group" aria-label="Language / Idioma">
            <button lang="en" aria-pressed={!es} onClick={() => setEs(false)}>EN</button>
            <button lang="es" aria-pressed={es} onClick={() => setEs(true)}>ESP</button>
          </div>}
          <p>{tr('Pick a car. Turn it under the lights, then switch bodies to see what changed.', 'Elija un auto. Gírelo bajo las luces y cambie la carrocería para ver las diferencias.')}</p>
        </div>
      </div>
      <div className="workspace">
        <div className="viewport">
          <div className="stage" data-model={ready ? id : undefined}>
            <canvas ref={canvas} tabIndex={ready ? 0 : -1} aria-label={car.name + tr('. Use arrow keys to rotate.', '. Use las flechas para girar.')}
              onPointerDown={() => setView('')} onKeyDown={e => {
                if (!ready || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) return;
                e.preventDefault(); setView('');
                scene.current?.turn(e.key === 'ArrowLeft' ? -.16 : e.key === 'ArrowRight' ? .16 : 0,
                  e.key === 'ArrowUp' ? -.09 : e.key === 'ArrowDown' ? .09 : 0);
              }}/>
            {!ready && <img className="still" src="./ronin.jpg" alt={tr('Studio photo of the Ronin GT','Foto del Ronin GT en el estudio')}/>}
            {ready && <div className="badge">{early ? tr('Earlier MiCar model','Modelo anterior') : tr('Rebuilt exterior','Carrocería actual')}</div>}
            {!ready && !failed && <div className="badge" role="status">{tr('Opening the garage…','Abriendo el garaje…')}</div>}
          </div>
          {failed ? <div role="alert" className="failed">
            {tr('3D is unavailable. This photo shows the Ronin GT.', 'La vista 3D no está disponible. La foto muestra el Ronin GT.')}
            <button onClick={() => location.reload()}>{tr('Retry','Reintentar')}</button></div> :
            <div className="camera">
              <span>↔ &nbsp;{tr('Drag to rotate','Arrastre para girar')}</span>
              {views.map(([key,en,esp]) => <button key={key} aria-pressed={view===key} onClick={() => pose(key)}>{tr(en,esp)}</button>)}
            </div>}
        </div>
        <aside aria-busy={!ready && !failed}>
          <label htmlFor="vehicle">{tr('Choose a car','Elija un auto')}</label>
          <select id="vehicle" disabled={failed} value={car.key} onChange={e => setCar(fleet.find(c => c.key === e.target.value)!)}>
            {fleet.map(c => <option key={c.key} value={c.key}>{c.name}</option>)}
          </select>
          <fieldset disabled={failed}><legend>{tr('Body','Carrocería')}</legend>
            <div className="switch">
              <button aria-pressed={early} onClick={() => setEarly(true)}>{tr('Earlier','Anterior')}</button>
              <button aria-pressed={!early} onClick={() => setEarly(false)}>{tr('Rebuilt','Actual')}</button>
            </div>
          </fieldset>
          <p className="credit">{tr('Early models made with Tripo. Exterior rebuild by MiCar.', 'Modelos iniciales creados con Tripo. Carrocerías nuevas de MiCar.')}</p>
          <fieldset disabled={failed}><legend>{tr('Paint','Pintura')} <span>{tr(color[1],color[2])}</span></legend>
            <div className="colors">{paint.map(c => <button key={c[0]} aria-label={tr(c[1],c[2])} aria-pressed={color===c} onClick={() => setColor(c)}>
              <span style={{backgroundColor:c[0]}}/></button>)}</div>
          </fieldset>
          <button className="save" disabled={!ready} onClick={save}>
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/></svg>
            {tr('Save photo','Guardar foto')} <span>1920 × 1080</span>
          </button>
          {photoError && <p role="alert">{tr('Photo unavailable. Try another browser.','No se pudo guardar la foto. Pruebe otro navegador.')}</p>}
        </aside>
      </div>
      <section>
        <div><small>{tr('Behind the build','El proceso')}</small>
          <h2>{tr('From the first model to the Strip','Del primer modelo a La Pista')}</h2></div>
        <div>
          <p>{tr('We used Tripo to create the early 3D models for these cars. The earlier view shows those models after MiCar prepared them for the game.', 'Usamos Tripo para crear los primeros modelos 3D de estos autos. La vista anterior los muestra después de que MiCar los preparó para el juego.')}</p>
          <p>{tr('For the rebuild, we measured each body at 37 points along its length. We used those measurements to shape the new panels, fit the wheels and place the lights. Both views use the same garage lighting.', 'Para la versión actual, medimos cada carrocería en 37 puntos a lo largo del auto. Con esas medidas diseñamos los paneles, ajustamos las ruedas y colocamos las luces. Las dos vistas usan la misma iluminación.')}</p>
        </div>
      </section>
    </main>
  </>;
}

createRoot(document.getElementById('studio')!).render(<Studio/>);
