/* Kitchen display. Plain JavaScript for older iPad Safari (iPadOS 12+).
   Clock, this week's calendar (today first), weather, and a kitchen timer.
   Read-only: nothing on this screen can change a calendar. */
(function () {
  "use strict";
  var C = window.KITCHEN_CONFIG || {};
  var $ = function (s) { return document.querySelector(s); };
  var DAY = 86400000;
  var CAL_EVERY = 10 * 60000, WEATHER_EVERY = 30 * 60000, STALE_AFTER = 45 * 60000;
  var TIMER_START = Math.max(1, +C.timerStartMinutes || 20), TIMER_MAX = 180;
  var colors = C.calendarColors && C.calendarColors.length ? C.calendarColors : ["#5b9dff", "#ffa64d", "#e3e3e3"];
  var data = null, lastOk = 0, weather = null, wakeUntil = 0;

  document.title = C.title || "Kitchen";

  // The optional key: ?key=... once, then remembered on this iPad.
  var key = "";
  try {
    var m = location.search.match(/[?&]key=([^&]+)/);
    if (m) { key = decodeURIComponent(m[1]); localStorage.setItem("kitchen-key", key); history.replaceState(null, "", "/"); }
    else key = localStorage.getItem("kitchen-key") || "";
  } catch (_) { /* private browsing */ }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function midnight(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function time(d) {
    if (C.clock24) return pad(d.getHours()) + ":" + pad(d.getMinutes());
    var h = d.getHours() % 12 || 12;
    return h + ":" + pad(d.getMinutes()) + (d.getHours() < 12 ? " AM" : " PM");
  }
  var WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], WDL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  /* ---------- calendar ---------- */
  function loadCalendar() {
    var from = midnight(new Date()), to = addDays(from, 7);
    var url = "/api/events?from=" + encodeURIComponent(from.toISOString()) + "&to=" + encodeURIComponent(to.toISOString()) + (key ? "&key=" + encodeURIComponent(key) : "");
    return fetch(url, { cache: "no-store" }).then(function (r) {
      if (r.status === 401) { $("#out").hidden = false; throw new Error("key"); }
      return r.json().then(function (j) {
        if (j.error === "no-calendars") { data = { calendars: [], events: [], failed: [], none: true }; lastOk = Date.now(); render(); return; }
        if (!r.ok) throw new Error(j.error || r.status);
        $("#out").hidden = true;
        data = j; lastOk = Date.now(); render();
      });
    }).catch(function () { drawStale(); });
  }

  function evStartsOn(e) { return e.allDay ? e.start : ymd(new Date(e.start)); }

  function render() {
    if (!data) return;
    var now = new Date(), today = midnight(now), h = "";
    for (var i = 0; i < 7; i++) {
      var day = addDays(today, i), ds = ymd(day);
      var name = i === 0 ? "Today" : i === 1 ? "Tomorrow" : WDL[day.getDay()];
      var list = data.events.filter(function (e) {
        if (e.allDay) return e.start <= ds && e.end > ds;
        var s = new Date(e.start), en = new Date(e.end);
        return evStartsOn(e) === ds || (s < day && en > day); // starts today, or runs into today
      });
      list.sort(function (a, b) { return (a.allDay === b.allDay) ? (a.start < b.start ? -1 : 1) : (a.allDay ? -1 : 1); });
      var rows = list.map(function (e) {
        var c = colors[e.cal % colors.length];
        var past = !e.allDay && new Date(e.end) < now && i === 0;
        var t = e.allDay ? "All day" : (evStartsOn(e) === ds ? time(new Date(e.start)) : "Continues");
        return '<div class="ev' + (e.allDay ? " allday" : "") + (past ? " past" : "") + '" style="border-left-color:' + esc(c) + '">' +
          '<span class="t">' + esc(t) + '</span><span class="ti">' + esc(e.title) + "</span></div>";
      }).join("");
      var wx = weatherFor(ds);
      h += '<div class="wcol' + (i === 0 ? " today" : "") + '"><div class="wh">' + esc(name) +
        "<small>" + WD[day.getDay()] + " " + MON[day.getMonth()] + " " + day.getDate() + (wx ? " · " + wx : "") + "</small></div>" +
        '<div class="wlist">' + (rows || '<div class="none">Nothing on the calendar</div>') + "</div></div>";
    }
    $("#wgrid").innerHTML = h;
    var legend = (data.calendars || []).map(function (n, i) {
      return '<span class="key"><i class="sw" style="background:' + esc(colors[i % colors.length]) + '"></i>' + esc(n) + "</span>";
    }).join("");
    if (data.none) legend = '<span class="key">No calendars yet. Add your calendar links to the Worker\'s CALENDARS secret.</span>';
    $("#legend").innerHTML = legend + '<span class="muted">Swipe up on a day to see more. Tap Timer for a kitchen timer. Nothing else can be changed here.</span>';
    drawStale();
  }

  function drawStale() {
    var msg = "";
    if (lastOk && Date.now() - lastOk > STALE_AFTER) msg = "Can't reach the calendar. Last updated at " + time(new Date(lastOk)) + ".";
    else if (!lastOk && data === null) msg = "";
    if (data && data.failed && data.failed.length) msg = (msg ? msg + " " : "") + "Couldn't read: " + data.failed.join(", ") + ".";
    $("#stale").textContent = msg;
    $("#stale").hidden = !msg;
  }

  /* ---------- weather (Open-Meteo: free, no key) ---------- */
  var WX = { 0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Cloudy", 45: "Fog", 48: "Fog", 51: "Drizzle", 53: "Drizzle", 55: "Drizzle",
    56: "Freezing drizzle", 57: "Freezing drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain",
    71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains", 80: "Showers", 81: "Showers", 82: "Heavy showers",
    85: "Snow showers", 86: "Snow showers", 95: "Thunderstorms", 96: "Thunderstorms", 99: "Thunderstorms" };
  function deg(n) { return Math.round(n) + "°"; }

  function place() {
    if (C.latitude != null && C.longitude != null) return Promise.resolve({ lat: C.latitude, lon: C.longitude, name: C.city || "" });
    if (!C.city || C.city === "YOUR TOWN") return Promise.reject(new Error("no city"));
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem("kitchen-place") || "null"); } catch (_) { cached = null; }
    if (cached && cached.city === C.city) return Promise.resolve(cached);
    var q = String(C.city).split(",")[0].trim();
    return fetch("https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=" + encodeURIComponent(q))
      .then(function (r) { return r.json(); }).then(function (j) {
        var p = j.results && j.results[0];
        if (!p) throw new Error("town not found");
        var v = { city: C.city, lat: p.latitude, lon: p.longitude, name: p.name };
        try { localStorage.setItem("kitchen-place", JSON.stringify(v)); } catch (_) { /* fine */ }
        return v;
      });
  }

  function loadWeather() {
    return place().then(function (p) {
      var u = "https://api.open-meteo.com/v1/forecast?latitude=" + p.lat + "&longitude=" + p.lon +
        "&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max" +
        "&timezone=auto&forecast_days=7&temperature_unit=" + (C.units === "celsius" ? "celsius" : "fahrenheit");
      return fetch(u).then(function (r) { return r.json(); });
    }).then(function (j) {
      if (!j || !j.daily) throw new Error("no forecast");
      weather = j; drawWeather(); render();
    }).catch(function (e) {
      if (!weather) $("#weather").innerHTML = '<small>' + (e && e.message === "no city" ? "Add your town in config.js for weather" : "Weather unavailable") + "</small>";
    });
  }

  function weatherFor(ds) {
    if (!weather) return "";
    var i = weather.daily.time.indexOf(ds);
    if (i < 0) return "";
    return deg(weather.daily.temperature_2m_max[i]) + "/" + deg(weather.daily.temperature_2m_min[i]);
  }

  function drawWeather() {
    if (!weather) return;
    var d = weather.daily, cur = weather.current || {};
    var rain = d.precipitation_probability_max && d.precipitation_probability_max[0];
    $("#weather").innerHTML = (cur.temperature_2m != null ? deg(cur.temperature_2m) + " " : "") + esc(WX[cur.weather_code] || WX[d.weather_code[0]] || "") +
      "<small>High " + deg(d.temperature_2m_max[0]) + ", low " + deg(d.temperature_2m_min[0]) + (rain != null ? ", " + rain + "% chance of rain or snow" : "") + "</small>";
  }

  /* ---------- timer (kept on this iPad only) ---------- */
  var timerOpen = false, timerMin = TIMER_START, timerEnd = 0, ringing = false, ringIv = 0, audio = null;
  function step(min, dir) {
    if (dir > 0) return Math.min(TIMER_MAX, min < 10 ? min + 1 : min - (min % 5) + 5);
    if (min <= 10) return Math.max(1, min - 1);
    return min % 5 ? min - (min % 5) : min - 5;
  }
  function fmtLeft(ms) {
    var t = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return h ? h + ":" + pad(m) + ":" + pad(s) : m + ":" + pad(s);
  }
  function saveTimer() { try { if (timerEnd) localStorage.setItem("kitchen-timer", String(timerEnd)); else localStorage.removeItem("kitchen-timer"); } catch (_) { /* fine */ } }
  function loadTimer() {
    var end = 0;
    try { end = +localStorage.getItem("kitchen-timer") || 0; } catch (_) { end = 0; }
    if (end && Date.now() - end < 30 * 60000) timerEnd = end; else { timerEnd = 0; saveTimer(); }
  }
  function unlockAudio() {
    try {
      if (!audio) { var A = window.AudioContext || window.webkitAudioContext; if (!A) return; audio = new A(); }
      if (audio.state === "suspended") audio.resume();
      var b = audio.createBuffer(1, 1, 22050), src = audio.createBufferSource();
      src.buffer = b; src.connect(audio.destination); src.start(0); // Safari plays sound only after a tap
    } catch (_) { /* no sound; it still flashes */ }
  }
  function beep() {
    if (!audio) return;
    try {
      var t = audio.currentTime;
      [0, 0.25].forEach(function (at) {
        var o = audio.createOscillator(), g = audio.createGain();
        o.type = "square"; o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, t + at);
        g.gain.exponentialRampToValueAtTime(0.35, t + at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.18);
        o.connect(g); g.connect(audio.destination); o.start(t + at); o.stop(t + at + 0.2);
      });
    } catch (_) { /* no sound */ }
  }
  function startRing() {
    ringing = true; $("#ring").hidden = false; var n = 0; beep();
    ringIv = setInterval(function () { n++; $("#ring").classList.toggle("flash"); if (n % 2 === 0) beep(); }, 500);
  }
  function stopRing() {
    ringing = false; clearInterval(ringIv); ringIv = 0;
    $("#ring").hidden = true; $("#ring").classList.remove("flash");
    timerEnd = 0; saveTimer(); drawTimer();
  }
  function openTimer() { if (!timerEnd) timerMin = TIMER_START; timerOpen = true; $("#timer").hidden = false; drawTimer(); }
  function closeTimer() { timerOpen = false; $("#timer").hidden = true; drawTimer(); }
  function drawTimer() {
    var running = timerEnd > 0 && !ringing, left = running ? fmtLeft(timerEnd - Date.now()) : "";
    var btn = $("#timerbtn");
    btn.textContent = running ? "Timer " + left : "Timer";
    btn.className = "timerbtn" + (running ? " on" : "");
    if (!timerOpen) return;
    $("#timerleft").textContent = running ? left : fmtLeft(timerMin * 60000);
    $("#timerminus").hidden = running; $("#timerplus").hidden = running;
    $("#timerstart").hidden = running; $("#timerstop").hidden = !running;
    $("#timerminus").disabled = timerMin <= 1; $("#timerplus").disabled = timerMin >= TIMER_MAX;
    $("#timerhint").textContent = running ? "Counting down. It rings and flashes at zero, even overnight." : "Set the time with − and +, then tap Start.";
  }

  /* ---------- night ---------- */
  function mins(s) { var m = /^(\d{1,2}):(\d{2})$/.exec(s || ""); return m ? +m[1] * 60 + +m[2] : null; }
  function isNight(d) {
    var a = mins(C.nightStart), b = mins(C.nightEnd);
    if (a === null || b === null || a === b) return false;
    var n = d.getHours() * 60 + d.getMinutes();
    return a < b ? n >= a && n < b : n >= a || n < b;
  }

  /* ---------- the loop ---------- */
  var lastDay = "", reloadedAt = Date.now(), wasNight = false;
  // Every day column back to its first event (after the night screen).
  function scrollDaysToTop() {
    var lists = document.querySelectorAll(".wlist");
    for (var i = 0; i < lists.length; i++) lists[i].scrollTop = 0;
  }
  function tick() {
    var now = new Date();
    $("#clock").textContent = time(now).replace(/ (AM|PM)$/, "");
    $("#date").textContent = WD[now.getDay()] + ", " + MON[now.getMonth()] + " " + now.getDate();
    var night = isNight(now) && Date.now() > wakeUntil && !timerOpen && !ringing;
    if (night !== wasNight) { wasNight = night; scrollDaysToTop(); }
    $("#night").hidden = !night;
    if (night) $("#nclock").textContent = time(now);
    if (timerEnd && !ringing && Date.now() >= timerEnd) startRing();
    drawTimer();
    if (ymd(now) !== lastDay) { lastDay = ymd(now); render(); }
    // Fresh start once a day (3:00 AM) so the old iPad never gets sluggish.
    if (now.getHours() === 3 && now.getMinutes() === 0 && Date.now() - reloadedAt > 3600000 && !timerEnd) location.reload();
  }

  function start() {
    loadTimer();
    document.addEventListener("click", function (ev) {
      unlockAudio();
      if (ringing) { ev.preventDefault(); stopRing(); return; }
      if (!$("#night").hidden) { wakeUntil = Date.now() + 60000; tick(); }
    }, true);
    $("#timerbtn").addEventListener("click", openTimer);
    $("#timerclose").addEventListener("click", closeTimer);
    $("#timer").addEventListener("click", function (ev) { if (ev.target.id === "timer") closeTimer(); });
    $("#timerminus").addEventListener("click", function () { timerMin = step(timerMin, -1); drawTimer(); });
    $("#timerplus").addEventListener("click", function () { timerMin = step(timerMin, 1); drawTimer(); });
    $("#timerstart").addEventListener("click", function () { timerEnd = Date.now() + timerMin * 60000; saveTimer(); drawTimer(); });
    $("#timerstop").addEventListener("click", function () { timerEnd = 0; saveTimer(); drawTimer(); });
    tick(); setInterval(tick, 1000);
    loadCalendar(); setInterval(loadCalendar, CAL_EVERY);
    loadWeather(); setInterval(loadWeather, WEATHER_EVERY);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) { loadCalendar(); loadWeather(); } });
  }
  start();
})();
