# Kitchen display starter

A calm wall display for an old iPad: a big clock, this week's calendar (today first), the weather, and a kitchen timer. It also includes a **read-only calendar connector for Claude**, so you can ask Claude "what's on the calendar Thursday?"

- Works on old iPads (iPadOS 12 and newer Safari).
- Reads iCloud, Google and Outlook calendars from their private calendar (.ics) links.
- Runs free on a Cloudflare Worker. No database, no accounts, no ads.
- Read-only everywhere: nothing here can add, change or delete an event.

![Layout: clock and weather across the top, seven day columns below, a color key with calendar names at the bottom](docs/layout.svg)

## What's in here

| Path | What it is |
|---|---|
| `public/config.js` | **Your settings**: town for weather, 12/24-hour clock, colors, timer, night dimming. |
| `public/` | The page itself (HTML, CSS, JavaScript). |
| `src/worker.js` | The Worker: serves the page, reads your calendars for it (`/api/events`), and hosts the Claude connector (`/mcp/<your key>`). |
| `src/ics.js` | A small calendar-feed reader (time zones, repeating events, skipped and moved dates). |
| `src/mcp.js` | The read-only Claude connector: `list_calendars`, `get_events`, `search_events`. |
| `wrangler.jsonc` | Cloudflare settings. Change `TIMEZONE` to yours. |

## Setup in short

1. Click **Use this template** → create a **private** copy in your GitHub account.
2. Edit `public/config.js` (your town) and `wrangler.jsonc` (`TIMEZONE`).
3. In Cloudflare: **Workers & Pages → Create → Import a repository**, pick your copy, deploy.
4. In the Worker's **Settings → Variables and Secrets**, add three **Secrets**:
   - `CALENDARS`: one calendar per line, `Name = link`, e.g. `Family = webcal://...`
   - `ACCESS_KEY`: any long made-up password. Open the page once as `https://<your-worker>/?key=<ACCESS_KEY>`; the iPad remembers it.
   - `MCP_KEY`: another long made-up password for the Claude connector.
5. On the iPad: open the page in Safari, **Share → Add to Home Screen**, set **Auto-Lock: Never**, and (optional) turn on **Guided Access**.
6. In Claude: **Settings → Connectors → Add custom connector**, URL `https://<your-worker>/mcp/<MCP_KEY>`.

The full step-by-step guide (written for non-coders, with how to get each calendar link) is shared separately as a Google Doc.

## Privacy

Your calendar links and keys live only in Cloudflare secrets, never in this code. Anyone with a calendar's private link can read that calendar, so keep the links (and your keys) to yourself. To turn everything off: delete the Worker in Cloudflare, remove the connector in Claude, and reset or unpublish the calendar links.

## Testing (optional, for coders)

```
npm install
npm test
cp .dev.vars.example .dev.vars   # add a real calendar link
npx wrangler dev
```

MIT licensed.
