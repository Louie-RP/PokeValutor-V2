# TCGGO API Lab

A small browser UI and Cloudflare Worker proxy for testing TCGGO/RapidAPI card,
product, sold-price, and price-history endpoints without exposing the API key in
the browser.

## Project layout

```text
tcggo-worker.js                         Cloudflare Worker source
wrangler.toml                           Committed Worker configuration
.dev.vars.example                       Safe local-secret template
config.example.js                       Safe browser-config template
.github/workflows/deploy-tcggo-worker.yml
                                        Optional GitHub deployment
index.html, app.js, styles.css           Local test UI
```

The root-level Worker files are the active setup. The `worker/*.example.*` files
are older reference copies and are not used by the npm commands.

## Local setup (PowerShell)

Requirements:

- Node.js 20.18.1 or newer (Node.js 22 LTS is recommended)
- npm
- Python 3 for the simple local UI server
- A TCGGO/RapidAPI key

Install the committed development dependency:

```powershell
npm install
```

Local `config.js` and `.dev.vars` are already created when using this workspace.
For a fresh clone, create them from the committed examples:

```powershell
Copy-Item config.example.js config.js
Copy-Item .dev.vars.example .dev.vars
```

Open `.dev.vars` and set the real key:

```dotenv
TCGGO_API_KEY="your-real-key"
```

Do not put this key in `wrangler.toml`, `config.js`, frontend JavaScript, or a
committed file.

Start the Worker in terminal 1:

```powershell
npm run worker
```

Start the browser UI in terminal 2:

```powershell
npm start
```

Open <http://localhost:5173>. The local Worker runs at
<http://localhost:8787>.

Quick health check:

```powershell
Invoke-RestMethod http://localhost:8787/health
```

## First manual Cloudflare deployment

Authenticate Wrangler:

```powershell
npm run cf:login
npm run cf:whoami
```

Upload the production API key. Wrangler prompts for its value and stores it as
an encrypted Worker secret:

```powershell
npm run secret:put
```

Deploy:

```powershell
npm run deploy
```

The configured production Worker is:

```text
https://pokevalutor-v2.lreyperez18.workers.dev
```

Use that URL in your deployed frontend configuration. The ignored local
`config.js` can also use it when you want the local UI to test the live Worker.

Before using a production frontend, update `ALLOWED_ORIGINS` in `wrangler.toml`
to include its exact origin.

## GitHub Actions deployment

The workflow deploys on relevant pushes to `main` and can also be run manually.
Add these repository secrets under **Settings → Secrets and variables →
Actions**:

- `CLOUDFLARE_API_TOKEN` — a scoped token with Workers edit permission
- `CLOUDFLARE_ACCOUNT_ID` — the target Cloudflare account ID
- `TCGGO_API_KEY` — the TCGGO/RapidAPI key used by the Worker

The workflow uploads `TCGGO_API_KEY` as an encrypted Worker secret and then
deploys the Worker. None of these values belong in the repository.

## Useful commands

```powershell
npm run check       # syntax-check Worker and browser JavaScript
npm run worker      # run the local Worker on port 8787
npm run deploy      # deploy to Cloudflare
npm run cf:whoami   # show the authenticated Cloudflare account
```

## Git safety

The following remain local and are ignored:

- `.dev.vars*` except `.dev.vars.example`
- `.env*` except `.env.example`
- `config.js`
- `.wrangler/`
- `node_modules/`
- logs, coverage, editor folders, and OS metadata

Before your first commit, verify with:

```powershell
git status --short
git check-ignore -v .dev.vars config.js
```
