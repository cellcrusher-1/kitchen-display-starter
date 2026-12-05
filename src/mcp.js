// A read-only calendar connector for Claude (MCP over "streamable HTTP").
// Claude sends JSON-RPC messages here; this answers with JSON.
// Three tools: list_calendars, get_events, search_events. No writes.
import { calendars, loadEvents, zone } from "./calendars.js";
import { dateInZone, wallToUtc } from "./ics.js";

const SERVER = { name: "kitchen-calendar", version: "1.0.0" };
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const DAY = 86400000;

const TOOLS = [
  {
    name: "list_calendars",
    description: "List the calendars this connector can read (names only).",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_events",
    description: "Events between two dates (inclusive), in the household's time zone. Dates are YYYY-MM-DD. Defaults to today through 7 days from now. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        start_date: { type: "string", description: "First day, YYYY-MM-DD (default today)" },
        end_date: { type: "string", description: "Last day, YYYY-MM-DD (default 7 days after start_date, at most 45 days)" },
        calendar: { type: "string", description: "Only this calendar (name from list_calendars)" },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "search_events",
    description: "Find events whose title, place or notes contain some words. Looks from days_back days ago to days_ahead days ahead (defaults 0 and 60, at most 45 each way). Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words to look for, e.g. 'dentist'" },
        days_ahead: { type: "number" },
        days_back: { type: "number" },
      },
      required: ["query"],
    },
    annotations: { readOnlyHint: true },
  },
];

const ok = (id, result) => ({ jsonrpc: "2.0", id, result });
const fail = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
const text = (obj) => ({ content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 1) }] });
const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * DAY).toISOString().slice(0, 10);
const startOf = (d, tz) => wallToUtc({ y: +d.slice(0, 4), m: +d.slice(5, 7), d: +d.slice(8, 10), h: 0, mi: 0, s: 0 }, tz);

function shape(e, tz) {
  const fmt = (iso) => new Date(iso).toLocaleString("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const out = { calendar: e.calendar, title: e.title };
  if (e.allDay) { out.all_day = true; out.date = e.start; if (addDays(e.start, 1) !== e.end) out.last_day = addDays(e.end, -1); }
  else { out.starts = fmt(e.start); out.ends = fmt(e.end); }
  if (e.location) out.location = e.location;
  if (e.description) out.notes = e.description.slice(0, 500);
  return out;
}

async function callTool(name, args, env) {
  const tz = zone(env);
  const today = dateInZone(Date.now(), tz);
  if (name === "list_calendars") return text({ time_zone: tz, calendars: calendars(env).map((c) => c.name) });

  if (name === "get_events") {
    const start = isDate(args.start_date) ? args.start_date : today;
    let end = isDate(args.end_date) ? args.end_date : addDays(start, 7);
    if (end < start) return text("end_date is before start_date.");
    if (Date.parse(end) - Date.parse(start) > 45 * DAY) end = addDays(start, 45);
    const data = await loadEvents(env, startOf(start, tz), startOf(addDays(end, 1), tz));
    let events = data.events;
    if (args.calendar) events = events.filter((e) => e.calendar.toLowerCase() === String(args.calendar).toLowerCase());
    return text({ time_zone: tz, from: start, to: end, could_not_read: data.failed, events: events.map((e) => shape(e, tz)) });
  }

  if (name === "search_events") {
    const q = String(args.query || "").toLowerCase().split(/\s+/).filter(Boolean);
    if (!q.length) return text("Give some words to search for.");
    const ahead = Math.min(45, Math.max(0, Number(args.days_ahead) || 60));
    const back = Math.min(45, Math.max(0, Number(args.days_back) || 0));
    const data = await loadEvents(env, startOf(addDays(today, -back), tz), startOf(addDays(today, ahead + 1), tz));
    const hits = data.events.filter((e) => {
      const hay = (e.title + " " + e.location + " " + e.description).toLowerCase();
      return q.every((w) => hay.includes(w));
    });
    return text({ time_zone: tz, searched: addDays(today, -back) + " to " + addDays(today, ahead), could_not_read: data.failed, events: hits.map((e) => shape(e, tz)) });
  }
  return null;
}

async function handleOne(msg, env) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return fail(msg && msg.id !== undefined ? msg.id : null, -32600, "Invalid request");
  const id = msg.id;
  const isNote = id === undefined || id === null;
  switch (msg.method) {
    case "initialize": {
      const asked = msg.params && msg.params.protocolVersion;
      return ok(id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions: "Read-only access to the household calendars. Use list_calendars, get_events and search_events. This connector cannot add, change or delete events.",
      });
    }
    case "ping": return ok(id, {});
    case "tools/list": return ok(id, { tools: TOOLS });
    case "tools/call": {
      const p = msg.params || {};
      try {
        const r = await callTool(p.name, p.arguments || {}, env);
        return r ? ok(id, r) : fail(id, -32602, "Unknown tool: " + p.name);
      } catch (e) {
        return ok(id, { isError: true, content: [{ type: "text", text: "Couldn't read the calendars just now: " + (e && e.message) }] });
      }
    }
    default:
      if (isNote) return null; // notifications (e.g. notifications/initialized) get no answer
      return fail(id, -32601, "Method not found: " + msg.method);
  }
}

export async function handleMcp(request, env) {
  if (request.method === "GET") return new Response("This connector answers POST requests only.", { status: 405, headers: { Allow: "POST" } });
  if (request.method === "DELETE") return new Response(null, { status: 204 });
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  let body;
  try { body = await request.json(); } catch (_) {
    return Response.json(fail(null, -32700, "Parse error"), { status: 400 });
  }
  const batch = Array.isArray(body);
  const answers = (await Promise.all((batch ? body : [body]).map((m) => handleOne(m, env)))).filter(Boolean);
  if (!answers.length) return new Response(null, { status: 202 });
  return Response.json(batch ? answers : answers[0], { headers: { "Cache-Control": "no-store" } });
}
