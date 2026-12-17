import './sponsor.css';
export function StudioSponsor({ es }: { es: boolean }) {
  return (
    <a className="studio-sponsor" href="https://www.tripo3d.ai/" target="_blank" rel="sponsored noopener noreferrer">
      {es ? 'Patrocinador de Studio' : 'Studio sponsor'}
      <strong>Tripo
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M3 13 13 3M4 3h9v9" />
        </svg>
      </strong>
    </a>
  );
}
