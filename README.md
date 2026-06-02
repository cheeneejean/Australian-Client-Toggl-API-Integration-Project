# 🕐 Australian Client Toggl API Integration Project

> Real-time Toggl time tracking data → Google Sheets via Google Apps Script

[![Platform](https://img.shields.io/badge/Platform-Google%20Apps%20Script-4285F4?style=flat-square&logo=google)](https://script.google.com)
[![API](https://img.shields.io/badge/API-Toggl%20Reports%20v3-E57CD8?style=flat-square)](https://engineering.toggl.com/docs/track/reports/detailed_reports/)
[![Version](https://img.shields.io/badge/Version-6.0-brightgreen?style=flat-square)]()
[![Maintained by](https://img.shields.io/badge/Maintained%20by-Cheen-orange?style=flat-square)]()

---

## 📋 Table of Contents

- [Overview](#overview)
- [Features](#features)
- [How It Works](#how-it-works)
- [Prerequisites](#prerequisites)
- [Setup & Installation](#setup--installation)
- [Configuration](#configuration)
- [Script Reference](#script-reference)
- [Output Sheet Structure](#output-sheet-structure)
- [Pagination & API Details](#pagination--api-details)
- [Error Reference](#error-reference)
- [Troubleshooting](#troubleshooting)
- [Version History](#version-history)
- [Author](#author)

---

## Overview

This Google Apps Script integration automatically pulls **all team members' time entries** from Toggl Track into a Google Sheet — identical to what you'd get by manually downloading a Toggl Detailed Report CSV — but **fully automated and real-time**.

Instead of manually exporting a CSV from Toggl every day, this script runs on a timer (every 2 hours by default), clears the sheet, and rewrites it with fresh data from **May 1, 2026 through today**.

```
Toggl Track (all team members)
        ↓  Reports API v3  (enrich_response: true)
Google Apps Script
        ↓  deduplicate → batch write
Google Sheets  ·  "May 2026 Hours" tab
```

---

## Features

- ✅ Pulls **all team members** — not just the API token owner
- ✅ Date range: **May 1, 2026 → today** (end date updates automatically)
- ✅ **Full pagination** — fetches every page via `X-Next-ID` / `X-Next-Row-Number` headers
- ✅ **Deduplication** — removes any page-boundary repeats before writing
- ✅ Output matches the **Toggl CSV export columns** exactly
- ✅ **Timeout-safe** — banding instead of row-by-row formatting loops; single `setValues()` batch write
- ✅ **Empty project highlighting** — cells with no project assigned are flagged in orange
- ✅ **Auto-refreshes** every 2 hours via a time-based Apps Script trigger
- ✅ Manual **⏱ Toggl Sync** menu in the Google Sheets toolbar
- ✅ Safe to run from **trigger context** — no `getUi()` crash errors
- ✅ Built-in **logging** with `📋 View Logs` menu item

---

## How It Works

```
┌─────────────────────────────────────────────────────────────────┐
│  1. updateAllSheets() fires (2-hr trigger or manual)            │
│                                                                 │
│  2. fetchDetailedReport()                                       │
│     └─ POST /reports/api/v3/workspace/{id}/search/time_entries  │
│     └─ enrich_response: true  →  project, username, tags        │
│     └─ paginate via X-Next-ID + X-Next-Row-Number headers       │
│     └─ collect all entries across all pages                     │
│                                                                 │
│  3. deduplicateEntries()                                        │
│     └─ key: Member + Start date + Start time + Stop time        │
│     └─ removes any page-boundary duplicates                     │
│                                                                 │
│  4. writeEntriesToSheet()                                       │
│     └─ clear sheet                                              │
│     └─ batch-write header + all rows in one setValues() call    │
│     └─ apply banding, borders, column widths, freeze, filter    │
│     └─ highlight empty Project cells in orange                  │
│     └─ stamp "Last synced" timestamp                            │
└─────────────────────────────────────────────────────────────────┘
```

---

## Prerequisites

| Requirement | Details |
|---|---|
| Google Account | With access to Google Sheets + Apps Script |
| Toggl Track Account | With **Reports access** (Starter plan or above) |
| Toggl API Token | Toggl → Profile Settings → API Token |
| Toggl Workspace ID | From the URL: `track.toggl.com/workspaces/{ID}/settings` |

> ⚠️ The Toggl Reports API requires at least a **Starter** plan. Free plan returns `402 Payment Required`.

---

## Setup & Installation

### Step 1 — Open Apps Script

1. Open your Google Sheet
2. Click **Extensions → Apps Script**
3. Delete all existing code

### Step 2 — Paste the script

Copy the full contents of `toggl_sync.gs` and paste it into the editor.

### Step 3 — Configure credentials

Edit the `CONFIG` block at the top:

```javascript
var CONFIG = {
  TOGGL_API_TOKEN:        "your_token_here",   // ← from Toggl Profile Settings
  TOGGL_WORKSPACE_ID:     "2362332",           // ← from workspace settings URL
  START_DATE:             "2026-05-01",
  REFRESH_INTERVAL_HOURS: 2,
  SHEET_NAME:             "May 2026 Hours",    // ← must match your tab name exactly
};
```

### Step 4 — Enable the manifest (appsscript.json)

1. In the Apps Script editor, click **Project Settings** (gear icon)
2. Check **"Show 'appsscript.json' manifest file in editor"**
3. Click on `appsscript.json` in the file list
4. Replace its contents with the `appsscript.json` file from this repo
5. Update `"timeZone"` if your workspace isn't in `Australia/Sydney`

### Step 5 — Save and run

1. Click **Save** (`Ctrl+S` / `Cmd+S`)
2. Select `updateAllSheets` in the function dropdown → click **▶ Run**
3. Authorize when prompted (needs Sheets + external URL access)
4. Check the **Execution log** — you'll see pages being fetched and a final row count

### Step 6 — Enable auto-refresh

1. Select `setupTrigger` in the function dropdown → click **▶ Run**  
   _or_ use the sheet menu: **⏱ Toggl Sync → ⚙️ Setup Auto-Refresh**
2. A confirmation dialog will appear
3. The script now syncs automatically every **2 hours**

---

## Configuration

| Key | Type | Description |
|---|---|---|
| `TOGGL_API_TOKEN` | `string` | Your personal Toggl API token. **Keep this private.** |
| `TOGGL_WORKSPACE_ID` | `string` | Numeric ID of your Toggl workspace. |
| `START_DATE` | `string` | Fixed start date (`yyyy-MM-dd`). End date is always today. |
| `REFRESH_INTERVAL_HOURS` | `number` | Auto-trigger cadence in hours. Min: 1, recommended: 2. |
| `SHEET_NAME` | `string` | Exact tab name in your Google Sheet. Case-sensitive. |

> 🔒 **Security tip:** For production use, store the token in the Properties Service rather than hardcoded:
> ```javascript
> // Store once (run manually):
> PropertiesService.getScriptProperties().setProperty('TOGGL_API_TOKEN', 'your_token');
>
> // Read in script (replace hardcoded token):
> var CONFIG = {
>   TOGGL_API_TOKEN: PropertiesService.getScriptProperties().getProperty('TOGGL_API_TOKEN'),
>   ...
> };
> ```

---

## Script Reference

### `updateAllSheets()`
Main entry point. Orchestrates: fetch → deduplicate → write → format.
Called by the 2-hour trigger and the manual menu.

### `fetchDetailedReport(workspaceId, startDate, endDate)`
Calls Toggl Reports API v3 with `enrich_response: true` and full pagination.
Returns a flat array of row arrays ready to write.

### `deduplicateEntries(entries)`
Removes rows with identical `Member + Start date + Start time + Stop time`.
Guards against API page-boundary repeats.

### `writeEntriesToSheet(sheet, entries)`
Clears the sheet, deduplicates, batch-writes everything in two `setValues()` calls, then applies all formatting using banding (not row loops). Returns the unique row count.

### `highlightEmptyProjects(sheet, entries)`
Scans the Project column and highlights any blank / "No Project" cells in orange (`#FFF3E0`) so unassigned entries are immediately visible.

### `callTogglApi(url, method, payload)`
Low-level API wrapper. Returns `{ data, headers }`. Handles all HTTP error codes with descriptive messages.

### `setupTrigger()`
Removes existing `updateAllSheets` triggers and creates a fresh one at `REFRESH_INTERVAL_HOURS`. Run once only.

### `removeTrigger()`
Deletes all `updateAllSheets` triggers.

### `checkTriggerStatus()`
Shows an alert confirming whether auto-sync is active.

### `onOpen()`
Adds the **⏱ Toggl Sync** menu to the toolbar. Runs automatically on sheet open.

### `showLogs()`
Displays the last 40 log lines in a dialog. Essential for debugging silent trigger runs.

---

## Output Sheet Structure

| Col | Header | Example |
|---|---|---|
| A | Description | `B2G1` |
| B | Billable | `Yes` / `No` |
| C | Duration | `0:42:45` |
| D | Member | `Jane Smith` |
| E | Email | `jane@company.com.au` |
| F | Project | `Client Name - Service` · _orange if blank_ |
| G | Tags | `-` |
| H | Start date | `2026-05-08` |
| I | Start time | `13:37:29` |
| J | Stop date | `2026-05-08` |
| K | Stop time | `14:20:14` |

> **Note on empty Email column:** The Toggl Reports API `enrich_response` endpoint groups entries by project and does not return individual email addresses in the grouped payload. The email column is intentionally left blank. If you need emails, they must be maintained separately (e.g., a lookup table on another sheet).

> **Note on empty Project cells:** Entries highlighted in orange have no project assigned in Toggl. This is a data-entry issue — team members should assign a project when logging time.

---

## Pagination & API Details

**Endpoint:**
```
POST https://api.track.toggl.com/reports/api/v3/workspace/{workspace_id}/search/time_entries
```

**Auth:** HTTP Basic — API token as username, literal string `api_token` as password.

**Request body:**
```json
{
  "start_date":      "2026-05-01",
  "end_date":        "2026-06-03",
  "order_by":        "date",
  "order_dir":       "desc",
  "page_size":       200,
  "enrich_response": true
}
```

**Pagination:** Header-based cursors (not page numbers):

| Header | Description |
|---|---|
| `X-Next-Row-Number` | Pass as `first_row_number` in next request |
| `X-Next-ID` | Pass as `first_id` in next request |

When both headers are absent, you have reached the last page.

**Rate limits (Starter plan):** 240 requests/hour per user per organisation.

---

## Error Reference

| Code | Meaning | Fix |
|---|---|---|
| `400 Bad Request` | Invalid date format or parameter | Ensure dates are `yyyy-MM-dd` |
| `402 Payment Required` | Workspace plan too low | Upgrade to Toggl Starter or above |
| `403 Forbidden` | Bad API token | Re-copy from Toggl Profile Settings |
| `404 Not Found` | Wrong endpoint or Workspace ID | Check `TOGGL_WORKSPACE_ID` |
| `429 Too Many Requests` | Rate limit hit | Wait ~1 minute and retry |
| `Cannot call getUi()` | Script ran from trigger (headless) | Expected — `safeAlert()` handles this silently |

---

## Troubleshooting

**Sheet is empty after running**
- Apps Script → **Executions** → check for red errors
- Run `showLogs()` from the menu or function dropdown
- Confirm `SHEET_NAME` matches your tab exactly (case-sensitive)

**"No data returned from Toggl"**
- Verify `TOGGL_WORKSPACE_ID` in the URL at `track.toggl.com/workspaces/{ID}/settings`
- Check the API token hasn't been regenerated in Toggl
- Confirm the date range contains actual time entries

**Seeing only your own entries, not the full team**
- Must use the Reports API endpoint (`/reports/api/v3/…`) not the personal one (`/api/v9/me/…`)
- The token owner needs **admin or member access** in the workspace

**Trigger not running automatically**
- Apps Script → **Triggers** (clock icon) → check if trigger exists
- If missing, run `setupTrigger()` again
- Check **Executions** for failed trigger runs

**Execution timeout**
- This version uses banding + a single `setValues()` batch — should not time out for typical dataset sizes
- If you have >5,000 entries, consider narrowing `START_DATE` to a more recent month

---

## Version History

| Version | Date | Changes |
|---|---|---|
| v6.0 | June 2026 | Merged v4 + v5; added `deduplicateEntries()`; `highlightEmptyProjects()` in orange; `removeTrigger()` + `checkTriggerStatus()` menu items; `appsscript.json` with 2-hr trigger config and OAuth scopes; `safeAlert()` for trigger-context safety; `secondsToHms()` helper; full inline column comments |
| v5.0 | June 2026 | Confirmed `/search/time_entries` endpoint; pagination via `X-Next-ID` / `X-Next-Row-Number` headers; `enrich_response: true` for full field data |
| v4.0 | June 2026 | Timeout fix — replaced row-by-row formatting loop with `applyRowBanding()`; single `setValues()` batch write; `SpreadsheetApp.flush()` once at end |
| v3.0 | June 2026 | `safeAlert` wrapper; fixed date format; correct Reports API v3 endpoint |
| v2.0 | June 2026 | Pagination; switched from personal to workspace-level API |
| v1.0 | May 2026 | Initial build |

---

## Author

**Cheen**  
📧 [cj.ronquillo09@gmail.com](mailto:cj.ronquillo09@gmail.com)

---

> **Security note:** Never commit your `TOGGL_API_TOKEN` to a public repository. Use the [Apps Script Properties Service](https://developers.google.com/apps-script/guides/properties) to store secrets securely — see the [Configuration](#configuration) section above.
