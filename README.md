# The Crimson · Visit pipeline

A live dashboard of prelaunch site visits for The Crimson (IMBUILTKON). It reads the visits form sheet on every page load, refreshes every 2 minutes while open, and is password-protected.

- `public/` – the page (HTML, CSS, JS, bundled d3)
- `api/data.js` – Vercel serverless function that reads the Google Sheet with a service account and returns one tidy record per visit. It only reads non-personal columns: no client names, phone numbers or remarks.
- `middleware.js` – password gate for the whole site (HTTP Basic auth, any username)

## 1. Give the app read access to the sheet (Google service account)

1. Open https://console.cloud.google.com/ and create (or pick) a project.
2. **APIs & Services → Library →** enable **Google Sheets API**.
3. **APIs & Services → Credentials → Create credentials → Service account.** Give it a name, finish.
4. Open the service account → **Keys → Add key → Create new key → JSON**. A `.json` file downloads. Keep it private; never commit it.
5. Copy the service account's email (looks like `name@project.iam.gserviceaccount.com`).
6. In the Google Sheet, click **Share**, paste that email, give it **Viewer** access, untick "Notify", and share.

## 2. Deploy on Vercel

1. Push this folder to a GitHub repository.
2. In Vercel: **Add New → Project →** import the repository. Framework preset: **Other**. Leave build settings empty.
3. Under **Environment Variables** add:

| Name | Value |
| --- | --- |
| `SHEET_ID` | The long id in the sheet URL, between `/d/` and `/edit` |
| `SHEET_TAB` | `Form responses 1` |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | The entire contents of the downloaded JSON key file |
| `DASHBOARD_PASSWORD` | A password for the team (leave unset to make the site public) |

4. **Deploy.** Open the URL, enter any username and the password.

Every push to the main branch redeploys automatically.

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
