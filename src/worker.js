// The kitchen display's Cloudflare Worker (free plan is plenty).
//  - Serves the page in /public.
//  - GET /api/events: reads your calendar links (the CALENDARS secret) and
//    returns the next days' events as JSON for the page. Browsers can't read
//    calendar links directly, so the Worker fetches them for the page.
//  - POST /mcp/<MCP_KEY>: a read-only calendar connector for Claude (MCP).
// Nothing here can add, change or delete a calendar event.
import { calendars, loadEvents } from "./calendars.js";
import { handleMcp } from "./mcp.js";

// Constant-time compare for the keys.
function same(a, b) {
  a = String(a || ""); b = String(b || "");
  if (!a || !b || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

const json = (obj, status) => new Response(JSON.stringify(obj), {
  status: status || 200,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/events") {
      // Optional ACCESS_KEY secret: when set, the page must be opened once as
      // https://your-worker.../?key=THE_KEY (the page remembers it).
      if (env.ACCESS_KEY && !same(url.searchParams.get("key"), env.ACCESS_KEY)) return json({ error: "key" }, 401);
      const from = Date.parse(url.searchParams.get("from") || "");
      const to = Date.parse(url.searchParams.get("to") || "");
      if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 45 * 86400000) return json({ error: "from/to" }, 400);
      if (!calendars(env).length) return json({ error: "no-calendars" }, 503);
      const data = await loadEvents(env, from, to);
      // The page only needs these fields.
      data.events = data.events.map((e) => ({ cal: e.cal, title: e.title, start: e.start, end: e.end, allDay: e.allDay, location: e.location }));
      return json(data);
    }

    if (url.pathname.startsWith("/mcp/")) {
      const key = url.pathname.slice(5).replace(/\/+$/, "");
      if (!env.MCP_KEY || !same(key, env.MCP_KEY)) return new Response("Not found", { status: 404 });
      return handleMcp(request, env);
    }

    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/mcp")) return new Response("Not found", { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
