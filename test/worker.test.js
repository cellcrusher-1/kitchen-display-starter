import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

const ICS = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:1\r\nSUMMARY:Dentist\r\nLOCATION:Main St\r\nDTSTART:20261208T170000Z\r\nDTEND:20261208T180000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
globalThis.fetch = async () => new Response(ICS, { status: 200 });
const env = { CALENDARS: "Family = https://example.com/a.ics", MCP_KEY: "k123", ACCESS_KEY: "pagekey", TIMEZONE: "America/New_York",
  ASSETS: { fetch: async () => new Response("page") } };
const call = (path, init) => worker.fetch(new Request("https://x.example" + path, init), env);
const rpc = (body) => call("/mcp/k123", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("events need the page key", async () => {
  const q = "/api/events?from=2026-12-08T05:00:00Z&to=2026-12-15T05:00:00Z";
  assert.equal((await call(q)).status, 401);
  const r = await call(q + "&key=pagekey");
  const j = await r.json();
  assert.deepEqual(j.calendars, ["Family"]);
  assert.equal(j.events[0].title, "Dentist");
});

test("mcp: wrong key is 404, tools list and call work", async () => {
  assert.equal((await call("/mcp/nope", { method: "POST", body: "{}" })).status, 404);
  const init = await (await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })).json();
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.equal((await rpc({ jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  const list = await (await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" })).json();
  assert.deepEqual(list.result.tools.map((t) => t.name), ["list_calendars", "get_events", "search_events"]);
  const got = await (await rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_events", arguments: { start_date: "2026-12-07", end_date: "2026-12-09" } } })).json();
  const body = JSON.parse(got.result.content[0].text);
  assert.equal(body.events[0].title, "Dentist");
  assert.equal(body.events[0].location, "Main St");
});

test("other paths go to the page", async () => {
  assert.equal(await (await call("/")).text(), "page");
});
