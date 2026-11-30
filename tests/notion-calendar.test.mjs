import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildEvent, readNotionPage, planSync, fingerprintSource, colorFor, dayLabel, findDuplicates, romeToday, SUBJECT_COLORS} from '../supabase/functions/notion-calendar/mapping.ts';

const page = (over = {}) => ({
  object: 'page', id: '4271ab0a-3939-802a-bce9-cd07dc28f15e', url: 'https://www.notion.so/x', in_trash: false,
  properties: {
    Name: {type: 'title', title: [{plain_text: 'Es. Pag. 220 n° 1 - 2 - 3 - 4, pag. 245 n° 1'}]},
    Materie: {type: 'select', select: {name: 'Italiano', color: 'green'}},
    Tipo: {type: 'select', select: {name: 'Compito', color: 'green'}},
    Status: {type: 'status', status: {name: 'Not started'}},
    Date: {type: 'date', date: {start: '2026-12-01', end: null}},
    ...over,
  },
});

test('title and all-day date follow the Notion page', () => {
  const t = readNotionPage(page());
  const e = buildEvent(t);
  assert.equal(e.summary, 'Compito di Italiano - Es. Pag. 220 n° 1 - 2 - 3 - 4, pag. 245 n° 1');
  assert.deepEqual(e.start, {date: '2026-12-01'});
  assert.deepEqual(e.end, {date: '2026-12-02'});
  assert.match(e.id, /^[0-9a-v]{32}$/);
  assert.equal(dayLabel(t), '01/12/2026');
});

test('missing Tipo falls back to the subject only', () => {
  const e = buildEvent(readNotionPage(page({Tipo: {type: 'select', select: null}})));
  assert.equal(e.summary, 'Italiano - Es. Pag. 220 n° 1 - 2 - 3 - 4, pag. 245 n° 1');
});

test('timed items last one hour by default, ranges keep their end', () => {
  const e = buildEvent(readNotionPage(page({Date: {date: {start: '2026-12-01T10:00:00.000+01:00', end: null}}})));
  assert.equal(e.start.dateTime, '2026-12-01T10:00:00.000+01:00');
  assert.equal(e.end.dateTime, '2026-12-01T10:00:00.000Z');
  const r = buildEvent(readNotionPage(page({Date: {date: {start: '2026-12-01', end: '2026-12-03'}}})));
  assert.deepEqual(r.end, {date: '2026-12-04'});
});

test('incomplete or trashed pages are skipped', () => {
  assert.equal(readNotionPage(page({Materie: {type: 'select', select: null}})), null);
  assert.equal(readNotionPage(page({Name: {type: 'title', title: []}})), null);
  assert.equal(readNotionPage(page({Date: {type: 'date', date: null}})), null);
  assert.equal(readNotionPage({...page(), in_trash: true}), null);
});

test('every subject has a valid calendar colour', () => {
  for (const s of Object.keys(SUBJECT_COLORS)) assert.match(colorFor(s), /^#[0-9A-F]{6}$/);
  assert.equal(colorFor('Educazione civica'), '#795548');
  assert.equal(colorFor('Nuova materia', 'red'), '#D50000');
  assert.equal(colorFor('Nuova materia', 'sconosciuto'), '#A79B8E');
});

test('plan creates, updates, moves and deletes only what changed', () => {
  const a = buildEvent(readNotionPage(page()));
  const fa = fingerprintSource(a);
  const b = {...a, id: 'b'.repeat(32)};
  const existing = new Map([
    [a.id, {fp: fa, startDay: '2026-12-01', calendarId: 'ita'}],
    [b.id, {fp: 'old', startDay: '2026-12-01', calendarId: 'ita'}],
    ['c'.repeat(32), {fp: 'x', startDay: '2026-12-01', calendarId: 'ita'}],
    ['d'.repeat(32), {fp: 'x', startDay: '2026-09-01', calendarId: 'ita'}],
  ]);
  const plan = planSync([
    {event: a, fp: fa, calendarId: 'mat'},
    {event: b, fp: 'new', calendarId: 'ita'},
    {event: {...a, id: 'e'.repeat(32)}, fp: 'n', calendarId: 'ita'},
  ], existing, '2026-11-01');
  assert.deepEqual(plan.create.map((w) => w.event.id), ['e'.repeat(32)]);
  assert.deepEqual(plan.update.map((w) => w.event.id), [b.id]);
  assert.deepEqual(plan.move, [{id: a.id, from: 'ita', to: 'mat'}]);
  assert.deepEqual(plan.remove, [{id: 'c'.repeat(32), calendarId: 'ita'}]);
  assert.equal(plan.update[0].event.extendedProperties.private.fp, 'new');
});

test('hand-made duplicates match by day and title or subject only', () => {
  const t = readNotionPage(page());
  const found = findDuplicates([
    {id: '1', summary: 'Compito italiano pag 220', start: {date: '2026-12-01'}},
    {id: '2', summary: 'es. pag. 220 n° 1 - 2 - 3 - 4, pag. 245 n° 1', start: {dateTime: '2026-12-01T08:00:00+01:00'}},
    {id: '3', summary: 'Compito italiano', start: {date: '2026-12-02'}},
    {id: '4', summary: 'Gita', start: {date: '2026-12-01'}},
    {id: '5', summary: 'Italiano', start: {date: '2026-12-01'}, recurringEventId: 'r'},
    {id: '6', summary: 'Compito di Italiano - x', start: {date: '2026-12-01'}, extendedProperties: {private: {source: '5ahub-notion'}}},
  ], [t]);
  assert.deepEqual(found.map((d) => d.id), ['1', '2']);
});

test('today is computed in Rome time', () => {
  assert.equal(romeToday(new Date('2026-11-30T23:30:00Z')), '2026-12-01');
});
