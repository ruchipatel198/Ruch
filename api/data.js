// Reads the visits form sheet and returns one tidy record per visit.
// Only non-personal columns are read: no client names, phone numbers or remarks.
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

export default async function handler(req, res) {
  try {
    const { SHEET_ID, GOOGLE_SERVICE_ACCOUNT_JSON } = process.env;
    const tab = process.env.SHEET_TAB || 'Form responses 1';
    if (!SHEET_ID || !GOOGLE_SERVICE_ACCOUNT_JSON) throw new Error('SHEET_ID and GOOGLE_SERVICE_ACCOUNT_JSON must be set.');
    const creds = JSON.parse(GOOGLE_SERVICE_ACCOUNT_JSON);
    const client = new JWT({
      email: creds.client_email,
      key: creds.private_key,
      scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly']
    });
    const keys = Object.keys(RANGES);
    const qs = keys.map((k) => 'ranges=' + encodeURIComponent(`'${tab}'!${RANGES[k]}`)).join('&');
    const { data } = await client.request({
      url: `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(SHEET_ID)}/values:batchGet?${qs}`
    });
    const get = {};
    keys.forEach((k, i) => { get[k] = (data.valueRanges[i] && data.valueRanges[i].values) || []; });
    const cell = (k, row, col) => (get[k][row] || [])[col];

    const rows = [];
    for (let r = 1; r < get.visit.length; r++) {
      const date = cell('visit', r, 0), vt = cell('visit', r, 2);
      if (!clean(date) && !clean(vt)) continue;
      const visitType = val(vt, 'Not set');
      rows.push({
        row: r + 1,
        date: iso(date),
        visitType,
        visitGroup: visitGroup(visitType),
        config: configName(val(cell('lead', r, 0), 'Not set')),
        budget: budgetName(val(cell('lead', r, 1), 'Not set')),
        source: sourceName(val(cell('lead', r, 3), 'Not set')),
        cpFirm: val(cell('lead', r, 4), ''),
        sourcingMgr: val(cell('sourcing', r, 0), 'Not set'),
        closingMgr: val(cell('closing', r, 0), 'Not set'),
        ibmObm: val(cell('type', r, 0), 'Not set').toUpperCase(),
        status: statusName(val(cell('status', r, 0), 'No status')),
        classification: val(cell('status', r, 1), ''),
        nextAction: iso(cell('status', r, 2))
      });
    }
    res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
    res.status(200).json({ updatedAt: new Date().toISOString(), rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || 'Could not read the sheet.' });
  }
}
