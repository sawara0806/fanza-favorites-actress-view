(() => {
  const state = {
    movies: [],
    query: "",
    sort: "count",
    mode: "normal",
    activeActor: "",
    hiddenNodes: [],
    loading: false,
    enriched: 0,
    loadingMessage: "",
    generation: 0,
    actorProfiles: {},
    manualAssignments: {},
    manualExclusions: {},
    detailClassifications: {},
    favoriteProductIndex: null,
    favoriteProductIndexLoading: null,
    favoriteActressIdentityIndex: null,
    activeActressPanelKey: "",
    loadedPageUrls: new Set(),
    scanInfo: {
      anchors: 0,
      rawProducts: 0,
      actorLinks: 0,
      productLinks: 0,
      uniqueProducts: 0,
      sourceCards: 0,
      pages: 1,
      totalPages: 1,
      failedPages: 0,
      actressPages: 0,
      failedActressPages: 0,
      detailPages: 0,
      detailActors: 0,
      detailMerged: 0,
      detailEmpty: 0,
      detailActorLinks: 0,
      detailKnownHits: 0,
      detailFallbacks: 0,
      detailTargets: 0,
      detailCached: 0,
      detailUnverified: 0,
      detailChecked: 0,
      dashActors: 0,
      unverifiedMovies: 0,
      detailExpandClicks: 0,
      detailOverLimit: 0,
      droppedMovies: 0,
      missingMovieUrls: 0,
      missingMovieTitles: 0,
      scanErrors: 0,
      profileImageCandidates: 0,
      profileDetailPages: 0,
      profileDetailImageCandidates: 0,
      profileDetailImages: 0,
      guessedProfileImageCandidates: 0,
      guessedProfileImages: 0,
      cachedProfileImages: 0,
      detailFramePages: 0,
      detailFrameActors: 0
    },
    detailSamples: [],
    profileSamples: [],
    scanErrorSamples: []
  };

  const ROOT_ID = "fv-inline-root";
  const DETAIL_FRAME_ID = "fv-detail-frame";
  const HIDDEN_CLASS = "fv-source-hidden";
  const PROFILE_CACHE_KEY = "fvActorProfilesV3";
  const ASSIGNMENT_CACHE_KEY = "fvManualAssignmentsV1";
  const EXCLUSION_CACHE_KEY = "fvManualExclusionsV1";
  const DETAIL_ACTOR_LIMIT = 3;
  const DETAIL_CLASSIFICATION_CACHE_KEY = "fvDetailClassificationsV15";
  const FAVORITE_PRODUCT_INDEX_CACHE_KEY = "fvFavoriteProductIndexV1";
  const DASH_ACTOR_NAME = "----";
  const DASH_ACTOR_KEY = "dash:----";
  const UNREGISTERED_ACTOR_FILTER_KEY = "filter:unregistered-actors";
  const APP_VERSION = "0.1.163";
  const CLEANUP_KEY = "__fanzaFavoritesCleanup";
  const fetchCache = new Map();
  let refreshTimer = null;
  let lastPageSignature = "";
  let pageObserver = null;
  let detailFrameCleanup = null;
  let routeTimer = null;
  let mountedPageKind = "";

  function normalize(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function escapeHtml(value) {
    return String(value || "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function isSupportedBookmarkPage(url = location.href) {
    try {
      const parsed = new URL(url);
      const allowedHost = /(^|\.)dmm\.co\.jp$/.test(parsed.hostname)
        || /(^|\.)fanza\.co\.jp$/.test(parsed.hostname);
      return allowedHost
        && /^\/bookmark(?:-actress)?\/?/.test(parsed.pathname);
    } catch {
      return false;
    }
  }

  function isFavoriteActressPage(url = location.href) {
    try {
      return /\/bookmark-actress\/?/.test(new URL(url, location.href).pathname);
    } catch {
      return false;
    }
  }

  function currentBookmarkPageKind() {
    return isFavoriteActressPage() ? "actress" : "products";
  }

  function watchBookmarkRoute() {
    window.clearInterval(routeTimer);
    routeTimer = window.setInterval(() => {
      if (!isSupportedBookmarkPage()) return;
      const root = document.querySelector(`#${ROOT_ID}`);
      const missingRequiredRoot = mountedPageKind === "actress" && !root;
      if (currentBookmarkPageKind() !== mountedPageKind || missingRequiredRoot) mount();
    }, 300);
  }

  function isFavoriteProductPageUrl(url = location.href) {
    try {
      const pathname = new URL(url, location.href).pathname;
      return /\/bookmark\/?/.test(pathname) && !/\/bookmark-actress\/?/.test(pathname);
    } catch {
      return false;
    }
  }

  function unique(values) {
    return [...new Set(values.map(normalize).filter(Boolean))];
  }

  function uniqueNodes(nodes) {
    return [...new Set(nodes.filter(Boolean))];
  }

  function splitActors(value) {
    return unique(String(value || "").split(/[;；、,，／\/｜|\s]+/))
      .filter((name) => isActorLikeName(name));
  }

  function actorNameVariants(name) {
    const value = normalize(name);
    const variants = [value];
    const parenthetical = [...value.matchAll(/[（(]([^（）()]+)[）)]/g)]
      .map((match) => match[1]);
    const withoutParenthetical = value.replace(/[（(][^（）()]+[）)]/g, "");

    variants.push(withoutParenthetical, ...parenthetical);
    return unique(variants).filter(isActorLikeName);
  }

  function linkedActorNamesInTitle(title, linkedActors) {
    const value = normalize(title);
    if (!value) return [];

    return unique(linkedActors)
      .filter(isActorLikeName)
      .filter((actor) => actorNameVariants(actor).some((variant) => variant.length >= 2 && value.includes(variant)));
  }

  function isActorLikeName(name) {
    const value = normalize(name).replace(/^(出演者|女優|出演)\s*[:：]?\s*/, "");
    if (!value || value.length > 40) return false;
    if (/^[-－ー―‐\s]+$/.test(value)) return false;
    return !/(ジャンル|メーカー|レーベル|シリーズ|監督|作者|品番|発売|配信|収録|時間|価格|評価|レビュー|一覧|すべて|もっと|さらに|続き|表示|開く|検索|動画|サンプル)/.test(value);
  }

  function isDashActorName(name) {
    return /^[-－ー―‐\s]{2,}$/.test(normalize(name));
  }

  function isActorLabel(value) {
    const label = normalize(value).replace(/[：:]/g, "");
    return /^(出演者|女優|出演)$/.test(label);
  }

  function actorNamesFromValueNode(node) {
    if (!node) return [];

    const links = [...node.querySelectorAll("a[href]")];
    const linkNames = [...node.querySelectorAll("a[href]")]
      .filter(isActorHref)
      .map(actorNameFromLink)
      .filter(isActorLikeName);
    if (linkNames.length) return unique(linkNames);
    if (links.length) return [];

    const text = normalize(node.textContent);
    if (text.length > 160 || /(監督|メーカー|レーベル|ジャンル|シリーズ|品番|配信開始日|商品発売日|収録時間|価格|評価|レビュー)\s*[:：]?/.test(text)) return [];

    const textNames = splitActors(text.replace(/^(出演者|女優|出演)\s*[:：]?\s*/, ""));
    return unique([...linkNames, ...textNames]);
  }

  function actorNamesFromInlineText(text) {
    const normalized = normalize(text);
    const match = normalized.match(/(?:^|\s)(出演者|女優|出演)\s*[:：]?\s+(.+)$/);
    return match ? splitActors(match[2]) : [];
  }

  function actorNamesFromStructuredValue(value, key = "") {
    const normalizedKey = normalize(key).toLowerCase();
    const isActorKey = /^(actor|actors|actress|actresses|performer|performers)$/.test(normalizedKey);

    if (Array.isArray(value)) {
      return unique(value.flatMap((item) => actorNamesFromStructuredValue(item, key)));
    }
    if (value && typeof value === "object") {
      if (isActorKey && typeof value.name === "string") return [value.name].filter(isActorLikeName);
      return unique(Object.entries(value).flatMap(([childKey, childValue]) => actorNamesFromStructuredValue(childValue, childKey)));
    }
    if (isActorKey && typeof value === "string") return splitActors(value);
    return [];
  }

  function actorNamesFromStructuredData(root) {
    return unique([...root.querySelectorAll("script[type='application/ld+json'], script[type='application/json']")]
      .flatMap((script) => {
        try {
          return actorNamesFromStructuredValue(JSON.parse(script.textContent || ""));
        } catch {
          return [];
        }
      }));
  }

  function isDetailFieldLabel(value) {
    const label = normalize(value).replace(/[：:]/g, "");
    return /^(出演者|女優|出演|監督|メーカー|レーベル|ジャンル|シリーズ|品番|配信開始日|商品発売日|収録時間|価格|評価|レビュー)$/.test(label);
  }

  function valueNodesAfterLabel(labelNode) {
    const nodes = [];
    const parent = labelNode?.parentElement;

    if (labelNode?.nextElementSibling) nodes.push(labelNode.nextElementSibling);

    if (parent) {
      const children = [...parent.children];
      const index = children.indexOf(labelNode);
      if (index >= 0) {
        const bucket = document.createElement("div");
        for (const child of children.slice(index + 1)) {
          if (isDetailFieldLabel(child.textContent)) break;
          bucket.append(child.cloneNode(true));
        }
        if (normalize(bucket.textContent) || bucket.querySelector("a[href]")) nodes.push(bucket);
      }
    }

    return nodes;
  }

  function actorsFromGenericLabeledNodes(root) {
    const labels = [...root.querySelectorAll("th, dt, span, div, p, li, strong, b")]
      .filter((node) => {
        const text = normalize(node.textContent);
        return isActorLabel(text) || (/^(出演者|女優|出演)\s*[:：]?\s+/.test(text) && text.length < 180);
      });

    return unique(labels.flatMap((node) => {
      const inline = actorNamesFromInlineText(node.textContent);
      if (inline.length) return inline;
      if (!isActorLabel(node.textContent)) return [];
      return valueNodesAfterLabel(node).flatMap(actorNamesFromValueNode);
    }));
  }

  function actorNamesFromLabeledContainers(root) {
    const labels = [...root.querySelectorAll("th, dt, span, div, p, li, strong, b")]
      .filter((node) => isActorLabel(node.textContent));

    return unique(labels.flatMap((label) => {
      const containers = uniqueNodes([label.parentElement, label.closest("tr, dl, li, section, article, div")])
        .filter(Boolean)
        .sort((a, b) => normalize(a.textContent).length - normalize(b.textContent).length)
        .filter((node) => normalize(node.textContent).length < 5000);

      return containers.flatMap((container) => [...container.querySelectorAll("a[href]")]
        .filter(isActorHref)
        .map(actorNameFromLink)
        .filter(isActorLikeName));
    }));
  }

  function actorKey(name) {
    return normalize(name).toLowerCase();
  }

  function actorNameFromLink(link) {
    return normalize(
      link?.textContent
      || link?.getAttribute?.("aria-label")
      || link?.getAttribute?.("title")
      || link?.querySelector?.("img")?.getAttribute("alt")
      || link?.querySelector?.("img")?.getAttribute("title")
    );
  }

  function isLikelyProfileImageUrl(value, hint = "") {
    const text = normalize(`${value} ${hint}`);
    if (!text) return false;
    if (/(logo|icon|sprite|banner|bnr|copyright|noimage)/i.test(text)) return false;
    if (/(actress|actor|talent|profile|portrait|face|mono\/act|actjpgs|person)/i.test(text)) return true;
    if (/(digital\/video|package|jacket|sample|contents?|\/video\/|\/product\/)/i.test(text)) return false;
    return /\.(jpg|jpeg|png|webp)(?:[?#].*)?$/i.test(value);
  }

  function isPotentialPhotoUrl(value, hint = "") {
    const text = normalize(`${value} ${hint}`);
    return !!text
      && /\.(jpg|jpeg|png|webp)(?:[?#].*)?$/i.test(value)
      && !/(logo|icon|sprite|banner|bnr|copyright|noimage)/i.test(text);
  }

  function cleanProfileImage(value, hint = "") {
    const url = absoluteUrl(value);
    if (isNoImageUrl(url)) return "";
    return isLikelyProfileImageUrl(url, hint) || /profile-candidate/i.test(hint) ? url : "";
  }

  function isNoImageUrl(value) {
    const url = normalize(value);
    if (!url) return true;
    return /(?:no[\W_]*image|now[\W_]*printing|now_printing|nophoto|no_photo|noimage)/i.test(url);
  }

  function storeActorProfile(profile) {
    const name = normalize(profile?.name);
    if (!isActorLikeName(name)) return null;

    const key = actorKey(name);
    const current = state.actorProfiles[key] || { name };
    const image = cleanProfileImage(profile.image, `${name} ${profile.hint || ""}`)
      || cleanProfileImage(current.image, name);
    const next = {
      name,
      url: absoluteUrl(profile.url) || current.url || "",
      image
    };

    state.actorProfiles[key] = next;
    return next;
  }

  function profileForActor(name) {
    return state.actorProfiles[actorKey(name)] || null;
  }

  function urlsFromSrcset(value, base = location.href) {
    return String(value || "")
      .split(",")
      .map((item) => absoluteUrl(item.trim().split(/\s+/)[0], base))
      .filter(Boolean);
  }

  function urlsFromStyle(value, base = location.href) {
    return [...String(value || "").matchAll(/url\(["']?([^"')]+)["']?\)/g)]
      .map((match) => absoluteUrl(match[1], base))
      .filter(Boolean);
  }

  function imageUrlCandidatesFromElement(element, base = location.href) {
    if (!element) return [];

    const attrs = [
      "currentSrc",
      "src",
      "data-src",
      "data-original",
      "data-lazy",
      "data-lazy-src",
      "data-original-src",
      "data-image",
      "data-img"
    ];
    const urls = attrs.flatMap((attr) => {
      const value = attr === "currentSrc" ? element.currentSrc : element.getAttribute?.(attr);
      return value ? [absoluteUrl(value, base)] : [];
    });

    return unique([
      ...urls,
      ...urlsFromSrcset(element.getAttribute?.("srcset"), base),
      ...urlsFromSrcset(element.getAttribute?.("data-srcset"), base),
      ...urlsFromStyle(element.getAttribute?.("style"), base)
    ]);
  }

  function actorImageSrcFromNode(node) {
    const imageNodes = [
      ...(node?.matches?.("img") ? [node] : []),
      ...(node?.querySelectorAll?.("img, [style*='url(']") || [])
    ];
    const images = imageNodes
      .flatMap((img) => imageUrlCandidatesFromElement(img).map((src) => ({
        src,
        alt: normalize(img.getAttribute("alt") || img.getAttribute("title")),
        hint: normalize(`${img.className || ""} ${img.id || ""} ${src}`)
      })))
      .filter((image) => image.src && isLikelyProfileImageUrl(image.src, `${image.alt} ${image.hint}`));

    return (images.find((image) => /(actress|actor|talent|face|portrait|thumbnail|thumb)/i.test(`${image.hint} ${image.alt}`))
      || images[0])?.src || "";
  }

  function actorImageForProfileNode(node, name) {
    const imageNodes = [
      ...(node?.matches?.("img") ? [node] : []),
      ...(node?.querySelectorAll?.("img, [style*='url(']") || [])
    ];
    const context = normalize(node?.textContent || "");
    const images = imageNodes
      .flatMap((img) => imageUrlCandidatesFromElement(img).map((src) => {
        const alt = normalize(img.getAttribute("alt") || img.getAttribute("title"));
        const hint = normalize(`${img.className || ""} ${img.id || ""} ${src}`);
        let score = 0;

        if (!isPotentialPhotoUrl(src, `${alt} ${hint}`)) score -= 100;
        if (isLikelyProfileImageUrl(src, `${alt} ${hint}`)) score += 40;
        if (alt.includes(name) || name.includes(alt)) score += 35;
        if (context.includes(name)) score += 20;
        if (/(actress|actor|talent|profile|portrait|face|thumb|thumbnail|mono\/act|actjpgs)/i.test(hint)) score += 20;
        if (/(package|jacket|sample|contents?|\/video\/|\/product\/)/i.test(hint)) score -= 25;

        return {
          src,
          alt,
          hint,
          score
        };
      }))
      .filter((image) => image.src && image.score > -50)
      .sort((a, b) => b.score - a.score);

    return images[0]?.src || "";
  }

  function imageCandidatesFromNode(node, base = location.href) {
    const imageNodes = [
      ...(node?.matches?.("img") ? [node] : []),
      ...(node?.querySelectorAll?.("img, [style*='url(']") || [])
    ];
    return unique(imageNodes.flatMap((img) => imageUrlCandidatesFromElement(img, base)));
  }

  function actorIdFromProfileUrl(url) {
    try {
      const parsed = new URL(url, location.href);
      return normalize(parsed.searchParams.get("actress") || parsed.searchParams.get("actor") || parsed.searchParams.get("performer"));
    } catch {
      return "";
    }
  }

  function guessedProfileImageUrls(profile) {
    const id = actorIdFromProfileUrl(profile?.url);
    if (!/^\d+$/.test(id)) return [];

    // The old actjpgs guess often resolves to DMM's generic NO IMAGE asset, so
    // keep guessed URL loading disabled unless we can derive a real image from HTML.
    return [];
  }

  function canLoadImage(url, timeout = 2500) {
    return new Promise((resolve) => {
      const img = new Image();
      const timer = window.setTimeout(() => {
        img.onload = null;
        img.onerror = null;
        resolve(false);
      }, timeout);

      img.onload = () => {
        window.clearTimeout(timer);
        const likelyPlaceholder = img.naturalWidth <= 80 && img.naturalHeight <= 80;
        resolve(!likelyPlaceholder);
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        resolve(false);
      };
      img.src = url;
    });
  }

  async function firstLoadableImage(urls) {
    for (const url of urls) {
      if (await canLoadImage(url)) return url;
    }
    return "";
  }

  function isExtensionContextAlive() {
    try {
      return !!chrome?.runtime?.id;
    } catch {
      return false;
    }
  }

  function hasRuntimeError() {
    try {
      return !!chrome?.runtime?.lastError;
    } catch {
      return true;
    }
  }

  function safeRender() {
    try {
      if (document.querySelector(`#${ROOT_ID}`)) render();
    } catch {
      // The old content script can briefly outlive the extension after a reload.
    }
  }

  function recoverFromAsyncError() {
    state.loading = false;
    state.loadingMessage = "";
    safeRender();
  }

  function runAsync(task) {
    Promise.resolve()
      .then(task)
      .catch(recoverFromAsyncError);
  }

  function cleanupPreviousInstance() {
    try {
      globalThis[CLEANUP_KEY]?.();
    } catch {
      // Ignore cleanup failures from a stale isolated world.
    }
  }

  function cleanupStaleActressUi() {
    document.querySelectorAll(".fv-actress-favorites-panel, .fv-actress-favorites-button, .fv-dash-actress-card, .fv-unregistered-actress-card").forEach((node) => node.remove());
    document.querySelectorAll("[data-fv-actress-enhanced]").forEach((node) => {
      node.removeAttribute("data-fv-actress-enhanced");
    });
    document.querySelectorAll(".fv-actress-button-host").forEach((node) => node.classList.remove("fv-actress-button-host"));
    document.querySelectorAll(".fv-dash-tab-host").forEach((node) => node.classList.remove("fv-dash-tab-host"));
    document.querySelectorAll(".fv-dash-heading-row").forEach((node) => node.classList.remove("fv-dash-heading-row"));
    document.querySelector(`#${ROOT_ID}`)?.remove();
  }

  function registerCleanup() {
    globalThis[CLEANUP_KEY] = () => {
      window.clearTimeout(refreshTimer);
      window.clearInterval(routeTimer);
      routeTimer = null;
      pageObserver?.disconnect();
      pageObserver = null;
      removeDetailFrame();
      showSourceList();
      restoreHiddenSources();
      cleanupStaleActressUi();
    };
  }

  function loadActorProfileCache() {
    return new Promise((resolve) => {
      if (!isExtensionContextAlive()) {
        resolve();
        return;
      }

      try {
        chrome.storage.local.get(PROFILE_CACHE_KEY, (result) => {
          if (hasRuntimeError() || !isExtensionContextAlive()) {
            resolve();
            return;
          }

          const cached = result?.[PROFILE_CACHE_KEY] || {};
          Object.values(cached).forEach(storeActorProfile);
          state.scanInfo.cachedProfileImages = Object.values(cached).filter((profile) => profile?.image).length;
          if (Object.keys(cached).length) saveActorProfileCache();
          resolve();
        });
      } catch {
        resolve();
      }
    });
  }

  function saveActorProfileCache() {
    if (!isExtensionContextAlive()) return;

    try {
      chrome.storage.local.set({
        [PROFILE_CACHE_KEY]: state.actorProfiles
      });
    } catch {
      // The page may still have an old content script after the extension is reloaded.
    }
  }

  function loadManualAssignments() {
    return new Promise((resolve) => {
      if (!isExtensionContextAlive()) {
        resolve();
        return;
      }

      try {
        chrome.storage.local.get(ASSIGNMENT_CACHE_KEY, (result) => {
          if (hasRuntimeError() || !isExtensionContextAlive()) {
            resolve();
            return;
          }

          const saved = result?.[ASSIGNMENT_CACHE_KEY] || {};
          state.manualAssignments = Object.fromEntries(
            Object.entries(saved)
              .map(([id, actors]) => [id, unique(Array.isArray(actors) ? actors : [])])
              .filter(([, actors]) => actors.length)
          );
          resolve();
        });
      } catch {
        resolve();
      }
    });
  }

  function loadManualExclusions() {
    return new Promise((resolve) => {
      if (!isExtensionContextAlive()) {
        resolve();
        return;
      }

      try {
        chrome.storage.local.get(EXCLUSION_CACHE_KEY, (result) => {
          if (hasRuntimeError() || !isExtensionContextAlive()) {
            resolve();
            return;
          }

          const saved = result?.[EXCLUSION_CACHE_KEY] || {};
          state.manualExclusions = Object.fromEntries(
            Object.entries(saved)
              .map(([id, actors]) => [id, unique(Array.isArray(actors) ? actors : [])])
              .filter(([, actors]) => actors.length)
          );
          resolve();
        });
      } catch {
        resolve();
      }
    });
  }

  function saveManualAssignments() {
    if (!isExtensionContextAlive()) return;

    try {
      chrome.storage.local.set({
        [ASSIGNMENT_CACHE_KEY]: state.manualAssignments
      });
    } catch {
      // The page may still have an old content script after the extension is reloaded.
    }
  }

  function saveManualExclusions() {
    if (!isExtensionContextAlive()) return;

    try {
      chrome.storage.local.set({
        [EXCLUSION_CACHE_KEY]: state.manualExclusions
      });
    } catch {
      // The page may still have an old content script after the extension is reloaded.
    }
  }

  function savedStorageKeys() {
    return unique([
      PROFILE_CACHE_KEY,
      ASSIGNMENT_CACHE_KEY,
      EXCLUSION_CACHE_KEY,
      DETAIL_CLASSIFICATION_CACHE_KEY,
      FAVORITE_PRODUCT_INDEX_CACHE_KEY,
      "fvActorProfilesV1",
      "fvActorProfilesV2",
      "fvActorProfilesV3",
      ...Array.from({ length: 15 }, (_, index) => `fvDetailClassificationsV${index + 1}`)
    ]);
  }

  function removeSavedStorage() {
    return new Promise((resolve) => {
      if (!isExtensionContextAlive()) {
        resolve();
        return;
      }

      try {
        chrome.storage.local.remove(savedStorageKeys(), () => resolve());
      } catch {
        resolve();
      }
    });
  }

  function loadFavoriteProductIndexCache() {
    return new Promise((resolve) => {
      if (!isExtensionContextAlive()) {
        resolve(null);
        return;
      }

      try {
        chrome.storage.local.get(FAVORITE_PRODUCT_INDEX_CACHE_KEY, (result) => {
          if (hasRuntimeError() || !isExtensionContextAlive()) {
            resolve(null);
            return;
          }

          const cached = result?.[FAVORITE_PRODUCT_INDEX_CACHE_KEY];
          const entries = Array.isArray(cached?.entries) ? cached.entries : [];
          if (!entries.length) {
            resolve(null);
            return;
          }

          const normalizedEntries = entries.map(normalizeFavoriteProductEntry).filter(Boolean);
          state.favoriteProductIndex = {
            version: 1,
            checkedAt: cached.checkedAt || 0,
            entries: normalizedEntries,
            meta: favoriteProductSavedOnlyMeta(cached.meta || {}, normalizedEntries.length)
          };
          resolve(state.favoriteProductIndex);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function saveFavoriteProductIndexCache() {
    if (!isExtensionContextAlive() || !state.favoriteProductIndex) return;

    try {
      chrome.storage.local.set({
        [FAVORITE_PRODUCT_INDEX_CACHE_KEY]: state.favoriteProductIndex
      });
    } catch {
      // The page may still have an old content script after the extension is reloaded.
    }
  }

  function removeFavoriteProductIndexCache() {
    state.favoriteProductIndex = null;
    state.favoriteProductIndexLoading = null;
    if (!isExtensionContextAlive()) return Promise.resolve();

    return new Promise((resolve) => {
      try {
        chrome.storage.local.remove(FAVORITE_PRODUCT_INDEX_CACHE_KEY, () => resolve());
      } catch {
        resolve();
      }
    });
  }

  function loadDetailClassifications() {
    return new Promise((resolve) => {
      if (!isExtensionContextAlive()) {
        resolve();
        return;
      }

      try {
        chrome.storage.local.get(DETAIL_CLASSIFICATION_CACHE_KEY, (result) => {
          if (hasRuntimeError() || !isExtensionContextAlive()) {
            resolve();
            return;
          }

          const saved = result?.[DETAIL_CLASSIFICATION_CACHE_KEY] || {};
          state.detailClassifications = Object.fromEntries(
            Object.entries(saved)
              .map(([id, item]) => {
                const actors = unique(Array.isArray(item?.actors) ? item.actors : [])
                  .filter(isActorLikeName);
                const savedStatus = normalize(item?.status);
                const rawActorCount = Number(item?.rawActorCount) || actors.length;
                const visibleActors = rawActorCount <= DETAIL_ACTOR_LIMIT ? actors : [];
                return [id, {
                  actors: visibleActors,
                  rawActorCount,
                  status: ["single", "multi", "over-limit", "none", "failed", "unclassified"].includes(savedStatus)
                    ? savedStatus
                    : rawActorCount > DETAIL_ACTOR_LIMIT ? "over-limit" : visibleActors.length > 1 ? "multi" : visibleActors.length === 1 ? "single" : "none",
                  checkedAt: item?.checkedAt || 0,
                  source: item?.source || "detail",
                  title: normalize(item?.title),
                  url: absoluteUrl(item?.url) || ""
                }];
              })
              .filter(([id]) => id)
          );
          state.scanInfo.detailCached = Object.keys(state.detailClassifications).length;
          resolve();
        });
      } catch {
        resolve();
      }
    });
  }

  function saveDetailClassifications() {
    if (!isExtensionContextAlive()) return;

    try {
      chrome.storage.local.set({
        [DETAIL_CLASSIFICATION_CACHE_KEY]: state.detailClassifications
      });
    } catch {
      // The page may still have an old content script after the extension is reloaded.
    }
  }

  function manualActorsFor(movie) {
    return unique(state.manualAssignments[movie.id] || []);
  }

  function manualExclusionsFor(movie) {
    return unique(state.manualExclusions[movie.id] || []);
  }

  function isManuallyExcluded(movie, actor) {
    return manualExclusionsFor(movie).includes(actor);
  }

  function setManualExclusions(movie, actors) {
    const excluded = unique(actors).filter((actor) => actor !== "未分類");
    if (excluded.length) state.manualExclusions[movie.id] = excluded;
    else delete state.manualExclusions[movie.id];
    applyManualExclusions(movie);
    saveManualExclusions();
  }

  function applyManualExclusions(movie) {
    const excluded = manualExclusionsFor(movie);
    if (!excluded.length) return false;

    const keep = (actor) => !excluded.includes(actor);
    movie.actors = unique(movie.actors || []).filter((actor) => actor === "未分類" || keep(actor));
    movie.detectedActors = unique(movie.detectedActors || []).filter(keep);
    movie.cardActors = unique(movie.cardActors || []).filter(keep);
    if (!movie.actors.length) movie.actors = ["未分類"];
    return true;
  }

  function cachedDetailClassificationFor(movie) {
    return state.detailClassifications[movie.id] || null;
  }

  function normalizedProductUrl(value) {
    try {
      const url = new URL(value, location.href);
      const id = normalize(url.searchParams.get("id")) || productCidFromUrl(url.href);
      return id ? `id:${id}` : `${url.origin}${url.pathname}`;
    } catch {
      return normalize(value);
    }
  }

  function cachedDetailMatchesCurrentMovie(movie, cached) {
    if (!cached) return false;
    if (cached.url && normalizedProductUrl(cached.url) !== normalizedProductUrl(movie.url)) return false;

    const cachedActors = unique(cached.actors || []);
    const cardActors = unique(movie.cardActors || []);
    if (cachedActors.length === 1 && cardActors.length && !cardActors.includes(cachedActors[0])) return false;

    return true;
  }

  function applyDashActorClassification(movie) {
    if (!movie.dashActor) return false;
    movie.detectedActors = [];
    movie.actors = ["未分類"];
    movie.detailStatus = "dash";
    movie.detailChecked = true;
    return true;
  }

  function applyOverLimitClassification(movie) {
    movie.detectedActors = [];
    movie.cardActors = [];
    movie.actors = ["未分類"];
    movie.detailStatus = "over-limit";
    movie.detailChecked = true;
    applyManualAssignment(movie);
    return true;
  }

  function applyCachedDetailClassification(movie) {
    const cached = cachedDetailClassificationFor(movie);
    if (!cached) return false;
    if (!cachedDetailMatchesCurrentMovie(movie, cached)) return false;

    const isOverLimit = (cached.rawActorCount || 0) > DETAIL_ACTOR_LIMIT;
    const actors = unique(cached.actors || [])
      .filter(isActorLikeName)
      .filter((actor) => !isManuallyExcluded(movie, actor));
    if (isOverLimit) {
      return applyOverLimitClassification(movie);
    }
    movie.detectedActors = actors;
    movie.detailStatus = cached.status || (actors.length > 1 ? "multi" : actors.length === 1 ? "single" : "none");
    movie.detailChecked = true;
    movie.actors = actors.length === 1 && movie.detailStatus === "single" ? actors : ["未分類"];
    actors.forEach((name) => storeActorProfile({ name }));
    return true;
  }

  function applyManualAssignment(movie) {
    const assigned = manualActorsFor(movie).filter((actor) => !isManuallyExcluded(movie, actor));
    if (!assigned.length) return false;
    movie.actors = assigned;
    assigned.forEach((name) => storeActorProfile({ name }));
    return true;
  }

  function setManualActors(movie, actors) {
    const assigned = unique(actors).filter((actor) => actor !== "未分類");
    const filtered = assigned.filter((actor) => !isManuallyExcluded(movie, actor));
    if (filtered.length) state.manualAssignments[movie.id] = filtered;
    else delete state.manualAssignments[movie.id];
    if (filtered.length) {
      setManualExclusions(movie, manualExclusionsFor(movie).filter((actor) => !filtered.includes(actor)));
    }
    movie.actors = filtered.length ? filtered : ["未分類"];
    applyManualExclusions(movie);
    saveManualAssignments();
    safeRender();
  }

  function addManualActor(movie, actor, event) {
    stopControlEvent(event);
    if (!isActorLikeName(actor)) return;
    setManualExclusions(movie, manualExclusionsFor(movie).filter((name) => name !== actor));
    setManualActors(movie, [...manualActorsFor(movie), actor]);
  }

  function addAllDetectedActors(movie, event) {
    stopControlEvent(event);
    setManualActors(movie, [...manualActorsFor(movie), ...availableDetectedActors(movie)]);
  }

  function removeManualActor(movie, actor, event) {
    stopControlEvent(event);
    setManualExclusions(movie, [...manualExclusionsFor(movie), actor]);
    setManualActors(movie, manualActorsFor(movie).filter((name) => name !== actor));
  }

  function availableDetectedActors(movie) {
    const assigned = unique([
      ...manualActorsFor(movie),
      ...(movie.actors || []).filter((actor) => actor !== "未分類")
    ]);
    return unique(movie.detectedActors || [])
      .filter((actor) => !assigned.includes(actor))
      .filter((actor) => !isManuallyExcluded(movie, actor));
  }

  function stopControlEvent(event, preventDefault = true) {
    if (!event) return;
    if (preventDefault) event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation?.();
  }

  function actorProfilesFromLinks(root, baseUrl = location.href) {
    const seen = new Set();
    return [...root.querySelectorAll("a[href]")]
      .filter(isActorHref)
      .map((link) => {
        const name = actorNameFromLink(link);
        const container = bestCardForLink(link);
        const candidates = imageCandidatesFromNode(container, baseUrl);
        const profile = {
          name,
          url: absoluteUrl(link.href || link.getAttribute("href"), baseUrl),
          image: actorImageSrcFromNode(link) || actorImageSrcFromNode(container)
        };

        if (state.profileSamples.length < 8 && isActorLikeName(name)) {
          state.profileSamples.push({
            source: "product-card",
            name,
            url: profile.url,
            image: profile.image,
            candidates: candidates.slice(0, 4),
            text: normalize(container.textContent).slice(0, 120)
          });
        }

        return profile;
      })
      .filter((profile) => isActorLikeName(profile.name))
      .filter((profile) => {
        const key = `${actorKey(profile.name)}|${profile.url}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map(storeActorProfile)
      .filter(Boolean);
  }

  function diagnosticPayload() {
    const groups = groupByActor(state.movies);
    const profileImageSamples = Object.values(state.actorProfiles)
      .filter((profile) => profile.image)
      .slice(0, 12)
      .map((profile) => ({
        name: profile.name,
        url: profile.url,
        image: profile.image
      }));
    return {
      version: APP_VERSION,
      location: location.href,
      scanInfo: state.scanInfo,
      movies: state.movies.length,
      movieImages: state.movies.filter((movie) => movie.image).length,
      actors: groups.length,
      manualAssignments: Object.keys(state.manualAssignments).length,
      manualExclusions: Object.keys(state.manualExclusions).length,
      dashActors: state.movies.filter((movie) => movie.dashActor).length,
      detailChecked: state.movies.filter((movie) => movie.detailChecked).length,
      unverifiedMovies: state.movies.filter(needsDetailActorLookup).length,
      overLimitMovies: state.movies.filter((movie) => movie.detailStatus === "over-limit").length,
      multiActorMovies: state.movies.filter((movie) => (movie.detectedActors || []).length > 1).length,
      actorTileImages: groups.filter((group) => group.avatar).length,
      actorGroups: groups.slice(0, 20).map((group) => ({
        actor: group.actor,
        count: group.items.length,
        titles: group.items.slice(0, 5).map((movie) => movie.title)
      })),
      actorProfiles: Object.keys(state.actorProfiles).length,
      actorProfileImages: Object.values(state.actorProfiles).filter((profile) => profile.image).length,
      profileImageSamples,
      profileSamples: state.profileSamples,
      scanErrorSamples: state.scanErrorSamples,
      samples: state.detailSamples
    };
  }

  async function copyDiagnostics() {
    const text = JSON.stringify(diagnosticPayload(), null, 2);
    try {
      await navigator.clipboard.writeText(text);
      const button = document.querySelector(".fv-copy-debug");
      if (button) {
        button.textContent = "コピー済";
        window.setTimeout(() => {
          button.textContent = "診断コピー";
        }, 1200);
      }
    } catch {
      window.prompt("診断情報をコピーしてください", text);
    }
  }

  function favoriteActressUrl(doc = document, currentUrl = location.href) {
    const fromPage = [...doc.querySelectorAll("a[href]")]
      .map((link) => absoluteUrl(link.href || link.getAttribute("href"), currentUrl))
      .find((url) => /\/bookmark-actress\/?/.test(url));

    if (fromPage) return fromPage;

    try {
      return new URL("/bookmark-actress/", location.origin).href;
    } catch {
      return "https://video.dmm.co.jp/bookmark-actress/";
    }
  }

  function favoriteProductUrl(currentUrl = location.href) {
    try {
      return new URL("/bookmark/", new URL(currentUrl, location.href).origin).href;
    } catch {
      return "https://video.dmm.co.jp/bookmark/";
    }
  }

  function actorIndexKey(profile) {
    if (profile?.key === DASH_ACTOR_KEY || isDashActorName(profile?.name)) return DASH_ACTOR_KEY;
    const url = absoluteUrl(profile?.url);
    const id = actorIdFromProfileUrl(url);
    return id ? `id:${id}` : url ? `url:${url}` : `name:${actorKey(profile?.name)}`;
  }

  function normalizeFavoriteActorEntry(actor) {
    const name = normalize(actor?.name);
    const url = absoluteUrl(actor?.url);
    const id = normalize(actor?.id) || actorIdFromProfileUrl(url);
    if (actor?.key === DASH_ACTOR_KEY || isDashActorName(name)) {
      return {
        name: DASH_ACTOR_NAME,
        url: "",
        id: "",
        key: DASH_ACTOR_KEY
      };
    }
    if (!isActorLikeName(name) && !id && !url) return null;
    return {
      name,
      url,
      id,
      key: actor?.key || actorIndexKey({ name, url })
    };
  }

  function normalizeFavoriteProductEntry(entry) {
    const url = canonicalFavoriteProductUrl(entry?.url);
    const id = normalizeProductId(entry?.id) || productCidFromUrl(url) || normalizeProductId(entry?.productId);
    const title = cleanTitleCandidate(entry?.title) || normalize(entry?.title) || url;
    const sourcePage = absoluteUrl(entry?.sourcePage) || "";
    const rawMeta = normalize(entry?.meta);
    const ended = !!entry?.ended || /販売終了/.test(rawMeta);
    const meta = normalize(rawMeta.replace(/販売終了/g, " ").replace(/^\s*[/|]\s*|\s*[/|]\s*$/g, " "));
    const imageCandidates = favoriteProductImageCandidates({
      ...entry,
      url,
      title
    });
    const image = repairFavoriteProductImage({
      image: entry?.image,
      imageCandidates,
      url,
      id,
      title
    });
    const actors = unique((Array.isArray(entry?.actors) ? entry.actors : [])
      .map(normalizeFavoriteActorEntry)
      .filter(Boolean)
      .map((actor) => JSON.stringify(actor)))
      .map((actor) => JSON.parse(actor));

    if (!id && !url && !title) return null;
    return {
      id,
      title,
      url,
      image,
      imageCandidates,
      meta: meta.slice(0, 180),
      ended,
      actors,
      dashActor: !!entry?.dashActor || actors.some((actor) => actor.key === DASH_ACTOR_KEY),
      sourcePage,
      pageKey: sourcePage ? favoriteProductPageKey(sourcePage) : normalize(entry?.pageKey),
      source: normalize(entry?.source) || "background",
      checkedAt: entry?.checkedAt || Date.now(),
      order: Number.isFinite(Number(entry?.order)) ? Number(entry.order) : 0
    };
  }

  function repairFavoriteProductImage(entry) {
    const url = absoluteUrl(entry?.url);
    const current = absoluteUrl(entry?.image);
    const title = normalize(entry?.title);
    const candidates = favoriteProductImageCandidates(entry);
    const looksGenericVr = isBadProductImageUrl(current, title)
      || /(?:^|[\/_-])vr(?:[\/_-]?(?:movie|douga|video|logo|icon|mark|bnr|banner|thumb|thumbnail|sample|main|noimage))(?:[._-]|$)/i.test(current)
      || /vr[^/]*\.(?:jpg|jpeg|png|webp)(?:[?#].*)?$/i.test(current);

    if (current && !looksGenericVr) return current;
    return candidates[0] || "";
  }

  function favoriteProductImageCandidates(entry) {
    const title = normalize(entry?.title);
    const raw = [
      entry?.image,
      ...(Array.isArray(entry?.imageCandidates) ? entry.imageCandidates : [])
    ];
    return unique(raw
      .map((url) => absoluteUrl(url))
      .filter(Boolean)
      .filter((url) => isUsableProductImageUrl(url, title)));
  }

  function favoriteProductPageKey(url = location.href) {
    try {
      const parsed = new URL(url, location.href);
      const page = parsed.searchParams.get("page") || parsed.searchParams.get("p") || "1";
      return [parsed.origin, parsed.pathname.replace(/\/?$/, "/"), `page=${page}`].join("|");
    } catch {
      return normalize(url);
    }
  }

  function favoriteProductVisiblePages(meta = {}) {
    const pages = meta.visiblePages && typeof meta.visiblePages === "object" ? meta.visiblePages : {};
    const normalized = {};
    Object.entries(pages)
      .filter(([key, page]) => key && page && typeof page === "object")
      .forEach(([key, page]) => {
        const pageUrl = absoluteUrl(page.url) || "";
        const normalizedKey = pageUrl ? favoriteProductPageKey(pageUrl) : key;
        const current = normalized[normalizedKey];
        normalized[normalizedKey] = {
        url: absoluteUrl(page.url) || "",
        entries: Math.max(Number(current?.entries) || 0, Number(page.entries) || 0),
        checkedAt: Math.max(Number(current?.checkedAt) || 0, Number(page.checkedAt) || 0),
        source: normalize(page.source) || "visible-dom"
        };
      });
    return normalized;
  }

  function favoriteProductSavedPageCount(meta = {}) {
    return Object.keys(favoriteProductVisiblePages(meta)).length || Number(meta.fetchedPages) || 0;
  }

  function favoriteProductSavedOnlyMeta(meta = {}, entryCount = 0) {
    const visiblePages = favoriteProductVisiblePages(meta);
    const savedPages = Object.keys(visiblePages).length;
    const pages = Math.max(Number(meta.pages) || 0, savedPages);
    return {
      source: "visible-dom",
      pages,
      fetchedPages: Math.min(savedPages, pages || savedPages),
      failedPages: 0,
      rootUrl: isFavoriteProductPageUrl(meta.rootUrl) ? absoluteUrl(meta.rootUrl) : favoriteProductUrl(location.href),
      savedPages,
      visiblePages,
      expectedProducts: Math.max(Number(meta.expectedProducts) || 0, entryCount),
      diagnostics: []
    };
  }

  function compactProductMeta(container) {
    const text = normalize(container?.textContent || "")
      .replace(/バスケットに入れる|すべて選択/g, " ")
      .replace(/\s+/g, " ");
    const price = text.match(/[\d,]+\s*円\s*〜?/)?.[0] || "";
    const sale = text.match(/(?:セール|残り[\d日時間分秒]+)/g)?.join(" ") || "";
    return unique([sale, price]).join(" / ");
  }

  function isEndedProductContainer(container) {
    return /販売終了/.test(normalize(container?.textContent || ""));
  }

  function narrowFavoriteProductContainer(link, container) {
    const contentLinks = [...(container?.querySelectorAll?.("a[href]") || [])].filter(isContentHref);
    if (contentLinks.length <= 1) return container;

    const nearest = link?.closest?.("li, article, section, .product-card, .d-item, .product, .item, .tmb, [class*='product'], [class*='item']");
    if (nearest && container.contains(nearest)) return nearest;
    return container;
  }

  function looseFavoriteProductContainers(scopeRoot = document.body, extensionRoot = null) {
    const candidates = [...scopeRoot.querySelectorAll("a[href]")]
      .filter((link) => !extensionRoot?.contains(link))
      .filter(isContentHref)
      .filter((link) => !isRecommendHref(link))
      .map((link) => ({
        link,
        container: narrowFavoriteProductContainer(link, bestCardForLink(link))
      }))
      .filter(({ link, container }) => {
        if (!container || isInExcludedArea(container)) return false;
        if (!container.querySelector?.("img, [style*='url(']")) return false;
        const textLength = normalize(container.textContent).length;
        return textLength > 0 && textLength < 3000 && productUrlFromLink(link, container);
      });

    const seen = new Set();
    return candidates.filter(({ link, container }) => {
      const key = productKey(link, container) || productUrlFromLink(link, container);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function endedFavoriteProductContainers(scopeRoot = document.body, extensionRoot = null) {
    const selectors = [
      "[data-product-id]",
      "[data-content-id]",
      "li",
      "article",
      ".d-item",
      ".product",
      ".item",
      ".tmb",
      "[class*='product']",
      "[class*='favorite']",
      "[class*='item']"
    ];
    const candidates = [...scopeRoot.querySelectorAll(selectors.join(","))]
      .filter((node) => !extensionRoot?.contains(node))
      .filter((node) => isEndedProductContainer(node))
      .filter((node) => ![...node.querySelectorAll("a[href]")].some(isContentHref))
      .filter((node) => node.querySelector("img, [style*='url(']"))
      .filter((node) => normalize(node.textContent).length > 0 && normalize(node.textContent).length < 2500)
      .filter((node) => !isInExcludedArea(node));
    const leaves = candidates.filter((node) => ![...node.querySelectorAll(selectors.join(","))]
      .some((child) => child !== node && candidates.includes(child)));
    const selected = leaves.length ? leaves : candidates;
    const seen = new Set();

    return selected.map((container) => ({ link: null, container }))
      .filter(({ container }) => {
        const key = productKey(null, container);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }

  function favoriteProductEntriesFromDocument(doc, url = location.href, startOrder = 0, source = "background") {
    const extensionRoot = doc.querySelector?.(`#${ROOT_ID}`) || null;
    const strictEntries = productContainers(doc.body, extensionRoot, false);
    const normalEntries = strictEntries.length ? strictEntries : looseFavoriteProductContainers(doc.body, extensionRoot);
    const endedEntries = endedFavoriteProductContainers(doc.body, extensionRoot);
    const endedContainers = new Set(endedEntries.map(({ container }) => container));
    const containerEntries = [
      ...normalEntries.filter(({ container }) => !endedContainers.has(container)),
      ...endedEntries
    ];
    return containerEntries
      .map(({ link, container }, index) => {
        container = narrowFavoriteProductContainer(link, container);
        const productUrl = productUrlFromLink(link, container);
        const dashActor = hasDashActorMarker(container);
        const linkedActors = actorProfilesFromLinks(container, url)
          .map((profile) => normalizeFavoriteActorEntry({
            name: profile.name,
            url: profile.url,
            id: actorIdFromProfileUrl(profile.url)
          }))
          .filter(Boolean);
        const actors = dashActor
          ? [normalizeFavoriteActorEntry({ name: DASH_ACTOR_NAME, key: DASH_ACTOR_KEY })]
          : linkedActors;
        const entry = normalizeFavoriteProductEntry({
          id: productCidFromUrl(productUrl) || productKey(link, container),
          title: pickTitle(container, link) || fallbackTitleFromContainer(container, actors),
          url: productUrl,
          image: pickImage(container, productUrl),
          imageCandidates: pickImageCandidates(container, productUrl),
          meta: compactProductMeta(container),
          ended: isEndedProductContainer(container),
          actors,
          dashActor,
          sourcePage: url,
          pageKey: favoriteProductPageKey(url),
          source,
          checkedAt: Date.now(),
          order: startOrder + index
        });
        return entry ? { ...entry, order: startOrder + index } : null;
      })
      .filter(Boolean);
  }

  function nextFlightTextFromHtml(html = "") {
    const chunks = [];
    const raw = String(html || "");
    const chunkPattern = /self\.__next_f(?:\.push)?\(\[1,("(?:(?:\\.|[^"\\])*)")\]\)/g;
    for (const match of raw.matchAll(chunkPattern)) {
      try {
        chunks.push(JSON.parse(match[1]));
      } catch {
        chunks.push(match[1]);
      }
    }

    const text = chunks.length ? chunks.join("\n") : raw;
    return text
      .replace(/\\u([0-9a-f]{4})/gi, (_match, code) => String.fromCharCode(parseInt(code, 16)))
      .replace(/\\x([0-9a-f]{2})/gi, (_match, code) => String.fromCharCode(parseInt(code, 16)))
      .replaceAll("\\/", "/")
      .replaceAll("\\n", "\n")
      .replaceAll("\\t", " ")
      .replaceAll('\\"', '"')
      .replaceAll("&amp;", "&")
      .replaceAll("\\u0026", "&")
      .replaceAll("\\u003d", "=")
      .replaceAll("\\u003f", "?")
      .replaceAll("\\u002f", "/");
  }

  function imageUrlsFromText(text, base = location.href) {
    const value = nextFlightTextFromHtml(text);
    const matches = [...value.matchAll(/(?:https?:)?\/\/[^"'<>\\\s]+?\.(?:jpg|jpeg|png|webp)(?:\?[^"'<>\\\s]*)?/gi)]
      .map((match) => absoluteUrl(match[0].startsWith("//") ? `https:${match[0]}` : match[0], base))
      .filter(Boolean)
      .filter((url) => isUsableProductImageUrl(url));
    return unique(matches);
  }

  function productPackageImageUrl(productUrl) {
    const cid = productCidFromUrl(productUrl);
    if (!cid) return "";
    const encoded = encodeURIComponent(cid);
    return `https://pics.dmm.co.jp/digital/video/${encoded}/${encoded}pl.jpg`;
  }

  function productPackageImageCandidates(productUrl, originalImage = "") {
    const cid = productCidFromUrl(productUrl);
    const current = absoluteUrl(originalImage);
    if (!cid) return unique([current]).filter(Boolean);
    const encoded = encodeURIComponent(cid);
    const base = `https://pics.dmm.co.jp/digital/video/${encoded}/${encoded}`;
    return unique([
      current && !isBadProductImageUrl(current) ? current : "",
      `${base}pl.jpg`,
      `${base}ps.jpg`,
      `${base}pt.jpg`,
      `${base}jp.jpg`,
      `${base}js.jpg`,
      current
    ]).filter(Boolean);
  }

  function isBadProductImageUrl(url, hint = "") {
    const text = normalize(`${url} ${hint}`);
    if (!text || isNoImageUrl(url)) return true;
    if (/(logo|sprite|banner|bnr|ad_|affiliate|copyright|button|ico(?:n)?)/i.test(text)) return true;
    if (/(VR動画|vr動画|動画トップ|ビデオ|グラビア|デバイス)/.test(text)) return true;
    if (/(?:^|[\/_-])vr(?:[\/_-]?(?:logo|icon|mark|bnr|banner|thumb|thumbnail|sample))(?:[._-]|$)/i.test(text)) return true;
    return false;
  }

  function isUsableProductImageUrl(url, hint = "") {
    return !!absoluteUrl(url) && !isBadProductImageUrl(url, hint) && /\.(jpg|jpeg|png|webp)(?:[?#].*)?$/i.test(url);
  }

  function productImageScore(url, productUrl = "", hint = "") {
    const src = absoluteUrl(url);
    if (!isUsableProductImageUrl(src, hint)) return -1000;

    const cid = productCidFromUrl(productUrl);
    const lower = src.toLowerCase();
    let score = 0;
    if (/pics\.(?:dmm|fanza)\.co\.jp/i.test(src)) score += 60;
    if (/\/digital\/video\//i.test(src)) score += 45;
    if (cid && lower.includes(cid.toLowerCase())) score += 90;
    if (/(?:pl|ps|pt|jp|js)\.(?:jpg|jpeg|png|webp)(?:[?#].*)?$/i.test(src)) score += 20;
    if (/(package|jacket|jkt|cover|product|content)/i.test(`${src} ${hint}`)) score += 15;
    if (/(sample|cap|thumbnail|thumb)/i.test(`${src} ${hint}`)) score -= 15;
    return score;
  }

  function bestProductImageFromCandidates(candidates, productUrl = "", hint = "") {
    const scored = unique(candidates.map((candidate) => absoluteUrl(candidate)).filter(Boolean))
      .map((url) => ({
        url,
        score: productImageScore(url, productUrl, hint)
      }))
      .filter((item) => item.score > -1000)
      .sort((a, b) => b.score - a.score);

    if (scored[0]?.score > 0) return scored[0].url;
    return scored[0]?.url || "";
  }

  function actorProfilesFromNextText(text, base = location.href) {
    const value = nextFlightTextFromHtml(text);
    const actorUrlPattern = /(?:https?:\/\/video\.dmm\.co\.jp)?\/?av\/list\/?\?[^"'<>\\\s]*?(?:actress|actor|performer)=\d+[^"'<>\\\s]*/gi;
    const seen = new Set();

    return [...value.matchAll(actorUrlPattern)]
      .map((match) => {
        const rawUrl = match[0].startsWith("http") ? match[0] : `/${match[0].replace(/^\/+/, "")}`;
        const url = absoluteUrl(rawUrl, base);
        const id = actorIdFromProfileUrl(url);
        const start = Math.max(0, match.index - 180);
        const end = Math.min(value.length, match.index + match[0].length + 180);
        const around = value.slice(start, end)
          .replace(/https?:\/\/[^\s"']+/g, " ")
          .replace(/\/av\/list\/?\?[^\s"']+/g, " ");
        const name = [...around.matchAll(/["'：:,\s]([一-龯ぁ-んァ-ヶA-Za-z0-9（）()・ー]{2,36})["'：:,\s]/g)]
          .map((item) => normalize(item[1]))
          .filter(isActorLikeName)
          .sort((a, b) => a.length - b.length)[0] || "";
        const actor = normalizeFavoriteActorEntry({ name, url, id });
        const key = actor?.key || `${id}|${url}`;
        if (!actor || seen.has(key)) return null;
        seen.add(key);
        return actor;
      })
      .filter(Boolean);
  }

  function titleFromNextTextWindow(windowText, productUrl) {
    const productId = productCidFromUrl(productUrl);
    const withoutUrls = nextFlightTextFromHtml(windowText)
      .replace(/https?:\/\/[^\s"']+/g, " ")
      .replace(/\/av\/content\/?\?[^\s"']+/g, " ")
      .replace(/\/av\/list\/?\?[^\s"']+/g, " ");
    const quoted = [...withoutUrls.matchAll(/["']([^"']{8,260})["']/g)]
      .map((match) => cleanTitleCandidate(match[1]))
      .filter(Boolean)
      .filter((title) => !productId || !title.includes(productId));
    if (quoted.length) return quoted.sort((a, b) => b.length - a.length)[0];

    const plain = withoutUrls
      .replace(/[{}[\]$\\]/g, " ")
      .split(/[,\n]/)
      .map(cleanTitleCandidate)
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);
    return plain[0] || productId || productUrl;
  }

  function mergeFavoriteProductEntries(entries) {
    const byId = new Map();
    entries.forEach((entry) => {
      const key = favoriteProductEntryKey(entry);
      if (!key) return;
      const current = byId.get(key);
      if (!current) {
        byId.set(key, entry);
        return;
      }

      current.actors = unique([
        ...current.actors,
        ...entry.actors
      ].map((actor) => JSON.stringify(actor))).map((actor) => JSON.parse(actor));
      if (!current.image && entry.image) current.image = entry.image;
      current.imageCandidates = unique([
        ...(Array.isArray(current.imageCandidates) ? current.imageCandidates : []),
        ...(Array.isArray(entry.imageCandidates) ? entry.imageCandidates : [])
      ].map((url) => absoluteUrl(url)).filter(Boolean));
      if (!current.meta && entry.meta) current.meta = entry.meta;
      current.dashActor = !!current.dashActor || !!entry.dashActor;
      current.ended = !!current.ended || !!entry.ended;
      current.order = Math.min(Number(current.order) || 0, Number(entry.order) || 0);
    });
    return [...byId.values()].sort((a, b) => (a.order || 0) - (b.order || 0));
  }

  function favoriteProductEntryKey(entry) {
    const id = normalizeProductId(entry?.id) || productCidFromUrl(entry?.url);
    if (id) return `id:${id.toLowerCase()}`;

    const url = canonicalFavoriteProductUrl(entry?.url);
    const title = normalize(entry?.title).replace(/\s+/g, "");
    const image = absoluteUrl(entry?.image).replace(/[?#].*$/, "");
    if (url) return `url:${url}|title:${title}`;
    if (title || image) return `fingerprint:${title}|${image}`;
    return "";
  }

  async function saveVisibleFavoriteProductIndexFromDocument() {
    if (isFavoriteActressPage()) return;
    const entries = mergeFavoriteProductEntries(favoriteProductEntriesFromDocument(document, location.href, 0, "visible-dom"));
    if (!entries.length) return;

    const cached = await loadFavoriteProductIndexCache();
    const current = cached?.entries?.length ? cached : state.favoriteProductIndex;
    const pageKey = favoriteProductPageKey(location.href);
    const visiblePages = {
      ...favoriteProductVisiblePages(current?.meta || {}),
      [pageKey]: {
        url: absoluteUrl(location.href),
        entries: entries.length,
        checkedAt: Date.now(),
        source: "visible-dom"
      }
    };
    const mergedEntries = mergeFavoriteProductEntries([
      ...(current?.entries || []).map(normalizeFavoriteProductEntry).filter(Boolean),
      ...entries
    ]);
    visiblePages[pageKey].entries = mergedEntries.filter((entry) => (
      entry.pageKey || favoriteProductPageKey(entry.sourcePage)
    ) === pageKey).length;
    const expectedProducts = Math.max(Number(current?.meta?.expectedProducts) || 0, totalProductsFromDocument(document));
    const pageTotal = Math.max(totalPagesFromDocument(document), Number(current?.meta?.pages) || 0);

    state.favoriteProductIndex = {
      version: 1,
      checkedAt: Date.now(),
      entries: mergedEntries,
      meta: favoriteProductSavedOnlyMeta({
        ...(current?.meta || {}),
        pages: pageTotal,
        rootUrl: isFavoriteProductPageUrl(location.href) ? location.href : (current?.meta?.rootUrl || location.href),
        visiblePages,
        expectedProducts
      }, mergedEntries.length)
    };
    saveFavoriteProductIndexCache();
  }

  function isCompactActressCardNode(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.closest?.("header, nav, footer, [role='navigation'], [role='banner']")) return false;
    if (node.closest?.(".fv-actress-favorites-panel, .fv-dash-actress-card")) return false;
    if (node.matches?.("body, html, main, form, table, tbody, thead, tr, ul, ol")) return false;
    const text = normalize(node.textContent);
    if (!text || text.length > 900) return false;
    if (!node.querySelector?.("img, [style*='url(']")) return false;
    if (node.querySelectorAll?.("img").length > 3) return false;
    if (node.querySelectorAll?.("a[href]").length > 8) return false;
    if ([...node.querySelectorAll?.("a[href]") || []].some(isContentHref)) return false;
    if (/(お気に入りリストの商品を買った人|最近チェックした商品|動画トップ|ビデオ|VR動画|素人|アニメ|成人映画|グラビア|並び替え|表示数)/.test(text)) return false;
    return true;
  }

  function actressCardTargetForLink(link) {
    let node = link?.parentElement;
    while (node && node !== document.body) {
      if (isCompactActressCardNode(node)) return node;
      node = node.parentElement;
    }

    const card = bestCardForLink(link);
    if (isCompactActressCardNode(card)) return card;
    return null;
  }

  function actressNameFromCard(link, card) {
    const fromLink = actorNameFromLink(link);
    if (isActorLikeName(fromLink)) return fromLink;

    const imageName = normalize(
      link?.querySelector?.("img")?.getAttribute("alt")
      || link?.querySelector?.("img")?.getAttribute("title")
      || card?.querySelector?.("img")?.getAttribute("alt")
      || card?.querySelector?.("img")?.getAttribute("title")
    );
    if (isActorLikeName(imageName)) return imageName;

    const textCandidates = [
      card?.querySelector?.("h2, h3, h4, strong, b, .title, .name, [class*='name'], [class*='title']")?.textContent,
      card?.textContent
    ].map(normalize)
      .flatMap((text) => text.split(/\s*[｜|／/]\s*|\n+/))
      .map((text) => text.replace(/(\d+)\s*(作品|本|件).*$/, "").trim())
      .filter(isActorLikeName)
      .sort((a, b) => a.length - b.length);

    return textCandidates[0] || "";
  }

  function looksLikeActressCard(node) {
    if (!node || node.closest?.(".fv-actress-favorites-panel")) return false;
    if (node.classList?.contains("fv-dash-actress-card") || node.closest?.(".fv-dash-actress-card")) return false;
    if (!isCompactActressCardNode(node)) return false;
    const text = normalize(node.textContent);
    return /(\d+)\s*(作品|本|件)|セール商品あり|登録済み|お気に入り/.test(text);
  }

  function fallbackFavoriteActressCards(root = document) {
    const selectors = [
      "li",
      "article",
      "section",
      "[class*='actress']",
      "[class*='performer']",
      "[class*='favorite']",
      "[class*='card']",
      "[class*='item']"
    ];
    const seenNodes = new Set();
    return [...root.querySelectorAll(selectors.join(","))]
      .filter((node) => !node.classList?.contains("fv-dash-actress-card") && !node.closest?.(".fv-dash-actress-card"))
      .filter((node) => !seenNodes.has(node))
      .filter((node) => {
        seenNodes.add(node);
        return looksLikeActressCard(node);
      })
      .map((cardNode) => {
        const link = [...cardNode.querySelectorAll("a[href]")].find(isFavoriteActressCandidateLink)
          || [...cardNode.querySelectorAll("a[href]")].find((candidate) => !isContentHref(candidate))
          || null;
        const name = actressNameFromCard(link, cardNode);
        if (!isActorLikeName(name)) return null;
        const url = absoluteUrl(link?.href || link?.getAttribute?.("href"));
        const image = actorImageForProfileNode(cardNode, name) || actorImageSrcFromNode(cardNode) || actorImageSrcFromNode(link);
        const profile = storeActorProfile({
          name,
          url,
          image,
          hint: "favorite-actress-card-fallback"
        });
        if (!profile) return null;
        return {
          ...profile,
          id: actorIdFromProfileUrl(url),
          key: actorIndexKey({ name: profile.name, url: profile.url }),
          cardNode,
          link
        };
      })
      .filter(Boolean);
  }

  function isFavoriteActressCandidateLink(link) {
    if (isActorHref(link)) return true;
    if (!isFavoriteActressPage()) return false;

    const url = absoluteUrl(link?.href || link?.getAttribute?.("href"));
    if (!/\/bookmark-actress(?:\/|\?|$)/.test(url)) return false;
    const card = actressCardTargetForLink(link);
    if (!card) return false;
    const name = actressNameFromCard(link, card);
    const hasCardImage = !!(link.querySelector?.("img") || card?.querySelector?.("img"));
    return hasCardImage && isActorLikeName(name);
  }

  function favoriteActressCards(root = document) {
    const seenNodes = new Set();
    const seenKeys = new Set();
    const fromLinks = [...root.querySelectorAll("a[href]")]
      .filter((link) => !link.closest(".fv-actress-favorites-panel"))
      .filter((link) => !link.closest(".fv-dash-actress-card"))
      .filter(isFavoriteActressCandidateLink)
      .map((link) => {
        const cardNode = actressCardTargetForLink(link);
        if (!cardNode) return null;
        const name = actressNameFromCard(link, cardNode);
        const url = absoluteUrl(link.href || link.getAttribute("href"));
        const image = actorImageForProfileNode(cardNode, name) || actorImageSrcFromNode(cardNode) || actorImageSrcFromNode(link);
        const profile = storeActorProfile({
          name,
          url,
          image,
          hint: "favorite-actress-card"
        });
        if (!profile) return null;
        return {
          ...profile,
          id: actorIdFromProfileUrl(url),
          key: actorIndexKey({ name: profile.name, url: profile.url }),
          cardNode,
          link
        };
      })
      .filter(Boolean);

    return [...fromLinks, ...fallbackFavoriteActressCards(root)]
      .filter((profile) => {
        if (profile.cardNode) {
          if (seenNodes.has(profile.cardNode)) return false;
          seenNodes.add(profile.cardNode);
          return true;
        }
        if (seenKeys.has(profile.key)) return false;
        seenKeys.add(profile.key);
        return true;
      });
  }

  function createDashActressCard() {
    const root = document.querySelector(`#${ROOT_ID}`);
    const existing = root?.querySelector(".fv-dash-actress-card");
    if (existing) return existing;
    if (!root) return null;

    const card = document.createElement("div");
    card.className = "fv-dash-actress-card fv-dash-toolbar-action";
    card.innerHTML = `
      <button class="fv-actress-toolbar-trigger fv-dash-actress-trigger" type="button" data-fv-dash-trigger="true" title="出演者なし（----）の作品を表示">
        <span>出演者なし</span>
      </button>
    `;
    const actions = root.querySelector(".fv-actress-index-actions") || root;
    const productLink = actions.querySelector(".fv-actress-index-fetch");
    if (productLink) productLink.insertAdjacentElement("afterend", card);
    else actions.prepend(card);
    return card;
  }

  function dashActressProfile(cardNode) {
    return {
      name: DASH_ACTOR_NAME,
      url: "",
      image: "",
      id: "",
      key: DASH_ACTOR_KEY,
      cardNode,
      controlNode: cardNode?.querySelector?.(".fv-dash-actress-trigger") || cardNode,
      link: null,
      isDashActor: true,
      isToolbarFilter: true
    };
  }

  function createUnregisteredActressCard() {
    const root = document.querySelector(`#${ROOT_ID}`);
    const existing = root?.querySelector(".fv-unregistered-actress-card");
    if (existing) return existing;
    if (!root) return null;

    const card = document.createElement("div");
    card.className = "fv-unregistered-actress-card fv-actress-toolbar-action";
    card.innerHTML = `
      <button class="fv-actress-toolbar-trigger fv-unregistered-actress-trigger" type="button" title="お気に入り登録していない出演者を含む作品を表示">
        <span>未登録出演者</span>
      </button>
    `;
    const actions = root.querySelector(".fv-actress-index-actions") || root;
    const dashCard = actions.querySelector(".fv-dash-actress-card");
    if (dashCard) dashCard.insertAdjacentElement("afterend", card);
    else actions.prepend(card);
    return card;
  }

  function unregisteredActressProfile(cardNode) {
    return {
      name: "未登録出演者の作品",
      url: "",
      image: "",
      id: "",
      key: UNREGISTERED_ACTOR_FILTER_KEY,
      cardNode,
      controlNode: cardNode?.querySelector?.(".fv-unregistered-actress-trigger") || cardNode,
      link: null,
      isUnregisteredActorFilter: true,
      isToolbarFilter: true
    };
  }

  function favoriteActressProfileMatchesActor(profile, actor) {
    const targetId = normalize(profile?.id) || actorIdFromProfileUrl(profile?.url);
    const actorId = normalize(actor?.id) || actorIdFromProfileUrl(actor?.url);
    const targetUrl = absoluteUrl(profile?.url);
    const actorUrl = absoluteUrl(actor?.url);
    const targetName = actorKey(profile?.name);
    if (targetId && actorId && targetId === actorId) return true;
    if (targetUrl && actorUrl && targetUrl === actorUrl) return true;
    return !!(targetName && actorKey(actor?.name) === targetName);
  }

  function favoriteActressIdentityIndex(profiles) {
    const ids = new Set();
    const urls = new Set();
    const names = new Set();
    profiles.forEach((profile) => {
      const id = normalize(profile?.id) || actorIdFromProfileUrl(profile?.url);
      const url = absoluteUrl(profile?.url);
      const name = actorKey(profile?.name);
      if (id) ids.add(id);
      if (url) urls.add(url);
      if (name) names.add(name);
    });
    return { ids, urls, names };
  }

  function favoriteActressIdentityIndexMatchesActor(index, actor) {
    const id = normalize(actor?.id) || actorIdFromProfileUrl(actor?.url);
    const url = absoluteUrl(actor?.url);
    const name = actorKey(actor?.name);
    return !!((id && index?.ids?.has(id)) || (url && index?.urls?.has(url)) || (name && index?.names?.has(name)));
  }

  function actorMatchesFavoriteEntry(profile, entry, favoriteIdentityIndex = null) {
    if (profile?.isDashActor || profile?.key === DASH_ACTOR_KEY || isDashActorName(profile?.name)) {
      return !!entry?.dashActor || (entry.actors || []).some((actor) => actor.key === DASH_ACTOR_KEY || isDashActorName(actor.name));
    }
    if (profile?.isUnregisteredActorFilter || profile?.key === UNREGISTERED_ACTOR_FILTER_KEY) {
      const actors = (entry.actors || [])
        .filter((actor) => actor?.key !== DASH_ACTOR_KEY && !isDashActorName(actor?.name))
        .filter((actor) => normalize(actor?.id) || absoluteUrl(actor?.url) || isActorLikeName(actor?.name));
      return actors.some((actor) => !favoriteActressIdentityIndexMatchesActor(favoriteIdentityIndex, actor));
    }
    return (entry.actors || []).some((actor) => favoriteActressProfileMatchesActor(profile, actor));
  }

  function renderFavoriteProductPanelItems(panel, profile, index) {
    const list = panel.querySelector(".fv-actress-panel-list");
    const status = panel.querySelector(".fv-actress-panel-status");
    if (!list || !status) return;

    const allEntries = index?.entries || [];
    const meta = index?.meta || {};
    const favoriteIdentityIndex = profile?.isUnregisteredActorFilter
      ? (state.favoriteActressIdentityIndex || favoriteActressIdentityIndex(favoriteActressCards(document)))
      : null;
    const entries = allEntries
      .filter((entry) => actorMatchesFavoriteEntry(profile, entry, favoriteIdentityIndex));
    status.textContent = entries.length ? `${entries.length}件` : "該当なし";
    panel.dataset.fvLoading = "false";
    list.replaceChildren(...(entries.length
      ? entries.map(renderFavoriteProductIndexItemSafe)
      : [renderFavoriteProductEmptyState(profile, allEntries, meta)]));
  }

  function renderFavoriteProductIndexItemSafe(entry) {
    try {
      return renderFavoriteProductIndexItem(entry);
    } catch {
      return renderFavoriteProductIndexItemFallback(entry);
    }
  }

  function favoriteProductDiagnosticDiagnosis(meta = {}, loadedEntries = 0) {
    const expectedProducts = Number(meta.expectedProducts) || 0;
    const missingProducts = expectedProducts ? Math.max(0, expectedProducts - loadedEntries) : 0;
    if (!loadedEntries) return "保存済みの商品がありません。商品ページを表示して保存してください。";
    if (missingProducts) {
      return `商品総数${expectedProducts}件に対して保存済みは${loadedEntries}件です。未保存の商品ページを表示してください。`;
    }
    return `保存済み${loadedEntries}件には、この条件に一致する作品がありません。`;
  }

  function favoriteProductDiagnosticText(profile, entries, meta = {}) {
    const expectedProducts = Number(meta.expectedProducts) || 0;
    const savedPages = Math.min(favoriteProductSavedPageCount(meta), Number(meta.pages) || favoriteProductSavedPageCount(meta));
    return [
      "FANZAお気に入り動画 保存状況",
      `version: ${APP_VERSION}`,
      `対象: ${profile?.name || ""}`,
      `対象URL: ${absoluteUrl(profile?.url) || ""}`,
      `保存商品: ${entries.length}件`,
      `商品総数: ${expectedProducts || "不明"}`,
      `保存ページ: ${savedPages}/${meta.pages ?? 0}`,
      `画像なし: ${favoriteProductMissingImageCount(entries)}件`,
      `販売終了: ${entries.filter((entry) => entry?.ended).length}件`,
      `判定: ${favoriteProductDiagnosticDiagnosis(meta, entries.length)}`
    ].join("\\n");
  }

  async function copyText(text, button, copiedLabel = "コピー済") {
    const original = button?.textContent || "";
    try {
      await navigator.clipboard.writeText(text);
      if (button) {
        button.textContent = copiedLabel;
        window.setTimeout(() => {
          button.textContent = original;
        }, 1200);
      }
    } catch {
      window.prompt("コピーしてください", text);
    }
  }

  function renderFavoriteProductEmptyState(profile, entries, meta = {}) {
    const empty = make("div", "fv-actress-empty-state");
    const expectedProducts = Number(meta.expectedProducts) || 0;
    const pages = Number(meta.pages) || 0;
    const savedPages = Math.min(favoriteProductSavedPageCount(meta), pages || favoriteProductSavedPageCount(meta));
    const diagnosticText = favoriteProductDiagnosticText(profile, entries, meta);
    empty.innerHTML = `
      <strong>${entries.length ? "該当する動画がありません" : "保存済みの商品がありません"}</strong>
      <p>${escapeHtml(favoriteProductDiagnosticDiagnosis(meta, entries.length))}</p>
      <span class="fv-diagnostic-compact-status">${escapeHtml(`${entries.length}${expectedProducts ? `/${expectedProducts}` : ""}件 · ${savedPages}/${pages}ページ`)}</span>
      <div class="fv-actress-empty-actions">
        <button class="fv-actress-open-products" type="button">商品ページ</button>
        <button class="fv-copy-favorite-diagnostics" type="button">状況をコピー</button>
      </div>
    `;
    empty.querySelector(".fv-copy-favorite-diagnostics")?.addEventListener("click", (event) => {
      stopControlEvent(event);
      runAsync(() => copyText(diagnosticText, event.currentTarget, "コピー済"));
    });
    empty.querySelector(".fv-actress-open-products").addEventListener("click", (event) => {
      stopControlEvent(event);
      location.href = favoriteProductUrl(location.href);
    });
    return empty;
  }

  function renderFavoriteProductIndexItem(entry) {
    const item = make("div", "fv-actress-favorite-item");
    const imageCandidates = favoriteProductImageCandidates(entry);
    const fixedImage = repairFavoriteProductImage(entry);
    const image = fixedImage
      ? `<img class="fv-actress-favorite-image" src="${fixedImage}" alt="">`
      : favoriteImagePlaceholder(entry.title);
    const actorNames = unique((entry.actors || [])
      .map((actor) => actor.name)
      .filter((name) => isActorLikeName(name) || isDashActorName(name))).join(" / ");
    item.innerHTML = `
      ${entry.url ? `<a class="fv-actress-favorite-thumb" href="${entry.url}">${image}</a>` : `<div class="fv-actress-favorite-thumb">${image}</div>`}
      <div class="fv-actress-favorite-main">
        ${entry.url ? `<a class="fv-actress-favorite-title" href="${entry.url}">${escapeHtml(entry.title)}</a>` : `<strong class="fv-actress-favorite-title">${escapeHtml(entry.title)}</strong>`}
        <div class="fv-actress-favorite-details">
          ${actorNames ? `<div class="fv-actress-favorite-row"><span>出演者</span><strong>${escapeHtml(actorNames)}</strong></div>` : ""}
          ${entry.ended ? `<div class="fv-actress-favorite-row is-ended"><span>状態</span><strong>販売終了</strong></div>` : ""}
          ${entry.meta ? `<div class="fv-actress-favorite-row"><span>価格</span><strong>${escapeHtml(entry.meta)}</strong></div>` : ""}
        </div>
      </div>
    `;
    attachFavoriteImageFallback(item, imageCandidates);
    return item;
  }

  function renderFavoriteProductIndexItemFallback(entry) {
    const item = make("div", "fv-actress-favorite-item");
    const title = normalize(entry?.title) || normalize(entry?.url) || "作品";
    item.innerHTML = `
      <a class="fv-actress-favorite-thumb" href="${escapeHtml(entry?.url || "#")}">
        ${favoriteImagePlaceholder(title)}
      </a>
      <div class="fv-actress-favorite-main">
        <a class="fv-actress-favorite-title" href="${escapeHtml(entry?.url || "#")}">${escapeHtml(title)}</a>
      </div>
    `;
    return item;
  }

  function favoriteImagePlaceholder(title = "") {
    const label = cleanTitleCandidate(title) || "画像未保存";
    return `<span class="fv-actress-favorite-image is-empty"><span>画像未保存</span><small>${escapeHtml(label)}</small></span>`;
  }

  function attachFavoriteImageFallback(item, candidates) {
    const img = item.querySelector(".fv-actress-favorite-image");
    if (!img || img.tagName !== "IMG") return;
    const urls = unique(candidates.map((url) => absoluteUrl(url)).filter(Boolean));
    let index = Math.max(0, urls.indexOf(img.src));
    img.addEventListener("error", () => {
      index += 1;
      if (index < urls.length) {
        img.src = urls[index];
        return;
      }
      const template = document.createElement("template");
      template.innerHTML = favoriteImagePlaceholder(item.querySelector(".fv-actress-favorite-title")?.textContent || "");
      img.replaceWith(template.content.firstElementChild);
    });
  }

  function closeActressFavoritePanels() {
    document.querySelectorAll(".fv-actress-favorites-panel").forEach((node) => node.remove());
    document.querySelectorAll(".fv-actress-favorites-button.is-active").forEach((button) => {
      button.classList.remove("is-active");
      button.textContent = button.dataset.fvOpenLabel || "お気に入り動画";
      button.style.minWidth = "";
      button.removeAttribute("aria-expanded");
    });
    document.querySelectorAll(".fv-actress-toolbar-trigger.is-active").forEach((button) => {
      button.classList.remove("is-active");
      button.removeAttribute("aria-expanded");
    });
    state.activeActressPanelKey = "";
  }

  function createActressFavoritePanel(profile, button) {
    const panel = make("div", "fv-actress-favorites-panel");
    panel.dataset.fvActorKey = profile.key;
    panel.dataset.fvLoading = "true";
    panel.innerHTML = `
      <div class="fv-actress-panel-head">
        <strong>${escapeHtml(profile.name)}</strong>
        <span class="fv-actress-panel-status">保存済み動画を読み込み中...</span>
      </div>
      <div class="fv-actress-panel-list"></div>
    `;
    button.classList.add("is-active");
    if (!profile?.isToolbarFilter) {
      const currentWidth = Math.ceil(button.getBoundingClientRect().width);
      if (currentWidth > 0) button.style.minWidth = `${currentWidth}px`;
      button.textContent = button.dataset.fvCloseLabel || "閉じる";
    }
    button.setAttribute("aria-expanded", "true");
    return panel;
  }

  async function favoriteProductIndexForDisplay() {
    if (state.favoriteProductIndex?.entries?.length) return state.favoriteProductIndex;
    const cached = await Promise.race([
      loadFavoriteProductIndexCache(),
      new Promise((resolve) => window.setTimeout(() => resolve(null), 400))
    ]).catch(() => null);
    return cached || {
      version: 1,
      checkedAt: Date.now(),
      entries: [],
      meta: {
        source: "saved-cache",
        pages: 0,
        fetchedPages: 0,
        failedPages: 0
      }
    };
  }

  function visualRowEndForCard(card) {
    const parent = card?.parentElement;
    if (!parent) return card;
    const siblings = [...parent.children].filter((node) => {
      if (node === card) return true;
      if (node.classList?.contains("fv-actress-favorites-panel")) return false;
      return node.nodeType === 1 && node.getBoundingClientRect().width > 0 && node.getBoundingClientRect().height > 0;
    });
    const rect = card.getBoundingClientRect();
    const row = siblings.filter((node) => {
      const nodeRect = node.getBoundingClientRect();
      return Math.abs(nodeRect.top - rect.top) < Math.max(8, rect.height * 0.25);
    });
    return row.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0] || card;
  }

  function actressListHostForCard(cardNode) {
    if (!cardNode) return null;
    const profileCards = favoriteActressCards(document)
      .map((profile) => actressButtonHost(profile) || profile.cardNode)
      .filter(Boolean);
    let ancestor = cardNode.parentElement;
    while (ancestor && ancestor !== document.body) {
      const containedCards = profileCards.filter((card) => ancestor.contains(card));
      if (containedCards.length >= 2) return ancestor;
      ancestor = ancestor.parentElement;
    }
    return cardNode.parentElement;
  }

  function directChildWithin(node, parent) {
    let child = node;
    while (child?.parentElement && child.parentElement !== parent) child = child.parentElement;
    return child?.parentElement === parent ? child : null;
  }

  function insertRowActressFavoritePanel(cardNode, panel) {
    const toolbarRoot = cardNode?.closest?.(`#${ROOT_ID}`);
    if (toolbarRoot) {
      panel.classList.add("fv-actress-toolbar-panel");
      toolbarRoot.append(panel);
      return;
    }

    const listHost = actressListHostForCard(cardNode);
    const listCard = directChildWithin(cardNode, listHost) || cardNode;
    const rowEnd = visualRowEndForCard(listCard);
    if (rowEnd?.parentElement) {
      rowEnd.insertAdjacentElement("afterend", panel);
      return;
    }
    document.body.prepend(panel);
  }

  function actressButtonHost(profile) {
    const card = profile?.cardNode;
    if (!card) return null;
    if (card.matches?.("a") && card.parentElement) return card.parentElement;
    return card;
  }

  function actressFavoriteButtonsForProfile(profile) {
    const roots = uniqueNodes([
      actressButtonHost(profile),
      profile?.cardNode,
      profile?.cardNode?.closest?.("li, article, [role='listitem']")
    ]);
    return uniqueNodes(roots.flatMap((root) => [
      ...(root?.matches?.(".fv-actress-favorites-button") ? [root] : []),
      ...(root?.querySelectorAll?.(".fv-actress-favorites-button") || [])
    ]));
  }

  function reconcileActressFavoriteButtons(profile) {
    const buttons = actressFavoriteButtonsForProfile(profile);
    const current = buttons.find((button) => (
      button.dataset.fvVersion === APP_VERSION
      && button.dataset.fvActressKey === profile.key
    )) || buttons.find((button) => button.dataset.fvVersion === APP_VERSION) || null;
    buttons.filter((button) => button !== current).forEach((button) => button.remove());
    return current;
  }

  function toggleActressFavorites(profile, button) {
    const alreadyOpen = state.activeActressPanelKey === profile.key
      && document.querySelector(`.fv-actress-favorites-panel[data-fv-actor-key="${CSS.escape(profile.key)}"]`);
    closeActressFavoritePanels();
    if (alreadyOpen) return;

    const panel = createActressFavoritePanel(profile, button);
    insertRowActressFavoritePanel(profile.cardNode, panel);
    state.activeActressPanelKey = profile.key;

    runAsync(async () => {
      const index = await favoriteProductIndexForDisplay();
      if (panel.isConnected) renderFavoriteProductPanelItems(panel, profile, index);
    });
  }

  function enhanceFavoriteActressCards() {
    const profiles = favoriteActressCards(document);
    state.favoriteActressIdentityIndex = favoriteActressIdentityIndex(profiles);
    const dashCard = createDashActressCard();
    const unregisteredCard = createUnregisteredActressCard();
    const toolbarProfiles = [
      dashCard ? dashActressProfile(dashCard) : null,
      unregisteredCard ? unregisteredActressProfile(unregisteredCard) : null
    ].filter(Boolean);
    const allProfiles = [...toolbarProfiles, ...profiles];
    allProfiles.forEach((profile) => {
      const card = profile.cardNode;
      if (profile.isToolbarFilter) {
        const control = profile.controlNode || card;
        if (!card || card.dataset.fvActressEnhanced === "true") return;
        control.addEventListener("click", (event) => {
          stopControlEvent(event);
          toggleActressFavorites(profile, control);
        });
        card.dataset.fvActressEnhanced = "true";
        return;
      }

      const host = actressButtonHost(profile);
      const markerNode = host || card;
      if (!card) return;

      const currentButton = reconcileActressFavoriteButtons(profile);
      if (currentButton) {
        currentButton.dataset.fvActressKey = profile.key;
        if (markerNode) markerNode.dataset.fvActressEnhanced = "true";
        return;
      }
      if (markerNode) markerNode.removeAttribute("data-fv-actress-enhanced");

      const button = make("button", "fv-actress-favorites-button", "お気に入り動画");
      button.type = "button";
      button.dataset.fvVersion = APP_VERSION;
      button.dataset.fvActressKey = profile.key;
      button.dataset.fvOpenLabel = "お気に入り動画";
      button.dataset.fvCloseLabel = "閉じる";
      button.addEventListener("click", (event) => {
        stopControlEvent(event);
        profile.cardNode = host || card;
        toggleActressFavorites(profile, button);
      });
      if (markerNode) markerNode.dataset.fvActressEnhanced = "true";
      if (host) {
        host.classList.add("fv-actress-button-host");
        host.append(button);
      } else {
        card.insertAdjacentElement("afterend", button);
      }
    });
  }

  function isActressExtensionMutation(mutation) {
    const nodes = [mutation.target, ...mutation.addedNodes, ...mutation.removedNodes];
    return nodes.length > 0 && nodes.every((node) => {
      if (node.nodeType !== 1) return true;
      return node.classList?.contains("fv-actress-favorites-panel")
        || node.classList?.contains("fv-actress-favorites-button")
        || node.classList?.contains("fv-dash-actress-card")
        || node.classList?.contains("fv-unregistered-actress-card")
        || node.id === ROOT_ID
        || node.closest?.(`#${ROOT_ID}`)
        || node.closest?.(".fv-dash-actress-card")
        || node.closest?.(".fv-actress-favorites-panel");
    });
  }

  function mutationTouchesActressFavoriteButton(mutation) {
    return [mutation.target, ...mutation.addedNodes, ...mutation.removedNodes].some((node) => (
      node?.nodeType === 1
      && (node.matches?.(".fv-actress-favorites-button") || node.querySelector?.(".fv-actress-favorites-button"))
    ));
  }

  function watchFavoriteActressPage() {
    pageObserver?.disconnect();
    pageObserver = new MutationObserver((mutations) => {
      if (mutations.some(mutationTouchesActressFavoriteButton)) {
        window.clearTimeout(refreshTimer);
        refreshTimer = window.setTimeout(enhanceFavoriteActressCards, 50);
        return;
      }
      if (mutations.every(isActressExtensionMutation)) return;
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(enhanceFavoriteActressCards, 250);
    });
    pageObserver.observe(document.body, {
      childList: true,
      subtree: true
    });
    [500, 1500, 3000].forEach((delay) => window.setTimeout(enhanceFavoriteActressCards, delay));
  }

  function favoriteProductMissingImageCount(entries = []) {
    return entries.filter((entry) => !repairFavoriteProductImage(entry)).length;
  }

  function favoriteProductIndexStatusText(index) {
    const entries = index?.entries || [];
    const meta = index?.meta || {};
    const pages = Number(meta.pages) || 0;
    const savedPages = Math.min(favoriteProductSavedPageCount(meta), pages || favoriteProductSavedPageCount(meta));
    const expectedProducts = Number(meta.expectedProducts) || 0;
    const missingProducts = expectedProducts ? Math.max(0, expectedProducts - entries.length) : 0;
    const parts = [`${entries.length}${expectedProducts ? `/${expectedProducts}` : ""}件`, `${savedPages || meta.fetchedPages || 0}/${pages || 0}ページ`];
    if (missingProducts) parts.push(`不足${missingProducts}`);
    return parts.join(" / ");
  }

  function favoriteActressControlsPoint() {
    const root = document.querySelector(`#${ROOT_ID}`);
    const headings = [...document.querySelectorAll("h1, h2, h3, [role='heading']")]
      .filter((heading) => !root?.contains(heading));
    const bookmarkHeading = headings.find((heading) => isBookmarkHeadingText(heading.textContent));
    if (bookmarkHeading?.parentNode) {
      return {
        parent: bookmarkHeading.parentNode,
        before: bookmarkHeading.nextSibling
      };
    }
    const target = insertionTarget();
    return {
      parent: target,
      before: target.firstChild
    };
  }

  function mountFavoriteActressControls() {
    if (document.querySelector(`#${ROOT_ID}`)) return;
    const root = make("section", "fv-actress-index-tools");
    root.id = ROOT_ID;
    root.dataset.fvVersion = APP_VERSION;
    root.innerHTML = `
      <div class="fv-actress-index-actions">
        <span class="fv-actress-index-status">お気に入り動画は未取得です</span>
        <a class="fv-actress-index-fetch" href="${escapeHtml(favoriteProductUrl(location.href))}" title="お気に入り商品ページを開いて表示中の商品を保存">商品ページで取得</a>
        <button class="fv-actress-index-reset" type="button" title="保存済みの商品データを消去">リセット</button>
      </div>
    `;
    const point = favoriteActressControlsPoint();
    point.parent.insertBefore(root, point.before);

    root.querySelector(".fv-actress-index-reset").addEventListener("click", () => runAsync(resetFavoriteProductIndexFromActressPage));

    runAsync(async () => {
      const cached = await loadFavoriteProductIndexCache();
      const status = root.querySelector(".fv-actress-index-status");
      if (status && cached?.entries?.length) status.textContent = favoriteProductIndexStatusText(cached);
    });
  }

  function setFavoriteActressControlsBusy(isBusy, text = "") {
    const root = document.querySelector(`#${ROOT_ID}`);
    if (!root) return;
    root.querySelectorAll("button").forEach((button) => {
      button.disabled = isBusy;
    });
    const status = root.querySelector(".fv-actress-index-status");
    if (status && text) status.textContent = text;
  }

  async function resetFavoriteProductIndexFromActressPage() {
    if (!window.confirm("保存済みのお気に入り動画データをリセットします。よろしいですか？")) return;
    state.generation += 1;
    closeActressFavoritePanels();
    clearPageFetchCache();
    setFavoriteActressControlsBusy(true, "お気に入り動画データをリセット中...");
    try {
      await removeFavoriteProductIndexCache();
      setFavoriteActressControlsBusy(false, "お気に入り動画データをリセットしました");
    } catch (error) {
      setFavoriteActressControlsBusy(false, "リセットに失敗しました");
      throw error;
    }
  }

  function mountFavoriteActressPage() {
    cleanupPreviousInstance();
    cleanupStaleActressUi();
    registerCleanup();
    state.generation += 1;
    mountFavoriteActressControls();
    enhanceFavoriteActressCards();
    watchFavoriteActressPage();
  }

  function actorProfilesFromFavoriteActressPage(doc, url) {
    const links = [...doc.querySelectorAll("a[href]")]
      .filter(isActorHref);
    const profiles = [];
    const seen = new Set();

    links.forEach((link) => {
      const name = actorNameFromLink(link);
      if (!isActorLikeName(name)) return;

      const container = bestCardForLink(link);
      const candidates = imageCandidatesFromNode(container, url);
      state.scanInfo.profileImageCandidates += candidates.length;
      const profile = {
        name,
        url: absoluteUrl(link.href || link.getAttribute("href"), url),
        image: actorImageForProfileNode(container, name) || actorImageSrcFromNode(container) || actorImageSrcFromNode(link),
        hint: "profile-candidate"
      };
      if (state.profileSamples.length < 8) {
        state.profileSamples.push({
          source: "favorite-actress",
          name,
          url: profile.url,
          image: profile.image,
          candidates: candidates.slice(0, 4),
          text: normalize(container.textContent).slice(0, 120)
        });
      }
      const key = `${actorKey(profile.name)}|${profile.url}`;
      if (seen.has(key)) return;
      seen.add(key);
      profiles.push(storeActorProfile(profile));
    });

    return profiles.filter(Boolean);
  }

  function actorsFromLabeledNodes(root) {
    const fromTableRows = [...root.querySelectorAll("tr")].flatMap((row) => {
      const cells = [...row.children];
      const labelIndex = cells.findIndex((cell) => isActorLabel(cell.textContent));
      if (labelIndex < 0 || labelIndex >= cells.length - 1) return [];

      const value = document.createElement("div");
      cells.slice(labelIndex + 1).forEach((cell) => value.append(cell.cloneNode(true)));
      return actorNamesFromValueNode(value);
    });

    const fromDefinitionLists = [...root.querySelectorAll("dt")].flatMap((term) => {
      if (!isActorLabel(term.textContent)) return [];
      return actorNamesFromValueNode(term.nextElementSibling);
    });

    const fromGenericLabels = actorsFromGenericLabeledNodes(root);
    const fromLabeledContainers = actorNamesFromLabeledContainers(root);

    const fromInlineText = [...root.querySelectorAll("li, p, div")]
      .map((node) => normalize(node.textContent))
      .filter((text) => /^(出演者|女優|出演)\s*[:：]?\s+/.test(text) && text.length < 220)
      .flatMap(actorNamesFromInlineText);

    return unique([
      ...fromTableRows,
      ...fromDefinitionLists,
      ...fromGenericLabels,
      ...fromLabeledContainers,
      ...fromInlineText
    ]);
  }

  function absoluteUrl(value, base = location.href) {
    try {
      return value ? new URL(value, base).href : "";
    } catch {
      return "";
    }
  }

  function canonicalFavoriteProductUrl(value) {
    if (!value) return "";
    try {
      const url = new URL(value, location.href);
      ["i3_ref", "i3_ord", "i3_pst", "dmmref", "utm_source", "utm_medium", "utm_campaign"].forEach((key) => {
        url.searchParams.delete(key);
      });
      url.hash = "";
      return url.href;
    } catch {
      return "";
    }
  }

  function parseHtml(html, url) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const base = doc.createElement("base");
    base.href = url;
    doc.head.prepend(base);
    return doc;
  }

  function productCidFromUrl(url) {
    try {
      const parsed = new URL(url, location.href);
      const id = normalizeProductId(parsed.searchParams.get("id"));
      if (id) return id;

      const cid = parsed.pathname.match(/(?:cid=)([a-z0-9_]+)/i)?.[1]
        || parsed.pathname.match(/\/content\/([a-z0-9_]+)(?:\/|$)/i)?.[1];
      return normalizeProductId(cid);
    } catch {
      return "";
    }
  }

  function normalizeProductId(value) {
    const raw = normalize(value);
    const prefixed = raw.match(/^(?:id|data):(.+)$/i);
    if (prefixed) return normalizeProductId(prefixed[1]);
    if (/^(?:url|title|image):/i.test(raw)) return "";
    const id = raw;
    if (!id || /^(?:av|content|detail|digital|video|bookmark)$/i.test(id)) return "";
    return id;
  }

  function productDetailUrlCandidates(url) {
    const normalized = absoluteUrl(url);
    const cid = productCidFromUrl(normalized);
    const candidates = [normalized];
    if (cid) {
      candidates.push(
        `https://www.dmm.co.jp/digital/videoa/-/detail/=/cid=${encodeURIComponent(cid)}/`,
        `https://www.dmm.co.jp/digital/videoc/-/detail/=/cid=${encodeURIComponent(cid)}/`,
        `https://www.dmm.co.jp/digital/nikkatsu/-/detail/=/cid=${encodeURIComponent(cid)}/`,
        `https://www.dmm.co.jp/digital/anime/-/detail/=/cid=${encodeURIComponent(cid)}/`
      );
    }
    return unique(candidates);
  }

  function looksLikeUrlText(value) {
    return /^https?:\/\//i.test(value)
      || /(?:^|\s)(?:video|www)\.dmm\.co\.jp\//i.test(value)
      || /(?:^|\s)[\w.-]+\.fanza\.co\.jp\//i.test(value);
  }

  function cleanTitleCandidate(value) {
    const text = normalize(value)
      .replace(/^[【\[]?(?:セール|新作|最新作|準新作|独占|ポイント還元)[】\]]?\s*/g, "")
      .replace(/\s+/g, " ");

    if (!text || text.length < 6 || text.length > 520) return "";
    if (looksLikeUrlText(text)) return "";
    if (/^(セール|残り.+|円|〜|商品|出演者|動画|バスケットに入れる|お気に入り|----|すべて選択|表示数|前へ|次へ)$/.test(text)) return "";
    if (/^[\d,]+\s*円\s*〜?$/.test(text)) return "";
    if (/^[（(]\s*[-\d]+\s*[）)]$/.test(text)) return "";
    return text;
  }

  function titleCandidatesFromLink(link) {
    if (!link || isActorHref(link)) return [];

    return [
      link.getAttribute?.("title"),
      link.getAttribute?.("aria-label"),
      link.textContent,
      link.querySelector?.("img")?.getAttribute("alt"),
      link.querySelector?.("img")?.getAttribute("title")
    ].map(cleanTitleCandidate).filter(Boolean);
  }

  function titleCandidates(container, link) {
    const productLinks = [...container.querySelectorAll("a[href]")]
      .filter((candidate) => isContentHref(candidate) && !isActorHref(candidate));
    const textNodes = [
      container.querySelector("dt, h2, h3, .title, .txt, .name")?.textContent,
      container.querySelector("img[alt]")?.getAttribute("alt"),
      container.querySelector("[title]")?.getAttribute("title")
    ].map(cleanTitleCandidate).filter(Boolean);

    return unique([
      ...titleCandidatesFromLink(link),
      ...productLinks.flatMap(titleCandidatesFromLink),
      ...textNodes
    ]);
  }

  function pickTitle(container, link) {
    return titleCandidates(container, link)
      .sort((a, b) => b.length - a.length)[0] || "";
  }

  function removePlainText(value, target) {
    return String(value || "").split(target).join(" ");
  }

  function fallbackTitleFromContainer(container, profiles = []) {
    const actorNames = profiles.map((profile) => profile.name).filter(Boolean);
    let text = normalize(container?.textContent || "");
    actorNames.forEach((name) => {
      text = removePlainText(text, name);
    });
    text = normalize(text
      .replace(/バスケットに入れる|すべて選択|販売終了/g, " ")
      .replace(/(?:セール|残り\d+日|残り[\d時間分秒]+|円|〜|（\s*[-\d]+\s*）)/g, " ")
      .replace(/^[【\[]?(?:セール|新作|最新作|準新作|独占|ポイント還元)[】\]]?\s*/g, " "));

    return cleanTitleCandidate(text.slice(0, 520)) || "";
  }

  function pickImage(container, productUrl = "") {
    return pickImageCandidates(container, productUrl)[0] || "";
  }

  function pickImageCandidates(container, productUrl = "") {
    const imageNodes = [
      ...(container?.matches?.("img, [style*='url(']") ? [container] : []),
      ...(container?.querySelectorAll?.("img, [style*='url(']") || [])
    ];
    const candidates = imageNodes.flatMap((img) => {
      const hint = normalize(`${img.getAttribute?.("alt") || ""} ${img.getAttribute?.("title") || ""} ${img.className || ""} ${img.id || ""}`);
      const rect = img.getBoundingClientRect?.();
      const naturalWidth = Number(img.naturalWidth) || Number(img.width) || Number(rect?.width) || 0;
      const naturalHeight = Number(img.naturalHeight) || Number(img.height) || Number(rect?.height) || 0;
      const isVertical = naturalHeight > naturalWidth * 1.12;
      const isRenderedVertical = Number(rect?.height) > Number(rect?.width) * 1.12;
      return imageUrlCandidatesFromElement(img).map((src) => ({
        src,
        hint,
        imageShapeScore: isVertical || isRenderedVertical ? 45 : naturalWidth > naturalHeight * 1.15 ? -20 : 0
      }));
    });
    const best = candidates
      .map((item) => ({
        url: item.src,
        score: productImageScore(item.src, productUrl, item.hint) + item.imageShapeScore
      }))
      .filter((item) => item.score > -1000)
      .sort((a, b) => b.score - a.score);
    return unique(best.map((item) => item.url));
  }

  function bestImageFromHtml(doc, name, baseUrl = location.href) {
    const images = [...doc.querySelectorAll("img, [style*='url(']")]
      .flatMap((img) => imageUrlCandidatesFromElement(img, baseUrl).map((src) => {
        const alt = normalize(img.getAttribute("alt") || img.getAttribute("title"));
        const context = normalize(img.closest("a, li, article, section, div")?.textContent || "");
        const sourceHint = normalize(`${src} ${img.className || ""} ${img.id || ""}`);
        let score = 0;

        if (!src || !isLikelyProfileImageUrl(src, `${alt} ${sourceHint}`)) score -= 100;
        if (alt.includes(name) || name.includes(alt)) score += 40;
        if (context.includes(name)) score += 25;
        if (/(actress|actor|profile|mono\/act|talent|face|portrait)/i.test(sourceHint)) score += 18;
        if (/(product|package|jacket|video|contents?|sample)/i.test(sourceHint)) score -= 18;
        if (/\.(jpg|jpeg|png|webp)(?:[?#].*)?$/i.test(src)) score += 3;

        return {
          src,
          alt,
          score
        };
      }))
      .filter((image) => image.src && image.score > -50)
      .sort((a, b) => b.score - a.score);

    const namedImage = images.find((image) => image.score >= 25);
    if (namedImage) return namedImage.src;

    const profileImage = images.find((image) => image.score >= 15);
    if (profileImage) return profileImage.src;

    const metaImage = doc.querySelector("meta[property='og:image'], meta[name='twitter:image']")?.getAttribute("content");
    const metaUrl = absoluteUrl(metaImage, baseUrl);
    if (metaUrl && isLikelyProfileImageUrl(metaUrl)) return metaUrl;

    return "";
  }

  function productKey(link, container) {
    const url = productUrlFromLink(link, container);
    const title = pickTitle(container, link);
    const image = pickImage(container);
    const explicitId = [
      container?.getAttribute?.("data-product-id"),
      container?.getAttribute?.("data-content-id"),
      container?.querySelector?.("[data-product-id]")?.getAttribute("data-product-id"),
      container?.querySelector?.("[data-content-id]")?.getAttribute("data-content-id")
    ].map(normalize).find(Boolean);

    if (explicitId) return `data:${explicitId}`;

    try {
      const parsed = new URL(url);
      const id = parsed.searchParams.get("id");
      if (id) return `id:${id}`;
    } catch {
      // Fall through to the visual/text key.
    }

    const normalizedTitle = normalize(title)
      .replace(/^(独占|セール|準新作|新作|最新作|ポイント還元|みんなのお気に入り\d+％OFF第\d+弾)\s*/g, "")
      .replace(/\s+/g, "");
    const normalizedImage = normalize(image).replace(/[?#].*$/, "");

    if (normalizedTitle) return `title:${normalizedTitle}`;
    if (normalizedImage) return `image:${normalizedImage}`;
    return `url:${url}`;
  }

  function actorProfilesFromDetailDocument(doc, url = location.href) {
    const labeledNames = unique([
      ...actorsFromLabeledNodes(doc),
      ...actorNamesFromStructuredData(doc)
    ]);
    const actorLinks = [...doc.querySelectorAll("a[href]")].filter(isActorHref);
    const profilesByName = new Map();

    if (labeledNames.length) {
      labeledNames.forEach((name) => {
        const key = actorKey(name);
        if (profilesByName.has(key)) return;

        const link = actorLinks.find((candidate) => actorNameFromLink(candidate) === name);
        const profile = storeActorProfile({
            name,
            url: absoluteUrl(link?.href || link?.getAttribute("href"), url),
            image: actorImageSrcFromNode(link) || actorImageSrcFromNode(link?.parentElement)
        });
        if (profile) profilesByName.set(key, profile);
      });
    }

    return {
      profiles: [...profilesByName.values()].filter(Boolean),
      debug: {
        title: normalize(doc.title),
        textLength: normalize(doc.body?.textContent || "").length,
        labeled: labeledNames.length,
        actorLinks: actorLinks.length,
        linkedProfiles: profilesByName.size,
        knownHits: 0
      }
    };
  }

  function actorProfilesFromDetailHtml(html, url = location.href) {
    return actorProfilesFromDetailDocument(parseHtml(html, url), url);
  }

  async function loadDetailActors(movie, generation) {
    const candidates = productDetailUrlCandidates(movie.url);
    let best = { profiles: [], debug: null, url: candidates[0] || movie.url, usedFallback: false };

    for (const [index, url] of candidates.entries()) {
      if (generation !== state.generation) return best;

      const html = await fetchProduct(url);
      if (generation !== state.generation) return best;
      if (!html) continue;

      const detail = actorProfilesFromDetailHtml(html, url);
      const candidate = {
        ...detail,
        url,
        usedFallback: index > 0
      };

      if (candidate.profiles.length) return candidate;
      if (!best.debug || (candidate.debug?.actorLinks || 0) > (best.debug?.actorLinks || 0) || (candidate.debug?.textLength || 0) > (best.debug?.textLength || 0)) {
        best = candidate;
      }
    }

    return best;
  }

  function removeDetailFrame() {
    if (detailFrameCleanup) {
      const cleanup = detailFrameCleanup;
      detailFrameCleanup = null;
      cleanup();
      return;
    }
    document.querySelector(`#${DETAIL_FRAME_ID}`)?.remove();
  }

  function detailFrameUrl(url) {
    try {
      const parsed = new URL(url, location.href);
      if (parsed.origin !== location.origin) return "";
      return parsed.href;
    } catch {
      return "";
    }
  }

  function expandDetailActorSections(doc) {
    const controls = [...doc.querySelectorAll("button, a, summary, [role='button'], [tabindex]")]
      .filter((node) => {
        const text = normalize(node.textContent || node.getAttribute?.("aria-label") || node.getAttribute?.("title"));
        return /すべて表示する|すべて表示|全て表示する|全て表示|もっと見る|さらに表示|続きを見る|開く|表示する|more|show all/i.test(text);
      });

    controls.forEach((control) => {
      try {
        if (control.tagName?.toLowerCase() === "summary") {
          const details = control.closest("details");
          if (details) details.open = true;
        }
        control.click();
        ["pointerdown", "mousedown", "mouseup", "click"].forEach((type) => {
          control.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: doc.defaultView }));
        });
        state.scanInfo.detailExpandClicks += 1;
      } catch {
        // Ignore controls that cannot be clicked in the hidden frame.
      }
    });
  }

  function readDetailFrame(frame, url) {
    try {
      const doc = frame.contentDocument;
      if (!doc?.body) return { profiles: [], debug: null, url, usedFallback: false };
      expandDetailActorSections(doc);
      return {
        ...actorProfilesFromDetailDocument(doc, url),
        url,
        usedFallback: false
      };
    } catch {
      return { profiles: [], debug: null, url, usedFallback: false };
    }
  }

  function loadDetailActorsFromFrame(movie, generation) {
    const url = detailFrameUrl(movie.url);
    if (!url) return Promise.resolve({ profiles: [], debug: null, url: movie.url, usedFallback: false });

    return new Promise((resolve) => {
      removeDetailFrame();
      const frame = document.createElement("iframe");
      let settled = false;
      let tries = 0;
      let stableProfiles = 0;
      let best = { profiles: [], debug: null, url, usedFallback: false };

      const finish = (result = best) => {
        if (settled) return;
        settled = true;
        window.clearInterval(timer);
        window.clearTimeout(timeout);
        if (detailFrameCleanup === cleanup) detailFrameCleanup = null;
        frame.remove();
        resolve(result);
      };

      const poll = () => {
        if (generation !== state.generation) {
          finish(best);
          return;
        }

        tries += 1;
        const current = readDetailFrame(frame, url);
        if (current.debug && (!best.debug || current.debug.textLength > best.debug.textLength || current.profiles.length > best.profiles.length)) {
          best = current;
          stableProfiles = 0;
        } else if (current.profiles.length === best.profiles.length && current.profiles.length > 0) {
          stableProfiles += 1;
        }
        if (best.profiles.length > DETAIL_ACTOR_LIMIT) {
          finish(best);
          return;
        }
        if (best.profiles.length && stableProfiles >= 3) {
          finish(best);
          return;
        }
        if (tries >= 18) finish(best);
      };

      const timer = window.setInterval(poll, 500);
      const timeout = window.setTimeout(() => finish(best), 9500);
      const cleanup = () => {
        window.clearInterval(timer);
        window.clearTimeout(timeout);
        settled = true;
        frame.remove();
        resolve(best);
      };
      detailFrameCleanup = cleanup;

      frame.id = DETAIL_FRAME_ID;
      frame.src = url;
      frame.style.position = "fixed";
      frame.style.left = "-10000px";
      frame.style.top = "0";
      frame.style.width = "1200px";
      frame.style.height = "900px";
      frame.style.opacity = "0";
      frame.style.pointerEvents = "none";
      frame.style.border = "0";
      frame.setAttribute("aria-hidden", "true");
      frame.addEventListener("load", poll);
      frame.addEventListener("error", () => finish(best), { once: true });
      document.documentElement.append(frame);
    });
  }

  async function loadDetailActorsForMovie(movie, generation) {
    if (generation !== state.generation) {
      return { profiles: [], debug: null, url: movie.url, usedFallback: false };
    }
    return loadDetailActors(movie, generation);
  }

  function actorImageFromHtml(html, name, url) {
    const doc = parseHtml(html, url);
    return bestImageFromHtml(doc, name, url);
  }

  function profilePageImageInfo(html, name, url) {
    const doc = parseHtml(html, url);
    const candidates = imageCandidatesFromNode(doc.body, url);
    return {
      image: bestImageFromHtml(doc, name, url),
      candidates
    };
  }

  function textIncludes(node, value) {
    return normalize(node?.textContent || "").includes(value);
  }

  function isExcludedHeadingText(text) {
    return /最近チェックした商品|お気に入りリストの商品を買った人|こんな商品も買っています/.test(normalize(text));
  }

  function isBookmarkHeadingText(text) {
    const value = normalize(text);
    return value.includes("お気に入りリスト") && !isExcludedHeadingText(value);
  }

  function previousHeadingFor(node) {
    const doc = node.ownerDocument || document;
    const extensionRoot = doc.querySelector?.(`#${ROOT_ID}`);
    const headings = [...doc.querySelectorAll("h1, h2, h3, h4, [role='heading']")]
      .filter((heading) => !extensionRoot?.contains(heading));
    return headings.reverse().find((heading) => {
      if (heading === node || node.contains?.(heading)) return false;
      return !!(heading.compareDocumentPosition(node) & 4);
    });
  }

  function hasBookmarkHeading(doc) {
    const extensionRoot = doc.querySelector?.(`#${ROOT_ID}`);
    return [...doc.querySelectorAll("h1, h2, h3, h4, [role='heading']")]
      .filter((heading) => !extensionRoot?.contains(heading))
      .some((heading) => isBookmarkHeadingText(heading.textContent));
  }

  function isInExcludedArea(node) {
    const headingNodes = typeof node.querySelectorAll === "function"
      ? [...node.querySelectorAll("h1, h2, h3, h4, [role='heading']")]
      : [];
    if (headingNodes.some((heading) => isExcludedHeadingText(heading.textContent))) return true;

    return isExcludedHeadingText(previousHeadingFor(node)?.textContent);
  }

  function isInBookmarkArea(node) {
    if (isInExcludedArea(node)) return false;

    const doc = node.ownerDocument || document;
    const previousHeading = previousHeadingFor(node);

    if (!previousHeading) return !hasBookmarkHeading(doc);
    return isBookmarkHeadingText(previousHeading.textContent);
  }

  function hrefText(link) {
    return [
      link?.href,
      link?.getAttribute?.("href")
    ].map(normalize).join(" ");
  }

  function isContentHref(link) {
    return /(?:^|\/)(?:av\/)?content(?:\/|\?|$)/.test(hrefText(link));
  }

  function linkUrl(link, base = location.href) {
    const candidates = [
      link?.href,
      link?.getAttribute?.("href"),
      link?.outerHTML?.match(/\bhref=(["'])(.*?)\1/i)?.[2]
    ].map((value) => absoluteUrl(value, base)).filter(Boolean);

    return candidates.find((url) => /(?:^|\/)(?:av\/)?content(?:\/|\?|$)/.test(url))
      || candidates[0]
      || "";
  }

  function productUrlsFromText(text, base = location.href) {
    const value = String(text || "").replaceAll("&amp;", "&");
    const matches = [
      ...value.matchAll(/(?:https?:\/\/(?:video\.)?dmm\.co\.jp)?\/?av\/content\/?\?[^"'<>\\\s]+/gi),
      ...value.matchAll(/video\.dmm\.co\.jp\/av\/content\/?\?[^"'<>\\\s]+/gi)
    ].map((match) => match[0]);

    return unique(matches.map((match) => {
      let path = match.startsWith("http") ? match : match.replace(/^video\.dmm\.co\.jp/i, "https://video.dmm.co.jp");
      if (/^av\/content/i.test(path)) path = `/${path}`;
      return absoluteUrl(path, base);
    })).filter(Boolean);
  }

  function productUrlFromLink(link, container) {
    const candidates = [
      link,
      ...[...(container?.querySelectorAll?.("a[href]") || [])].filter(isContentHref)
    ].map((candidate) => linkUrl(candidate)).filter(Boolean);
    const htmlCandidates = productUrlsFromText(`${link?.outerHTML || ""} ${container?.innerHTML || ""}`);

    return [...candidates, ...htmlCandidates].find((url) => /(?:^|\/)(?:av\/)?content(?:\/|\?|$)/.test(url))
      || candidates[0]
      || htmlCandidates[0]
      || "";
  }

  function isActorHref(link) {
    const text = hrefText(link);
    return /[?&/](?:article=actress|actress=|performer=|actor=)/i.test(text)
      || /\/actress(?:\/|\?|$)/i.test(text);
  }

  function isRecommendHref(link) {
    const text = hrefText(link);
    return /[?&](i3_|recommend|utm_)/i.test(text)
      || /recommend_i2i|recommend|recent|history|checked/i.test(text);
  }

  function isProductHref(href) {
    const value = normalize(href);
    return /(?:^|\/)(?:av\/)?content(?:\/|\?|$)/.test(value) && !/[?&](i3_ref|i3_ord|i3_pst)=/.test(value);
  }

  function pickProductLink(container) {
    const links = [...container.querySelectorAll("a[href]")];
    return links.find((link) => isContentHref(link) && !isRecommendHref(link))
      || links.find((link) => isProductHref(link.href))
      || links.find((link) => link.querySelector("img"))
      || links.find((link) => normalize(link.textContent).length > 8)
      || links[0];
  }

  function scoreCardCandidate(node) {
    const rect = node.getBoundingClientRect();
    const textLength = normalize(node.textContent).length;
    const className = String(node.className || "");
    const hasLayout = rect.width > 0 || rect.height > 0;
    let score = 0;

    if (node.matches("li, article")) score += 5;
    if (/product|item|favorite|tmb|card/i.test(className)) score += 4;
    if (node.querySelector("img")) score += 4;
    if (node.querySelectorAll("a[href]").length > 1) score += 2;
    if (textLength > 10) score += 2;
    if (hasLayout && rect.width >= 90 && rect.height >= 90) score += 2;
    if (textLength > 1800) score -= 8;
    if (hasLayout && rect.width > window.innerWidth * 0.9 && rect.height > 500) score -= 8;

    return score;
  }

  function bestCardForLink(link) {
    const candidates = [];
    let node = link;
    const ownerBody = link?.ownerDocument?.body || document.body;

    while (node && node !== ownerBody && candidates.length < 8) {
      if (node.querySelector?.("img") || node.matches?.("li, article, section, .item, .box, .product, .d-item, [class*='item'], [class*='product']")) {
        candidates.push(node);
      }
      node = node.parentElement;
    }

    return candidates
      .filter((candidate) => normalize(candidate.textContent).length < 2500)
      .sort((a, b) => scoreCardCandidate(b) - scoreCardCandidate(a))[0] || link;
  }

  function cardCandidatesFromPage(scopeRoot, root) {
    const isLiveDocument = (scopeRoot.ownerDocument || document) === document;
    const selectors = [
      "[data-product-id]",
      "[data-content-id]",
      "li",
      "article",
      ".d-item",
      ".product",
      ".item",
      ".tmb",
      "[class*='product']",
      "[class*='favorite']",
      "[class*='item']"
    ];

    const candidates = [...scopeRoot.querySelectorAll(selectors.join(","))]
      .filter((node) => !root?.contains(node))
      .filter((node) => {
        const productLink = pickProductLink(node);
        return productLink && isContentHref(productLink) && !isRecommendHref(productLink) && node.querySelector("img");
      })
      .filter((node) => {
        const rect = node.getBoundingClientRect();
        const textLength = normalize(node.textContent).length;
        const hasUsefulLayout = rect.width > 40 && rect.height > 40;
        return (!isLiveDocument || hasUsefulLayout) && textLength < 2500;
      });

    const strictCandidates = candidates.filter(isInBookmarkArea);
    return strictCandidates.length ? strictCandidates : candidates.filter((node) => !isInExcludedArea(node));
  }

  function productContainers(scopeRoot = document.body, extensionRoot = document.querySelector(`#${ROOT_ID}`), updateScanInfo = true) {
    const allLinks = [...scopeRoot.querySelectorAll("a[href]")]
      .filter((link) => !extensionRoot?.contains(link));
    const rawProductLinks = allLinks.filter(isContentHref);
    const strictProductLinks = rawProductLinks.filter(isInBookmarkArea);
    const safeProductLinks = rawProductLinks.filter((link) => !isInExcludedArea(link));
    const scopedProductLinks = strictProductLinks.length ? strictProductLinks : safeProductLinks;
    const actorLinks = allLinks.filter(isActorHref);
    let linkCandidates = scopedProductLinks.filter((link) => !isRecommendHref(link));
    if (!linkCandidates.length && scopedProductLinks.length) {
      linkCandidates = scopedProductLinks;
    }

    const fromLinks = linkCandidates.map((link) => ({
      link,
      container: bestCardForLink(link)
    }));

    const fromCards = cardCandidatesFromPage(scopeRoot, extensionRoot).map((container) => ({
      link: pickProductLink(container),
      container
    })).filter(({ link }) => link);

    const containers = [...fromCards, ...fromLinks];
    const seen = new Set();
    const uniqueContainers = containers.filter(({ link, container }) => {
      const key = productKey(link, container);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return normalize(container.textContent).length > 0 || container.querySelector("img");
    });

    if (updateScanInfo) {
      state.scanInfo = {
        ...state.scanInfo,
        anchors: allLinks.length,
        rawProducts: rawProductLinks.length,
        actorLinks: actorLinks.length,
        productLinks: linkCandidates.length,
        uniqueProducts: uniqueContainers.length,
        sourceCards: new Set(uniqueContainers.map(({ container }) => container)).size,
        pages: state.loadedPageUrls.size || 1
      };
    }

    return uniqueContainers;
  }

  function scanEmptyReason(groupsLength) {
    if (state.movies.length || groupsLength) return "";
    if (!state.scanInfo.anchors) return "ページ内のリンクをまだ読めていません。ページの読み込み完了後にもう一度更新してください。";
    if (!state.scanInfo.rawProducts) return "作品リンクが見つかりませんでした。お気に入りの「商品」タブを開いてから更新してください。";
    if (!state.scanInfo.productLinks) return "作品リンクはありますが、おすすめ欄などを除いたお気に入り商品として判定できませんでした。";
    if (!state.scanInfo.sourceCards) return "作品リンクはありますが、カード部分を特定できませんでした。";
    return "作品候補はありますが、表示用データに変換できませんでした。";
  }

  function pageSignature() {
    const root = document.querySelector(`#${ROOT_ID}`);
    const links = [...document.querySelectorAll("a[href]")]
      .filter((link) => !root?.contains(link));
    return [
      links.filter(isContentHref).length,
      links.filter(isActorHref).length,
      document.querySelectorAll("img").length
    ].join(":");
  }

  function hasDashActorMarker(container) {
    const textNodes = [];
    if (container?.ownerDocument?.createTreeWalker) {
      const showText = container.ownerDocument.defaultView?.NodeFilter?.SHOW_TEXT || 4;
      const walker = container.ownerDocument.createTreeWalker(container, showText);
      while (walker.nextNode()) textNodes.push(walker.currentNode.nodeValue);
    }
    const values = [
      ...textNodes,
      ...[...(container?.querySelectorAll?.("a, span, p, div, dd, dt, li") || [])].map((node) => node.textContent),
      container?.textContent
    ];
    return values.some((value) => /^[-－ー―‐]{2,}$/.test(normalize(value)));
  }

  function scanMovies(scopeRoot = document.body, startOrder = 0, updateScanInfo = true) {
    const entries = productContainers(scopeRoot, document.querySelector(`#${ROOT_ID}`), updateScanInfo)
      .map(({ link, container }, index) => {
        const profiles = actorProfilesFromLinks(container);
        return {
          link,
          container,
          index,
          profiles
        };
      });
    const knownCardActors = unique(entries.flatMap((entry) => entry.profiles.map((profile) => profile.name)));

    let droppedMovies = 0;
    let missingMovieUrls = 0;
    let missingMovieTitles = 0;
    let scanErrors = 0;
    const movies = entries.map(({ link, container, index, profiles }) => {
      try {
        const title = pickTitle(container, link) || fallbackTitleFromContainer(container, profiles);
        const url = productUrlFromLink(link, container);
        const id = productKey(link, container) || `${index}-${url}`;
        if (!url) missingMovieUrls += 1;
        if (!title) missingMovieTitles += 1;
        const dashActor = hasDashActorMarker(container);
        const cardActors = unique([
          ...profiles.map((profile) => profile.name),
          ...linkedActorNamesInTitle(title, knownCardActors)
        ]);
        const excluded = unique(state.manualExclusions[id] || []);
        const actors = dashActor ? [] : cardActors.filter((actor) => !excluded.includes(actor));
        const detectedActors = unique(actors.filter((actor) => actor !== "未分類"));
        const provisionalActors = !dashActor && detectedActors.length === 1 ? detectedActors : ["未分類"];
        const movie = {
          id,
          sourceNode: container,
          title: title || url || `作品 ${startOrder + index + 1}`,
          url,
          image: pickImage(container, url),
          actors: provisionalActors,
          detectedActors,
          cardActors,
          dashActor,
          order: startOrder + index
        };

        if (!applyDashActorClassification(movie)) {
          applyCachedDetailClassification(movie);
          applyManualAssignment(movie);
        }
        return movie;
      } catch (error) {
        scanErrors += 1;
        const fallbackTitle = normalize(container?.textContent || "").slice(0, 140) || `作品 ${startOrder + index + 1}`;
        const fallbackUrl = linkUrl(link);
        const fallbackId = `scan-fallback:${startOrder + index}:${fallbackUrl || fallbackTitle}`;
        const excluded = unique(state.manualExclusions[fallbackId] || []);
        const dashActor = hasDashActorMarker(container);
        const cardActors = (dashActor ? [] : [
          ...profiles.map((profile) => profile.name).filter(Boolean),
          ...linkedActorNamesInTitle(fallbackTitle, knownCardActors)
        ])
          .filter((actor) => !excluded.includes(actor));
        const detectedActors = unique(cardActors);
        const provisionalActors = !dashActor && detectedActors.length === 1 ? detectedActors : ["未分類"];
        if (state.scanErrorSamples.length < 5) {
          state.scanErrorSamples.push({
            message: normalize(error?.message || error),
            text: fallbackTitle,
            url: fallbackUrl
          });
        }
        return {
          id: fallbackId,
          sourceNode: container,
          title: fallbackTitle,
          url: fallbackUrl,
          image: "",
          actors: provisionalActors,
          detectedActors,
          cardActors,
          dashActor,
          order: startOrder + index
        };
      }
    }).filter((movie) => {
      const keep = !!(movie.title || movie.url || movie.image || movie.sourceNode);
      if (!keep) droppedMovies += 1;
      return keep;
    });

    if (updateScanInfo) {
      state.scanInfo.droppedMovies = droppedMovies;
      state.scanInfo.missingMovieUrls = missingMovieUrls;
      state.scanInfo.missingMovieTitles = missingMovieTitles;
      state.scanInfo.scanErrors = scanErrors;
    }

    return movies;
  }

  function mergeMovies(movies) {
    const byId = new Map(state.movies.map((movie) => [movie.id, movie]));

    movies.forEach((movie) => {
      const current = byId.get(movie.id);
      if (!current) {
        byId.set(movie.id, movie);
        return;
      }

      current.actors = unique([
        ...(current.actors.includes("未分類") ? [] : current.actors),
        ...(movie.actors.includes("未分類") ? [] : movie.actors)
      ]).filter((actor) => !isManuallyExcluded(current, actor));
      current.detectedActors = unique([
        ...(current.detectedActors || []),
        ...(movie.detectedActors || [])
      ]).filter((actor) => !isManuallyExcluded(current, actor));
      current.cardActors = unique([
        ...(current.cardActors || []),
        ...(movie.cardActors || [])
      ]).filter((actor) => !isManuallyExcluded(current, actor));
      current.dashActor = current.dashActor || movie.dashActor;
      if (applyDashActorClassification(current)) {
        if (!current.sourceNode?.isConnected && movie.sourceNode) current.sourceNode = movie.sourceNode;
        if (!current.image && movie.image) current.image = movie.image;
        return;
      }
      if (!current.detailChecked && movie.detailChecked) {
        current.detailChecked = movie.detailChecked;
        current.detailStatus = movie.detailStatus;
        current.actors = movie.actors;
        current.detectedActors = movie.detectedActors;
      }
      if (!current.actors.length) current.actors = ["未分類"];
      applyManualAssignment(current);
      if (!current.sourceNode?.isConnected && movie.sourceNode) current.sourceNode = movie.sourceNode;
      if (!current.image && movie.image) current.image = movie.image;
    });

    state.movies = [...byId.values()].sort((a, b) => a.order - b.order);
  }

  function totalPagesFromDocument(doc = document) {
    const text = normalize(doc.body?.textContent || "");
    const match = text.match(/全\s*(\d+)\s*ページ/);
    return match ? Number(match[1]) : 1;
  }

  function totalProductsFromDocument(doc = document) {
    const text = normalize(doc.body?.textContent || "");
    const patterns = [
      /(?:全|合計)\s*([\d,]+)\s*(?:タイトル|商品|作品|点|件)/,
      /([\d,]+)\s*(?:タイトル|商品|作品|点|件)\s*全\s*\d+\s*ページ/,
      /お気に入り(?:商品|動画)?\s*([\d,]+)\s*(?:タイトル|商品|作品|点|件)?/,
      /([\d,]+)\s*(?:タイトル|商品|作品|件)/
    ];
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match) return Number(match[1].replace(/,/g, "")) || 0;
    }
    return 0;
  }

  function isSameBookmarkArea(url, currentUrl = location.href) {
    try {
      const target = new URL(url, currentUrl);
      const current = new URL(currentUrl, location.href);
      const currentArea = current.pathname.match(/\/bookmark(?:-actress)?\/?/i)?.[0];
      return !!currentArea && target.pathname.includes(currentArea.replace(/\/$/, ""));
    } catch {
      return false;
    }
  }

  function bookmarkPageUrls(doc = document, currentUrl = location.href) {
    const totalPages = totalPagesFromDocument(doc);
    const numericLinks = [...doc.querySelectorAll("a[href]")]
      .map((link) => ({
        page: Number(normalize(link.textContent)),
        url: absoluteUrl(link.href || link.getAttribute("href"), currentUrl)
      }))
      .filter((item) => Number.isInteger(item.page) && item.page > 1 && isSameBookmarkArea(item.url, currentUrl));

    const sample = numericLinks.find((item) => item.page === 2) || numericLinks[0];
    if (!sample) {
      if (totalPages <= 1) return [];
      const fallbackUrls = [];
      for (let page = 2; page <= totalPages; page += 1) {
        const url = new URL(currentUrl);
        url.searchParams.set("page", String(page));
        fallbackUrls.push(url.href);
      }
      return fallbackUrls;
    }

    const generated = [];
    try {
      const sampleUrl = new URL(sample.url);
      const samplePage = String(sample.page);
      const pageParam = [...sampleUrl.searchParams.entries()].find(([, value]) => value === samplePage)?.[0];

      if (pageParam && totalPages > 1) {
        for (let page = 2; page <= totalPages; page += 1) {
          const url = new URL(sample.url);
          url.searchParams.set(pageParam, String(page));
          generated.push(url.href);
        }
      } else if (totalPages > 1 && /([?&/=-]page[=/])\d+/.test(sample.url)) {
        for (let page = 2; page <= totalPages; page += 1) {
          generated.push(sample.url.replace(/([?&/=-]page[=/])\d+/, (_match, prefix) => `${prefix}${page}`));
        }
      }
    } catch {
      // Fall back to the links we can see.
    }

    return unique(generated.length ? generated : numericLinks.map((item) => item.url));
  }

  function groupByActor(movies) {
    const groups = new Map();
    movies.forEach((movie) => {
      movie.actors.filter((actor) => actor !== "未分類").forEach((actor) => {
        if (!groups.has(actor)) groups.set(actor, []);
        const items = groups.get(actor);
        if (!items.some((item) => item.id === movie.id)) items.push(movie);
      });
    });
    return [...groups.entries()].map(([actor, items], order) => ({
      actor,
      items,
      order,
      avatar: items.find((item) => item.image)?.image || profileForActor(actor)?.image || "",
      profileUrl: profileForActor(actor)?.url || ""
    }));
  }

  function mergeMovieActors(movie, profiles) {
    const rawNames = unique(profiles.map((profile) => profile?.name))
      .filter(isActorLikeName);
    const names = rawNames
      .filter((actor) => !isManuallyExcluded(movie, actor));

    if (rawNames.length > DETAIL_ACTOR_LIMIT) {
      applyOverLimitClassification(movie);
      state.scanInfo.detailOverLimit += 1;
      return false;
    }

    if (!names.length) {
      if (applyManualAssignment(movie)) return true;
      movie.detectedActors = [];
      movie.actors = ["未分類"];
      return false;
    }

    movie.detectedActors = names;
    if (applyManualAssignment(movie)) return true;

    movie.actors = movie.detectedActors.length === 1 ? movie.detectedActors : ["未分類"];
    return movie.detectedActors.length === 1;
  }

  function preserveCardClassificationAfterEmptyDetail(movie) {
    if (applyManualAssignment(movie)) return true;
    const cardActors = unique([
      ...(movie.detectedActors || []),
      ...(movie.cardActors || [])
    ])
      .filter((actor) => actor !== "未分類")
      .filter((actor) => !isManuallyExcluded(movie, actor));
    movie.detectedActors = cardActors;
    movie.actors = cardActors.length === 1 ? cardActors : ["未分類"];
    return cardActors.length === 1;
  }

  function saveDetailClassification(movie, profiles, detail) {
    if (!movie?.id) return;

    const rawActors = unique(profiles.map((profile) => profile?.name)).filter(isActorLikeName);
    const actors = rawActors.length <= DETAIL_ACTOR_LIMIT
      ? rawActors.filter((actor) => !isManuallyExcluded(movie, actor))
      : [];
    const status = !detail?.debug
      ? "failed"
      : rawActors.length > DETAIL_ACTOR_LIMIT
        ? "over-limit"
        : actors.length > 1
          ? "multi"
          : actors.length === 1
            ? "single"
            : "none";
    state.detailClassifications[movie.id] = {
      actors,
      rawActorCount: rawActors.length,
      status,
      checkedAt: Date.now(),
      source: detail?.usedFallback ? "detail-fallback" : "detail",
      title: movie.title,
      url: movie.url
    };
    state.scanInfo.detailCached = Object.keys(state.detailClassifications).length;
    saveDetailClassifications();
  }

  function sortedGroups(groups) {
    return [...groups].sort((a, b) => {
      if (state.sort === "name") return a.actor.localeCompare(b.actor, "ja");
      if (state.sort === "page") return a.order - b.order;
      return b.items.length - a.items.length || a.actor.localeCompare(b.actor, "ja");
    });
  }

  function matches(movie) {
    if (!state.query) return true;
    return `${movie.title} ${movie.actors.join(" ")}`.toLowerCase().includes(state.query);
  }

  function isUnclassifiedMovie(movie) {
    const assignedActors = unique((movie.actors || []).filter((actor) => actor !== "未分類"));
    const detectedActors = unique(movie.detectedActors || []);
    const hasUnassignedDetected = detectedActors.some((actor) => !assignedActors.includes(actor));
    return movie.actors.includes("未分類")
      || hasUnassignedDetected
      || availableDetectedActors(movie).length > 0;
  }

  function actorOptions(movie) {
    if (movie?.detailStatus === "over-limit") return [];
    return unique([
      ...(movie?.detectedActors || []),
      ...(movie?.actors || []).filter((actor) => actor !== "未分類")
    ])
      .filter((actor) => !isManuallyExcluded(movie, actor))
      .sort((a, b) => a.localeCompare(b, "ja"));
  }

  function scanStatusText(groupsLength) {
    const pageStatus = state.scanInfo.totalPages > 1
      ? `読込 ${state.scanInfo.pages}/${state.scanInfo.totalPages}ページ`
      : `読込 ${state.scanInfo.pages}ページ`;
    const failureStatus = state.scanInfo.failedPages || state.scanInfo.failedActressPages
      ? ` / 失敗 ${state.scanInfo.failedPages + state.scanInfo.failedActressPages}ページ`
      : "";
    return `検出: ${state.movies.length || state.scanInfo.uniqueProducts}作品 / ${pageStatus}${failureStatus} / 出演者 ${groupsLength}人`;
  }

  function scanDebugText(groupsLength, actorCredits = 0) {
    return [
      scanStatusText(groupsLength),
      `出演数 ${actorCredits}件`,
      `商品候補 ${state.scanInfo.productLinks}件`,
      `出演者リンク ${state.scanInfo.actorLinks}件`,
      `詳細対象 ${state.scanInfo.detailTargets}件`,
      `詳細確認 ${state.scanInfo.detailPages}件`,
      `詳細出演者 ${state.scanInfo.detailActors}人`,
      `詳細追加 ${state.scanInfo.detailMerged}件`,
      `詳細0人 ${state.scanInfo.detailEmpty}件`,
      `詳細リンク ${state.scanInfo.detailActorLinks}件`,
      `既知名一致 ${state.scanInfo.detailKnownHits}件`,
      `詳細DOM ${state.scanInfo.detailFramePages}件`,
      `詳細DOM出演者 ${state.scanInfo.detailFrameActors}人`,
      `写真候補 ${state.scanInfo.profileImageCandidates}件`,
      `出演者ページ写真候補 ${state.scanInfo.profileDetailImageCandidates}件`,
      `出演者ページ写真 ${state.scanInfo.profileDetailImages}件`,
      `推定写真候補 ${state.scanInfo.guessedProfileImageCandidates}件`,
      `推定写真 ${state.scanInfo.guessedProfileImages}件`,
      `別URL成功 ${state.scanInfo.detailFallbacks}件`,
      `全リンク ${state.scanInfo.anchors}件`,
      `カード ${state.scanInfo.sourceCards}個`
    ].join(" / ");
  }

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function prepareClone(node) {
    node.classList.remove(HIDDEN_CLASS);
    node.querySelectorAll(`.${HIDDEN_CLASS}`).forEach((element) => {
      element.classList.remove(HIDDEN_CLASS);
    });
    node.querySelectorAll("[id]").forEach((element) => {
      element.removeAttribute("id");
    });
    node.querySelectorAll("script, style, iframe").forEach((element) => {
      element.remove();
    });
    node.querySelectorAll("input[type='checkbox']").forEach((element) => {
      element.remove();
    });
    node.querySelectorAll("button, input, select, textarea").forEach((element) => {
      element.setAttribute("aria-disabled", "true");
    });
    node.querySelectorAll("a[href]").forEach((link) => {
      if (isActorHref(link)) {
        link.classList.add("fv-disabled-actor-link");
        link.removeAttribute("href");
        link.removeAttribute("target");
        link.removeAttribute("rel");
        return;
      }
      link.target = "_blank";
      link.rel = "noreferrer";
    });
  }

  function renderItem(movie) {
    const item = make("article", "fv-card-copy");
    const original = movie.sourceNode;

    if (original) {
      const clone = original.cloneNode(true);
      clone.classList.add("fv-native-card");
      prepareClone(clone);
      item.append(clone);
    } else {
      const fallback = make("a", "fv-fallback-card", movie.title);
      fallback.href = movie.url;
      fallback.target = "_blank";
      fallback.rel = "noreferrer";
      item.append(fallback);
    }

    const actors = make("div", "fv-copy-actors");
    movie.actors.forEach((actor) => {
      const chip = make("span", "fv-actor-chip");
      chip.append(make("span", "fv-actor-icon", "人"), make("span", "", actor));
      actors.append(chip);
    });
    item.append(actors);
    item.append(renderAssignmentControls(movie));
    return item;
  }

  function renderAssignmentControls(movie) {
    const assigned = manualActorsFor(movie);
    const detected = availableDetectedActors(movie);
    const options = actorOptions(movie).filter((actor) => !assigned.includes(actor));
    const wrap = make("div", "fv-assignment");
    ["click", "pointerdown", "mousedown", "mouseup", "dblclick"].forEach((type) => {
      wrap.addEventListener(type, (event) => {
        stopControlEvent(event, false);
      });
    });

    wrap.append(make("span", "fv-assignment-label", "登録先"));

    const selected = make("div", "fv-assigned-list");
    if (assigned.length) {
      assigned.forEach((actor) => {
        const chip = make("button", "fv-assigned-chip", `${actor} ×`);
        chip.type = "button";
        chip.title = `${actor}を外す`;
        chip.addEventListener("pointerdown", stopControlEvent);
        chip.addEventListener("mousedown", stopControlEvent);
        chip.addEventListener("click", (event) => removeManualActor(movie, actor, event));
        selected.append(chip);
      });
    } else {
      selected.append(make("span", "fv-assignment-empty", "未設定"));
    }
    wrap.append(selected);

    if (detected.length) {
      const candidates = make("div", "fv-assignment-candidates");
      if (detected.length > 1) {
        const allButton = make("button", "fv-candidate-button fv-candidate-all", "候補全員");
        allButton.type = "button";
        allButton.addEventListener("pointerdown", stopControlEvent);
        allButton.addEventListener("mousedown", stopControlEvent);
        allButton.addEventListener("click", (event) => addAllDetectedActors(movie, event));
        candidates.append(allButton);
      }
      detected.forEach((actor) => {
        const button = make("button", "fv-candidate-button", `+ ${actor}`);
        button.type = "button";
        button.addEventListener("pointerdown", stopControlEvent);
        button.addEventListener("mousedown", stopControlEvent);
        button.addEventListener("click", (event) => addManualActor(movie, actor, event));
        candidates.append(button);
      });
      wrap.append(candidates);
    }

    const picker = make("div", "fv-assignment-picker");
    const select = document.createElement("select");
    select.className = "fv-assignment-select";
    const empty = document.createElement("option");
    empty.value = "";
    empty.textContent = "出演者を選択";
    select.append(empty);
    options.forEach((actor) => {
      const option = document.createElement("option");
      option.value = actor;
      option.textContent = actor;
      select.append(option);
    });

    const add = make("button", "fv-assignment-add", "追加");
    add.type = "button";
    add.disabled = !options.length;
    add.addEventListener("pointerdown", stopControlEvent);
    add.addEventListener("mousedown", stopControlEvent);
    add.addEventListener("click", (event) => {
      if (select.value) addManualActor(movie, select.value, event);
    });

    picker.append(select, add);
    wrap.append(picker);
    return wrap;
  }

  function appendAvatarFallback(avatar, actor) {
    avatar.replaceChildren(make("span", "fv-avatar-fallback", actor.slice(0, 1)));
  }

  function renderActorAvatar(group) {
    const avatar = make("span", "fv-actor-avatar");
    if (group.avatar) {
      const img = document.createElement("img");
      img.src = group.avatar;
      img.alt = "";
      img.loading = "lazy";
      img.addEventListener("error", () => appendAvatarFallback(avatar, group.actor), { once: true });
      avatar.append(img);
      return avatar;
    }

    appendAvatarFallback(avatar, group.actor);
    return avatar;
  }

  function renderActorTile(group) {
    const tile = make("button", "fv-actor-tile");
    tile.type = "button";
    tile.classList.toggle("is-active", state.activeActor === group.actor);
    tile.setAttribute("aria-expanded", String(state.activeActor === group.actor));
    tile.append(
      renderActorAvatar(group),
      make("span", "fv-actor-name", group.actor),
      make("span", "fv-actor-total", `${group.items.length}作品`)
    );
    tile.addEventListener("click", () => {
      state.activeActor = state.activeActor === group.actor ? "" : group.actor;
      safeRender();
    });
    return tile;
  }

  function visibleSourceNodes() {
    const nodes = state.movies.map((movie) => movie.sourceNode).filter(Boolean);
    return [...new Set(nodes)].filter((node) => node.isConnected);
  }

  function hideSourceList() {
    state.hiddenNodes.forEach((node) => node.classList.remove(HIDDEN_CLASS));
    state.hiddenNodes = visibleSourceNodes();
    state.hiddenNodes.forEach((node) => node.classList.add(HIDDEN_CLASS));
  }

  function showSourceList() {
    state.hiddenNodes.forEach((node) => node.classList.remove(HIDDEN_CLASS));
    state.hiddenNodes = [];
  }

  function restoreHiddenSources(root = document) {
    root.querySelectorAll?.(`.${HIDDEN_CLASS}`).forEach((node) => {
      node.classList.remove(HIDDEN_CLASS);
    });
  }

  function syncMode() {
    const root = document.querySelector(`#${ROOT_ID}`);
    if (!root) return;

    const actorView = root.querySelector(".fv-actor-view");
    const normalButton = root.querySelector("[data-fv-mode='normal']");
    const actorButton = root.querySelector("[data-fv-mode='actor']");
    if (!actorView || !normalButton || !actorButton) return;

    root.classList.toggle("is-actor-mode", state.mode === "actor");
    actorView.hidden = state.mode !== "actor";
    normalButton.classList.toggle("is-active", state.mode === "normal");
    actorButton.classList.toggle("is-active", state.mode === "actor");

    if (state.mode === "actor") hideSourceList();
    else showSourceList();
  }

  function syncDiagnostics(root, groupsLength, filteredLength, unclassifiedLength, actorCredits) {
    state.scanInfo.dashActors = state.movies.filter((movie) => movie.dashActor).length;
    state.scanInfo.detailChecked = state.movies.filter((movie) => movie.detailChecked).length;
    state.scanInfo.unverifiedMovies = state.movies.filter(needsDetailActorLookup).length;
    root.dataset.fvVersion = APP_VERSION;
    root.dataset.fvMode = state.mode;
    root.dataset.fvLoading = String(state.loading);
    root.dataset.fvProducts = String(state.movies.length);
    root.dataset.fvFiltered = String(filteredLength);
    root.dataset.fvActors = String(groupsLength);
    root.dataset.fvActorCredits = String(actorCredits);
    root.dataset.fvUnclassified = String(unclassifiedLength);
    root.dataset.fvPages = `${state.scanInfo.pages}/${state.scanInfo.totalPages}`;
    root.dataset.fvFailures = String(state.scanInfo.failedPages + state.scanInfo.failedActressPages);
    root.dataset.fvDetailTargets = String(state.scanInfo.detailTargets);
    root.dataset.fvUnverifiedMovies = String(state.scanInfo.unverifiedMovies);
  }

  function resetDetailDiagnostics() {
    state.enriched = 0;
    state.scanInfo.detailPages = 0;
    state.scanInfo.detailActors = 0;
    state.scanInfo.detailMerged = 0;
    state.scanInfo.detailEmpty = 0;
    state.scanInfo.detailActorLinks = 0;
    state.scanInfo.detailKnownHits = 0;
    state.scanInfo.detailFallbacks = 0;
    state.scanInfo.detailTargets = 0;
    state.scanInfo.detailUnverified = 0;
    state.scanInfo.detailChecked = 0;
    state.scanInfo.dashActors = 0;
    state.scanInfo.unverifiedMovies = 0;
    state.scanInfo.detailExpandClicks = 0;
    state.scanInfo.detailOverLimit = 0;
    state.scanInfo.detailFramePages = 0;
    state.scanInfo.detailFrameActors = 0;
    state.detailSamples = [];
  }

  function render() {
    const root = document.querySelector(`#${ROOT_ID}`);
    if (!root) return;

    const body = root.querySelector(".fv-body");
    const refreshButton = root.querySelector(".fv-refresh");
    const photoButton = root.querySelector(".fv-photo-refresh");
    const detailButton = root.querySelector(".fv-detail-refresh");
    const resetButton = root.querySelector(".fv-storage-reset");
    if (!body) return;

    const filtered = state.movies.filter(matches);
    const groups = sortedGroups(groupByActor(filtered));
    const unclassified = state.movies.filter(isUnclassifiedMovie).length;
    const actorCredits = groups.reduce((total, group) => total + group.items.length, 0);
    syncDiagnostics(root, groups.length, filtered.length, unclassified, actorCredits);

    if (refreshButton) {
      refreshButton.disabled = state.loading;
      refreshButton.textContent = state.loading ? "読込中" : "更新";
    }
    if (photoButton) {
      photoButton.disabled = state.loading;
    }
    if (detailButton) {
      detailButton.disabled = state.loading || !state.movies.length;
    }
    if (resetButton) {
      resetButton.disabled = state.loading;
      resetButton.textContent = state.loading && state.loadingMessage.includes("リセット") ? "処理中" : "リセット";
    }

    body.replaceChildren();

    if (state.loading) {
      body.append(make("div", "fv-loading", state.loadingMessage || `出演者情報を取得中... ${state.enriched}/${state.movies.length}`));
    }

    const scanInfo = make("div", "fv-scan-info");
    scanInfo.textContent = scanStatusText(groups.length);
    scanInfo.title = scanDebugText(groups.length, actorCredits);
    body.append(scanInfo);

    const stats = make("div", "fv-stats");
    [
      [filtered.length, "作品"],
      [groups.length, "出演者"],
      [unclassified, "未分類"]
    ].forEach(([value, label]) => {
      const stat = make("div", "fv-stat");
      stat.append(make("strong", "", String(value)), make("span", "", label));
      stats.append(stat);
    });
    body.append(stats);

    const unclassifiedMovies = filtered.filter(isUnclassifiedMovie);

    if (!groups.length && !unclassifiedMovies.length) {
      body.append(make("div", "fv-empty", scanEmptyReason(groups.length) || "作品を取得できませんでした。ページを再読み込みしてから更新してください。"));
      syncMode();
      return;
    }

    if (groups.length && !groups.some((group) => group.actor === state.activeActor)) {
      state.activeActor = "";
    }

    if (groups.length) {
      const actorGrid = make("div", "fv-actor-grid");
      groups.forEach((group) => actorGrid.append(renderActorTile(group)));
      body.append(actorGrid);

      const activeGroup = groups.find((group) => group.actor === state.activeActor);
      if (activeGroup) {
        const section = make("section", "fv-group fv-active-group");
        const head = make("div", "fv-active-head");
        const label = make("div", "fv-active-label");
        label.append(renderActorAvatar(activeGroup), make("span", "", activeGroup.actor));
        head.append(label, make("span", "fv-count", `${activeGroup.items.length}作品`));

        const items = make("div", "fv-items");
        activeGroup.items.forEach((movie) => items.append(renderItem(movie)));

        section.append(head, items);
        body.append(section);
      }
    }

    if (unclassifiedMovies.length) {
      const details = make("details", "fv-unclassified");
      const summary = make("summary", "", `未分類 ${unclassifiedMovies.length}作品`);
      const items = make("div", "fv-items fv-unclassified-items");
      unclassifiedMovies.forEach((movie) => items.append(renderItem(movie)));
      details.append(summary, items);
      body.append(details);
    }

    syncMode();
  }

  async function refresh() {
    const generation = state.generation + 1;
    state.generation = generation;
    removeDetailFrame();
    clearPageFetchCache();
    showSourceList();
    state.loading = false;
    state.loadingMessage = "";
    state.enriched = 0;
    state.actorProfiles = {};
    state.loadedPageUrls = new Set([absoluteUrl(location.href)]);
    state.scanInfo.totalPages = 1;
    state.scanInfo.failedPages = 0;
    state.scanInfo.actressPages = 0;
    state.scanInfo.failedActressPages = 0;
    state.scanInfo.detailCached = 0;
    state.scanInfo.droppedMovies = 0;
    state.scanInfo.missingMovieUrls = 0;
    state.scanInfo.missingMovieTitles = 0;
    state.scanInfo.scanErrors = 0;
    state.scanInfo.profileImageCandidates = 0;
    state.scanInfo.profileDetailPages = 0;
    state.scanInfo.profileDetailImageCandidates = 0;
    state.scanInfo.profileDetailImages = 0;
    state.scanInfo.guessedProfileImageCandidates = 0;
    state.scanInfo.guessedProfileImages = 0;
    state.scanInfo.cachedProfileImages = 0;
    resetDetailDiagnostics();
    state.profileSamples = [];
    state.scanErrorSamples = [];

    await loadActorProfileCache();
    await loadManualAssignments();
    await loadManualExclusions();
    await loadDetailClassifications();
    if (generation !== state.generation) return;

    state.movies = scanMovies();
    runAsync(saveVisibleFavoriteProductIndexFromDocument);
    safeRender();
    await enrichActors(generation, { onlyUnverified: true });
    if (generation !== state.generation) return;
    removeDetailFrame();
  }

  async function refreshDetails() {
    const generation = state.generation + 1;
    state.generation = generation;
    removeDetailFrame();
    clearPageFetchCache();
    resetDetailDiagnostics();
    state.loading = true;
    state.loadingMessage = "出演者情報を詳細確認中...";
    safeRender();
    await enrichActors(generation, { onlyUnverified: true });
  }

  async function resetSavedData() {
    const generation = state.generation + 1;
    state.generation = generation;
    removeDetailFrame();
    clearPageFetchCache();
    showSourceList();
    state.loading = true;
    state.loadingMessage = "保存データをリセット中...";
    state.enriched = 0;
    state.actorProfiles = {};
    state.manualAssignments = {};
    state.manualExclusions = {};
    state.detailClassifications = {};
    state.profileSamples = [];
    state.scanErrorSamples = [];
    state.detailSamples = [];
    resetDetailDiagnostics();
    safeRender();
    await removeSavedStorage();
    if (generation !== state.generation) return;
    const runRefresh = refresh;
    await runRefresh();
  }

  function scheduleRefresh() {
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(() => {
      const signature = pageSignature();
      if (signature === lastPageSignature) return;
      lastPageSignature = signature;
      runAsync(refresh);
    }, 350);
  }

  function isExtensionMutation(mutation) {
    const root = document.querySelector(`#${ROOT_ID}`);
    if (root?.contains(mutation.target)) return true;
    if (mutation.target === document.documentElement || mutation.target === document.body) {
      const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
      if (nodes.length && nodes.every((node) => node.id === DETAIL_FRAME_ID || node.id === ROOT_ID)) return true;
    }
    return false;
  }

  function watchPageChanges() {
    lastPageSignature = pageSignature();
    pageObserver?.disconnect();
    pageObserver = new MutationObserver((mutations) => {
      if (mutations.every(isExtensionMutation)) return;
      scheduleRefresh();
    });

    pageObserver.observe(document.body, {
      childList: true,
      subtree: true
    });

    [500, 1500, 3000].forEach((delay) => {
      window.setTimeout(scheduleRefresh, delay);
    });
  }

  function fetchProductInfo(url) {
    const cacheKey = absoluteUrl(url);
    if (fetchCache.has(cacheKey)) return fetchCache.get(cacheKey);
    if (!isExtensionContextAlive()) return Promise.resolve({ html: "", contentType: "", finalUrl: cacheKey, error: "extension context is not alive" });

    const request = new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: "fetch-product", url: cacheKey }, (response) => {
          try {
            if (hasRuntimeError() || !response?.ok) {
              fetchCache.delete(cacheKey);
              resolve({ html: "", contentType: "", finalUrl: cacheKey, error: response?.error || "fetch failed" });
              return;
            }
            if (!response.html) fetchCache.delete(cacheKey);
            resolve({
              html: response.html || "",
              contentType: response.contentType || "",
              finalUrl: response.finalUrl || cacheKey,
              error: ""
            });
          } catch {
            fetchCache.delete(cacheKey);
            resolve({ html: "", contentType: "", finalUrl: cacheKey, error: "response parse failed" });
          }
        });
      } catch {
        fetchCache.delete(cacheKey);
        resolve({ html: "", contentType: "", finalUrl: cacheKey, error: "sendMessage failed" });
      }
    });

    fetchCache.set(cacheKey, request);
    return request;
  }

  async function fetchProduct(url) {
    const result = await fetchProductInfo(url);
    return result.html || "";
  }

  function clearPageFetchCache() {
    fetchCache.clear();
  }

  async function mapWithLimit(items, limit, worker) {
    const results = new Array(items.length);
    let nextIndex = 0;

    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex;
        nextIndex += 1;
        results[index] = await worker(items[index], index);
      }
    });

    await Promise.all(workers);
    return results;
  }

  async function loadFavoriteActresses(generation) {
    const url = favoriteActressUrl(document, location.href);
    if (!url) return;

    state.loading = true;
    state.loadingMessage = "お気に入り出演者を読み込み中...";
    safeRender();

    const html = await fetchProduct(url);
    if (generation !== state.generation) return;
    if (!html) {
      state.scanInfo.actressPages = 1;
      state.scanInfo.failedActressPages = 1;
      safeRender();
      return;
    }

    const doc = parseHtml(html, url);
    const profiles = actorProfilesFromFavoriteActressPage(doc, url);
    const pageUrls = bookmarkPageUrls(doc, url);
    state.scanInfo.actressPages = 1 + pageUrls.length;
    state.scanInfo.failedActressPages = 0;
    const pageResults = await mapWithLimit(pageUrls, 3, async (pageUrl) => {
      if (generation !== state.generation) return [];
      const pageHtml = await fetchProduct(pageUrl);
      if (!pageHtml) return null;
      return actorProfilesFromFavoriteActressPage(parseHtml(pageHtml, pageUrl), pageUrl);
    });
    const failedActressPages = pageResults.filter((result) => result === null).length;
    state.scanInfo.failedActressPages = failedActressPages;
    const allProfiles = [...profiles, ...pageResults.filter(Boolean).flat()];

    if (allProfiles.length) {
      saveActorProfileCache();
      safeRender();
    }
  }

  async function loadMissingProfileImages(generation) {
    const profilesNeedingImages = Object.values(state.actorProfiles)
      .filter((profile) => profile.url && !profile.image);

    if (!profilesNeedingImages.length) return;

    let completed = 0;
    state.loading = true;
    state.loadingMessage = `出演者の顔写真を取得中... 0/${profilesNeedingImages.length}`;
    safeRender();

    await mapWithLimit(profilesNeedingImages, 4, async (profile) => {
      if (generation !== state.generation) return;
      state.loadingMessage = `出演者の顔写真を取得中... ${completed}/${profilesNeedingImages.length}`;
      const html = await fetchProduct(profile.url);
      if (generation !== state.generation) return;
      state.scanInfo.profileDetailPages += 1;
      const info = html ? profilePageImageInfo(html, profile.name, profile.url) : { image: "", candidates: [] };
      state.scanInfo.profileDetailImageCandidates += info.candidates.length;
      if (state.profileSamples.length < 12) {
        state.profileSamples.push({
          source: "actor-profile-page",
          name: profile.name,
          url: profile.url,
          image: info.image,
          candidates: info.candidates.slice(0, 4),
          text: ""
        });
      }
      const guessedCandidates = info.image ? [] : guessedProfileImageUrls(profile);
      state.scanInfo.guessedProfileImageCandidates += guessedCandidates.length;
      const guessedImage = guessedCandidates.length ? await firstLoadableImage(guessedCandidates) : "";
      if (state.profileSamples.length < 16 && guessedCandidates.length) {
        state.profileSamples.push({
          source: "guessed-actor-image",
          name: profile.name,
          url: profile.url,
          image: guessedImage,
          candidates: guessedCandidates,
          text: ""
        });
      }
      const image = info.image || guessedImage;
      if (image) {
        if (guessedImage) state.scanInfo.guessedProfileImages += 1;
        state.scanInfo.profileDetailImages += 1;
        storeActorProfile({ ...profile, image });
      }
      if (image) saveActorProfileCache();
      completed += 1;
      state.loadingMessage = `出演者の顔写真を取得中... ${completed}/${profilesNeedingImages.length}`;
      safeRender();
    });
  }

  async function refreshActorPhotos() {
    const generation = state.generation + 1;
    state.generation = generation;
    removeDetailFrame();
    state.loading = true;
    state.loadingMessage = "出演者の顔写真を更新中...";

    Object.values(state.actorProfiles).forEach((profile) => {
      profile.image = "";
    });
    saveActorProfileCache();
    safeRender();

    await loadFavoriteActresses(generation);
    if (generation !== state.generation) return;
    await loadMissingProfileImages(generation);
    if (generation !== state.generation) return;

    state.loading = false;
    state.loadingMessage = "";
    saveActorProfileCache();
    safeRender();
  }

  function needsDetailActorLookup(movie) {
    return movie.url && !movie.dashActor && !manualActorsFor(movie).length && !cachedDetailClassificationFor(movie);
  }

  async function enrichActors(generation, options = {}) {
    const targets = state.movies.filter((movie) => {
      if (!movie.url) return false;
      return options.onlyUnverified ? needsDetailActorLookup(movie) : true;
    });
    if (generation !== state.generation) return;
    state.scanInfo.detailTargets = targets.length;
    state.scanInfo.detailUnverified = targets.length;
    state.scanInfo.dashActors = state.movies.filter((movie) => movie.dashActor).length;
    state.scanInfo.detailChecked = state.movies.filter((movie) => movie.detailChecked).length;
    state.scanInfo.unverifiedMovies = state.movies.filter(needsDetailActorLookup).length;
    if (!targets.length) {
      state.loading = false;
      state.loadingMessage = "";
      safeRender();
      return;
    }

    state.loading = true;
    state.enriched = 0;
    state.loadingMessage = `出演者情報を詳細確認中... 0/${targets.length}`;
    safeRender();

    await mapWithLimit(targets, 1, async (movie) => {
      if (generation !== state.generation) return;
      if (applyDashActorClassification(movie)) {
        state.enriched += 1;
        safeRender();
        return;
      }
      state.loadingMessage = `出演者情報を詳細確認中... ${state.enriched}/${targets.length}`;
      const detail = await loadDetailActorsForMovie(movie, generation);
      if (generation !== state.generation) return;
      const profiles = detail.profiles;
      const beforeCount = movie.actors.includes("未分類") ? 0 : movie.actors.length;
      let merged = false;
      if (profiles.length) {
        merged = mergeMovieActors(movie, profiles);
        movie.detailChecked = true;
        if (profiles.length <= DETAIL_ACTOR_LIMIT && movie.detailStatus !== "over-limit") {
          movie.detailStatus = profiles.length > 1 ? "multi" : "single";
        }
      }
      if (!profiles.length && detail.debug) {
        preserveCardClassificationAfterEmptyDetail(movie);
        movie.detailStatus = "none";
        movie.detailChecked = true;
      }
      if (!profiles.length && !detail.debug) {
        movie.detectedActors = [];
        movie.actors = ["未分類"];
        movie.detailStatus = "failed";
        movie.detailChecked = true;
      }
      saveDetailClassification(movie, profiles, detail);
      const afterCount = movie.actors.includes("未分類") ? 0 : movie.actors.length;
      state.scanInfo.detailPages += 1;
      state.scanInfo.detailActors += profiles.length;
      state.scanInfo.detailActorLinks += detail.debug?.actorLinks || 0;
      state.scanInfo.detailKnownHits += detail.debug?.knownHits || 0;
      if (detail.debug) state.scanInfo.detailFramePages += 1;
      state.scanInfo.detailFrameActors += profiles.length;
      if (detail.usedFallback && profiles.length) state.scanInfo.detailFallbacks += 1;
      if (state.detailSamples.length < 5) {
        state.detailSamples.push({
          title: movie.title,
          url: movie.url,
          detailUrl: detail.url,
          titleCandidates: titleCandidates(movie.sourceNode || document.createElement("div"), { href: movie.url }).slice(0, 5),
          usedFallback: detail.usedFallback,
          actors: movie.actors.join("、"),
          detailTitle: detail.debug?.title || "",
          textLength: detail.debug?.textLength || 0,
          labeled: detail.debug?.labeled || 0,
          actorLinks: detail.debug?.actorLinks || 0,
          linkedProfiles: detail.debug?.linkedProfiles || 0,
          knownHits: detail.debug?.knownHits || 0,
          foundActors: profiles.map((profile) => profile.name).join("、")
        });
      }
      if (!profiles.length) state.scanInfo.detailEmpty += 1;
      if (merged && afterCount > beforeCount) state.scanInfo.detailMerged += 1;
      saveActorProfileCache();
      state.enriched += 1;
      safeRender();
    });

    if (generation !== state.generation) return;
    state.loading = false;
    state.loadingMessage = "";
    saveActorProfileCache();
    safeRender();
  }

  function insertionTarget() {
    const candidates = [
      "main",
      "#main",
      "#contents",
      ".contents",
      ".l-area",
      ".area-list",
      "body"
    ];
    return candidates.map((selector) => document.querySelector(selector)).find(Boolean) || document.body;
  }

  function insertionPoint() {
    const root = document.querySelector(`#${ROOT_ID}`);
    const headings = [...document.querySelectorAll("h1, h2, h3, [role='heading']")]
      .filter((heading) => !root?.contains(heading));
    const bookmarkHeading = headings.find((heading) => isBookmarkHeadingText(heading.textContent));
    if (bookmarkHeading?.parentNode) {
      return {
        parent: bookmarkHeading.parentNode,
        before: bookmarkHeading
      };
    }

    const target = insertionTarget();
    return {
      parent: target,
      before: target.firstChild
    };
  }

  function watchFavoriteProductCapture() {
    pageObserver?.disconnect();
    const saveVisibleProducts = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => runAsync(saveVisibleFavoriteProductIndexFromDocument), 120);
    };
    pageObserver = new MutationObserver((mutations) => {
      if (mutations.every(isExtensionMutation)) return;
      saveVisibleProducts();
    });
    pageObserver.observe(document.body, { childList: true, subtree: true });
    [0, 500, 1500].forEach((delay) => window.setTimeout(saveVisibleProducts, delay));
  }

  function mount() {
    cleanupPreviousInstance();
    mountedPageKind = currentBookmarkPageKind();

    if (isFavoriteActressPage()) {
      mountFavoriteActressPage();
      watchBookmarkRoute();
      return;
    }

    document.querySelector(`#${ROOT_ID}`)?.remove();
    restoreHiddenSources();
    registerCleanup();
    watchFavoriteProductCapture();
    watchBookmarkRoute();
  }

  if (isSupportedBookmarkPage()) mount();
})();
