/**
 * ============================================================
 *  Australian Client Toggl API Integration Project
 *  Real-time Detailed Report Sync → Google Sheets
 *
 *  Version  : 6.0
 *  Author   : Cheen (cj.ronquillo09@gmail.com)
 *  Platform : Google Apps Script (V8 runtime)
 *  Repo     : https://github.com/your-username/toggl-sheets-integration
 * ============================================================
 *
 *  WHAT IT DOES
 *  ─────────────────────────────────────────────────────────
 *  Pulls ALL team members' time entries from the Toggl Track
 *  Reports API v3 (identical to a manual CSV export) and writes
 *  them into a Google Sheet — automatically, every 2 hours.
 *
 *  QUICK SETUP
 *  ─────────────────────────────────────────────────────────
 *  1. Extensions → Apps Script → delete old code → paste → Save
 *  2. Fill in CONFIG below (API token + workspace ID)
 *  3. Run  updateAllSheets()  once manually to test
 *  4. Run  setupTrigger()     once to enable 2-hour auto-refresh
 * ============================================================
 */

// ─────────────────────────────────────────────────────────────
//  CONFIGURATION  ← only section you need to edit
// ─────────────────────────────────────────────────────────────

var CONFIG = {
  TOGGL_API_TOKEN:        "YOUR_API_TOKEN_HERE",   // Toggl → Profile Settings → API Token
  TOGGL_WORKSPACE_ID:     "YOUR_WORKSPACE_ID",     // track.toggl.com/workspaces/{ID}/settings
  START_DATE:             "2026-05-01",             // Fixed start; end date = today (auto)
  REFRESH_INTERVAL_HOURS: 2,                        // Auto-sync cadence
  SHEET_NAME:             "May 2026 Hours",         // Must match your tab name exactly (case-sensitive)
};

// ─────────────────────────────────────────────────────────────
//  COLUMN LAYOUT  (matches Toggl CSV export order)
// ─────────────────────────────────────────────────────────────

var HEADERS = [
  "Description",   // A
  "Billable",      // B
  "Duration",      // C
  "Member",        // D
  "Email",         // E
  "Project",       // F
  "Tags",          // G
  "Start date",    // H
  "Start time",    // I
  "Stop date",     // J
  "Stop time",     // K
];

// ─────────────────────────────────────────────────────────────
//  MAIN ENTRY POINT
//  Called by the 2-hour trigger and by "🔄 Refresh Now" menu
// ─────────────────────────────────────────────────────────────

function updateAllSheets() {
  try {
    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(CONFIG.SHEET_NAME);

    if (!sheet) {
      log("⚠️  Sheet \"" + CONFIG.SHEET_NAME + "\" not found — creating it.");
      sheet = ss.insertSheet(CONFIG.SHEET_NAME);
    }

    var today = Utilities.formatDate(new Date(), "UTC", "yyyy-MM-dd");
    log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    log("📅 Fetching " + CONFIG.START_DATE + " → " + today);

    var entries = fetchDetailedReport(CONFIG.TOGGL_WORKSPACE_ID, CONFIG.START_DATE, today);
    log("📥 Total entries fetched: " + entries.length);

    if (entries.length === 0) {
      log("⚠️  No data returned.");
      safeAlert(
        "⚠️ No data returned from Toggl.\n\n" +
        "Please verify:\n" +
        "• API token is correct\n" +
        "• Workspace ID is correct\n" +
        "• Time entries exist from " + CONFIG.START_DATE + " onwards"
      );
      return;
    }

    var uniqueCount = writeEntriesToSheet(sheet, entries);
    log("✅ Done — " + uniqueCount + " unique rows written at " + new Date().toLocaleString());
    log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

  } catch (err) {
    log("❌ " + err.message);
    safeAlert("Toggl Sync Error:\n\n" + err.message);
    throw err;
  }
}

// ─────────────────────────────────────────────────────────────
//  FETCH  —  Toggl Reports API v3 /search/time_entries
//  Uses enrich_response:true for full field data (project,
//  username, tags) equivalent to the manual CSV export.
//  Paginates via X-Next-Row-Number / X-Next-ID headers.
// ─────────────────────────────────────────────────────────────

function fetchDetailedReport(workspaceId, startDate, endDate) {
  var url        = "https://api.track.toggl.com/reports/api/v3/workspace/"
                 + workspaceId + "/search/time_entries";
  var allEntries = [];
  var firstRowNumber = null;
  var firstId        = null;
  var page           = 1;

  while (page <= 100) {          // 100-page safety cap
    var payload = {
      start_date:      startDate,
      end_date:        endDate,
      order_by:        "date",
      order_dir:       "desc",
      page_size:       200,
      enrich_response: true,     // required for project name, username, tags
    };

    // Pass pagination cursors from previous response (page 2+)
    if (firstRowNumber !== null) payload.first_row_number = firstRowNumber;
    if (firstId        !== null) payload.first_id         = firstId;

    log("  Fetching page " + page + "…");

    var result   = callTogglApi(url, "POST", payload);
    var response = result.data;
    var headers  = result.headers;

    if (!response || !Array.isArray(response) || response.length === 0) {
      log("  No more data.");
      break;
    }

    // ── Parse grouped response ───────────────────────────────
    // enrich_response groups by project. Each group:
    // { username, project, billable, time_entries: [{ start, stop, seconds, description, tags }] }
    response.forEach(function(group) {
      var projectName = (group.project && group.project !== "-")
                        ? group.project
                        : "No Project";
      var userName    = group.username || "";
      var timeEntries = group.time_entries || [];

      timeEntries.forEach(function(te) {
        if (!te || te.seconds < 0) return; // skip running (negative) timers

        var dur    = secondsToHms(te.seconds || 0);
        var startDt = te.start ? new Date(te.start) : null;
        var stopDt  = te.stop  ? new Date(te.stop)  : null;

        allEntries.push([
          te.description || "-",                                              // A Description
          group.billable ? "Yes" : "No",                                     // B Billable
          dur,                                                                // C Duration
          userName,                                                           // D Member
          "",                                                                 // E Email (not in grouped response)
          projectName,                                                        // F Project
          (te.tags && te.tags.length > 0) ? te.tags.join(", ") : "-",       // G Tags
          startDt ? Utilities.formatDate(startDt, "UTC", "yyyy-MM-dd") : "", // H Start date
          startDt ? Utilities.formatDate(startDt, "UTC", "HH:mm:ss")   : "", // I Start time
          stopDt  ? Utilities.formatDate(stopDt,  "UTC", "yyyy-MM-dd") : "", // J Stop date
          stopDt  ? Utilities.formatDate(stopDt,  "UTC", "HH:mm:ss")  : "", // K Stop time
        ]);
      });
    });

    log("  Page " + page + " — running total: " + allEntries.length + " entries");

    // ── Pagination cursors from response headers ─────────────
    var nextRow = headers["X-Next-Row-Number"] || headers["x-next-row-number"] || null;
    var nextId  = headers["X-Next-ID"]         || headers["x-next-id"]         || null;

    if (nextRow && nextId) {
      firstRowNumber = parseInt(nextRow, 10);
      firstId        = parseInt(nextId,  10);
      page++;
      Utilities.sleep(200);   // polite pause between pages
    } else {
      log("  No more pages.");
      break;
    }
  }

  return allEntries;
}

// ─────────────────────────────────────────────────────────────
//  DEDUPLICATE
//  Removes rows with identical Member + Start date + Start time
//  + Stop time.  Guards against API page-boundary repeats.
// ─────────────────────────────────────────────────────────────

function deduplicateEntries(entries) {
  var seen   = {};
  var unique = [];
  entries.forEach(function(row) {
    // Key: Member(D) + StartDate(H) + StartTime(I) + StopTime(K)
    var key = [row[3], row[7], row[8], row[10]].join("|");
    if (!seen[key]) {
      seen[key] = true;
      unique.push(row);
    }
  });
  log("  Dedup: " + entries.length + " → " + unique.length + " unique rows");
  return unique;
}

// ─────────────────────────────────────────────────────────────
//  WRITE TO SHEET
//  Clears, deduplicates, batch-writes header + data in 2 calls,
//  then applies formatting.  No row-by-row loops → timeout-safe.
// ─────────────────────────────────────────────────────────────

function writeEntriesToSheet(sheet, entries) {
  sheet.clearContents();
  sheet.clearFormats();

  var unique  = deduplicateEntries(entries);
  var numCols = HEADERS.length;

  // ── Single batch write ────────────────────────────────────
  var allData = [HEADERS].concat(unique);
  sheet.getRange(1, 1, allData.length, numCols).setValues(allData);

  // ── Header styling ────────────────────────────────────────
  sheet.getRange(1, 1, 1, numCols)
    .setBackground("#1264A3")       // Toggl brand blue
    .setFontColor("#FFFFFF")
    .setFontWeight("bold")
    .setHorizontalAlignment("center")
    .setFontSize(10);

  // ── Alternating row banding (O(1) — no loop) ─────────────
  var bandings = sheet.getBandings();
  for (var b = 0; b < bandings.length; b++) bandings[b].remove();

  sheet.getRange(1, 1, allData.length, numCols)
    .applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, true, false);

  // ── Data row font size ────────────────────────────────────
  if (unique.length > 0) {
    sheet.getRange(2, 1, unique.length, numCols).setFontSize(10);

    // Duration: monospace so hh:mm:ss columns align
    sheet.getRange(2, 3, unique.length, 1).setFontFamily("Courier New");

    // Billable: centred
    sheet.getRange(2, 2, unique.length, 1).setHorizontalAlignment("center");

    // Empty Project cells: highlight light orange so they're easy to spot
    highlightEmptyProjects(sheet, unique);
  }

  // ── Borders ───────────────────────────────────────────────
  sheet.getRange(1, 1, allData.length, numCols)
    .setBorder(true, true, true, true, true, true,
               "#CCCCCC", SpreadsheetApp.BorderStyle.SOLID);

  // ── Column widths ─────────────────────────────────────────
  var widths = [250, 75, 85, 160, 210, 200, 120, 100, 90, 100, 90];
  for (var i = 0; i < widths.length; i++) sheet.setColumnWidth(i + 1, widths[i]);

  // ── Freeze header row + auto-filter ──────────────────────
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, allData.length, numCols).createFilter();

  // ── Last synced timestamp ─────────────────────────────────
  sheet.getRange(allData.length + 2, 1)
    .setValue("Last synced: " + new Date().toLocaleString())
    .setFontColor("#9e9e9e")
    .setFontStyle("italic")
    .setFontSize(9);

  SpreadsheetApp.flush();   // single flush at the end
  return unique.length;
}

// ─────────────────────────────────────────────────────────────
//  HIGHLIGHT EMPTY PROJECTS
//  Rows where Project = "No Project" or blank get a soft orange
//  background so missing assignments are easy to spot.
// ─────────────────────────────────────────────────────────────

function highlightEmptyProjects(sheet, entries) {
  for (var i = 0; i < entries.length; i++) {
    var proj = entries[i][5]; // col F = Project (index 5)
    if (!proj || proj === "" || proj === "No Project" || proj === "-") {
      sheet.getRange(i + 2, 6)   // +2: row 1 is header
        .setBackground("#FFF3E0")
        .setFontColor("#E65100");
    }
  }
}

// ─────────────────────────────────────────────────────────────
//  TOGGL API WRAPPER
//  Returns { data, headers }.  Handles all HTTP error codes.
// ─────────────────────────────────────────────────────────────

function callTogglApi(url, method, payload) {
  if (!CONFIG.TOGGL_API_TOKEN || CONFIG.TOGGL_API_TOKEN === "YOUR_API_TOKEN_HERE") {
    throw new Error("TOGGL_API_TOKEN is not configured. Edit the CONFIG block at the top of the script.");
  }

  var options = {
    method:             method || "GET",
    headers: {
      "Authorization": "Basic " + Utilities.base64Encode(CONFIG.TOGGL_API_TOKEN + ":api_token"),
      "Content-Type":  "application/json",
      "Accept":        "application/json",
    },
    muteHttpExceptions: true,
  };

  if (payload) options.payload = JSON.stringify(payload);

  var response = UrlFetchApp.fetch(url, options);
  var code     = response.getResponseCode();
  var body     = response.getContentText();

  if (code !== 200) log("❌ API " + code + ": " + body);

  if (code === 400) throw new Error("400 Bad Request — check date format (yyyy-MM-dd).\n\n" + body);
  if (code === 402) throw new Error("402 Payment Required — Toggl Starter plan or above needed.");
  if (code === 403) throw new Error("403 Forbidden — check your API token.");
  if (code === 404) throw new Error("404 Not Found — check your Workspace ID.");
  if (code === 429) throw new Error("429 Rate limited — wait ~1 minute and try again.");
  if (code !== 200) throw new Error("Toggl API error " + code + ": " + body);

  return {
    data:    JSON.parse(body),
    headers: response.getHeaders(),
  };
}

// ─────────────────────────────────────────────────────────────
//  HELPERS
// ─────────────────────────────────────────────────────────────

function secondsToHms(totalSeconds) {
  var s  = Math.abs(Math.round(totalSeconds));
  var h  = Math.floor(s / 3600);
  var m  = Math.floor((s % 3600) / 60);
  var ss = s % 60;
  return h + ":" + pad(m) + ":" + pad(ss);
}

function pad(n) {
  return String(n).padStart(2, "0");
}

// ─────────────────────────────────────────────────────────────
//  TRIGGER SETUP
//  Run setupTrigger() once to enable 2-hour auto-refresh.
//  Re-running it safely removes old triggers first.
// ─────────────────────────────────────────────────────────────

function setupTrigger() {
  // Remove any existing triggers for updateAllSheets
  ScriptApp.getProjectTriggers()
    .filter(function(t) { return t.getHandlerFunction() === "updateAllSheets"; })
    .forEach(function(t) { ScriptApp.deleteTrigger(t); });

  // Create fresh 2-hour trigger
  ScriptApp.newTrigger("updateAllSheets")
    .timeBased()
    .everyHours(CONFIG.REFRESH_INTERVAL_HOURS)
    .create();

  safeAlert(
    "✅ Auto-refresh enabled!\n\n" +
    "Syncs every " + CONFIG.REFRESH_INTERVAL_HOURS + " hours automatically.\n" +
    "Use  ⏱ Toggl Sync → 🔄 Refresh Now  for instant updates."
  );
}

function checkTriggerStatus() {
  var active = ScriptApp.getProjectTriggers()
    .filter(function(t) { return t.getHandlerFunction() === "updateAllSheets"; });
  safeAlert(
    active.length === 0
      ? "⚠️ No auto-sync trigger is active.\n\nRun  ⏱ Toggl Sync → ⚙️ Setup Auto-Refresh  to enable it."
      : "✅ Auto-sync ACTIVE — " + active.length + " trigger running every "
        + CONFIG.REFRESH_INTERVAL_HOURS + " hours."
  );
}

// ─────────────────────────────────────────────────────────────
//  MENU  —  added to toolbar when sheet opens
// ─────────────────────────────────────────────────────────────

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("⏱ Toggl Sync")
    .addItem("🔄 Refresh Now",          "updateAllSheets")
    .addSeparator()
    .addItem("⚙️ Setup Auto-Refresh",   "setupTrigger")
    .addItem("🗑 Remove Auto-Refresh",  "removeTrigger")
    .addItem("ℹ️ Check Trigger Status", "checkTriggerStatus")
    .addSeparator()
    .addItem("📋 View Logs",            "showLogs")
    .addToUi();
}

function removeTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(function(t) { return t.getHandlerFunction() === "updateAllSheets"; })
    .forEach(function(t) { ScriptApp.deleteTrigger(t); });
  safeAlert("🗑 Auto-refresh trigger removed.");
}

// ─────────────────────────────────────────────────────────────
//  LOGGING
// ─────────────────────────────────────────────────────────────

var LOGS = [];

function log(msg) {
  LOGS.push("[" + new Date().toLocaleTimeString() + "] " + msg);
  console.log(msg);
}

function showLogs() {
  safeAlert(LOGS.slice(-40).join("\n") || "No logs yet.");
}

function safeAlert(msg) {
  try {
    SpreadsheetApp.getUi().alert(msg);
  } catch (e) {
    console.log("(no UI — trigger context) " + msg);
  }
}
