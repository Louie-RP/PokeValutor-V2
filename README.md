# TCGGO API Lab

A browser test UI and Cloudflare Worker proxy for TCGGO/RapidAPI. The API key
stays in Cloudflare or local Wrangler secrets and is never sent to the browser.

## Canonical files

```text
tcggo-worker.js       The only Worker source to deploy
wrangler.toml         Local Wrangler configuration
.dev.vars.example     Safe local-secret template
config.example.js     Safe browser-config template
index.html
app.js
styles.css
```

Do not use an example Worker from the old `worker/` directory. The current
TCGGO upstream routes omit the `pokemon` path segment; `tcggo-worker.js`
contains the corrected route mapping.

## Cloudflare Dashboard deployment

GitHub Actions and GitHub Cloudflare secrets are not required.

1. Open the `pokevalutor-v2` Worker in Cloudflare.
2. Select **Edit code**.
3. Replace the Worker code with the complete contents of `tcggo-worker.js`.
4. Deploy the change.
5. Under **Settings → Variables and Secrets**, confirm `TCGGO_API_KEY` exists
   as an encrypted secret.

Only `TCGGO_API_KEY` is required. The Worker has defaults for the API host,
authentication mode, timeout, cache duration, and allowed origins. You can
override those defaults with the non-secret values shown in `wrangler.toml`.

Production Worker:

```text
https://pokevalutor-v2.lreyperez18.workers.dev
```

## GitHub Pages

This frontend is fully static and works while your computer is off. It calls
the deployed Cloudflare Worker directly.

No GitHub repository secrets or variables are required. The committed
`config.js` contains only the public Worker URL; the TCGGO API key remains in
Cloudflare's encrypted Worker secrets.

To publish:

1. Push the repository to GitHub.
2. Open **Repository Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select the `main` branch and `/ (root)` folder.
5. Save.

The expected project URL is:

```text
https://louie-rp.github.io/PokeValutor-V2/
```

If `ALLOWED_ORIGINS` is configured in the Cloudflare dashboard, include the
origin `https://louie-rp.github.io`. Do not include `/PokeValutor-V2/` because
CORS uses only the scheme and hostname.

Test after deployment:

```powershell
Invoke-RestMethod "https://pokevalutor-v2.lreyperez18.workers.dev/health"
Invoke-RestMethod "https://pokevalutor-v2.lreyperez18.workers.dev/api/pokemon/cards/search?search=Charizard&limit=1&refresh=1"
```

The health response should report `"service": "pokevaluator-tcggo-proxy"` and
`"hasApiKey": true`. If it still reports `tcggo-api-lab-worker`, the old
example code is still deployed.

## Local development

Requirements:

- Node.js 20.18.1 or newer; Node.js 22 LTS is recommended
- npm
- Python 3 for the static browser server

For a fresh clone:

```powershell
npm install
Copy-Item .dev.vars.example .dev.vars
Copy-Item config.example.js config.js
```

Set the local key in the ignored `.dev.vars` file:

```dotenv
TCGGO_API_KEY="your-real-key"
```

Run the Worker:

```powershell
npm run worker
```

Run the UI in another terminal:

```powershell
npm start
```

Open <http://localhost:5173>. The committed `config.example.js` and ignored
local `config.js` point at the deployed Worker. Change the local `config.js`
URL to `http://localhost:8787` when testing the local Worker.

## Optional Wrangler deployment

Wrangler can deploy directly from your computer without GitHub:

```powershell
npm run cf:login
npm run secret:put
npm run deploy
```

## Git safety

These remain local and ignored:

- `.dev.vars*` except `.dev.vars.example`
- `.env*` except `.env.example`
- `.wrangler/`
- `node_modules/`
- logs, coverage, editor folders, and OS metadata

Verify before committing:

```powershell
git status --short
git check-ignore -v .dev.vars config.js
```
