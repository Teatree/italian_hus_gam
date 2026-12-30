/**
 * Guess My Casa analytics: the Google Apps Script web app behind src/analytics.ts.
 *
 * Paste this whole file over the script's Code.gs (Extensions > Apps Script in the sheet),
 * then Deploy > Manage deployments > edit the existing deployment > Version: New version >
 * Deploy. Keep the same deployment, so the /exec address the game uses stays the same.
 *
 * It replaces the earlier script, and keeps what that one did:
 *  - POST (every event from the game): appends one row to the tab named in `sheet`. Fields
 *    go to the column with the same header in row 1, and `timestamp` is stamped here. Any
 *    tab that exists can still be written to; a missing tab answers "no sheet: <name>".
 *    New: the game's own tabs (Sessions, Guesses, Results, Verdicts) are created when
 *    missing, and a field with no column yet gets a new column at the end of row 1, so new
 *    fields (uiLang, ref, shareTarget, ...) are kept instead of dropped. Answers "ok".
 *  - GET with no action still answers "ping".
 *  - GET ?action=verdicts&day=DD_MM_YY: how the players' price verdicts split for one house,
 *    as {"ok":true,"steal":n,"fair":n,"ripoff":n}. Each voteId counts once, with its latest
 *    vote (a cleared vote counts for nothing). Older games that voted before the Verdicts tab
 *    existed are counted from the Results tab's `verdict` column. Only env=prod rows count.
 *    Cached for 60 seconds.
 *  - GET ?action=clicks&ref=casabot: how many visits arrived through links carrying that ref,
 *    per puzzle day, as {"ok":true,"total":n,"byDay":{"02_12_26":n,...}}. Casa Bot's
 *    dashboard reads this. Cached for 5 minutes.
 *  - GET ?action=sources: where players come from and what they do, per ref (the ?ref= of
 *    the link they arrived by: casabot = Casa Bot's Bluesky posts, s-wa / s-dc / s-x ... =
 *    a player's share on WhatsApp / Discord / X ..., "(none)" = no ref), as
 *    {"ok":true,"sources":{"casabot":{"visits":n,"started":n,"finished":n,"won":n,"shared":n},...}}.
 *    Rows from before every row carried a ref are matched to their visit by sessionId.
 *    Prod rows only. Cached for 5 minutes.
 *  - GET ?action=plays: how many visits and started games (at least one guess) each house had,
 *    as {"ok":true,"byHouse":{"34807454":{"visits":n,"played":n},...},"byDay":{"02_12_26":{...},...}}.
 *    A row that carries a houseId (the listing number, the same on every date a house is
 *    copied to) is counted under byHouse; an older row without one under byDay, by its date.
 *    Every row is in exactly one of the two. unplayed-houses.bat reads this. Prod rows only.
 *    Cached for 60 seconds.
 *
 * (The old script's SECRET and ALLOWED_SHEETS were never used by it and named another
 * project's tabs, so they are not carried over.)
 */

// The game's tabs: created on the first row sent to them if they don't exist yet.
var TABS = ['Sessions', 'Guesses', 'Results', 'Verdicts'];

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var data = JSON.parse(e.postData.contents);
    var name = String(data.sheet || '');
    var book = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = book.getSheetByName(name);
    if (!sheet && TABS.indexOf(name) === -1) return text('no sheet: ' + name);
    delete data.sheet;
    data.timestamp = new Date();

    lock.waitLock(10000);
    if (!sheet) sheet = book.getSheetByName(name) || book.insertSheet(name);
    var headers = headerRow(sheet);
    var added = false;
    Object.keys(data).forEach(function (key) {
      if (headers.indexOf(key) === -1) {
        headers.push(key);
        added = true;
      }
    });
    if (added) sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    var row = headers.map(function (h) {
      var v = data[h];
      if (v === undefined || v === null) return '';
      return typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v;
    });
    sheet.appendRow(row);
    return text('ok');
  } catch (err) {
    return text('error: ' + err);
  } finally {
    try {
      lock.releaseLock();
    } catch (ignore) {}
  }
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    if (p.action === 'verdicts' && /^\d\d_\d\d_\d\d$/.test(p.day || '')) return json(cached('v:' + p.day, 60, function () {
      return verdictTally(p.day);
    }));
    if (p.action === 'clicks' && /^[a-z0-9_-]{1,40}$/i.test(p.ref || '')) return json(cached('c:' + p.ref, 300, function () {
      return refClicks(p.ref);
    }));
    if (p.action === 'sources') return json(cached('s:all', 300, sourceStats));
    if (p.action === 'plays') return json(cached('p:all', 60, playCounts));
    if (!p.action) return text('ping');
    return json({ ok: false, error: 'unknown action' });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}

// ── Reads ─────────────────────────────────────────────────────────────────────────────────

function verdictTally(day) {
  var counts = { steal: 0, fair: 0, ripoff: 0 };
  var latest = {}; // voteId -> verdict
  var votedGames = {}; // gameIds already covered by the Verdicts tab

  rows('Verdicts').forEach(function (r) {
    if (r.puzzleDate !== day || !isProd(r)) return;
    var id = r.voteId || r.gameId;
    if (!id) return;
    latest[id] = r.verdict;
    if (r.gameId) votedGames[r.gameId] = true;
  });
  Object.keys(latest).forEach(function (id) {
    var v = latest[id];
    if (counts.hasOwnProperty(v)) counts[v]++;
  });
  // Votes cast before the Verdicts tab existed live only on the Results row.
  rows('Results').forEach(function (r) {
    if (r.puzzleDate !== day || !isProd(r) || votedGames[r.gameId]) return;
    if (counts.hasOwnProperty(r.verdict)) counts[r.verdict]++;
  });
  return { ok: true, steal: counts.steal, fair: counts.fair, ripoff: counts.ripoff };
}

function sourceStats() {
  var bySession = {}; // sessionId -> ref, from the visit rows
  var out = {};
  function bucket(ref) {
    var key = ref ? String(ref) : '(none)';
    if (!out[key]) out[key] = { visits: 0, started: 0, finished: 0, won: 0, shared: 0 };
    return out[key];
  }
  function refOf(r) {
    return r.ref || bySession[r.sessionId] || '';
  }
  rows('Sessions').forEach(function (r) {
    if (!isProd(r)) return;
    bySession[r.sessionId] = r.ref || '';
    bucket(r.ref).visits++;
  });
  var startedGames = {};
  rows('Guesses').forEach(function (r) {
    if (!isProd(r) || !r.gameId || startedGames[r.gameId]) return;
    startedGames[r.gameId] = true;
    bucket(refOf(r)).started++;
  });
  rows('Results').forEach(function (r) {
    if (!isProd(r)) return;
    var b = bucket(refOf(r));
    b.finished++;
    if (r.outcome === 'won') b.won++;
    if (r.shared === true || String(r.shared).toLowerCase() === 'true') b.shared++;
  });
  return { ok: true, sources: out };
}

function playCounts() {
  var byHouse = {};
  var byDay = {};
  function bucket(r) {
    var group = r.houseId ? byHouse : byDay;
    var key = String(r.houseId || r.puzzleDate || '');
    if (!key) return null;
    if (!group[key]) group[key] = { visits: 0, played: 0 };
    return group[key];
  }
  rows('Sessions').forEach(function (r) {
    var b = isProd(r) ? bucket(r) : null;
    if (b) b.visits++;
  });
  // A game counts once, from its first guess on. Results is read too, in case a guess was lost.
  var seen = {};
  rows('Guesses').concat(rows('Results')).forEach(function (r) {
    if (!isProd(r) || !r.gameId || seen[r.gameId]) return;
    seen[r.gameId] = true;
    var b = bucket(r);
    if (b) b.played++;
  });
  return { ok: true, byHouse: byHouse, byDay: byDay };
}

function refClicks(ref) {
  var byDay = {};
  var total = 0;
  rows('Sessions').forEach(function (r) {
    if (r.ref !== ref || !isProd(r)) return;
    byDay[r.puzzleDate] = (byDay[r.puzzleDate] || 0) + 1;
    total++;
  });
  return { ok: true, total: total, byDay: byDay };
}

// ── Helpers ───────────────────────────────────────────────────────────────────────────────

function headerRow(sheet) {
  if (sheet.getLastColumn() === 0) return [];
  var headers = sheet
    .getRange(1, 1, 1, sheet.getLastColumn())
    .getValues()[0]
    .map(function (h) {
      return String(h).trim();
    });
  while (headers.length && headers[headers.length - 1] === '') headers.pop();
  return headers;
}

// Every data row of a tab as an object keyed by header. An empty or missing tab gives [].
function rows(name) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
  var headers = values[0].map(function (h) {
    return String(h).trim();
  });
  return values.slice(1).map(function (v) {
    var o = {};
    headers.forEach(function (h, i) {
      o[h] = typeof v[i] === 'string' ? v[i].trim() : v[i];
    });
    return o;
  });
}

// Rows from before the env column existed have it empty; those count as real players.
function isProd(r) {
  return r.env === undefined || r.env === '' || r.env === 'prod';
}

function cached(key, seconds, compute) {
  var cache = CacheService.getScriptCache();
  var hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  var value = compute();
  cache.put(key, JSON.stringify(value), seconds);
  return value;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function text(s) {
  return ContentService.createTextOutput(String(s));
}
