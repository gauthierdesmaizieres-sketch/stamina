import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MUSCLE_MAP, bodyData, filterExercises, progression, lastSets, muscleFromSlug, suggest, stretchSession, stretchSteps, STRETCH_ZONES, HOLD, REST, TENDON_HOLDS, TENDON_LEVELS, TENDON_REST, tendonSteps, adaptAfterSet, elbowSafe, ELBOW_SWAPS, SPLIT_4, weekDates, planWeek, dayFill } from './lib.js'

const exercises = JSON.parse(readFileSync(new URL('./data/exercises.json', import.meta.url)))

test('every muscle in the dataset is mapped', () => {
  const used = new Set(exercises.flatMap(e => [...e.primaryMuscles, ...e.secondaryMuscles]))
  for (const m of used) assert.ok(MUSCLE_MAP[m], m)
})

test('filter by muscle, equipment and text', () => {
  const r = filterExercises(exercises, { q: 'bench', muscle: 'chest', equipment: 'barbell' })
  assert.ok(r.length > 0)
  assert.ok(r.every(e => e.primaryMuscles.includes('chest') && e.equipment === 'barbell' && /bench/i.test(e.name)))
})

test('body data keeps secondary out of primary', () => {
  const [p, s] = bodyData(['lats', 'middle back'], ['middle back', 'biceps'])
  assert.deepEqual(p.muscles, ['upper-back'])
  assert.deepEqual(s.muscles, ['biceps'])
  assert.equal(muscleFromSlug('upper-back'), 'lats')
})

test('progression and last sets', () => {
  const sessions = [
    { date: '2026-02-01', entries: [{ exId: 'a', sets: [{ reps: 5, weight: 60 }, { reps: 5, weight: 65 }] }] },
    { date: '2026-01-01', entries: [{ exId: 'a', sets: [{ reps: 5, weight: 50 }] }] },
    { date: '2026-03-01', entries: [{ exId: 'b', sets: [{ reps: 5, weight: 10 }] }] },
  ]
  assert.deepEqual(progression(sessions, 'a'), { unit: 'kg', points: [{ date: '2026-01-01', value: 50 }, { date: '2026-02-01', value: 65 }] })
  assert.deepEqual(progression([{ date: '2026-01-01', entries: [{ exId: 'p', sets: [{ reps: 8, weight: 0 }, { reps: 6, weight: 0 }] }] }], 'p'),
    { unit: 'reps', points: [{ date: '2026-01-01', value: 8 }] })
  assert.equal(lastSets(sessions, 'a')[1].weight, 65)
  assert.equal(lastSets(sessions, 'z'), undefined)
})

test('gym filter keeps bodyweight and no-equipment exercises', () => {
  const r = filterExercises(exercises, {}, ['dumbbell'])
  assert.ok(r.length > 0)
  assert.ok(r.every(e => !e.equipment || ['dumbbell', 'body only'].includes(e.equipment)))
  assert.equal(filterExercises(exercises, {}, []).length, exercises.length)
})

test('suggest: double progression', () => {
  assert.equal(suggest(undefined, 10), null)
  assert.deepEqual(suggest([{ reps: 10, weight: 60 }, { reps: 10, weight: 60 }], 10), { weight: 62.5, reps: 10, up: 'weight' })
  assert.deepEqual(suggest([{ reps: 10, weight: 60 }, { reps: 8, weight: 60 }], 10), { weight: 60, reps: 10, up: null })
  assert.deepEqual(suggest([{ reps: 12, weight: 0 }, { reps: 10, weight: 0 }], 10), { weight: 0, reps: 13, up: 'reps' })
})

test('stretch sessions: right zone, level cap, length', () => {
  for (const zone of Object.keys(STRETCH_ZONES)) {
    const s = stretchSession(exercises, zone, 1)
    assert.ok(s.length > 0, zone)
    assert.ok(s.every(e => e.category === 'stretching' && e.level === 'beginner'), zone)
    assert.ok(s.every(e => e.primaryMuscles.some(m => STRETCH_ZONES[zone].includes(m))), zone)
  }
  const full = stretchSession(exercises, 'full', 3)
  const secs = stretchSteps(full).length * (HOLD + REST)
  assert.ok(secs > 480 && secs <= 600, secs)
  assert.ok(stretchSteps(stretchSession(exercises, 'hips', 1)).length * (HOLD + REST) <= 300)
  assert.equal(new Set(full).size, full.length)
  assert.equal(stretchSession(exercises, 'hamstrings', 3)[0].level, 'expert')
  const roller = stretchSession(exercises, 'roller', 1)
  assert.ok(roller.length >= 7 && stretchSteps(roller).length * (HOLD + REST) <= 600)
  assert.ok(roller.every(e => e.equipment === 'foam roll'))
})

test('tendon sessions: every hold each round, both sides, longer holds by level', () => {
  const one = tendonSteps(1), three = tendonSteps(3)
  const perRound = TENDON_HOLDS.reduce((n, h) => n + (h.sides ? 2 : 1), 0)
  assert.equal(one.length, perRound * TENDON_LEVELS[1].rounds)
  assert.equal(one.filter(s => s.h.id === 'calf').length, 2 * TENDON_LEVELS[1].rounds)
  assert.ok(one.every(s => s.hold === 30) && three.every(s => s.hold === 45))
  assert.deepEqual(tendonSteps(9), one)
  const min = one.length * (30 + TENDON_REST) / 60
  assert.ok(min >= 8 && min <= 16, `level 1 lasts ${min} min`)
})

test('week dates run Monday to Sunday', () => {
  assert.deepEqual([weekDates('2026-10-28')[0], weekDates('2026-10-28')[6]], ['2026-10-26', '2026-11-01'])
  assert.equal(weekDates('2026-11-01')[0], '2026-10-26')
})

const W = weekDates('2026-10-26')
const show = days => days.map(d => [d.lift?.name ?? '', d.tendons ?? ''])

test('fresh week follows the routine', () => {
  const days = planWeek(W[0], {})
  assert.deepEqual(days.map(d => d.lift?.day ?? null), [0, 1, null, 3, 4, null, null])
  assert.deepEqual(days.map(d => d.tendons), [null, null, 'todo', null, 'todo', null, 'todo'])
  assert.deepEqual(days.map(d => !!d.run), [false, false, true, false, false, false, true])
  assert.deepEqual(days.map(d => d.flex.zone), ['shoulders', 'hamstrings', 'full', 'back', 'neck', 'full', 'full'])
})

test('a missed lift moves, never two arm days in a row', () => {
  for (const w of [1, 2, 3]) {
    const days = planWeek(W[w], {})
    for (const [i, d] of days.entries()) if (d.lift?.arms) assert.ok(!days[i + 1]?.lift?.arms, `week from day ${w}`)
  }
  assert.deepEqual(show(planWeek(W[0], {})).map(d => d[0]), ['Chest + triceps', 'Legs', '', 'Back + biceps', 'Shoulders + traps', '', ''])
})

test('lifts done count in order', () => {
  const days = planWeek(W[3], { lifts: [W[0], W[2]] })
  assert.deepEqual(days.map(d => d.lift && [d.lift.name, d.lift.done]),
    [['Chest + triceps', true], null, ['Legs', true], ['Back + biceps', false], ['Shoulders + traps', false], null, null])
})

test('tendons never two days in a row, across weeks too', () => {
  assert.deepEqual(planWeek(W[2], { tendons: [W[1]] }).map(d => d.tendons), [null, 'done', null, null, 'todo', null, 'todo'])
  // Last week's Sunday blocks Monday but does not count in this week's 3.
  const days = planWeek(W[0], { tendons: [weekDates('2026-10-25')[6]] })
  assert.equal(days[0].tendons, null)
  assert.deepEqual(days.map(d => d.tendons).filter(Boolean).length, 3)
})

test('stretch sessions show as done', () => {
  assert.equal(planWeek(W[0], { flex: [W[0]] })[0].flex.done, true)
})

test('dayFill counts lift, tendons and stretch', () => {
  assert.equal(dayFill({ lift: null, tendons: null, flex: { done: false } }), 0)
  assert.equal(dayFill({ lift: { done: true }, tendons: 'todo', flex: { done: false } }), 1 / 3)
  assert.equal(dayFill({ lift: { done: true }, tendons: 'done', flex: { done: true } }), 1)
})

const byIdT = new Map(exercises.map(e => [e.id, e]))
const musclesOfT = (id, primaryOnly) => { const e = byIdT.get(id); return primaryOnly ? e.primaryMuscles : [...e.primaryMuscles, ...e.secondaryMuscles] }
const entry = (exId, n, reps = 10) => ({ exId, target: reps, sets: Array.from({ length: n }, () => ({ reps, weight: 20, done: false })) })
const tick = (entries, ei, si, reps) => entries.map((e, i) => i !== ei ? e : { ...e, sets: e.sets.map((s, j) => j === si ? { ...s, reps, done: true } : s) })

test('adaptive workout: a missed set lowers the rest of the exercise and later work on the same muscles', () => {
  const start = [entry('Dumbbell_Bench_Press', 4), entry('Cable_Crossover', 3), entry('Triceps_Pushdown', 3), entry('Cable_Crunch', 3)]
  const r = adaptAfterSet(tick(start, 0, 0, 7), 0, 0, musclesOfT)
  assert.deepEqual(r[0].sets.map(s => s.reps), [7, 7, 7, 7])
  assert.equal(r[1].sets.length, 2) // chest
  assert.equal(r[2].sets.length, 2) // triceps helped the press
  assert.equal(r[3].sets.length, 3) // abs untouched
  // a second miss does not cut the same exercise twice
  const again = adaptAfterSet(tick(r, 0, 1, 6), 0, 1, musclesOfT)
  assert.equal(again[1].sets.length, 2)
})

test('adaptive workout: hitting the target or missing by one rep changes nothing later', () => {
  const start = [entry('Dumbbell_Bench_Press', 3), entry('Cable_Crossover', 3)]
  assert.deepEqual(adaptAfterSet(tick(start, 0, 0, 10), 0, 0, musclesOfT), tick(start, 0, 0, 10))
  const one = adaptAfterSet(tick(start, 0, 0, 9), 0, 0, musclesOfT)
  assert.equal(one[1].sets.length, 3)
  assert.equal(one[0].sets[1].reps, 9)
  // old drafts without a target are left alone
  const old = tick([{ ...start[0], target: undefined }], 0, 0, 5)
  assert.equal(adaptAfterSet(old, 0, 0, musclesOfT), old)
})

test('elbow mode swaps straight-arm moves and cuts triceps volume', () => {
  const items = SPLIT_4[0].items
  const safe = elbowSafe(items, byIdT)
  const ids = safe.map(i => i.exId)
  assert.ok(!ids.includes('Cable_Rope_Overhead_Triceps_Extension'))
  assert.equal(ids.filter(i => i === 'Triceps_Pushdown_-_Rope_Attachment').length, 1) // swap was already there: dropped
  assert.equal(safe.find(i => i.exId === 'Triceps_Pushdown_-_Rope_Attachment').sets, 2)
  assert.equal(safe.find(i => i.exId === 'Dumbbell_Bench_Press').sets, 3)
  assert.equal(safe.find(i => i.exId === 'Cable_Crossover').sets, 3)
  const sum = l => l.filter(i => byIdT.get(i.exId).primaryMuscles.includes('triceps')).reduce((n, i) => n + i.sets, 0)
  assert.ok(sum(safe) <= sum(items) / 2)
  assert.equal(elbowSafe([{ exId: 'Ab_Roller', sets: 3, reps: 12 }], byIdT)[0].exId, 'Cable_Crunch')
})

test('4-day split and elbow swaps only use real exercises, about 20 sets a day', () => {
  for (const id of [...Object.keys(ELBOW_SWAPS), ...Object.values(ELBOW_SWAPS)]) assert.ok(byIdT.has(id), id)
  assert.equal(SPLIT_4.length, 4)
  for (const p of SPLIT_4) {
    for (const it of p.items) assert.ok(byIdT.has(it.exId), it.exId)
    const sets = p.items.reduce((n, i) => n + i.sets, 0)
    assert.ok(sets >= 19 && sets <= 25, `${p.name}: ${sets}`)
  }
})

test('tendon session can skip a hold', () => {
  assert.ok(!tendonSteps(1, ['hang']).some(s => s.h.id === 'hang'))
  assert.equal(tendonSteps(1, ['hang']).length, tendonSteps(1).length - 2)
})
