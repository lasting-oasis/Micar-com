import { useRef, useState } from 'react';
import type { Lang } from '../i18n';
import { StudioSponsor } from './StudioSponsor';
import './feature.css';

// Keep the setup form mounted. Only an open Studio gets its own WebGL context,
// archived mesh cache and camera controls. Closing the frame releases all three.
export function StudioFeature({ lang }: { lang: Lang }) {
  const es = lang === 'es';
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <section className="studio-feature" aria-labelledby="studio-title">
        <img src="/studio/ronin.jpg" alt="" width="1920" height="1080" />
        <div>
          <StudioSponsor es={es} />
          <h2 id="studio-title">MiCar <i>Studio</i></h2>
          <p>{es ? 'Gira, pinta y compara cinco autos en 3D.' : 'Rotate, repaint and compare five cars in 3D.'}</p>
          <button type="button" aria-haspopup="dialog" onClick={() => {
            dialog.current!.showModal();
            setOpen(true);
          }}>
            {es ? 'Abrir Studio' : 'Open Studio'} <span aria-hidden="true">→</span>
          </button>
        </div>
      </section>
      <dialog className="studio-dialog" ref={dialog} aria-label="MiCar Studio" onClose={() => setOpen(false)}>
        <div className="studio-bar">
          <button type="button" onClick={() => dialog.current?.close()}>
            <span aria-hidden="true">←</span> {es ? 'Volver al juego' : 'Back to game'}
          </button>
          <StudioSponsor es={es} />
        </div>
        {open && <iframe title="MiCar Studio" src={'/studio/?lang=' + lang} />}
      </dialog>
    </>
  );
}
