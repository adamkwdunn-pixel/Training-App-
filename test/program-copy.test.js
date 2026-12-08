import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';

const server = createApp(openDb(':memory:'), { uploadDir: fs.mkdtempSync(path.join(os.tmpdir(), 'u-')), push: null }).listen(0);
const base = `http://localhost:${server.address().port}/api`;
test.after(() => server.close());
const call = async (method, url, token, body) => {
  const res = await fetch(base + url, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
};

test('copy a program as the next block, optionally with an athlete’s swaps baked in', async () => {
  const c = (await call('POST', '/auth/register', null, { name: 'Adam', email: 'c@x.com', password: 'password1', role: 'coach' })).data;
  const C = c.token;
  const g = (await call('POST', '/auth/register', null, { name: 'Garin Roberts', email: 'g@x.com', password: 'password1', invite_code: c.user.invite_code })).data;
  const lib = (await call('GET', '/exercises', C)).data.exercises;
  const squat = lib.find((e) => e.name === 'Back Squat');
  const curl = (await call('POST', '/exercises', C, { name: 'Bicep Curl' })).data.exercise;
  const preacher = (await call('POST', '/exercises', C, { name: 'Preacher Curl' })).data.exercise;
  const rule = (await call('GET', '/rules', C)).data.rules[0];

  const p = (await call('POST', '/programs', C, { name: 'Block 1', description: 'Strength', weeks: 2, days_per_week: 2 })).data.program;
  await call('PUT', `/programs/${p.id}`, C, { rule_id: rule.id });
  for (const d of p.days) {
    await call('PUT', `/days/${d.id}`, C, { title: `W${d.week}D${d.day}`, notes: 'Warm up well', prescriptions: [
      { exercise_id: squat.id, block: 'A', sets: 4, reps: '5', load_type: 'rir', rir: 2, notes: 'Plates under heels' },
      { exercise_id: curl.id, block: 'B1', sets: 3, reps: '10-12', load_type: 'rir', rir: 2 },
      { exercise_id: lib.find((e) => e.name === 'Bench Press').id, block: 'B2', sets: 3, reps: '8', load_type: 'rir', rir: 2 },
    ] });
  }
  await call('POST', '/assignments', C, { program_id: p.id, athlete_ids: [g.user.id] });
  const rxCurl = (await call('GET', `/athletes/${g.user.id}/days/${p.days[0].id}`, g.token)).data.day.prescriptions[1];
  await call('POST', `/athletes/${g.user.id}/swaps`, g.token, { prescription_id: rxCurl.id, exercise_id: preacher.id });

  // Plain copy: everything carried over, original untouched, nobody assigned yet.
  const copy = (await call('POST', `/programs/${p.id}/duplicate`, C, { name: 'Block 2' })).data.program;
  assert.equal(copy.name, 'Block 2');
  assert.equal(copy.weeks, 2);
  assert.equal(copy.rule_id, rule.id);
  assert.equal(copy.description, 'Strength');
  assert.equal(copy.days.length, 4);
  const d0 = copy.days[0];
  assert.equal(d0.title, 'W1D1');
  assert.equal(d0.notes, 'Warm up well');
  assert.deepEqual(d0.prescriptions.map((r) => [r.exercise_name, r.block, r.sets, r.reps]), [['Back Squat', 'A', 4, '5'], ['Bicep Curl', 'B1', 3, '10-12'], ['Bench Press', 'B2', 3, '8']]);
  assert.equal(d0.prescriptions[0].notes, 'Plates under heels');
  assert.equal(copy.assignments.length, 0);

  // Garin's swaps are offered, and can be baked into the copy.
  const offered = (await call('GET', `/programs/${p.id}/swaps`, C)).data.athletes;
  assert.deepEqual(offered.map((a) => [a.athlete_name, a.swaps]), [['Garin Roberts', ['Bicep Curl → Preacher Curl']]]);
  const withSwaps = (await call('POST', `/programs/${p.id}/duplicate`, C, { name: 'Garin Block 2', swaps_from_assignment: offered[0].assignment_id })).data.program;
  assert.ok(withSwaps.days.every((d) => d.prescriptions[1].exercise_name === 'Preacher Curl'));

  // Editing the copy leaves the original alone.
  await call('PUT', `/days/${withSwaps.days[0].id}`, C, { title: 'Changed', prescriptions: [] });
  const orig = (await call('GET', `/programs/${p.id}`, C)).data.program;
  assert.equal(orig.days[0].title, 'W1D1');
  assert.equal(orig.days[0].prescriptions.length, 3);
  assert.equal(orig.days[0].prescriptions[1].exercise_name, 'Bicep Curl');
  assert.equal((await call('POST', `/programs/${p.id}/duplicate`, g.token, {})).status, 403);
});
