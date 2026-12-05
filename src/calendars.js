// Reads your calendar links (the CALENDARS secret) and returns events.
import { eventsBetween, parseCalendarList } from "./ics.js";

const CACHE_SECONDS = 600; // fetch each calendar at most every 10 minutes

export function calendars(env) {
  return parseCalendarList(env.CALENDARS);
}

export function zone(env) {
  return env.TIMEZONE || "America/New_York";
}

async function fetchFeed(url) {
  const r = await fetch(url, {
    headers: { "User-Agent": "kitchen-display-starter", Accept: "text/calendar, */*" },
    cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true },
    redirect: "follow",
  });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const text = await r.text();
  if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 2000))) throw new Error("not a calendar feed");
  return text;
}

// Events from every calendar that overlap [fromMs, toMs).
export async function loadEvents(env, fromMs, toMs) {
  const cals = calendars(env);
  const tz = zone(env);
  const results = await Promise.all(cals.map(async (c, i) => {
    try {
      const text = await fetchFeed(c.url);
      return { ok: true, events: eventsBetween(text, fromMs, toMs, tz).map((e) => Object.assign({ cal: i, calendar: c.name }, e)) };
    } catch (e) {
      console.log("calendar failed:", c.name, e && e.message);
      return { ok: false, events: [] };
    }
  }));
  const events = [].concat(...results.map((r) => r.events));
  events.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return {
    calendars: cals.map((c) => c.name),
    failed: cals.filter((_, i) => !results[i].ok).map((c) => c.name),
    events,
  };
}

