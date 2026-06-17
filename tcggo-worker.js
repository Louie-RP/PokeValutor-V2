// Cloudflare Worker: TCGGO-only API proxy for PokéValuator lab
// Purpose:
// - Test TCGGO search/detail/market endpoints without making any Scrydex API calls.
// - Keep your TCGGO key out of the browser.
// - Add CORS, timeout handling, and optional Cloudflare edge caching.
//
// Routes exposed by this Worker:
//   GET /health
//   GET /api/:game/cards/search
//   GET /api/:game/cards/:cardId
//   GET /api/:game/products/search
//   GET /api/:game/products/:productId
//   GET /api/:game/ebay-sold-prices
//   GET /api/:game/ebay-sold-offers
//   GET /api/:game/history-prices
//
// Example:
//   /api/pokemon/cards/search?search=Charizard&limit=10
//   /api/pokemon/cards/abc123
//   /api/pokemon/history-prices?id=abc123&lang=en&page=1
//
// The public proxy keeps :game for compatibility with the UI, but the current
// TCGGO RapidAPI upstream routes do not include a game prefix.

export default {
  async fetch(request, env, ctx) {
    return handleRequest(request, env, ctx);
  },
};

const ROUTE_VERSION = "tcggo-only-v1";

async function handleRequest(request, env, ctx) {
  const allowOrigin = getAllowedOrigin(request, env);

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: corsHeaders(allowOrigin),
    });
  }

  if (request.method !== "GET") {
    return jsonResponse(
      { ok: false, error: "Method not allowed. Use GET." },
      { status: 405 },
      allowOrigin,
    );
  }

  const url = new URL(request.url);
  const parts = url.pathname
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter(Boolean);

  try {
    if (parts.length === 1 && parts[0] === "health") {
      return jsonResponse(
        {
          ok: true,
          service: "pokevaluator-tcggo-proxy",
          version: ROUTE_VERSION,
          hasApiBaseUrl: Boolean(String(env.TCGGO_API_BASE_URL || "").trim()),
          hasApiHost: Boolean(String(env.TCGGO_API_HOST || "").trim()),
          hasApiKey: Boolean(getTcggoApiKey(env)),
          authMode: getAuthMode(env),
          defaultGame: String(env.TCGGO_DEFAULT_GAME || "pokemon"),
          cacheTtlSeconds: getEnvInt(env, "CACHE_TTL_SECONDS", 900),
        },
        { status: 200 },
        allowOrigin,
      );
    }

    if (parts.length < 3 || parts[0] !== "api") {
      return jsonResponse(
        {
          ok: false,
          error: "Unknown route.",
          routes: [
            "/health",
            "/api/:game/cards/search",
            "/api/:game/cards/:cardId",
            "/api/:game/products/search",
            "/api/:game/products/:productId",
            "/api/:game/ebay-sold-prices",
            "/api/:game/ebay-sold-offers",
            "/api/:game/history-prices",
          ],
        },
        { status: 404 },
        allowOrigin,
      );
    }

    const game = sanitizePathPart(parts[1] || env.TCGGO_DEFAULT_GAME || "pokemon");
    if (!game) {
      return jsonResponse({ ok: false, error: "Invalid game slug." }, { status: 400 }, allowOrigin);
    }

    const upstreamPath = resolveUpstreamPath(parts, game);
    if (!upstreamPath) {
      return jsonResponse(
        {
          ok: false,
          error: "Unsupported TCGGO route.",
          supportedRoutes: [
            "/api/:game/cards/search",
            "/api/:game/cards/:cardId",
            "/api/:game/products/search",
            "/api/:game/products/:productId",
            "/api/:game/ebay-sold-prices",
            "/api/:game/ebay-sold-offers",
            "/api/:game/history-prices",
          ],
        },
        { status: 404 },
        allowOrigin,
      );
    }

    const params = copySearchParams(url.searchParams, {
      // These are proxy-only params and should not be forwarded upstream.
      skip: ["refresh", "debug"],
    });

    return await proxyTcggoGet({
      request,
      env,
      ctx,
      allowOrigin,
      upstreamPath,
      params,
      refresh: url.searchParams.get("refresh") === "1",
      debug: url.searchParams.get("debug") === "1",
    });
  } catch (err) {
    const message = err && typeof err === "object" && "message" in err
      ? String(err.message)
      : "Unexpected Worker error.";

    return jsonResponse(
      {
        ok: false,
        error: message,
        version: ROUTE_VERSION,
      },
      { status: 500 },
      allowOrigin,
    );
  }
}

function resolveUpstreamPath(parts, game) {
  // parts shape: ["api", ":game", ...]
  const resource = parts[2];

  if (resource === "cards") {
    if (parts.length === 4 && parts[3] === "search") {
      return "cards/search";
    }

    if (parts.length === 4 && parts[3]) {
      return applyTemplate("cards/{id}", {
        id: decodeURIComponent(parts[3]),
      });
    }
  }

  if (resource === "products") {
    if (parts.length === 4 && parts[3] === "search") {
      return "products/search";
    }

    if (parts.length === 4 && parts[3]) {
      return applyTemplate("products/{id}", {
        id: decodeURIComponent(parts[3]),
      });
    }
  }

  if (parts.length === 3 && resource === "ebay-sold-prices") {
    return "ebay-sold-prices";
  }

  if (parts.length === 3 && resource === "ebay-sold-offers") {
    return "ebay-sold-offers";
  }

  if (parts.length === 3 && resource === "history-prices") {
    return "history-prices";
  }

  return "";
}

async function proxyTcggoGet({ request, env, ctx, allowOrigin, upstreamPath, params, refresh, debug }) {
  const apiKey = getTcggoApiKey(env);
  const authMode = getAuthMode(env);

  if (!apiKey && authMode !== "none") {
    return jsonResponse(
      {
        ok: false,
        error: "Missing TCGGO API key. Add TCGGO_API_KEY or TCGGO_RAPIDAPI_KEY as a Cloudflare Worker secret.",
      },
      { status: 500 },
      allowOrigin,
    );
  }

  const upstreamUrl = buildUpstreamUrl(env, upstreamPath, params, apiKey, authMode);
  const cacheTtl = getEnvInt(env, "CACHE_TTL_SECONDS", 900);
  const canCache = cacheTtl > 0 && !refresh;
  const cacheKey = buildCacheKey(request, upstreamPath, params);
  const cache = caches.default;

  if (canCache) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      return withResponseHeaders(cached, allowOrigin, {
        "x-pv-cache": "HIT",
        "x-pv-upstream-path": debug ? upstreamPath : null,
      });
    }
  }

  const upstreamRes = await fetchTcggo(env, upstreamUrl, apiKey, authMode);
  const text = await upstreamRes.text();

  const contentType = upstreamRes.headers.get("content-type") || "application/json; charset=utf-8";
  const headers = new Headers();
  headers.set("content-type", contentType.includes("application/json") ? "application/json; charset=utf-8" : contentType);
  headers.set("cache-control", upstreamRes.ok && cacheTtl > 0 ? `public, max-age=${cacheTtl}` : "no-store");
  headers.set("x-pv-cache", canCache ? "MISS" : "BYPASS");
  headers.set("x-pv-upstream-status", String(upstreamRes.status));
  if (debug) {
    headers.set("x-pv-upstream-path", upstreamPath);
  }

  let bodyText = text;
  if (!upstreamRes.ok) {
    bodyText = JSON.stringify({
      ok: false,
      error: "TCGGO upstream request failed.",
      upstreamStatus: upstreamRes.status,
      upstreamBody: parseJsonSafe(text) || text.slice(0, 1000),
      path: debug ? upstreamPath : undefined,
    });
    headers.set("content-type", "application/json; charset=utf-8");
  }

  const response = new Response(bodyText, {
    status: upstreamRes.ok ? 200 : upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers,
  });

  const finalResponse = withCorsHeaders(response, allowOrigin);

  if (canCache && upstreamRes.ok) {
    ctx.waitUntil(cache.put(cacheKey, finalResponse.clone()));
  }

  return finalResponse;
}

async function fetchTcggo(env, upstreamUrl, apiKey, authMode) {
  const timeoutMs = getEnvInt(env, "TCGGO_TIMEOUT_MS", 10000);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort("timeout"), timeoutMs);

  const headers = new Headers();
  headers.set("accept", "application/json");

  const configuredBase = String(
    env.TCGGO_API_BASE_URL || "https://pokemon-tcg-api.p.rapidapi.com",
  ).trim();
  const host = String(env.TCGGO_API_HOST || "").trim()
    || new URL(configuredBase).host;
  if ((authMode === "headers" || authMode === "both") && apiKey) {
    headers.set("x-rapidapi-key", apiKey);
    headers.set("x-rapidapi-host", host);
  }

  if (authMode === "bearer" && apiKey) {
    headers.set("authorization", `Bearer ${apiKey}`);
  }

  try {
    return await fetch(upstreamUrl.toString(), {
      method: "GET",
      headers,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

function buildUpstreamUrl(env, upstreamPath, params, apiKey, authMode) {
  const base = String(env.TCGGO_API_BASE_URL || "https://pokemon-tcg-api.p.rapidapi.com")
    .trim()
    .replace(/\/+$/, "");

  if (!base) throw new Error("Missing TCGGO_API_BASE_URL.");

  const cleanPath = String(upstreamPath || "").replace(/^\/+/, "");
  const url = new URL(`${base}/${cleanPath}`);

  for (const [key, value] of Object.entries(params || {})) {
    if (value == null) continue;
    const s = String(value).trim();
    if (!s) continue;
    url.searchParams.set(key, s);
  }

  if ((authMode === "query" || authMode === "both") && apiKey) {
    const queryKeyName = String(env.TCGGO_QUERY_KEY_NAME || "rapidapi-key").trim() || "rapidapi-key";
    url.searchParams.set(queryKeyName, apiKey);
  }

  return url;
}

function applyTemplate(template, values) {
  return String(template || "")
    .replace(/\{game\}/g, encodeURIComponent(values.game || "pokemon"))
    .replace(/\{id\}/g, encodeURIComponent(values.id || ""));
}

function sanitizePathPart(value) {
  const s = String(value || "").trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,64}$/.test(s)) return "";
  return s;
}

function copySearchParams(searchParams, options = {}) {
  const skip = new Set((options.skip || []).map((x) => String(x).toLowerCase()));
  const out = {};

  for (const [key, value] of searchParams.entries()) {
    if (skip.has(String(key).toLowerCase())) continue;
    // Current TCGGO market endpoints expect `id`. Preserve compatibility with
    // older UI/config values that used cardId or productId.
    const normalizedKey = /^(cardId|productId)$/i.test(key) ? "id" : key;
    out[normalizedKey] = value;
  }

  return out;
}

function buildCacheKey(request, upstreamPath, params) {
  const requestUrl = new URL(request.url);
  const cacheUrl = new URL(requestUrl.origin);
  cacheUrl.pathname = `/__tcggo_cache__/${upstreamPath.replace(/^\/+/, "")}`;

  const sortedKeys = Object.keys(params || {}).sort();
  for (const key of sortedKeys) {
    const value = params[key];
    if (value != null && String(value).trim()) {
      cacheUrl.searchParams.set(key, String(value));
    }
  }

  return new Request(cacheUrl.toString(), {
    method: "GET",
    headers: {
      "x-route-version": ROUTE_VERSION,
    },
  });
}

function getTcggoApiKey(env) {
  return String(env.TCGGO_API_KEY || env.TCGGO_RAPIDAPI_KEY || "").trim();
}

function getAuthMode(env) {
  const mode = String(env.TCGGO_AUTH_MODE || "headers").trim().toLowerCase();
  if (["headers", "bearer", "query", "both", "none"].includes(mode)) return mode;
  return "headers";
}

function getEnvInt(env, key, fallback) {
  const raw = env && env[key];
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

function getAllowedOrigin(request, env) {
  const origin = request.headers.get("Origin") || "";
  const raw = String(env.ALLOWED_ORIGINS || "").trim();

  if (!raw) return "*";

  const allowed = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (!origin) return "*";
  if (allowed.includes(origin)) return origin;

  return "null";
}

function corsHeaders(allowOrigin) {
  const headers = new Headers();
  headers.set("access-control-allow-origin", allowOrigin || "*");
  headers.set("access-control-allow-methods", "GET,OPTIONS");
  headers.set("access-control-allow-headers", "content-type,authorization");
  headers.set("access-control-max-age", "86400");
  if (allowOrigin && allowOrigin !== "*") {
    headers.append("vary", "Origin");
  }
  return headers;
}

function jsonResponse(body, init = {}, allowOrigin = "*") {
  const headers = new Headers(init.headers || {});
  headers.set("content-type", "application/json; charset=utf-8");

  for (const [key, value] of corsHeaders(allowOrigin)) {
    headers.set(key, value);
  }

  headers.set("x-content-type-options", "nosniff");

  return new Response(JSON.stringify(body, null, 2), {
    ...init,
    headers,
  });
}

function withCorsHeaders(response, allowOrigin) {
  const headers = new Headers(response.headers);

  for (const [key, value] of corsHeaders(allowOrigin)) {
    headers.set(key, value);
  }

  headers.set("x-content-type-options", "nosniff");

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function withResponseHeaders(response, allowOrigin, extraHeaders = {}) {
  const headers = new Headers(response.headers);

  for (const [key, value] of corsHeaders(allowOrigin)) {
    headers.set(key, value);
  }

  for (const [key, value] of Object.entries(extraHeaders || {})) {
    if (value == null) continue;
    headers.set(key, String(value));
  }

  headers.set("x-content-type-options", "nosniff");

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function parseJsonSafe(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
