// Copy this file to config.js for local testing.
// Do NOT put your TCGGO/RapidAPI key here. The browser should only call your Worker proxy.

window.TCGGO_LAB_CONFIG = {
  // Deployed Cloudflare Worker. Use http://localhost:8787 for local Worker development.
  API_BASE_URL: "https://pokevalutor-v2.lreyperez18.workers.dev",

  // The docs paths use /{game}/..., so keep this configurable.
  GAME: "pokemon",

  // Default search parameter based on your current branch notes.
  CARD_SEARCH_PARAM: "search",
  PRODUCT_SEARCH_PARAM: "search",

  // Helpful while learning the API shape.
  DEFAULT_LIMIT: "20",

  // Local browser cache to reduce repeat test calls.
  BROWSER_CACHE_TTL_SECONDS: 300
};
