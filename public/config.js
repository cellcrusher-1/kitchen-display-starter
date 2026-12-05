// ======================================================================
//  YOUR SETTINGS. This is the only file you need to edit for the page.
//  Your calendar links do NOT go here: they go in the Worker's secret
//  called CALENDARS (see the guide), so they never end up on GitHub.
// ======================================================================
window.KITCHEN_CONFIG = {
  // Shown in the browser tab and under the iPad home-screen icon.
  title: "Kitchen",

  // Weather. Type your town the way you'd search for it, e.g. "Spokane".
  // If the weather shows the wrong place, also fill in latitude and
  // longitude (search "<your town> latitude longitude"), e.g. 47.66 / -117.43.
  city: "YOUR TOWN",
  latitude: null,
  longitude: null,
  units: "fahrenheit",        // or "celsius"

  // Clock: false = 3:45 PM, true = 15:45
  clock24: false,

  // One color per calendar, in the same order as the CALENDARS secret.
  // Each calendar's name is always shown next to its color, so nobody has
  // to tell colors apart. Blue and orange first: easy for color blindness.
  calendarColors: ["#5b9dff", "#ffa64d", "#e3e3e3", "#c58cff", "#4fd1c5", "#ff7aa8"],

  // Kitchen timer: where a new timer starts, in minutes.
  timerStartMinutes: 20,

  // Dim the screen to a small clock overnight (24-hour times, "HH:MM").
  // Set both to "" to keep it bright all night.
  nightStart: "22:00",
  nightEnd: "05:30",
};
