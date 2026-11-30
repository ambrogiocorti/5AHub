/** 5AHub: pure helpers that turn a Notion "Calendario Scuola" page into a Google Calendar event.
 * No network or Deno APIs here, so the file can be unit-tested with Node (tests/notion-calendar.test.mjs).
 *
 * Colours: Google only shows per-event colours to the calendar owner, never in the public embed.
 * So every subject gets its own public calendar, and the colour belongs to that calendar
 * (passed to the embed on 5ahub.it with &color=). Everyone then sees the same colours.
 */

/** Subject -> colour of its calendar (Google Calendar palette, closest to the Notion tag colour). */
export const SUBJECT_COLORS: Record<string, string> = {
  'Educazione civica': '#795548', // brown   -> Cacao
  'English': '#8E24AA',           // purple  -> Vinaccia
  'GPOI': '#F6BF26',              // yellow  -> Banana
  'Informatica': '#616161',       // gray    -> Grafite
  'Italiano': '#33B679',          // green   -> Salvia
  'Matematica': '#039BE5',        // blue    -> Pavone
  'Motoria': '#A79B8E',           // default -> Betulla (grigio chiaro)
  'Sistemi e Reti': '#F4511E',    // orange  -> Mandarino
  'Storia': '#D50000',            // red     -> Pomodoro
  'T.P.S.I.': '#E67C73',          // pink    -> Fenicottero
  'Telecomunicazioni': '#F6BF26', // yellow  -> Banana
};

/** Fallback by Notion tag colour, for subjects added to the select later. */
export const NOTION_COLOR_TO_HEX: Record<string, string> = {
  default: '#A79B8E', gray: '#616161', brown: '#795548', orange: '#F4511E', yellow: '#F6BF26',
  green: '#33B679', blue: '#039BE5', purple: '#8E24AA', pink: '#E67C73', red: '#D50000',
};

export const SOURCE_TAG = '5ahub-notion';
export const TIME_ZONE = 'Europe/Rome';

export type NotionTask = {
  pageId: string; url: string; title: string; subject: string; subjectColor: string;
  kind: string; status: string; start: string; end: string | null;
};

type When = {date: string} | {dateTime: string; timeZone: string};
export type GoogleEventBody = {
  id: string; summary: string; description: string; status: 'confirmed';
  start: When; end: When;
  extendedProperties: {private: Record<string, string>};
};

const text = (rich: any[] | undefined) => (rich || []).map((r) => r?.plain_text || '').join('').trim();

/** Read the properties we need from a Notion API page object; null if not usable yet. */
export function readNotionPage(page: any): NotionTask | null {
  if (!page || page.object !== 'page' || page.in_trash || page.archived) return null;
  const p = page.properties || {};
  const titleProp = Object.values(p).find((x: any) => x?.type === 'title') as any;
  const title = text(titleProp?.title);
  const subject = p.Materie?.select?.name?.trim() || '';
  const date = p.Date?.date;
  // Wait until the page is filled in: Notion creates the row before you type in it.
  if (!title || !subject || !date?.start) return null;
  return {
    pageId: String(page.id).replace(/-/g, '').toLowerCase(),
    url: page.url || '',
    title,
    subject,
    subjectColor: p.Materie?.select?.color || 'default',
    kind: p.Tipo?.select?.name?.trim() || '',
    status: p.Status?.status?.name || p.Status?.select?.name || '',
    start: date.start,
    end: date.end || null,
  };
}

/** "Compito di Italiano - Es. Pag. 220 n° 1" (falls back to "Italiano - ..." without a Tipo). */
export function eventTitle(t: Pick<NotionTask, 'kind' | 'subject' | 'title'>): string {
  return (t.kind ? `${t.kind} di ${t.subject}` : t.subject) + ' - ' + t.title;
}

export function colorFor(subject: string, notionColor = 'default'): string {
  return SUBJECT_COLORS[subject] || NOTION_COLOR_TO_HEX[notionColor] || NOTION_COLOR_TO_HEX.default;
}

const isDateOnly = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
export function addDays(day: string, n: number): string {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "01/12/2026" for notifications. */
export function dayLabel(t: Pick<NotionTask, 'start'>): string {
  const [y, m, d] = t.start.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/** Google event for a Notion task. All-day for dates, 1 hour for times without an end. */
export function buildEvent(t: NotionTask): GoogleEventBody {
  let start: When, end: When;
  if (isDateOnly(t.start)) {
    const last = t.end && isDateOnly(t.end) ? t.end : t.start;
    start = {date: t.start};
    end = {date: addDays(last, 1)}; // Google's all-day end date is exclusive
  } else {
    const endTime = t.end && !isDateOnly(t.end) ? t.end : new Date(Date.parse(t.start) + 3600_000).toISOString();
    start = {dateTime: t.start, timeZone: TIME_ZONE};
    end = {dateTime: endTime, timeZone: TIME_ZONE};
  }
  return {
    id: t.pageId, // Notion ids are hex, which Google accepts as an event id: makes inserts idempotent
    summary: eventTitle(t),
    description: [t.status ? 'Stato: ' + t.status : '', t.url ? 'Notion: ' + t.url : ''].filter(Boolean).join('\n'),
    status: 'confirmed',
    start, end,
    extendedProperties: {private: {source: SOURCE_TAG, notionPageId: t.pageId}},
  };
}

/** Stable string of the fields we control, used to skip unchanged events. */
export function fingerprintSource(e: GoogleEventBody): string {
  return JSON.stringify([e.summary, e.description, e.start, e.end]);
}

export type Wanted = {event: GoogleEventBody; fp: string; calendarId: string};
export type Existing = {fp: string; startDay: string; calendarId: string};
export type SyncPlan = {
  create: Wanted[];
  update: Wanted[];
  move: {id: string; from: string; to: string}[];
  remove: {id: string; calendarId: string}[];
};

/** Decide what to change. `existing` maps Google event id -> where it is now and its fingerprint.
 * Only events whose start is on/after `deleteFrom` may be removed, so items older than the Notion window stay.
 */
export function planSync(wanted: Wanted[], existing: Map<string, Existing>, deleteFrom: string): SyncPlan {
  const plan: SyncPlan = {create: [], update: [], move: [], remove: []};
  const seen = new Set<string>();
  for (const w of wanted) {
    seen.add(w.event.id);
    const now = existing.get(w.event.id);
    const withFp = {...w, event: {...w.event, extendedProperties: {private: {...w.event.extendedProperties.private, fp: w.fp}}}};
    if (!now) { plan.create.push(withFp); continue; }
    if (now.calendarId !== w.calendarId) plan.move.push({id: w.event.id, from: now.calendarId, to: w.calendarId});
    if (now.fp !== w.fp) plan.update.push(withFp);
  }
  for (const [id, info] of existing) {
    if (!seen.has(id) && info.startDay >= deleteFrom) plan.remove.push({id, calendarId: info.calendarId});
  }
  return plan;
}


/** Today's date in Rome, YYYY-MM-DD. */
export function romeToday(now = new Date()): string {
  return now.toLocaleDateString('sv-SE', {timeZone: TIME_ZONE});
}

const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export type ManualEvent = {id: string; summary?: string; start?: {date?: string; dateTime?: string}; recurringEventId?: string; extendedProperties?: any};

/** Hand-made events in the class calendar that duplicate a Notion task: same day, and the event title
 * contains the Notion title or the subject name. Recurring events and events made by this sync are never matched.
 */
export function findDuplicates(events: ManualEvent[], tasks: NotionTask[]): {id: string; summary: string; day: string; matches: string}[] {
  const byDay = new Map<string, NotionTask[]>();
  for (const t of tasks) {
    const day = t.start.slice(0, 10);
    byDay.set(day, [...(byDay.get(day) || []), t]);
  }
  const out: {id: string; summary: string; day: string; matches: string}[] = [];
  for (const e of events) {
    if (e.recurringEventId || e.extendedProperties?.private?.source === SOURCE_TAG) continue;
    const day = (e.start?.date || e.start?.dateTime || '').slice(0, 10);
    const summary = norm(e.summary || '');
    if (!day || !summary) continue;
    const hit = (byDay.get(day) || []).find((t) => {
      const title = norm(t.title), subject = norm(t.subject);
      return (title.length >= 4 && summary.includes(title)) || (subject.length >= 3 && summary.includes(subject));
    });
    if (hit) out.push({id: e.id, summary: e.summary || '', day, matches: eventTitle(hit)});
  }
  return out;
}
