/* TCGGO API Lab - no build step */
(function () {
  const DEFAULTS = {
    API_BASE_URL: "https://pokevalutor-v2.lreyperez18.workers.dev",
    GAME: "pokemon",
    CARD_SEARCH_PARAM: "search",
    PRODUCT_SEARCH_PARAM: "search",
    DEFAULT_LIMIT: "20",
    BROWSER_CACHE_TTL_SECONDS: 300
  };

  const config = Object.assign({}, DEFAULTS, window.TCGGO_LAB_CONFIG || {});
  const state = {
    selectedType: "",
    selectedItem: null,
    selectedDetail: null,
    lastRaw: {},
    lastDetailUrl: "",
    requestCountDate: todayKey(),
    requestCount: 0
  };

  const els = {
    workerBase: byId("worker-base"),
    gameValue: byId("game-value"),
    requestCount: byId("request-count"),
    healthCheck: byId("health-check"),
    healthStatus: byId("health-status"),

    apiBase: byId("api-base"),
    gameInput: byId("game-input"),
    cacheTtl: byId("cache-ttl"),
    forceRefresh: byId("force-refresh"),

    cardForm: byId("card-search-form"),
    cardQuery: byId("card-query"),
    cardSearchParam: byId("card-search-param"),
    cardExtraParams: byId("card-extra-params"),
    cardStatus: byId("card-status"),
    cardResults: byId("card-results"),

    productForm: byId("product-search-form"),
    productQuery: byId("product-query"),
    productSearchParam: byId("product-search-param"),
    productExtraParams: byId("product-extra-params"),
    productStatus: byId("product-status"),
    productResults: byId("product-results"),

    detail: byId("detail"),
    detailType: byId("detail-type"),
    detailTitle: byId("detail-title"),
    detailSubtitle: byId("detail-subtitle"),
    detailImage: byId("detail-image"),
    detailFields: byId("detail-fields"),
    reloadDetail: byId("reload-detail"),
    copyDetailId: byId("copy-detail-id"),
    priceBody: byId("price-table-body"),
    baselinePrice: byId("baseline-price"),
    tcggoPriceSelect: byId("tcggo-price-select"),
    compareOutput: byId("compare-output"),

    marketForm: byId("market-form"),
    marketEntityType: byId("market-entity-type"),
    marketIdParam: byId("market-id-param"),
    marketIdValue: byId("market-id-value"),
    marketNameParam: byId("market-name-param"),
    marketNameValue: byId("market-name-value"),
    marketExtraParams: byId("market-extra-params"),
    marketStatus: byId("market-status"),
    marketSummary: byId("market-summary"),

    rawJson: byId("raw-json"),
    copyRaw: byId("copy-raw")
  };

  init();

  function init() {
    loadRequestCount();
    els.apiBase.value = String(config.API_BASE_URL || DEFAULTS.API_BASE_URL).replace(/\/$/, "");
    els.gameInput.value = String(config.GAME || DEFAULTS.GAME);
    els.cacheTtl.value = String(config.BROWSER_CACHE_TTL_SECONDS ?? DEFAULTS.BROWSER_CACHE_TTL_SECONDS);
    els.cardSearchParam.value = String(config.CARD_SEARCH_PARAM || DEFAULTS.CARD_SEARCH_PARAM);
    els.productSearchParam.value = String(config.PRODUCT_SEARCH_PARAM || DEFAULTS.PRODUCT_SEARCH_PARAM);
    els.cardExtraParams.value = `limit=${encodeURIComponent(config.DEFAULT_LIMIT || "20")}&lang=en`;
    els.productExtraParams.value = `limit=${encodeURIComponent(config.DEFAULT_LIMIT || "20")}&lang=en`;
    syncHeader();

    els.healthCheck.addEventListener("click", checkHealth);
    els.cardForm.addEventListener("submit", onCardSearch);
    els.productForm.addEventListener("submit", onProductSearch);
    els.reloadDetail.addEventListener("click", () => {
      if (state.selectedType && state.selectedItem) {
        void loadDetail(state.selectedType, getId(state.selectedItem), true);
      }
    });
    els.copyDetailId.addEventListener("click", copySelectedId);
    els.copyRaw.addEventListener("click", copyRawJson);
    els.baselinePrice.addEventListener("input", renderComparison);
    els.tcggoPriceSelect.addEventListener("change", renderComparison);

    document.querySelectorAll("[data-market-endpoint]").forEach((button) => {
      button.addEventListener("click", () => loadMarketEndpoint(button.dataset.marketEndpoint));
    });

    [els.apiBase, els.gameInput, els.cacheTtl].forEach((input) => {
      input.addEventListener("input", syncHeader);
    });
  }

  function byId(id) {
    return document.getElementById(id);
  }

  function todayKey() {
    return new Date().toISOString().slice(0, 10);
  }

  function loadRequestCount() {
    try {
      const parsed = JSON.parse(localStorage.getItem("tcggo-lab:request-count") || "{}");
      if (parsed.date === todayKey()) {
        state.requestCount = Number(parsed.count || 0);
      }
    } catch {
      state.requestCount = 0;
    }
  }

  function incrementRequestCount() {
    state.requestCountDate = todayKey();
    state.requestCount += 1;
    try {
      localStorage.setItem("tcggo-lab:request-count", JSON.stringify({
        date: state.requestCountDate,
        count: state.requestCount
      }));
    } catch {
      // ignore
    }
    syncHeader();
  }

  function syncHeader() {
    const base = getApiBase();
    const game = getGame();
    els.workerBase.textContent = base;
    els.gameValue.textContent = game;
    els.requestCount.textContent = String(state.requestCount);
  }

  function getApiBase() {
    return String(els.apiBase.value || config.API_BASE_URL || DEFAULTS.API_BASE_URL).replace(/\/$/, "");
  }

  function getGame() {
    return String(els.gameInput.value || config.GAME || DEFAULTS.GAME).trim() || "pokemon";
  }

  function getCacheTtlMs() {
    const seconds = Number(els.cacheTtl.value);
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
  }

  async function checkHealth() {
    els.healthStatus.textContent = "Checking Worker...";
    try {
      const data = await apiGet("/health", {}, { noCache: true });
      els.healthStatus.textContent = data?.ok ? "Worker is reachable." : "Worker responded, but did not return ok=true.";
      setRaw(data);
    } catch (err) {
      els.healthStatus.textContent = `Health check failed: ${friendlyError(err)}`;
    }
  }

  async function onCardSearch(event) {
    event.preventDefault();
    const query = els.cardQuery.value.trim();
    if (!query) {
      els.cardStatus.textContent = "Enter a card search term.";
      return;
    }

    const paramName = els.cardSearchParam.value.trim() || "search";
    const params = parseQueryString(els.cardExtraParams.value);
    params.set(paramName, query);

    els.cardStatus.textContent = "Searching cards...";
    els.cardResults.innerHTML = "";
    try {
      const data = await apiGet(`/api/${encodeURIComponent(getGame())}/cards/search`, params);
      setRaw(data);
      const rows = normalizeList(data, "card");
      renderResults(els.cardResults, rows, "card");
      els.cardStatus.textContent = rows.length ? `Found ${rows.length} card result(s).` : "No card results found. Try changing the search param name or extra params.";
    } catch (err) {
      els.cardStatus.textContent = `Card search failed: ${friendlyError(err)}`;
    }
  }

  async function onProductSearch(event) {
    event.preventDefault();
    const query = els.productQuery.value.trim();
    if (!query) {
      els.productStatus.textContent = "Enter a product search term.";
      return;
    }

    const paramName = els.productSearchParam.value.trim() || "search";
    const params = parseQueryString(els.productExtraParams.value);
    params.set(paramName, query);

    els.productStatus.textContent = "Searching products...";
    els.productResults.innerHTML = "";
    try {
      const data = await apiGet(`/api/${encodeURIComponent(getGame())}/products/search`, params);
      setRaw(data);
      const rows = normalizeList(data, "product");
      renderResults(els.productResults, rows, "product");
      els.productStatus.textContent = rows.length ? `Found ${rows.length} product result(s).` : "No product results found. Try changing the search param name or extra params.";
    } catch (err) {
      els.productStatus.textContent = `Product search failed: ${friendlyError(err)}`;
    }
  }

  async function loadDetail(type, id, refresh) {
    if (!id) return;
    state.selectedType = type;
    const endpoint = type === "product"
      ? `/api/${encodeURIComponent(getGame())}/products/${encodeURIComponent(id)}`
      : `/api/${encodeURIComponent(getGame())}/cards/${encodeURIComponent(id)}`;
    state.lastDetailUrl = endpoint;

    const statusEl = type === "product" ? els.productStatus : els.cardStatus;
    statusEl.textContent = `Loading ${type} detail...`;

    try {
      const params = new URLSearchParams();
      params.set("lang", "en");
      if (refresh) params.set("refresh", "1");
      const data = await apiGet(endpoint, params, { forceRefresh: refresh });
      setRaw(data);
      const detail = unwrapOne(data);
      state.selectedDetail = detail;
      renderDetail(type, detail);
      statusEl.textContent = "";
      primeMarketForm(type, detail);
    } catch (err) {
      statusEl.textContent = `Detail failed: ${friendlyError(err)}`;
    }
  }

  async function loadMarketEndpoint(endpointName) {
    const entityType = els.marketEntityType.value || "card";
    const params = parseQueryString(els.marketExtraParams.value);

    const idParam = els.marketIdParam.value.trim();
    const idValue = els.marketIdValue.value.trim();
    if (idParam && idValue) params.set(idParam, idValue);

    const nameParam = els.marketNameParam.value.trim();
    const nameValue = els.marketNameValue.value.trim();
    if (nameParam && nameValue) params.set(nameParam, nameValue);

    if (!params.has("lang")) params.set("lang", "en");

    const endpoint = `/api/${encodeURIComponent(getGame())}/${endpointName}`;
    els.marketStatus.textContent = `Loading ${endpointName}...`;

    try {
      const data = await apiGet(endpoint, params);
      setRaw(data);
      renderMarketSummary(endpointName, data, entityType);
      els.marketStatus.textContent = `${labelEndpoint(endpointName)} loaded.`;
    } catch (err) {
      els.marketStatus.textContent = `${labelEndpoint(endpointName)} failed: ${friendlyError(err)}`;
    }
  }

  async function apiGet(path, params, options) {
    const url = new URL(path, `${getApiBase()}/`);
    const search = params instanceof URLSearchParams ? params : new URLSearchParams(params || {});
    for (const [key, value] of search.entries()) {
      if (value !== "" && value != null) url.searchParams.set(key, value);
    }

    const force = Boolean(options?.forceRefresh || els.forceRefresh.checked || url.searchParams.get("refresh") === "1");
    const ttl = getCacheTtlMs();
    const cacheKey = `tcggo-lab:cache:${url.toString()}`;

    if (!force && ttl > 0) {
      const cached = cacheGet(cacheKey);
      if (cached) {
        return Object.assign({}, cached, { _labCache: "browser" });
      }
    }

    const res = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: force ? "no-store" : "default"
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { ok: false, rawText: text };
    }

    incrementRequestCount();

    if (!res.ok) {
      const err = new Error(String(data?.error || data?.message || `Request failed (${res.status})`));
      err.status = res.status;
      err.payload = data;
      throw err;
    }

    if (!force && ttl > 0) cacheSet(cacheKey, data, ttl);
    els.forceRefresh.checked = false;
    return data;
  }

  function cacheGet(key) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || "null");
      if (!parsed || Date.now() > Number(parsed.expiresAt)) {
        localStorage.removeItem(key);
        return null;
      }
      return parsed.value;
    } catch {
      return null;
    }
  }

  function cacheSet(key, value, ttlMs) {
    try {
      localStorage.setItem(key, JSON.stringify({
        value,
        expiresAt: Date.now() + ttlMs
      }));
    } catch {
      // ignore
    }
  }

  function parseQueryString(value) {
    const params = new URLSearchParams();
    const raw = String(value || "").trim().replace(/^\?/, "");
    if (!raw) return params;

    for (const piece of raw.split("&")) {
      if (!piece.trim()) continue;
      const idx = piece.indexOf("=");
      if (idx === -1) {
        params.set(decode(piece.trim()), "");
      } else {
        params.set(decode(piece.slice(0, idx).trim()), decode(piece.slice(idx + 1).trim()));
      }
    }

    return params;
  }

  function decode(value) {
    try {
      return decodeURIComponent(String(value || "").replace(/\+/g, " "));
    } catch {
      return String(value || "");
    }
  }

  function normalizeList(data, type) {
    const root = unwrapData(data);
    const candidates = [
      root,
      root?.results,
      root?.items,
      root?.data,
      root?.cards,
      root?.products,
      root?.rows,
      data?.results,
      data?.items,
      data?.cards,
      data?.products
    ];

    for (const candidate of candidates) {
      if (Array.isArray(candidate)) {
        return candidate.map((item) => normalizeItem(item, type)).filter(Boolean);
      }
    }

    if (root && typeof root === "object") {
      const nestedArray = Object.values(root).find(Array.isArray);
      if (Array.isArray(nestedArray)) {
        return nestedArray.map((item) => normalizeItem(item, type)).filter(Boolean);
      }
    }

    return [];
  }

  function unwrapData(data) {
    if (data?.data && typeof data.data === "object") return data.data;
    return data;
  }

  function unwrapOne(data) {
    const root = unwrapData(data);
    if (Array.isArray(root)) return root[0] || {};
    if (root?.card && typeof root.card === "object") return root.card;
    if (root?.product && typeof root.product === "object") return root.product;
    if (root?.item && typeof root.item === "object") return root.item;
    return root || {};
  }

  function normalizeItem(item, type) {
    if (!item || typeof item !== "object") return null;
    const id = getId(item);
    const name = getName(item, type === "product" ? "Product" : "Card");
    if (!id && !name) return null;

    return {
      raw: item,
      id,
      name,
      subtitle: getSubtitle(item),
      image: getImage(item),
      badges: getBadges(item)
    };
  }

  function getId(item) {
    return safeString(item?.id || item?.cardId || item?.card_id || item?.productId || item?.product_id || item?._id || item?.uuid || item?.tcggoId || item?.tcggo_id);
  }

  function getName(item, fallback) {
    return safeString(item?.name || item?.title || item?.listingTitle || item?.listing_title || item?.cardName || item?.card_name || item?.productName || item?.product_name, fallback || "Unknown");
  }

  function getSubtitle(item) {
    const setName = safeString(item?.set?.name || item?.expansion?.name || item?.setName || item?.set_name || item?.expansionName || item?.expansion_name);
    const number = safeString(item?.number || item?.card_no || item?.cardNo || item?.collectorNumber || item?.collector_number);
    const rarity = safeString(item?.rarity || item?.rarityName || item?.rarity_name);
    const price = item?.price ?? item?.salePrice ?? item?.sale_price ?? item?.soldPrice ?? item?.sold_price ?? item?.amount;
    const date = safeString(item?.soldAt || item?.sold_at || item?.date || item?.createdAt || item?.created_at);
    return [setName, number ? `#${number}` : "", rarity, Number.isFinite(Number(price)) ? formatMoney(price) : "", date].filter(Boolean).join(" • ");
  }

  function getImage(item) {
    const direct = item?.image || item?.imageUrl || item?.image_url || item?.thumbnail || item?.thumbnailUrl || item?.thumbnail_url;
    if (typeof direct === "string") return direct;

    const images = item?.images;
    if (Array.isArray(images)) {
      const front = images.find((img) => String(img?.type || "").toLowerCase() === "front") || images[0];
      return front?.large || front?.medium || front?.small || front?.url || "";
    }
    if (images && typeof images === "object") {
      return images.large || images.medium || images.small || images.url || images.front || "";
    }
    return "";
  }

  function getBadges(item) {
    return [
      getId(item),
      safeString(item?.type || item?.category || item?.rarity),
      safeString(item?.language || item?.lang),
      safeString(item?.releaseDate || item?.release_date)
    ].filter(Boolean).slice(0, 4);
  }

  function renderResults(container, rows, type) {
    container.innerHTML = "";
    if (!rows.length) return;

    for (const row of rows) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "result-card";
      card.innerHTML = `
        ${row.image ? `<img src="${escapeAttr(row.image)}" alt="${escapeAttr(row.name)} image" loading="lazy">` : ""}
        <span class="result-card-body">
          <h3>${escapeHtml(row.name)}</h3>
          <span class="muted">${escapeHtml(row.subtitle || "No subtitle available")}</span>
          <span class="badge-row">${row.badges.map((b) => `<span class="badge">${escapeHtml(b)}</span>`).join("")}</span>
        </span>
      `;
      card.addEventListener("click", () => {
        state.selectedType = type;
        state.selectedItem = row.raw;
        void loadDetail(type, row.id || getId(row.raw), false);
      });
      container.appendChild(card);
    }
  }

  function renderDetail(type, item) {
    const id = getId(item);
    const name = getName(item, type === "product" ? "Product" : "Card");
    const image = getImage(item);
    const subtitle = getSubtitle(item);

    els.detail.hidden = false;
    els.detailType.textContent = type === "product" ? "Product detail" : "Card detail";
    els.detailTitle.textContent = name;
    els.detailSubtitle.textContent = subtitle || id || "";
    if (image) {
      els.detailImage.src = image;
      els.detailImage.alt = `${name} image`;
      els.detailImage.hidden = false;
    } else {
      els.detailImage.removeAttribute("src");
      els.detailImage.alt = "";
      els.detailImage.hidden = true;
    }

    const rows = [
      ["ID", id],
      ["Name", name],
      ["Set / Expansion", safeString(item?.set?.name || item?.expansion?.name || item?.setName || item?.expansionName)],
      ["Number", safeString(item?.number || item?.card_no || item?.cardNo || item?.collectorNumber)],
      ["Rarity / Type", safeString(item?.rarity || item?.type || item?.category)],
      ["Updated", safeString(item?.updatedAt || item?.updated_at || item?.lastUpdated || item?.last_updated)]
    ].filter(([, value]) => value);

    els.detailFields.innerHTML = rows.map(([key, value]) => `
      <div><dt>${escapeHtml(key)}</dt><dd>${escapeHtml(value)}</dd></div>
    `).join("");

    renderPriceTable(extractPriceRows(item));
    primeMarketForm(type, item);
    document.getElementById("detail").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function extractPriceRows(input) {
    const item = unwrapOne(input);
    const rows = [];

    if (Array.isArray(item?.variants)) {
      for (const variant of item.variants) {
        const variantName = safeString(variant?.name || variant?.variant || variant?.printing, "Variant");
        rows.push(...extractRowsFromPrices(variant?.prices, variantName));
      }
    }

    rows.push(...extractRowsFromPrices(item?.prices, "Direct price"));
    rows.push(...extractRowsFromPrices(item?.price, "Direct price"));
    rows.push(...extractRowsFromPrices(item?.marketPrices, "Market prices"));
    rows.push(...extractRowsFromPrices(item?.market_prices, "Market prices"));

    if (!rows.length) {
      const loose = scanLoosePriceFields(item);
      rows.push(...loose);
    }

    const seen = new Set();
    return rows.filter((row) => {
      const key = JSON.stringify(row);
      if (seen.has(key)) return false;
      seen.add(key);
      return row.market != null || row.low != null || row.high != null;
    }).slice(0, 60);
  }

  function extractRowsFromPrices(prices, source) {
    const rows = [];
    if (!prices) return rows;

    if (Array.isArray(prices)) {
      for (const price of prices) {
        if (price && typeof price === "object") {
          rows.push(priceRow(source, price));
        }
      }
      return rows;
    }

    if (typeof prices === "object") {
      for (const [key, value] of Object.entries(prices)) {
        if (value && typeof value === "object") {
          rows.push(priceRow(`${source}: ${key}`, value));
        } else if (isPriceLike(key) && Number.isFinite(Number(value))) {
          rows.push({ source, condition: key, market: Number(value), low: null, high: null });
        }
      }
    }

    return rows;
  }

  function priceRow(source, price) {
    return {
      source: safeString(price?.variant || price?.name || price?.source || price?.sourceMarket || price?.marketplace, source),
      condition: safeString(price?.condition || price?.grade || price?.label || price?.type, "n/a"),
      market: numberOrNull(price?.market ?? price?.marketPrice ?? price?.market_price ?? price?.median ?? price?.medianPrice ?? price?.price ?? price?.value),
      low: numberOrNull(price?.low ?? price?.lowPrice ?? price?.low_price ?? price?.min),
      high: numberOrNull(price?.high ?? price?.highPrice ?? price?.high_price ?? price?.max)
    };
  }

  function scanLoosePriceFields(item) {
    if (!item || typeof item !== "object") return [];
    const rows = [];
    for (const [key, value] of Object.entries(item)) {
      if (isPriceLike(key) && Number.isFinite(Number(value))) {
        rows.push({
          source: key,
          condition: "n/a",
          market: Number(value),
          low: null,
          high: null
        });
      }
    }
    return rows;
  }

  function isPriceLike(key) {
    return /price|market|median|low|high|value/i.test(String(key || ""));
  }

  function renderPriceTable(rows) {
    els.priceBody.innerHTML = "";
    els.tcggoPriceSelect.innerHTML = "";

    if (!rows.length) {
      els.priceBody.innerHTML = '<tr><td colspan="5">No obvious price fields detected. Check the raw JSON response.</td></tr>';
      els.tcggoPriceSelect.innerHTML = '<option value="">No detected prices</option>';
      renderComparison();
      return;
    }

    for (const row of rows) {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${escapeHtml(row.source)}</td>
        <td>${escapeHtml(row.condition)}</td>
        <td>${escapeHtml(formatMoney(row.market))}</td>
        <td>${escapeHtml(formatMoney(row.low))}</td>
        <td>${escapeHtml(formatMoney(row.high))}</td>
      `;
      els.priceBody.appendChild(tr);

      for (const [label, value] of [["Market", row.market], ["Low", row.low], ["High", row.high]]) {
        if (Number.isFinite(Number(value))) {
          const opt = document.createElement("option");
          opt.value = String(value);
          opt.textContent = `${row.source} / ${row.condition} / ${label}: ${formatMoney(value)}`;
          els.tcggoPriceSelect.appendChild(opt);
        }
      }
    }

    if (!els.tcggoPriceSelect.options.length) {
      els.tcggoPriceSelect.innerHTML = '<option value="">No numeric prices</option>';
    }
    renderComparison();
  }

  function primeMarketForm(type, item) {
    const id = getId(item);
    const name = getName(item, "");
    els.marketEntityType.value = type === "product" ? "product" : "card";
    els.marketIdParam.value = "id";
    els.marketIdValue.value = id;
    els.marketNameValue.value = name;
  }

  function renderMarketSummary(endpointName, data) {
    const rows = normalizeList(data, "market");
    const root = unwrapData(data);

    if (rows.length) {
      els.marketSummary.innerHTML = "";
      for (const row of rows.slice(0, 24)) {
        const div = document.createElement("article");
        div.className = "result-card market-result";
        div.tabIndex = 0;
        div.setAttribute("role", "button");
        div.setAttribute("aria-label", `View raw JSON for ${row.name}`);
        div.innerHTML = `
          <span class="result-card-body">
            <h3>${escapeHtml(row.name)}</h3>
            <span class="muted">${escapeHtml(row.subtitle || labelEndpoint(endpointName))}</span>
            <span class="badge-row">${row.badges.map((b) => `<span class="badge">${escapeHtml(b)}</span>`).join("")}</span>
          </span>
        `;
        const showRaw = () => {
          setRaw(row.raw);
          els.marketStatus.textContent = `Showing raw JSON for ${row.name}.`;
          document.getElementById("raw").scrollIntoView({ behavior: "smooth", block: "start" });
        };
        div.addEventListener("click", showRaw);
        div.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            showRaw();
          }
        });
        els.marketSummary.appendChild(div);
      }
      return;
    }

    const summary = summarizeObject(root);
    els.marketSummary.innerHTML = `
      <article class="result-card">
        <span class="result-card-body">
          <h3>${escapeHtml(labelEndpoint(endpointName))}</h3>
          <span class="muted">${escapeHtml(summary)}</span>
        </span>
      </article>
    `;
  }

  function summarizeObject(value) {
    if (Array.isArray(value)) return `${value.length} row(s) returned.`;
    if (value && typeof value === "object") {
      const keys = Object.keys(value).slice(0, 8);
      return keys.length ? `Object keys: ${keys.join(", ")}` : "Empty object returned.";
    }
    return String(value ?? "No data returned.");
  }

  function renderComparison() {
    const baseline = Number(els.baselinePrice.value);
    const selected = Number(els.tcggoPriceSelect.value);
    els.compareOutput.classList.remove("good", "bad");

    if (!Number.isFinite(baseline) || baseline <= 0 || !Number.isFinite(selected) || selected <= 0) {
      els.compareOutput.textContent = "Enter a Scrydex baseline and select a TCGGO price.";
      return;
    }

    const diff = selected - baseline;
    const pct = baseline ? (diff / baseline) * 100 : 0;
    const absPct = Math.abs(pct);
    els.compareOutput.textContent = `TCGGO is ${formatMoney(Math.abs(diff))} ${diff >= 0 ? "higher" : "lower"} (${pct.toFixed(1)}%).`;
    els.compareOutput.classList.add(absPct <= 10 ? "good" : "bad");
  }

  async function copySelectedId() {
    const id = getId(state.selectedDetail || state.selectedItem || {});
    if (!id) return;
    await navigator.clipboard?.writeText(id);
  }

  async function copyRawJson() {
    await navigator.clipboard?.writeText(JSON.stringify(state.lastRaw || {}, null, 2));
  }

  function setRaw(data) {
    state.lastRaw = data || {};
    els.rawJson.textContent = JSON.stringify(state.lastRaw, null, 2);
  }

  function labelEndpoint(value) {
    return String(value || "")
      .split("-")
      .map((part) => part ? part[0].toUpperCase() + part.slice(1) : "")
      .join(" ");
  }

  function safeString(value, fallback) {
    const s = String(value ?? "").trim();
    return s || fallback || "";
  }

  function numberOrNull(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function formatMoney(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return "n/a";
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 2
      }).format(n);
    } catch {
      return `$${n.toFixed(2)}`;
    }
  }

  function friendlyError(err) {
    const status = err?.status ? `${err.status} ` : "";
    return `${status}${err?.message || "Unknown error"}`.trim();
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escapeAttr(value) {
    return escapeHtml(value).replace(/`/g, "&#96;");
  }
})();
