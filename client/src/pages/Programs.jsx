import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApi } from '../util.js';
import { Empty, Loading, PageHeader } from '../components/Bits.jsx';
import Icon from '../components/Icon.jsx';
import ProgramImport from '../components/ProgramImport.jsx';
import { useAuth } from '../App.jsx';

export default function Programs() {
  const nav = useNavigate();
  const { system } = useAuth();
  const { data, error } = useApi('/programs');
  const [creating, setCreating] = useState(false);
  const [mode, setMode] = useState('blank'); // 'blank' | 'copy'
  const [copyFrom, setCopyFrom] = useState(null);
  const [f, setF] = useState({ name: '', description: '', weeks: 4, days_per_week: 3 });

  const create = async (e) => {
    e.preventDefault();
    const { program } = await api('/programs', { method: 'POST', body: f });
    nav(`/coach/programs/${program.id}`);
  };
  const startCopy = (p) => {
    setCreating(true);
    setMode('copy');
    setCopyFrom(p?.id ?? null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (!data) return <Loading error={error} />;
  return (
    <>
      <PageHeader title="Programs" sub="Coach only — build, edit and assign training programs">
        <button className="btn primary" onClick={() => setCreating(!creating)}><Icon name="plus" /> New</button>
      </PageHeader>
      {creating && (
        <div className="segmented" style={{ marginBottom: 10 }}>
          <button className={mode === 'blank' ? 'on' : ''} onClick={() => setMode('blank')}>Blank program</button>
          <button className={mode === 'copy' ? 'on' : ''} onClick={() => setMode('copy')} disabled={!data.programs.length}>Copy an existing program</button>
        </div>
      )}
      {creating && mode === 'copy' && <CopyProgram programs={data.programs} initial={copyFrom} onCancel={() => setCreating(false)} />}
      {creating && mode === 'blank' && (
        <form className="card stack" onSubmit={create}>
          <label>Name<input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Pre-season block 1 — Forwards" /></label>
          <label>Description<textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
          <div className="grid2">
            <label>Weeks<input type="number" min={1} max={52} value={f.weeks} onChange={(e) => setF({ ...f, weeks: e.target.value })} /></label>
            <label>Sessions per week<input type="number" min={0} max={7} value={f.days_per_week} onChange={(e) => setF({ ...f, days_per_week: e.target.value })} /></label>
          </div>
          <button className="btn primary">Create program</button>
        </form>
      )}
      <ProgramImport enabled={!!system?.import_configured} />
      {data.programs.length === 0 && !creating && <Empty>No programs yet. Create one or import one above, add sessions, then assign it to athletes.</Empty>}
      <div className="list">
        {data.programs.map((p) => (
          <div key={p.id} className="row athlete-row">
            <Link to={`/coach/programs/${p.id}`} className="athlete-link">
              <Icon name="calendar" />
              <div className="grow">
                <strong>{p.name}</strong>
                <div className="muted small">{p.weeks} weeks · {p.day_count} sessions · {p.athlete_count} athletes</div>
              </div>
            </Link>
            <div className="row-tools">
              <button className="icon-btn" onClick={() => startCopy(p)} aria-label={`Copy ${p.name} as a new block`} title="Copy as a new block"><Icon name="copy" size={18} /></button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

/** Start a new block from an existing program: everything is copied, then edited in the program builder. */
function CopyProgram({ programs, initial, onCancel }) {
  const nav = useNavigate();
  const [from, setFrom] = useState(initial ? String(initial) : '');
  const src = programs.find((p) => String(p.id) === from);
  const { data: swapData } = useApi(src ? `/programs/${src.id}/swaps` : null);
  const [name, setName] = useState(() => (src ? `${src.name} — next block` : ''));
  const [swapsFrom, setSwapsFrom] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const pick = (id) => {
    setFrom(id);
    setSwapsFrom('');
    const p = programs.find((x) => String(x.id) === id);
    setName(p ? `${p.name} — next block` : '');
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const { program } = await api(`/programs/${src.id}/duplicate`, { method: 'POST', body: { name: name.trim(), swaps_from_assignment: swapsFrom || undefined } });
      nav(`/coach/programs/${program.id}`);
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  };

  return (
    <form className="card stack" onSubmit={submit}>
      <label>
        Copy from
        <select required value={from} onChange={(e) => pick(e.target.value)}>
          <option value="">Choose a program…</option>
          {programs.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.weeks} wk · {p.day_count} sessions</option>)}
        </select>
      </label>
      {src && (
        <>
          <label>New program name<input required value={name} onChange={(e) => setName(e.target.value)} /></label>
          {swapData?.athletes?.length > 0 && (
            <label>
              Include an athlete’s exercise swaps?
              <select value={swapsFrom} onChange={(e) => setSwapsFrom(e.target.value)}>
                <option value="">No — copy the program as written</option>
                {swapData.athletes.map((a) => <option key={a.assignment_id} value={a.assignment_id}>{a.athlete_name}: {a.swaps.join(', ')}</option>)}
              </select>
              <span className="tiny muted">Useful when repeating one athlete’s block: their swaps become part of the new program.</span>
            </label>
          )}
          <p className="tiny muted" style={{ margin: 0 }}>
            Copies all {src.weeks} weeks and {src.day_count} sessions: exercises, sets, reps, loads, notes, supersets and the progression model.
            Nothing changes in “{src.name}”. You’ll go straight to the new program to make your changes and assign it.
          </p>
        </>
      )}
      {err && <p className="error">{err}</p>}
      <div className="row-actions" style={{ marginTop: 0 }}>
        <button className="btn primary" disabled={!src || !name.trim() || busy}>{busy ? 'Copying…' : 'Copy & edit'}</button>
        <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
