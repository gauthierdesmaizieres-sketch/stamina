import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import Model from 'react-body-highlighter'
import exercises from './data/exercises.json'
import { MUSCLES, IMG_BASE, bodyData, muscleFromSlug, filterExercises, progression, lastSets, suggest, WEIGHT_STEP, stretchSession, stretchSteps, twoSided, HOLD, REST, TENDON_HOLDS, TENDON_LEVELS, TENDON_REST, tendonSteps, planWeek, dayFill, adaptAfterSet, elbowSafe, SPLIT_4, ELBOW_SKIP_TENDONS } from './lib.js'

const byId = new Map(exercises.map(e => [e.id, e]))
const EQUIPMENT = [...new Set(exercises.map(e => e.equipment).filter(Boolean))].sort()
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
const today = () => new Date().toISOString().slice(0, 10)
// Manga redraws live in public/manga (tools/manga/generate.py); fall back to the original photo when one is missing.
const photo = path => !path ? {} : ({  // a few exercises (Kettlebell_Halo, ...) have no photo at all
  src: `./manga/${path.replace(/\.\w+$/, '.webp')}`,
  onError: e => { if (!e.currentTarget.src.startsWith(IMG_BASE)) e.currentTarget.src = IMG_BASE + path },
})

function useStored(key, initial) {
  const [value, setValue] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key)) ?? initial } catch { return initial }
  })
  useEffect(() => { localStorage.setItem(key, JSON.stringify(value)) }, [key, value])
  return [value, setValue]
}

const scrolls = new Map() // scroll position per route, so going back lands where you left
const depth = h => h.split('/').length

function useHash() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    let prev = location.hash
    const on = () => {
      const from = prev, to = prev = location.hash
      scrolls.set(from, scrollY)
      const named = []
      // The tapped picture morphs into the next page's hero, and back.
      const name = route => {
        const img = document.querySelector(`a[href="${CSS.escape(route)}"] img`)
        if (img) { img.style.viewTransitionName = 'hero'; named.push(img) }
      }
      const go = () => { flushSync(() => setHash(to)); scrollTo(0, scrolls.get(to) ?? 0) }
      if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return go()
      document.documentElement.dataset.nav = depth(to) > depth(from) ? 'in' : depth(to) < depth(from) ? 'out' : ''
      name(to)
      document.startViewTransition(() => { go(); name(from) }).finished
        .finally(() => named.forEach(img => { img.style.viewTransitionName = '' }))
    }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent)
}

const TABS = [
  ['#/', 'Today', ['', 'week'], 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM16 3v4M8 3v4M4 11h16'],
  ['#/exercises', 'Exercises', ['exercises', 'exercise', 'gym'], 'M2 12h1M6 8H4a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2M6 7v10a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1zM9 12h6M15 7v10a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-1a1 1 0 0 0-1 1zM18 8h2a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M22 12h-1'],
  ['#/programs', 'Programs', ['programs', 'workout'], 'M9 6h11M9 12h11M9 18h11M5 6v.01M5 12v.01M5 18v.01'],
  ['#/flex', 'Recovery', ['flex', 'tendons'], 'M3 17h1M20 17h1M12 9V3M5.6 10.6l.7.7M18.4 10.6l-.7.7M8 17a4 4 0 0 1 8 0M3 21h18'],
  ['#/progress', 'Progress', ['progress', 'history'], 'M4 19h16M4 15l4-6 4 2 4-5 4 4'],
]

// Page title that doubles as a switch between two sibling pages.
const Sub = ({ items, current }) => (
  <h1 className="sub">{items.map(([href, name]) => <a key={href} href={href} aria-current={href === current ? 'page' : undefined}>{name}</a>)}</h1>
)
const RECOVERY = [['#/flex', 'Flexibility'], ['#/tendons', 'Tendons']]
const RECORDS = [['#/progress', 'Progress'], ['#/history', 'History']]

// The stamina bar. cells: [{ fill: 0–1, label, now }].
const Gauge = ({ cells, label }) => (
  <div className="gauge" role="img" aria-label={label}>
    {cells.map((c, i) => <span key={i} className={c.now ? 'cell now' : 'cell'} style={{ '--fill': c.fill, '--i': i }}><i />{c.label && <small>{c.label}</small>}</span>)}
  </div>
)

const fmtDate = d => new Date(d).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export default function App() {
  const [programs, setPrograms] = useStored('programs', [])
  const [sessions, setSessions] = useStored('sessions', [])
  const [gym, setGym] = useStored('gym', [])
  const [tendonDays, setTendonDays] = useStored('tendonDays', [])
  const [tendonTests, setTendonTests] = useStored('tendonTests', [])
  const [flexDays, setFlexDays] = useStored('flexDays', [])
  const [page, id] = useHash()
  // The 4-day split is added once on first open; deleting it later does not bring it back.
  const [splitAdded, setSplitAdded] = useStored('splitAdded', false)
  useEffect(() => {
    if (splitAdded) return
    const missing = SPLIT_4.filter(s => !programs.some(p => p.name === s.name))
    setPrograms([...missing.map(s => ({ ...s, id: newId() })), ...programs])
    setSplitAdded(true)
  }, [splitAdded])
  const store = { programs, setPrograms, sessions, setSessions, gym }

  let view
  if (page === 'exercise' && byId.has(id)) view = <ExerciseDetail ex={byId.get(id)} {...store} />
  else if (page === 'programs' && id) view = <ProgramEdit id={id} {...store} />
  else if (page === 'programs') view = <Programs {...store} />
  else if (page === 'workout') view = <Workout id={id} {...store} />
  else if (page === 'history') view = <History {...store} />
  else if (page === 'progress') view = <Progress sessions={sessions} />
  else if (page === 'flex' && id) view = <FlexSession zone={id} setFlexDays={setFlexDays} />
  else if (page === 'flex') view = <Flex />
  else if (page === 'tendons' && id === 'session') view = <TendonSession setTendonDays={setTendonDays} />
  else if (page === 'tendons' && id === 'test') view = <WallTest tests={tendonTests} setTests={setTendonTests} />
  else if (page === 'tendons') view = <Tendons tendonDays={tendonDays} tests={tendonTests} />
  else if (page === 'gym') view = <Gym gym={gym} setGym={setGym} />
  else if (page === 'exercises') view = <ExerciseList gym={gym} />
  else view = <Week sessions={sessions} tendonDays={tendonDays} flexDays={flexDays} />

  useEffect(() => { document.querySelector('meta[name=theme-color]').content = document.querySelector('.soft') ? '#EEF3F8' : '#10152A' })
  return (
    <>
      <header className="top">
        <a href="#/" className="brand">Stamina</a>
        <nav>
          {TABS.map(([href, name, pages, icon]) => (
            <a key={name} href={href} className={pages.includes(page) ? 'on' : ''} aria-current={pages.includes(page) ? 'page' : undefined}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>{name}
            </a>
          ))}
        </nav>
      </header>
      <main>{view}</main>
      <footer>Exercise data: <a href="https://github.com/yuhonas/free-exercise-db">free-exercise-db</a> (public domain)</footer>
    </>
  )
}

function BodyMap({ primary, secondary, onClick }) {
  const data = bodyData(primary, secondary)
  const colors = ['#8A3446', '#FF5263', '#FF5263']
  return (
    <div className="bodymap">
      {['anterior', 'posterior'].map(type => (
        <Model key={type} type={type} data={data} highlightedColors={colors} bodyColor="#2E3860"
          onClick={onClick && (m => onClick(m.muscle))} style={{ width: '100%' }} />
      ))}
    </div>
  )
}

const label = s => s.replace(/\b\w/g, c => c.toUpperCase())

function ExerciseList({ gym }) {
  const [filters, setFilters] = useStored('filters', { q: '', muscle: '', equipment: '' })
  const deferred = useDeferredValue(filters) // keeps typing smooth over 800+ cards
  const results = useMemo(() => filterExercises(exercises, deferred, gym), [deferred, gym])
  const set = patch => setFilters({ ...filters, ...patch })

  return (
    <div className="split">
      <aside className="panel">
        <input type="search" placeholder="Search exercises…" value={filters.q} onChange={e => set({ q: e.target.value })} aria-label="Search" />
        <div className="chips" role="group" aria-label="Muscle">
          {MUSCLES.map(m => <button key={m} aria-pressed={filters.muscle === m} onClick={() => set({ muscle: filters.muscle === m ? '' : m })}>{label(m)}</button>)}
        </div>
        <select value={filters.equipment} onChange={e => set({ equipment: e.target.value })} aria-label="Equipment">
          <option value="">All equipment</option>
          {EQUIPMENT.map(m => <option key={m} value={m}>{label(m)}</option>)}
        </select>
        <a href="#/gym" className="gym-link">{gym.length ? `My gym: ${gym.length} equipment type${gym.length > 1 ? "s" : ""}` : 'Set up my gym equipment'}</a>
        <details className="mapfold" open={matchMedia('(min-width: 761px)').matches}>
          <summary>Pick on the body</summary>
          <BodyMap primary={filters.muscle ? [filters.muscle] : []}
            onClick={slug => { const m = muscleFromSlug(slug); set({ muscle: m === filters.muscle ? '' : m }) }} />
        </details>
      </aside>
      <section>
        <p className="count">{results.length} exercises</p>
        <ul className="grid">
          {results.map(e => (
            <li key={e.id}>
              <a href={`#/exercise/${e.id}`} className="card">
                <img {...photo(e.images[0])} alt="" loading="lazy" />
                <strong>{e.name}</strong>
                <span>{[...e.primaryMuscles, e.equipment].filter(Boolean).join(', ')}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function ExerciseDetail({ ex, programs, setPrograms, sessions }) {
  const [target, setTarget] = useState(programs[0]?.id ?? '')
  const [added, setAdded] = useState('')
  const { unit, points } = progression(sessions, ex.id)

  function addToProgram() {
    let pid = target
    if (!pid) {
      pid = newId()
      setPrograms([...programs, { id: pid, name: 'My program', items: [{ exId: ex.id, sets: 3, reps: 10 }] }])
    } else {
      setPrograms(programs.map(p => p.id === pid ? { ...p, items: [...p.items, { exId: ex.id, sets: 3, reps: 10 }] } : p))
    }
    setTarget(pid)
    setAdded(pid)
  }

  return (
    <article className="detail">
      <a href="#/exercises" className="back">← Exercises</a>
      <div className="panels">{ex.images.map((i, n) => <img key={i} {...photo(i)} alt={ex.name} className={n ? '' : 'lead'} />)}</div>
      <h1>{ex.name}</h1>
      <p className="tags">{[ex.level, ex.category, ex.equipment, ex.mechanic, ex.force].filter(Boolean).map(t => <span key={t}>{t}</span>)}</p>
      <div className="split">
        <div>
          <h2>Instructions</h2>
          <ol>{ex.instructions.map((s, i) => <li key={i}>{s}</li>)}</ol>
        </div>
        <aside className="panel">
          <BodyMap primary={ex.primaryMuscles} secondary={ex.secondaryMuscles} />
          <p><i className="dot primary" /> Primary: {ex.primaryMuscles.map(label).join(', ')}</p>
          {ex.secondaryMuscles.length > 0 && <p><i className="dot secondary" /> Secondary: {ex.secondaryMuscles.map(label).join(', ')}</p>}
          <div className="row">
            <select value={target} onChange={e => setTarget(e.target.value)} aria-label="Program">
              {programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              <option value="">+ New program</option>
            </select>
            <button onClick={addToProgram}>Add</button>
          </div>
          {added && <p className="ok">Added. <a href={`#/programs/${added}`}>Open program</a></p>}
          {points.length > 0 && <><h2>Progress</h2><Chart points={points} unit={unit} /></>}
        </aside>
      </div>
    </article>
  )
}

function Chart({ points, unit }) {
  const w = 300, h = 120, pad = 24
  const ws = points.map(p => p.value)
  const min = Math.min(...ws), max = Math.max(...ws)
  const x = i => pad + (points.length === 1 ? (w - 2 * pad) / 2 : i * (w - 2 * pad) / (points.length - 1))
  const y = v => h - pad - (max === min ? (h - 2 * pad) / 2 : (v - min) * (h - 2 * pad) / (max - min))
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="chart" role="img" aria-label={`Best set from ${min} to ${max} ${unit}`}>
      <polygon points={`${x(0)},${h - pad} ${points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} ${x(points.length - 1)},${h - pad}`} />
      <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} />
      {points.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.value)} r="3"><title>{p.date}: {p.value} {unit}</title></circle>)}
      <text x={pad} y={h - 4}>{points[0].date}</text>
      <text x={w - pad} y={h - 4} textAnchor="end">{points.at(-1).date}</text>
      <text x={4} y={12}>{min === max ? max : `${min} → ${max}`} {unit}</text>
    </svg>
  )
}

function Programs({ programs, setPrograms }) {
  const [name, setName] = useState('')
  const [elbow, setElbow] = useStored('elbow', false)
  const hasSplit = programs.some(p => SPLIT_4.some(s => s.name === p.name))
  function create(e) {
    e.preventDefault()
    const id = newId()
    setPrograms([...programs, { id, name: name.trim() || 'My program', items: [] }])
    location.hash = `#/programs/${id}`
  }
  return (
    <div className="narrow">
      <h1>Programs</h1>
      <form onSubmit={create} className="row">
        <input placeholder="New program name" value={name} onChange={e => setName(e.target.value)} aria-label="Program name" />
        <button>Create</button>
      </form>
      {!hasSplit && <button className="ghost" onClick={() => setPrograms([...programs, ...SPLIT_4.map(s => ({ ...s, id: newId() }))])}>
        + Add my 4-day split, ~60 min each</button>}
      <label className="check" style={{ margin: ".8rem 0" }}><input type="checkbox" checked={elbow} onChange={e => setElbow(e.target.checked)} />
        Protect my right elbow (swaps straight-arm loaded moves, fewer triceps sets)</label>
      {programs.length === 0 && <p className="hint">No program yet. Create one, or add exercises from an exercise page.</p>}
      <ul className="list">
        {programs.map(p => (
          <li key={p.id}>
            <a href={`#/programs/${p.id}`}>
              {byId.get(p.items[0]?.exId) && <img {...photo(byId.get(p.items[0].exId).images[0])} alt="" />}
              <span><strong>{p.name}</strong>{p.items.length} exercises</span>
            </a>
            <a href={`#/workout/${p.id}`} className="btn">Start</a>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ProgramEdit({ id, programs, setPrograms, gym }) {
  const program = programs.find(p => p.id === id)
  const [q, setQ] = useState('')
  if (!program) return <p className="narrow">Program not found. <a href="#/programs">Back</a></p>

  const update = patch => setPrograms(programs.map(p => p.id === id ? { ...p, ...patch } : p))
  const setItem = (i, patch) => update({ items: program.items.map((it, j) => j === i ? { ...it, ...patch } : it) })
  const move = (i, d) => {
    const items = [...program.items]
    ;[items[i], items[i + d]] = [items[i + d], items[i]]
    update({ items })
  }
  const matches = q.trim() ? filterExercises(exercises, { q }, gym).slice(0, 8) : []
  const muscles = program.items.map(it => byId.get(it.exId))

  return (
    <div className="split">
      <section>
        <a href="#/programs" className="back">← Programs</a>
        <input className="title" value={program.name} onChange={e => update({ name: e.target.value })} aria-label="Program name" />
        <ol className="items">
          {program.items.map((it, i) => (
            <li key={i}>
              <a href={`#/exercise/${it.exId}`}>{byId.get(it.exId)?.name ?? it.exId}</a>
              <label>Sets <input type="number" min="1" value={it.sets} onChange={e => setItem(i, { sets: +e.target.value })} /></label>
              <label>Reps <input type="number" min="1" value={it.reps} onChange={e => setItem(i, { reps: +e.target.value })} /></label>
              <span className="tools">
                <button className="ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
                <button className="ghost" disabled={i === program.items.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
                <button className="ghost" onClick={() => update({ items: program.items.filter((_, j) => j !== i) })} aria-label="Remove">✕</button>
              </span>
            </li>
          ))}
        </ol>
        <input type="search" placeholder="Add an exercise…" value={q} onChange={e => setQ(e.target.value)} aria-label="Add an exercise" />
        <ul className="matches">
          {matches.map(e => (
            <li key={e.id}><button className="ghost" onClick={() => { update({ items: [...program.items, { exId: e.id, sets: 3, reps: 10 }] }); setQ('') }}>
              + {e.name} <span>{e.primaryMuscles.map(label).join(', ')}</span></button></li>
          ))}
        </ul>
        <div className="row">
          <a href={`#/workout/${id}`} className="btn">Start workout</a>
          <button className="danger" onClick={() => {
            if (confirm(`Delete “${program.name}”?`)) { setPrograms(programs.filter(p => p.id !== id)); location.hash = '#/programs' }
          }}>Delete program</button>
        </div>
      </section>
      <aside className="panel">
        <h2>Muscles worked</h2>
        <BodyMap primary={muscles.flatMap(e => e?.primaryMuscles ?? [])} secondary={muscles.flatMap(e => e?.secondaryMuscles ?? [])} />
      </aside>
    </div>
  )
}

function Workout({ id, programs, sessions, setSessions }) {
  const program = programs.find(p => p.id === id)
  // The draft lives in localStorage so a refresh mid-workout loses nothing.
  const [draft, setDraft] = useStored('draft', null)
  const [elbow] = useStored('elbow', false)
  const active = draft?.programId === id ? draft : null

  useEffect(() => {
    if (!program || active) return
    setDraft({
      programId: id, date: today(),
      entries: (elbow ? elbowSafe(program.items, byId) : program.items).map(it => {
        const s = suggest(lastSets(sessions, it.exId), it.reps)
        return {
          exId: it.exId, hint: hint(s, it.reps), up: !!s?.up, target: +(s?.reps ?? it.reps), elbow: it.elbow,
          sets: Array.from({ length: it.sets }, () => ({ reps: s?.reps ?? it.reps, weight: s?.weight || '', done: false })),
        }
      }),
    })
  }, [id, program, active])

  if (!program) return <p className="narrow">Program not found. <a href="#/programs">Back</a></p>
  if (!active) return null

  const setSet = (ei, si, patch) => setDraft({
    ...active, entries: active.entries.map((e, i) => i !== ei ? e : { ...e, sets: e.sets.map((s, j) => j === si ? { ...s, ...patch } : s) }),
  })
  const musclesOf = (exId, primaryOnly) => {
    const x = byId.get(exId)
    return x ? [...x.primaryMuscles, ...(primaryOnly ? [] : x.secondaryMuscles)] : []
  }
  const tick = (ei, si, done) => {
    const entries = active.entries.map((e, i) => i !== ei ? e : { ...e, sets: e.sets.map((s, j) => j === si ? { ...s, done } : s) })
    setDraft({ ...active, entries: adaptAfterSet(entries, ei, si, musclesOf) })
  }
  const addSet = ei => setDraft({
    ...active, entries: active.entries.map((e, i) => i !== ei ? e : { ...e, sets: [...e.sets, { ...(e.sets.at(-1) ?? { reps: 10, weight: '' }), done: false }] }),
  })

  const setsTotal = active.entries.reduce((n, e) => n + e.sets.length, 0)
  const setsDone = active.entries.reduce((n, e) => n + e.sets.filter(s => s.done).length, 0)

  function finish() {
    const entries = active.entries
      .map(e => ({ exId: e.exId, sets: e.sets.filter(s => s.done).map(({ reps, weight }) => ({ reps: +reps || 0, weight: +weight || 0 })) }))
      .filter(e => e.sets.length)
    if (!entries.length && !confirm('No set is ticked as done. Discard this workout?')) return
    if (entries.length) setSessions([...sessions, { id: newId(), programName: program.name, date: active.date, entries }])
    setDraft(null)
    location.hash = entries.length ? '#/history' : '#/programs'
  }

  return (
    <div className="narrow workout">
      <a href="#/programs" className="back">← Programs</a>
      <h1>{program.name}</h1>
      <div className="gauge-wrap">
        <Gauge label={`${setsDone} of ${setsTotal} sets done`} cells={active.entries.map(e => ({ fill: e.sets.filter(s => s.done).length / e.sets.length }))} />
      </div>
      <label className="date">Date <input type="date" value={active.date} onChange={e => setDraft({ ...active, date: e.target.value })} /></label>
      {active.entries.map((e, ei) => (
        <section key={ei} className="exercise-log">
          <h2><a href={`#/exercise/${e.exId}`}>{byId.get(e.exId)?.name}</a></h2>
          {e.hint && <p className={e.up ? 'suggest up' : 'suggest'}>{e.hint}</p>}
          {e.elbow && <p className="suggest">{e.elbow}</p>}
          {e.adapted && <p className="suggest">{e.adapted}</p>}
          <table>
            <thead><tr><th>Set</th><th>Reps</th><th>kg</th><th>Done</th></tr></thead>
            <tbody>
              {e.sets.map((s, si) => (
                <tr key={si} className={s.done ? 'done' : ''}>
                  <td>{si + 1}</td>
                  <td><input type="number" min="0" inputMode="numeric" value={s.reps} onChange={x => setSet(ei, si, { reps: x.target.value })} aria-label="Reps" /></td>
                  <td><input type="number" min="0" step="0.5" inputMode="decimal" value={s.weight} onChange={x => setSet(ei, si, { weight: x.target.value })} aria-label="Weight in kg" /></td>
                  <td><input type="checkbox" className="tick" checked={s.done} onChange={x => { navigator.vibrate?.(20); tick(ei, si, x.target.checked) }} aria-label="Done" /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="ghost" onClick={() => addSet(ei)}>+ Set</button>
        </section>
      ))}
      <div className="actions">
        <button onClick={finish}>Finish workout</button>
        <button className="ghost" onClick={() => { if (confirm('Discard this workout?')) { setDraft(null); location.hash = '#/programs' } }}>Discard</button>
      </div>
    </div>
  )
}

function hint(s, target) {
  if (!s) return null
  if (s.up === 'weight') return `↑ ${s.weight} kg (+${WEIGHT_STEP}): every set reached ${target} reps last time.`
  if (s.up === 'reps') return `↑ ${s.reps} reps: every set reached the target last time.`
  return s.weight
    ? `Stay at ${s.weight} kg until every set reaches ${target} reps, then the weight goes up.`
    : `Aim for ${target} reps on every set, then the reps go up.`
}

function Progress({ sessions }) {
  const recentFirst = [...sessions].sort((a, b) => b.date.localeCompare(a.date))
  const ids = [...new Set(recentFirst.flatMap(s => s.entries.map(e => e.exId)))]
  return (
    <div className="narrow">
      <Sub items={RECORDS} current="#/progress" />
      {ids.length === 0 && <p className="hint">Log a workout to see your progress here.</p>}
      <div className="charts">
        {ids.map(id => {
          const { unit, points } = progression(sessions, id)
          const first = points[0].value, last = points.at(-1).value, diff = +(last - first).toFixed(2)
          return (
            <section key={id} className="chart-card">
              <a href={`#/exercise/${id}`}>{byId.get(id)?.name ?? id}</a>
              <p className="big-num">{last} {unit} {diff !== 0 && <span className={diff > 0 ? 'up' : 'down'}>{diff > 0 ? '+' : ''}{diff} {unit}</span>}</p>
              <Chart points={points} unit={unit} />
              <p className="hint">{points.length} session{points.length > 1 ? 's' : ''} · best set per session</p>
            </section>
          )
        })}
      </div>
    </div>
  )
}

function Gym({ gym, setGym }) {
  const toggle = eq => setGym(gym.includes(eq) ? gym.filter(x => x !== eq) : [...gym, eq])
  const count = filterExercises(exercises, {}, gym).length
  return (
    <div className="narrow">
      <a href="#/exercises" className="back">← Exercises</a>
      <h1>My gym</h1>
      <p className="hint">Tick the equipment your gym has. Exercises that need anything else are hidden from the list and the program builder. Bodyweight exercises are always shown.</p>
      <div className="checks">
        {EQUIPMENT.filter(eq => eq !== 'body only').map(eq => (
          <label key={eq} className="check"><input type="checkbox" checked={gym.includes(eq)} onChange={() => toggle(eq)} /> {label(eq)}</label>
        ))}
      </div>
      <div className="row">
        <button className="ghost" onClick={() => setGym([])} disabled={!gym.length}>Show all exercises</button>
        <span className="hint">{count} exercises available</span>
      </div>
    </div>
  )
}

function History({ sessions, setSessions }) {
  const sorted = [...sessions].sort((a, b) => b.date.localeCompare(a.date))
  return (
    <div className="narrow">
      <Sub items={RECORDS} current="#/history" />
      {sorted.length === 0 && <p className="hint">No workout logged yet. Start one from a program.</p>}
      <ul className="history">
        {sorted.map(s => (
          <li key={s.id}>
            <header>
              <strong>{fmtDate(s.date)}</strong> <span>{s.programName}</span>
              <button className="ghost" onClick={() => confirm('Delete this workout?') && setSessions(sessions.filter(x => x.id !== s.id))} aria-label="Delete workout">✕</button>
            </header>
            <ul>
              {s.entries.map((e, i) => (
                <li key={i}><a href={`#/exercise/${e.exId}`}>{byId.get(e.exId)?.name ?? e.exId}</a>
                  <span>{e.sets.map(x => x.weight ? `${x.reps}×${x.weight}kg` : `${x.reps} reps`).join(' · ')}</span></li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  )
}

const ZONE_LABELS = { full: 'Full body', hips: 'Hips', hamstrings: 'Hamstrings', legs: 'Quads & calves', back: 'Back', shoulders: 'Shoulders & chest', neck: 'Neck', roller: 'Foam roller' }
const Dots = ({ n }) => <span className="dots" aria-label={`Level ${n} of 3`}>{[1, 2, 3].map(i => <i key={i} className={i <= n ? 'on' : ''} />)}</span>
const mins = list => Math.max(1, Math.round(stretchSteps(list).length * (HOLD + REST) / 60))

function Flex() {
  const [level, setLevel] = useStored('flexLevel', 1)
  return (
    <div className="soft narrow">
      <Sub items={RECOVERY} current="#/flex" />
      <div className="levels" role="radiogroup" aria-label="Difficulty">
        {[1, 2, 3].map(n => (
          <button key={n} role="radio" aria-checked={level === n} className={level === n ? 'on' : ''} onClick={() => setLevel(n)}>
            <Dots n={n} /> {['Beginner', 'Intermediate', 'Advanced'][n - 1]}
          </button>
        ))}
      </div>
      <ul className="zones">
        {Object.keys(ZONE_LABELS).map(z => {
          const list = stretchSession(exercises, z, level)
          return (
            <li key={z}><a href={`#/flex/${z}`} className={z === 'full' ? 'zone full' : 'zone'}>
              {list[0] && <img {...photo(list[0].images[0])} alt="" loading="lazy" />}
              <strong>{ZONE_LABELS[z]}</strong>
              <span>{list.length} stretches, ~{mins(list)} min</span>
            </a></li>
          )
        })}
      </ul>
    </div>
  )
}

function beep(ctx, freq = 880) {
  navigator.vibrate?.(150)
  if (!ctx) return
  const o = ctx.createOscillator(), g = ctx.createGain()
  o.frequency.value = freq
  g.gain.setValueAtTime(0.2, ctx.currentTime)
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3)
  o.connect(g).connect(ctx.destination)
  o.start(); o.stop(ctx.currentTime + 0.3)
}

// Timed hold player shared by Flexibility and Tendons. steps: [{ key, name, img, side, how, hold }].
// run: null = not started; phase 'rest' shows the upcoming step before its hold.
function Player({ steps, rest, back, backLabel, holdLabel, intro, onDone }) {
  const [run, setRun] = useState(null)
  const [ctx, setCtx] = useState(null)

  useEffect(() => {
    if (!run || run.paused || run.done) return
    const t = setTimeout(() => {
      if (run.left > 1) return setRun({ ...run, left: run.left - 1 })
      if (run.phase === 'rest') { beep(ctx); return setRun({ ...run, phase: 'hold', left: steps[run.i].hold }) }
      beep(ctx, 660)
      if (run.i + 1 < steps.length) return setRun({ ...run, i: run.i + 1, phase: 'rest', left: rest })
      onDone?.()
      setRun({ ...run, done: true })
    }, 1000)
    return () => clearTimeout(t)
  }, [run, ctx, steps, rest, onDone])

  function start() {
    // Audio must be created from a user gesture on mobile.
    setCtx(c => c ?? new (window.AudioContext || window.webkitAudioContext)())
    setRun({ i: 0, phase: 'rest', left: rest, paused: false, done: false })
  }

  if (!run) return <>{intro}<button className="big" onClick={start}>Start</button></>

  if (run.done) return (
    <div className="player">
      <h1>Well done!</h1>
      <Gauge label="Session complete" cells={steps.map(() => ({ fill: 1 }))} />
      <p className="step">{steps.length} holds in ~{Math.round(steps.reduce((n, s) => n + s.hold + rest, 0) / 60)} min</p>
      <a href={back} className="btn big">{backLabel}</a>
    </div>
  )

  const { name, img, side, how } = steps[run.i], total = run.phase === 'hold' ? steps[run.i].hold : rest
  const r = 54, c = 2 * Math.PI * r
  return (
    <div className={`player ${run.phase}`}>
      <a href={back} className="back">← Quit</a>
      <Gauge label={`Hold ${run.i + 1} of ${steps.length}`} cells={steps.map((_, i) => ({ fill: i < run.i ? 1 : 0, now: i === run.i }))} />
      <div className="illu"><img key={img} {...photo(img)} alt={name} /></div>
      <svg viewBox="0 0 120 120" className={`ring ${run.phase}`} role="timer" aria-label={`${run.left} seconds left`}>
        <circle cx="60" cy="60" r="60" className="disc" />
        <circle cx="60" cy="60" r={r} className="track" />
        {/* remounted each phase so the bar refills at once; aims one second ahead because the CSS transition lasts 1 s */}
        <circle key={`${run.i}${run.phase}`} cx="60" cy="60" r={r} className="bar" strokeDasharray={c} strokeDashoffset={c * (1 - (run.left - 1) / total)} />
        <text x="60" y="76" textAnchor="middle">{run.left}</text>
      </svg>
      <p className="step">{run.phase === 'rest' ? 'Get ready' : holdLabel}{side && `, ${side.toLowerCase()}`}</p>
      <h2>{name}</h2>
      <div className="row center">
        <button className="ghost" onClick={() => setRun({ ...run, paused: !run.paused })}>{run.paused ? 'Resume' : 'Pause'}</button>
        <button className="ghost" onClick={() => setRun({ ...run, left: 1 })}>Skip</button>
      </div>
      <details><summary>How to</summary><ol>{how.map((t, i) => <li key={i}>{t}</li>)}</ol></details>
    </div>
  )
}

function FlexSession({ zone, setFlexDays }) {
  const [level] = useStored('flexLevel', 1)
  const list = useMemo(() => stretchSession(exercises, zone, level), [zone, level])
  const steps = useMemo(() => stretchSteps(list).map(({ ex, side }) =>
    ({ key: ex.id, name: ex.name, img: ex.images[0], side, how: ex.instructions, hold: HOLD })), [list])
  const done = useCallback(() => setFlexDays(d => d.at(-1) === today() ? d : [...d, today()]), [setFlexDays])
  if (!ZONE_LABELS[zone] || !list.length) return <p className="soft narrow">No stretches here. <a href="#/flex">Back</a></p>
  return (
    <div className="soft narrow">
      <Player steps={steps} rest={REST} back="#/flex" backLabel="Back to zones" holdLabel={zone === 'roller' ? 'Roll slowly' : 'Hold'} onDone={done} intro={<>
        <a href="#/flex" className="back">← Flexibility</a>
        <h1>{ZONE_LABELS[zone]}</h1>
        <p className="hint"><Dots n={level} /> {list.length} stretches, {HOLD}s each, ~{mins(list)} min</p>
        <ol className="stretch-list">
          {list.map(e => <li key={e.id}><img {...photo(e.images[0])} alt="" loading="lazy" /><span>{e.name}{twoSided(e) && <small>Both sides</small>}</span></li>)}
        </ol>
      </>} />
    </div>
  )
}

const tendonMins = (level, skip) => Math.round(tendonSteps(level, skip).reduce((n, s) => n + s.hold + TENDON_REST, 0) / 60)
const daysSince = date => Math.round((new Date(today()) - new Date(date)) / 864e5)

function Tendons({ tendonDays, tests }) {
  const [level, setLevel] = useStored('tendonLevel', 1)
  const [elbow] = useStored('elbow', false)
  const skip = elbow ? ELBOW_SKIP_TENDONS : []
  const last = tendonDays.at(-1), since = last && daysSince(last)
  return (
    <div className="tendon narrow">
      <Sub items={RECOVERY} current="#/tendons" />
      <p className="hint">Long, heavy holds make tendons stiffer and stronger; short pulses do not. 2–3 sessions a week, never two days in a row.</p>
      <div className="levels" role="radiogroup" aria-label="Difficulty">
        {[1, 2, 3].map(n => (
          <button key={n} role="radio" aria-checked={level === n} className={level === n ? 'on' : ''} onClick={() => setLevel(n)}>
            <Dots n={n} /> {TENDON_LEVELS[n].hold}s{n === 3 ? ' + load' : ''}
          </button>
        ))}
      </div>
      <a href="#/tendons/session" className="btn big">Start session, ~{tendonMins(level, skip)} min</a>
      {elbow && <p className="hint">Elbow mode: the dead hang is left out.</p>}
      {last && <p className={since < 1 ? 'warn' : 'hint'}>Last session: {fmtDate(last)}.{since < 1 ? ' Rest at least one day before the next one.' : ''}</p>}
      <ul className="stretch-list">
        {TENDON_HOLDS.filter(h => !skip.includes(h.id)).map(h => <li key={h.id}><img {...photo(h.img)} alt="" loading="lazy" /><span><strong>{h.name}</strong><small>{h.tendon}{h.sides ? ', each side' : ''}</small></span></li>)}
      </ul>
      <section className="chart-card">
        <strong>Wall-sit test</strong>
        <p className="hint">Hold a wall sit as long as you can, once every 2–4 weeks, to see your tendons progress.</p>
        {tests.length > 0 && <Chart points={tests.map(t => ({ date: t.date, value: t.seconds }))} unit="s" />}
        <a href="#/tendons/test" className="btn">Take the test</a>
      </section>
      <p className="hint">Breathe through every hold: holds raise blood pressure. Stop on sharp joint pain. With high blood pressure, a heart condition or a joint injury, ask a doctor first. Use a solid bar and a solid wall.</p>
    </div>
  )
}

function TendonSession({ setTendonDays }) {
  const [level] = useStored('tendonLevel', 1)
  const [elbow] = useStored('elbow', false)
  const skip = elbow ? ELBOW_SKIP_TENDONS : []
  const { load } = TENDON_LEVELS[level] ?? TENDON_LEVELS[1]
  const steps = useMemo(() => tendonSteps(level, elbow ? ELBOW_SKIP_TENDONS : []).map(({ h, side, hold }) =>
    ({ key: h.id, name: h.name, img: h.img, side, how: [...h.how, load], hold })), [level, load, elbow])
  const done = useCallback(() => setTendonDays(d => d.at(-1) === today() ? d : [...d, today()]), [setTendonDays])
  return (
    <div className="tendon narrow">
      <Player steps={steps} rest={TENDON_REST} back="#/tendons" backLabel="Back to tendons" holdLabel="Hold hard" onDone={done} intro={<>
        <a href="#/tendons" className="back">← Tendons</a>
        <h1>Tendon session</h1>
        <p className="hint"><Dots n={level} /> {steps.length} holds, {steps[0].hold}s each, ~{tendonMins(level, skip)} min. {load}</p>
      </>} />
    </div>
  )
}

function WallTest({ tests, setTests }) {
  const [start, setStart] = useState(null)
  const [now, setNow] = useState(0)
  useEffect(() => {
    if (!start) return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [start])
  const secs = start ? Math.floor((now - start) / 1000) : 0
  function stop() {
    setTests([...tests, { date: today(), seconds: secs }])
    location.hash = '#/tendons'
  }
  return (
    <div className="tendon narrow player">
      <a href="#/tendons" className="back">← Tendons</a>
      <h1>Wall-sit test</h1>
      <p className="hint">Knees at 90°, back flat on the wall. Start the clock, hold as long as you can with good form, then stop.</p>
      <p className="clock" role="timer">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</p>
      {start
        ? <button className="big" onClick={stop} disabled={secs < 1}>Stop and save</button>
        : <button className="big" onClick={() => { setStart(Date.now()); setNow(Date.now()) }}>Start</button>}
      {tests.length > 0 && <p className="hint">Best so far: {Math.max(...tests.map(t => t.seconds))} s</p>}
    </div>
  )
}

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const LIFT_IMG = {
  'Chest + triceps': 'Barbell_Bench_Press_-_Medium_Grip/1.jpg', 'Back + biceps': 'Bent_Over_Barbell_Row/1.jpg',
  Legs: 'Barbell_Full_Squat/1.jpg', 'Shoulders + traps': 'Standing_Military_Press/1.jpg',
}

// One day's tasks in training order. Runs are not logged, so they have no link and never show as done.
function dayTasks(d) {
  const trains = d.lift || d.run
  const [runName, runTime] = d.run?.split(' · ') ?? []
  return [
    d.tendons && { key: 't', name: 'Tendons', note: d.tendons === 'todo' && trains ? '10 min, before' : '10 min', href: '#/tendons/session', done: d.tendons === 'done' },
    d.lift && { key: 'l', name: d.lift.name, note: 'Lifting', href: '#/programs', done: d.lift.done },
    d.run && { key: 'r', name: runName, note: runTime },
    { key: 'f', name: `Stretch: ${ZONE_LABELS[d.flex.zone]}`, note: trains ? '5 min, after' : '5 min', href: `#/flex/${d.flex.zone}`, done: d.flex.done },
  ].filter(t => t && (!d.past || t.done))
}

function Week({ sessions, tendonDays, flexDays }) {
  const days = planWeek(today(), { lifts: sessions.map(s => s.date), tendons: tendonDays, flex: flexDays })
  const now = days.findIndex(d => d.date === today()), d = days[now]
  const tasks = dayTasks(d), next = tasks.find(t => t.href && !t.done)
  const title = d.lift?.name ?? d.run?.split(' · ')[0] ?? 'Rest day'
  const img = d.lift ? LIFT_IMG[d.lift.name] : d.run ? 'Jogging_Treadmill/0.jpg' : 'Adductor/0.jpg'
  const stamina = Math.round(days.reduce((n, x) => n + dayFill(x), 0) / days.length * 100)
  return (
    <div className={`today narrow${d.lift || d.run ? '' : ' soft'}`}>
      <header className="hero">
        <img {...photo(img)} alt="" />
        <p>{WEEKDAYS[now]}</p>
        <h1>{title}</h1>
      </header>
      <section className="stamina">
        <div className="gauge-head"><strong>This week</strong><span className="big-num">{stamina}%</span></div>
        <Gauge label={`Week stamina ${stamina}%`} cells={days.map((x, i) => ({ fill: dayFill(x), label: DAY_NAMES[i][0], now: i === now }))} />
      </section>
      <ul className="tasks">
        {tasks.map(t => {
          const inner = <><strong>{t.name}</strong><span>{t.done ? 'Done' : t.note}</span></>
          return <li key={t.key}>{t.href
            ? <a href={t.href} className={t.done ? 'done' : t === next ? 'next' : ''}>{inner}</a>
            : <div>{inner}</div>}</li>
        })}
      </ul>
      <section>
        <ul className="week">
          {days.map((x, i) => x !== d && (!x.past || dayTasks(x).length > 0) && (
            <li key={x.date} className={x.past ? 'past' : ''}>
              <strong>{DAY_NAMES[i]}<small>{fmtDate(x.date).split(', ')[1]}</small></strong>
              {dayTasks(x).map(t => t.href
                ? <a key={t.key} href={t.href} className={t.done ? 'done' : ''}>{t.done && '✓ '}{t.name}</a>
                : <span key={t.key}>{t.name}</span>)}
              {!x.past && !x.lift && !x.run && <span>Rest</span>}
            </li>
          ))}
        </ul>
        <p className="hint">Missed a session? It moves to a free day: never two arm days in a row, tendons never two days in a row.</p>
      </section>
    </div>
  )
}
