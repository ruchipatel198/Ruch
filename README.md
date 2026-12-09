# The Crimson · Visit pipeline

A live dashboard of prelaunch site visits for The Crimson (IMBUILTKON). It reads the visits sheet on every page load, refreshes every 2 minutes while open, and is password-protected.

- `public/` – the page (HTML, CSS, JS, bundled d3)
- `api/data.js` – Vercel serverless function that reads the Google Sheet with a service account and returns one tidy record per visit. It only reads non-personal columns: no client names, phone numbers or remarks.
- `middleware.js` – password gate for the whole site (HTTP Basic auth, any username)

## 1. Add the "Dashboard feed" tab (done once, by someone with edit access to the sheet)

1. In the Google Sheet, click **+** at the bottom left to add a tab, and name it `Dashboard feed`.
2. Click cell **A1** of that tab and paste this formula, then press Enter:

```
=ARRAYFORMULA({"Date","Visit Type","Configuration","Budget","Carpet Area","Source","Channel Partner Firm","Sourcing Manager","Closing Manager","IBM-OBM","Status","Classification","Next Action Date";FILTER({IF(ISNUMBER('Form responses 1'!B2:B),TEXT('Form responses 1'!B2:B,"dd/mm/yyyy"),'Form responses 1'!B2:B),'Form responses 1'!D2:D,'Form responses 1'!I2:M,'Form responses 1'!O2:O,'Form responses 1'!R2:R,'Form responses 1'!T2:T,'Form responses 1'!V2:W,IF(ISNUMBER('Form responses 1'!X2:X),TEXT('Form responses 1'!X2:X,"dd/mm/yyyy"),'Form responses 1'!X2:X)},LEN('Form responses 1'!B2:B)+LEN('Form responses 1'!D2:D))})
```

   It copies only the non-personal columns (no client names, phone numbers or remarks) and updates itself whenever the form tab changes.
3. **File → Share → Publish to web.** Under "Link", choose **Dashboard feed** (not "Entire document") and **Comma-separated values (.csv)**. Click **Publish**, confirm, and copy the link.

Anyone with that link can read the Dashboard feed tab, so keep it private.

## 2. Deploy on Vercel

1. Go to https://vercel.com and **Continue with GitHub**.
2. **Add New → Project →** next to the repository, click **Import**. Leave every setting as it is.
3. Open **Environment Variables** and add:

| Name | Value |
| --- | --- |
| `SHEET_CSV_URL` | The link copied in step 1.3 |
| `DASHBOARD_PASSWORD` | A password for the team |

4. Click **Deploy**. Open the URL it gives you, type any username and the password.

Every push to the main branch redeploys automatically.

### Alternative: Google service account instead of a published tab

Set `SHEET_ID`, `SHEET_TAB` and `GOOGLE_SERVICE_ACCOUNT_JSON` instead of `SHEET_CSV_URL`. Create the service account in Google Cloud (enable the Google Sheets API, create a JSON key) and share the sheet with its email as Viewer.

## Logo

Put the logo file in `public/` (e.g. `public/logo.svg`) and in `public/index.html` replace
`<span class="wordmark">IMBUILTKON</span>` with `<img src="/logo.svg" alt="IMBUILTKON" class="logo">`.
A white or light version works best on the dark background.

## Run locally

```bash
npm install
npx vercel dev
```

with the same variables in a `.env.local` file (see `.env.example`).
