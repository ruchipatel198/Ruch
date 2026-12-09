// Reads the visits sheet and returns one tidy record per visit.
// Only non-personal columns are used: no client names, phone numbers or remarks.
import { JWT } from 'google-auth-library';

const RANGES = {
  visit: 'B1:D',     // Date, Project Name, Visit Type
  lead: 'I1:M',      // Configuration, Budget, Carpet Area, Source, Channel Partner Firm Name
  sourcing: 'O1:O',  // Sourcing Manager Name
  closing: 'R1:R',   // Closing Manager Name
  type: 'T1:T',      // TYPE IBM-OBM
  status: 'V1:X'     // Status, Classification, Next Action Date
};

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const val = (s, d) => { s = clean(s); return s && s.toUpperCase() !== 'NA' ? s : d; };
const iso = (s) => {
  s = clean(s);
  let m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
};
const statusName = (s) => s.length <= 3 ? s.toUpperCase() : s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const configName = (s) => {
  const t = s.toLowerCase();
  if (/jodi/.test(t)) return 'Jodi';
  if ((/3/.test(t) && /4/.test(t)) || /both/.test(t)) return '3 or 4 BHK';
  if (/^\s*3\s*bhk\s*$/.test(t)) return '3 BHK';
  if (/^\s*4\s*bhk\s*$/.test(t)) return '4 BHK';
  return s;
};
const budgetName = (s) => s.replace(/(\d)\s*$/, '$1 Cr');
const sourceName = (s) => /^cp$/i.test(s) ? 'CP' : /^direct$/i.test(s) ? 'Direct' : /refer/i.test(s) ? 'Reference' : s;
const visitGroup = (vt) => /^fresh/i.test(vt) ? 'Fresh' : /^revisit\s*$/i.test(vt) ? 'Revisit' : /^revisit/i.test(vt) ? 'Revisit 2+' : 'Other';

// Minimal CSV parser (handles quoted fields, commas and newlines inside quotes).
const parseCsv = (text) => {
  const rows = []; let row = []; let field = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
};

// Option A: a published "Dashboard feed" tab (CSV link). Columns are found by header name.
const fromCsv = async (url) => {
  const res = await fetch(url, { redirect: 'follow', headers: { 'cache-control': 'no-cache' } });
  if (!res.ok) throw new Error(`Could not read the published sheet (HTTP ${res.status}).`);
  const text = await res.text();
  if (/^\s*</.test(text)) throw new Error('The sheet link did not return CSV. Publish the tab as "Comma-separated values (.csv)".');
  const [head = [], ...body] = parseCsv(text);
  const norm = (s) => clean(s).toLowerCase();
  const col = (...names) => head.findIndex((h) => names.some((n) => norm(h).startsWith(n)));
  const ix = {
    date: col('date'), visitType: col('visit type'), config: col('configuration'), budget: col('budget'),
    source: col('source'), cpFirm: col('channel partner firm'), sourcingMgr: col('sourcing manager'),
    closingMgr: col('closing manager'), ibmObm: col('ibm-obm', 'type ibm-obm'), status: col('status'),
    classification: col('classification'), nextAction: col('next action')
  };
  return body.map((r, i) => {
    const g = (k) => (ix[k] >= 0 ? r[ix[k]] : '');
    return { row: i + 2, date: g('date'), visitType: g('visitType'), config: g('config'), budget: g('budget'), source: g('source'),
      cpFirm: g('cpFirm'), sourcingMgr: g('sourcingMgr'), closingMgr: g('closingMgr'), ibmObm: g('ibmObm'),
      status: g('status'), classification: g('classification'), nextAction: g('nextAction') };
  });
};

// Option B: read the form tab directly with a Google service account.
const fromApi = async () => {
  const { SHEET_ID, GOOGLE_SERVICE_ACCOUNT_JSON } = process.env;
  const tab = process.env.SHEET_TAB || 'Form responses 1';
  const creds = JSON.parse(GOOGLE_SERVICE_ACCOUNT_JSON);
  const client = new JWT({ email: creds.client_email, key: creds.private_key, scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
  const keys = Object.keys(RANGES);
  const qs = keys.map((k) => 'ranges=' + encodeURIComponent(`'${tab}'!${RANGES[k]}`)).join('&');
  const { data } = await client.request({ url: `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(SHEET_ID)}/values:batchGet?${qs}` });
  const get = {};
  keys.forEach((k, i) => { get[k] = (data.valueRanges[i] && data.valueRanges[i].values) || []; });
  const cell = (k, row, col) => (get[k][row] || [])[col];
  const out = [];
  for (let r = 1; r < get.visit.length; r++) {
    out.push({ row: r + 1, date: cell('visit', r, 0), visitType: cell('visit', r, 2), config: cell('lead', r, 0), budget: cell('lead', r, 1),
      source: cell('lead', r, 3), cpFirm: cell('lead', r, 4), sourcingMgr: cell('sourcing', r, 0), closingMgr: cell('closing', r, 0),
      ibmObm: cell('type', r, 0), status: cell('status', r, 0), classification: cell('status', r, 1), nextAction: cell('status', r, 2) });
  }
  return out;
};

const tidy = (raw) => raw.filter((r) => clean(r.date) || clean(r.visitType)).map((r) => {
  const visitType = val(r.visitType, 'Not set');
  return {
    row: r.row,
    date: iso(r.date),
    visitType,
    visitGroup: visitGroup(visitType),
    config: configName(val(r.config, 'Not set')),
    budget: budgetName(val(r.budget, 'Not set')),
    source: sourceName(val(r.source, 'Not set')),
    cpFirm: val(r.cpFirm, ''),
    sourcingMgr: val(r.sourcingMgr, 'Not set'),
    closingMgr: val(r.closingMgr, 'Not set'),
    ibmObm: val(r.ibmObm, 'Not set').toUpperCase(),
    status: statusName(val(r.status, 'No status')),
    classification: val(r.classification, ''),
    nextAction: iso(r.nextAction)
  };
});

export default async function handler(req, res) {
  try {
    let raw;
    if (process.env.SHEET_CSV_URL) raw = await fromCsv(process.env.SHEET_CSV_URL);
    else if (process.env.SHEET_ID && process.env.GOOGLE_SERVICE_ACCOUNT_JSON) raw = await fromApi();
    else throw new Error('Set SHEET_CSV_URL (published Dashboard feed tab), or SHEET_ID and GOOGLE_SERVICE_ACCOUNT_JSON.');
    res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
    res.status(200).json({ updatedAt: new Date().toISOString(), rows: tidy(raw) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || 'Could not read the sheet.' });
  }
}
