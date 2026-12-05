// A small, dependency-free reader for calendar (.ics / iCal) feeds.
// It understands what iCloud, Google and Outlook publish: all-day and timed
// events, time zones (including Outlook's Windows zone names), repeating
// events (daily, weekly, monthly, yearly), skipped dates (EXDATE),
// moved or edited single occurrences (RECURRENCE-ID) and cancelled events.
// Read-only: it never writes to any calendar.

const WINDOWS_ZONES = {
  "Eastern Standard Time": "America/New_York",
  "Central Standard Time": "America/Chicago",
  "Mountain Standard Time": "America/Denver",
  "US Mountain Standard Time": "America/Phoenix",
  "Pacific Standard Time": "America/Los_Angeles",
  "Alaskan Standard Time": "America/Anchorage",
  "Hawaiian Standard Time": "Pacific/Honolulu",
  "Atlantic Standard Time": "America/Halifax",
  "Newfoundland Standard Time": "America/St_Johns",
  "GMT Standard Time": "Europe/London",
  "Greenwich Standard Time": "Atlantic/Reykjavik",
  "W. Europe Standard Time": "Europe/Berlin",
  "Central Europe Standard Time": "Europe/Budapest",
  "Central European Standard Time": "Europe/Warsaw",
  "Romance Standard Time": "Europe/Paris",
  "E. Europe Standard Time": "Europe/Chisinau",
  "India Standard Time": "Asia/Kolkata",
  "China Standard Time": "Asia/Shanghai",
  "Tokyo Standard Time": "Asia/Tokyo",
  "AUS Eastern Standard Time": "Australia/Sydney",
  "New Zealand Standard Time": "Pacific/Auckland",
  "UTC": "UTC",
};

const DAY = 86400000;
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

function zoneOk(tz) {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch (_) { return false; }
}

export function resolveZone(tzid, fallback) {
  if (!tzid) return fallback;
  const clean = String(tzid).replace(/^"|"$/g, "");
  if (WINDOWS_ZONES[clean]) return WINDOWS_ZONES[clean];
  if (zoneOk(clean)) return clean;
  const m = clean.match(/([A-Za-z]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?)$/); // "/mozilla.org/.../America/Chicago"
  if (m && zoneOk(m[1])) return m[1];
  return fallback;
}

const dtfCache = {};
function offsetMs(tz, utcMs) {
  let f = dtfCache[tz];
  if (!f) {
    f = dtfCache[tz] = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }
  const p = {};
  for (const x of f.formatToParts(new Date(utcMs))) p[x.type] = x.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - utcMs;
}

// Wall-clock time in a zone -> UTC milliseconds.
export function wallToUtc(w, tz) {
  const guess = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
  const off = offsetMs(tz, guess);
  let t = guess - off;
  const off2 = offsetMs(tz, t);
  if (off2 !== off) t = guess - off2;
  return t;
}

// The calendar date of a UTC instant in a zone, as YYYY-MM-DD.
export function dateInZone(utcMs, tz) {
  const t = utcMs + offsetMs(tz, utcMs);
  return new Date(t).toISOString().slice(0, 10);
}

function unfold(text) {
  return String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function parseLine(line) {
  const colon = line.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  if (colon < 0) return null;
  const head = line.slice(0, colon), value = line.slice(colon + 1);
  const parts = head.split(";");
  const params = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1);
  }
  return { name: parts[0].toUpperCase(), params, value };
}

const unescapeText = (s) => String(s || "").replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1").trim();

// "20261205", "20261205T093000", "20261205T173000Z" -> {y,m,d,h,mi,s, allDay, utc}
function parseStamp(value, params) {
  const v = String(value).trim();
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const allDay = (params && params.VALUE === "DATE") || !m[4];
  return { y: +m[1], m: +m[2], d: +m[3], h: allDay ? 0 : +m[4], mi: allDay ? 0 : +m[5], s: allDay ? 0 : +(m[6] || 0), allDay, utc: !!m[7] };
}

function parseDuration(v) {
  const m = String(v || "").match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  const ms = ((+m[2] || 0) * 7 * DAY) + ((+m[3] || 0) * DAY) + ((+m[4] || 0) * 3600000) + ((+m[5] || 0) * 60000) + ((+m[6] || 0) * 1000);
  return m[1] === "-" ? -ms : ms;
}

// Turn the text of one .ics feed into raw event records.
export function parseIcs(text) {
  const events = [];
  let cur = null, depth = 0;
  for (const raw of unfold(text)) {
    if (!raw) continue;
    const line = parseLine(raw);
    if (!line) continue;
    if (line.name === "BEGIN") {
      if (line.value.toUpperCase() === "VEVENT" && depth === 0) cur = { exdates: [] };
      else if (cur) depth++;
      continue;
    }
    if (line.name === "END") {
      if (cur && depth > 0) { depth--; continue; }
      if (cur && line.value.toUpperCase() === "VEVENT") { events.push(cur); cur = null; }
      continue;
    }
    if (!cur || depth > 0) continue; // skip alarms and other nested parts
    switch (line.name) {
      case "UID": cur.uid = line.value; break;
      case "SUMMARY": cur.title = unescapeText(line.value); break;
      case "LOCATION": cur.location = unescapeText(line.value); break;
      case "DESCRIPTION": cur.description = unescapeText(line.value); break;
      case "STATUS": cur.status = line.value.toUpperCase(); break;
      case "DTSTART": cur.start = parseStamp(line.value, line.params); cur.startTz = line.params.TZID; break;
      case "DTEND": cur.end = parseStamp(line.value, line.params); cur.endTz = line.params.TZID; break;
      case "DURATION": cur.duration = parseDuration(line.value); break;
      case "RRULE": cur.rrule = line.value; break;
      case "RECURRENCE-ID": cur.recurrenceId = parseStamp(line.value, line.params); cur.recurrenceTz = line.params.TZID; break;
      case "EXDATE":
        for (const v of line.value.split(",")) { const s = parseStamp(v, line.params); if (s) cur.exdates.push({ s, tz: line.params.TZID }); }
        break;
    }
  }
  return events.filter((e) => e.start);
}

function parseRule(text) {
  const r = {};
  for (const part of String(text).split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) r[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).toUpperCase();
  }
  return r;
}

// Wall-clock helpers: a wall time is treated as if it were UTC for day math.
const wallMs = (w) => Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
const wallFromMs = (ms, allDay) => { const d = new Date(ms); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), allDay }; };
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// The n-th (or -n-th from the end) weekday of a month, as a day number, or 0.
function nthWeekday(y, m, wd, n) {
  const dim = daysInMonth(y, m);
  const days = [];
  for (let d = 1; d <= dim; d++) if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() === wd) days.push(d);
  if (!n) return days;
  const pick = n > 0 ? days[n - 1] : days[days.length + n];
  return pick ? [pick] : [];
}

function byDayList(rule) {
  return (rule.BYDAY ? rule.BYDAY.split(",") : []).map((x) => {
    const m = x.match(/^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/);
    return m ? { n: m[1] ? +m[1] : 0, wd: WEEKDAYS.indexOf(m[2]) } : null;
  }).filter(Boolean);
}

// Every start (wall time) of a repeating event up to windowEndWall (wall ms).
function expand(ev, rule, windowEndWall) {
  const start = ev.start, s0 = wallMs(start);
  const interval = Math.max(1, +rule.INTERVAL || 1);
  const count = rule.COUNT ? +rule.COUNT : Infinity;
  const until = rule.UNTIL ? parseStamp(rule.UNTIL, {}) : null;
  const untilMs = until ? (until.utc && !start.allDay ? null : wallMs(until)) : null;
  const untilUtc = until && until.utc ? Date.UTC(until.y, until.m - 1, until.d, until.h, until.mi, until.s) : null;
  const time = { h: start.h, mi: start.mi, s: start.s };
  const byday = byDayList(rule);
  const bymonthday = rule.BYMONTHDAY ? rule.BYMONTHDAY.split(",").map(Number) : [];
  const bymonth = rule.BYMONTH ? rule.BYMONTH.split(",").map(Number) : [];
  const out = [];
  let n = 0, guard = 0;
  const add = (ms) => {
    if (ms < s0) return true;
    if (n >= count) return false;
    if (untilMs !== null && ms > untilMs + (start.allDay ? DAY - 1 : 0)) return false;
    n++;
    if (ms > windowEndWall) return false;
    out.push({ ms, untilUtc });
    return true;
  };
  const withTime = (y, m, d) => Date.UTC(y, m - 1, d, time.h, time.mi, time.s);
  const freq = rule.FREQ;
  if (freq === "DAILY") {
    for (let ms = s0; guard++ < 40000; ms += interval * DAY) if (!add(ms)) break;
  } else if (freq === "WEEKLY") {
    const days = byday.length ? byday.map((b) => b.wd) : [new Date(s0).getUTCDay()];
    const wkst = WEEKDAYS.indexOf(rule.WKST || "MO");
    const startDow = new Date(s0).getUTCDay();
    let weekStart = s0 - ((startDow - wkst + 7) % 7) * DAY;
    outer: for (; guard++ < 6000; weekStart += interval * 7 * DAY) {
      const list = days.map((wd) => weekStart + ((wd - wkst + 7) % 7) * DAY).sort((a, b) => a - b);
      for (const ms of list) if (!add(ms)) break outer;
    }
  } else if (freq === "MONTHLY" || freq === "YEARLY") {
    let y = start.y, m = start.m;
    const step = freq === "MONTHLY" ? interval : interval * 12;
    const months = freq === "YEARLY" && bymonth.length ? bymonth : null;
    outer2: for (; guard++ < 3000; ) {
      const monthList = months ? months.map((mm) => ({ y, m: mm })) : [{ y, m }];
      for (const ym of monthList) {
        let days = [];
        if (bymonthday.length) {
          const dim = daysInMonth(ym.y, ym.m);
          days = bymonthday.map((d) => (d < 0 ? dim + d + 1 : d)).filter((d) => d >= 1 && d <= dim);
        } else if (byday.length) {
          for (const b of byday) days = days.concat(nthWeekday(ym.y, ym.m, b.wd, b.n));
        } else if (freq === "YEARLY" && !months && ym.m !== start.m) {
          continue;
        } else {
          if (start.d <= daysInMonth(ym.y, ym.m)) days = [start.d];
        }
        if (rule.BYSETPOS && days.length) {
          days.sort((a, b) => a - b);
          const pos = +rule.BYSETPOS;
          days = [pos > 0 ? days[pos - 1] : days[days.length + pos]].filter(Boolean);
        }
        days.sort((a, b) => a - b);
        for (const d of days) if (!add(withTime(ym.y, ym.m, d))) break outer2;
      }
      m += step;
      while (m > 12) { m -= 12; y++; }
      if (Date.UTC(y, m - 1, 1) > windowEndWall + 31 * DAY) break;
    }
  } else {
    add(s0);
  }
  return out;
}

const pad = (n) => String(n).padStart(2, "0");
const dateStr = (w) => w.y + "-" + pad(w.m) + "-" + pad(w.d);

/**
 * Events that overlap [fromMs, toMs).
 * Timed events: { title, start, end (ISO UTC), allDay: false }
 * All-day:      { title, start, end (YYYY-MM-DD, end is the day after), allDay: true }
 */
export function eventsBetween(text, fromMs, toMs, defaultTz) {
  const raw = parseIcs(text);
  const overridden = new Set();
  for (const e of raw) if (e.recurrenceId) {
    const tz = resolveZone(e.recurrenceTz, defaultTz);
    const k = e.recurrenceId.allDay ? dateStr(e.recurrenceId) : String(e.recurrenceId.utc ? wallMs(e.recurrenceId) : wallToUtc(e.recurrenceId, tz));
    overridden.add(e.uid + "|" + k);
  }
  const out = [];
  for (const e of raw) {
    if (e.status === "CANCELLED") continue;
    const tz = resolveZone(e.startTz, defaultTz);
    const allDay = e.start.allDay;
    const toUtc = (w) => (w.utc ? wallMs(w) : wallToUtc(w, tz));
    let lenMs;
    if (e.end) lenMs = allDay ? wallMs(e.end) - wallMs(e.start) : toUtc(e.end) - toUtc(e.start);
    else lenMs = e.duration || (allDay ? DAY : 0);
    if (lenMs < 0) lenMs = 0;
    if (allDay && lenMs < DAY) lenMs = DAY;

    let starts;
    if (e.rrule && !e.recurrenceId) {
      const rule = parseRule(e.rrule);
      // Wall-time end of the window, padded a day for time zones.
      const windowEndWall = toMs + 2 * DAY;
      const ex = new Set(e.exdates.map((x) => (x.s.allDay || allDay ? dateStr(x.s) : String(x.s.utc ? wallMs(x.s) : wallToUtc(x.s, resolveZone(x.tz, tz))))));
      starts = [];
      for (const o of expand(e, rule, windowEndWall)) {
        const w = wallFromMs(o.ms, allDay); w.utc = !!e.start.utc;
        const key = allDay ? dateStr(w) : String(toUtc(w));
        if (o.untilUtc !== null && !allDay && toUtc(w) > o.untilUtc) continue;
        if (ex.has(key) || overridden.has(e.uid + "|" + key)) continue;
        starts.push(w);
      }
    } else {
      starts = [e.start];
    }

    for (const w of starts) {
      if (allDay) {
        const sMs = wallMs(w), eMs = sMs + Math.round(lenMs / DAY) * DAY;
        // compare all-day events against the window in the default zone's days
        const fromDay = Date.parse(dateInZone(fromMs, defaultTz) + "T00:00:00Z");
        const toDay = Date.parse(dateInZone(toMs - 1, defaultTz) + "T00:00:00Z") + DAY;
        if (eMs <= fromDay || sMs >= toDay) continue;
        out.push({ uid: e.uid, title: e.title || "(no title)", location: e.location || "", description: e.description || "",
          allDay: true, start: new Date(sMs).toISOString().slice(0, 10), end: new Date(eMs).toISOString().slice(0, 10) });
      } else {
        const sUtc = toUtc(w), eUtc = sUtc + lenMs;
        if (eUtc <= fromMs || sUtc >= toMs) {
          if (!(lenMs === 0 && sUtc >= fromMs && sUtc < toMs)) continue;
        }
        out.push({ uid: e.uid, title: e.title || "(no title)", location: e.location || "", description: e.description || "",
          allDay: false, start: new Date(sUtc).toISOString(), end: new Date(eUtc).toISOString() });
      }
    }
  }
  out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return out;
}

// "Name = https://..." lines (or webcal://) -> [{ name, url }]
export function parseCalendarList(text) {
  return String(text || "").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l, i) => {
    const eq = l.search(/=\s*(webcals?|https?):\/\//i);
    const name = eq > 0 ? l.slice(0, eq).trim() : "Calendar " + (i + 1);
    let url = (eq > 0 ? l.slice(eq + 1) : l).trim();
    url = url.replace(/^webcals?:\/\//i, "https://");
    return { name, url };
  }).filter((c) => /^https:\/\//i.test(c.url));
}
