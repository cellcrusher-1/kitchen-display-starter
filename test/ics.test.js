import test from "node:test";
import assert from "node:assert/strict";
import { eventsBetween, parseCalendarList } from "../src/ics.js";

const TZ = "America/New_York";
const feed = (body) => "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" + body + "END:VCALENDAR\r\n";
const ev = (lines) => "BEGIN:VEVENT\r\n" + lines.join("\r\n") + "\r\nEND:VEVENT\r\n";
const win = (a, b) => [Date.parse(a), Date.parse(b)];

test("timed event in a named zone", () => {
  const t = feed(ev(["UID:1", "SUMMARY:Soccer", "DTSTART;TZID=America/Chicago:20261208T170000", "DTEND;TZID=America/Chicago:20261208T180000"]));
  const [a, b] = win("2026-12-08T05:00:00Z", "2026-12-09T05:00:00Z");
  const r = eventsBetween(t, a, b, TZ);
  assert.equal(r.length, 1);
  assert.equal(r[0].start, "2026-12-08T23:00:00.000Z");
});

test("Outlook Windows zone name", () => {
  const t = feed(ev(["UID:2", "SUMMARY:Call", "DTSTART;TZID=Pacific Standard Time:20260701T090000", "DTEND;TZID=Pacific Standard Time:20260701T093000"]));
  const r = eventsBetween(t, Date.parse("2026-07-01T00:00:00Z"), Date.parse("2026-07-02T00:00:00Z"), TZ);
  assert.equal(r[0].start, "2026-07-01T16:00:00.000Z"); // PDT is UTC-7
});

test("all-day event and folded lines with escapes", () => {
  const t = feed(ev(["UID:3", "SUMMARY:School\\, no cl", " asses", "DTSTART;VALUE=DATE:20261210", "DTEND;VALUE=DATE:20261212"]));
  const r = eventsBetween(t, Date.parse("2026-12-11T05:00:00Z"), Date.parse("2026-12-12T05:00:00Z"), TZ);
  assert.equal(r.length, 1);
  assert.equal(r[0].title, "School, no classes");
  assert.deepEqual([r[0].start, r[0].end, r[0].allDay], ["2026-12-10", "2026-12-12", true]);
});

test("weekly repeat with BYDAY, EXDATE and a moved occurrence across a DST change", () => {
  const t = feed(
    ev(["UID:4", "SUMMARY:Piano", "DTSTART;TZID=America/New_York:20261019T160000", "DTEND;TZID=America/New_York:20261019T163000",
      "RRULE:FREQ=WEEKLY;BYDAY=MO,WE", "EXDATE;TZID=America/New_York:20261104T160000"]) +
    ev(["UID:4", "SUMMARY:Piano (moved)", "RECURRENCE-ID;TZID=America/New_York:20261109T160000", "DTSTART;TZID=America/New_York:20261110T170000", "DTEND;TZID=America/New_York:20261110T173000"]));
  const r = eventsBetween(t, Date.parse("2026-11-02T05:00:00Z"), Date.parse("2026-11-12T05:00:00Z"), TZ);
  assert.deepEqual(r.map((e) => e.title + " " + e.start), [
    "Piano 2026-11-02T21:00:00.000Z",        // Mon, after DST ends (EST, UTC-5)
    "Piano (moved) 2026-11-10T22:00:00.000Z", // the Monday Nov 9 one, moved to Tue 5 PM
    "Piano 2026-11-11T21:00:00.000Z",
  ]); // Wed Nov 4 skipped
});

test("monthly 2nd Tuesday with COUNT, yearly birthday, cancelled event", () => {
  const t = feed(
    ev(["UID:5", "SUMMARY:Board", "DTSTART:20260113T230000Z", "DURATION:PT1H", "RRULE:FREQ=MONTHLY;BYDAY=2TU;COUNT=12"]) +
    ev(["UID:6", "SUMMARY:Birthday", "DTSTART;VALUE=DATE:20100308", "RRULE:FREQ=YEARLY"]) +
    ev(["UID:7", "SUMMARY:Gone", "STATUS:CANCELLED", "DTSTART:20261208T150000Z", "DTEND:20261208T160000Z"]));
  const r = eventsBetween(t, Date.parse("2026-12-01T05:00:00Z"), Date.parse("2027-03-10T05:00:00Z"), TZ);
  assert.deepEqual(r.map((e) => e.title + " " + e.start), ["Board 2026-12-08T23:00:00.000Z", "Birthday 2027-03-08"]);
});

test("UNTIL in UTC ends a daily repeat", () => {
  const t = feed(ev(["UID:8", "SUMMARY:Camp", "DTSTART;TZID=America/New_York:20260706T090000", "DTEND;TZID=America/New_York:20260706T150000", "RRULE:FREQ=DAILY;UNTIL=20260708T130000Z"]));
  const r = eventsBetween(t, Date.parse("2026-07-01T00:00:00Z"), Date.parse("2026-07-15T00:00:00Z"), TZ);
  assert.equal(r.length, 3);
});

test("calendar list lines", () => {
  const r = parseCalendarList("# comment\nFamily = webcal://calendar.example.com/family.ics\nWork=https://example.com/a.ics\nbad line");
  assert.deepEqual(r, [{ name: "Family", url: "https://calendar.example.com/family.ics" }, { name: "Work", url: "https://example.com/a.ics" }]);
});
