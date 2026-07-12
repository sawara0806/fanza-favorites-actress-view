import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const root = path.resolve(new URL("..", import.meta.url).pathname);
const contentScript = fs.readFileSync(path.join(root, "extension/content.js"), "utf8");
const contentCss = fs.readFileSync(path.join(root, "extension/content.css"), "utf8");

function actorLink(id, name, href = `/av/list/?actress=${id}`) {
  return `<a class="actor" href="${href}">${name}</a>`;
}

function productCard(id, title, actors, page = 1) {
  const extraImage = id === "single-a-2"
    ? `<img alt="VR動画" src="https://static.example.test/vr-movie-banner.png">`
    : "";
  return `
    <li class="product-card">
      <a class="package" href="/av/content/?id=${id}">
        ${extraImage}
        <img alt="${title}" src="https://pics.example.test/${id}.jpg">
      </a>
      <a class="title" href="/av/content/?id=${id}">${title}</a>
      <div class="actors">${actors.map((actor) => actorLink(actor.id, actor.name)).join(" ")}</div>
      <span>${page * 100} 円 〜</span>
    </li>
  `;
}

function productCardWithoutId(slug, title, actors, page = 1) {
  return `
    <li class="product-card">
      <a class="package" href="/av/content/${slug}/">
        <img alt="${title}" src="https://pics.example.test/${slug}.jpg">
      </a>
      <a class="title" href="/av/content/${slug}/">${title}</a>
      <div class="actors">${actors.map((actor) => actorLink(actor.id, actor.name)).join(" ")}</div>
      <span>${page * 100} 円 〜</span>
    </li>
  `;
}

function dashProductCard(id, title, page = 1) {
  return `
    <li class="product-card">
      <a class="package" href="/av/content/?id=${id}">
        <img alt="${title}" src="https://pics.example.test/${id}.jpg">
      </a>
      <a class="title" href="/av/content/?id=${id}">${title}</a>
      <div class="actors"><span>----</span></div>
      <span>${page * 100} 円 〜</span>
    </li>
  `;
}

function endedProductCard(id, title, actors) {
  return `
    <li class="product-card ended" data-product-id="${id}">
      <div class="package"><img alt="${title}" src="https://pics.example.test/${id}.jpg"></div>
      <strong class="title">${title}</strong>
      <div class="actors">${actors.map((actor) => actorLink(actor.id, actor.name)).join(" ")}</div>
      <span>販売終了</span>
    </li>
  `;
}

function bookmarkHtml(page = 1) {
  const products = page === 1
    ? [
        productCard("single-a", "単体花子の作品", [{ id: 101, name: "単体花子" }], page),
        productCard("multi-ab", "三人Bも出ている作品", [
          { id: 201, name: "三人A" },
          { id: 202, name: "三人B" }
        ], page),
        endedProductCard("ended-a", "販売終了の作品", [{ id: 101, name: "単体花子" }]),
        dashProductCard("dash-a", "出演者なしの作品", page)
      ]
    : [
        productCard("single-a-2", "単体花子の別作品", [{ id: 101, name: "単体花子" }], page)
      ];

  return `
<!doctype html>
<html lang="ja">
<head>
  <style>
    .actress-list { display: flex; flex-wrap: wrap; width: 1000px; margin: 0; padding: 0; }
    .actress-card { box-sizing: border-box; flex: 0 0 200px; min-width: 0; height: 220px; }
    .actress-card-inner { height: 100%; }
  </style>
</head>
<body>
  <main>
    <h1>お気に入りリスト</h1>
    <p>5タイトル 全2ページ中 ${page}ページ目</p>
    <ul class="favorite-list">${products.join("")}</ul>
    ${page === 1 ? `<a href="/bookmark/?page=2">2</a>` : ""}
  </main>
</body>
</html>`;
}

function bookmarkHtmlWithoutPagination(page = 1) {
  const products = page === 1
    ? [
        productCard("single-a", "単体花子の作品", [{ id: 101, name: "単体花子" }], page),
        productCard("multi-ab", "三人Bも出ている作品", [
          { id: 201, name: "三人A" },
          { id: 202, name: "三人B" }
        ], page),
        endedProductCard("ended-a", "販売終了の作品", [{ id: 101, name: "単体花子" }]),
        dashProductCard("dash-a", "出演者なしの作品", page)
      ]
    : page === 2
      ? [productCard("single-a-2", "単体花子の別作品", [{ id: 101, name: "単体花子" }], page)]
      : page === 3
        ? [
            productCardWithoutId("noid-one", "IDなし作品その1", [{ id: 101, name: "単体花子" }], page),
            productCardWithoutId("noid-two", "IDなし作品その2", [{ id: 101, name: "単体花子" }], page)
          ]
      : [];

  return `
<!doctype html>
<html lang="ja">
<body>
  <main>
    <h1>お気に入りリスト</h1>
    <p>ページ情報なし ${page} 7タイトル</p>
    <ul class="favorite-list">${products.join("")}</ul>
  </main>
</body>
</html>`;
}

function actressHtml() {
  return `
<!doctype html>
<html lang="ja">
<body>
  <section id="fv-inline-root" class="fv-actress-index-tools"><button>古い全ページ取得</button></section>
  <main>
    <div class="favorite-heading"><h1>お気に入りリスト</h1></div>
    <ul class="favorite-tabs"><li>商品</li><li class="actress-tab">出演者<div class="fv-dash-actress-card"><button class="fv-dash-actress-trigger">古い出演者なし</button></div></li></ul>
    <ul class="actress-list">
      <li class="actress-card" data-fv-actress-enhanced="true"><div class="actress-card-inner">${actorLink(101, "単体花子", "/bookmark-actress/?actress=101")}<img alt="単体花子" src="https://pics.example.test/hanako.jpg"><button class="fv-actress-favorites-button" data-fv-version="old">古い動画ボタン</button></div></li>
      <li class="actress-card">${actorLink(202, "三人B")}<img alt="三人B" src="https://pics.example.test/b.jpg"></li>
      <li class="actress-card">${actorLink(303, "該当なし")}<img alt="該当なし" src="https://pics.example.test/none.jpg"></li>
      <li class="actress-card image-link-card"><a href="/bookmark-actress/?actress=404"><img alt="" src="https://pics.example.test/image-only.jpg"></a><strong>画像だけ花子</strong><span>1作品</span></li>
      <li class="actress-card no-actor-link-card"><a href="/somewhere/"><img alt="" src="https://pics.example.test/fallback.jpg"></a><strong>カード花子</strong><span>2作品</span></li>
    </ul>
  </main>
</body>
</html>`;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const browser = await chromium.launch({
  headless: true,
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
});

try {
  const page = await browser.newPage();
  page.on("pageerror", (error) => {
    console.error(`pageerror: ${error.message}`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") console.error(`console: ${message.text()}`);
  });
  page.on("dialog", async (dialog) => {
    await dialog.accept();
  });

  await page.route("**/*", (route) => {
    route.fulfill({ status: 204, body: "" });
  });
  await page.route(/https:\/\/video\.dmm\.co\.jp\/bookmark-actress\/?\??.*/, (route) => {
    route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: actressHtml() });
  });
  await page.route(/https:\/\/video\.dmm\.co\.jp\/bookmark(?:\/|\?|$).*/, (route) => {
    const requestUrl = new URL(route.request().url());
    const pageNumber = requestUrl.searchParams.get("page") || "1";
    route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: bookmarkHtml(Number(pageNumber)) });
  });

  await page.addInitScript(() => {
    const store = {};
    const fetchLog = [];
    window.__fvRuntimeStore = store;
    window.__fvFetchLog = fetchLog;
    window.chrome = {
      runtime: {
        id: "runtime-test",
        lastError: null,
        sendMessage(message, callback) {
          fetchLog.push(message.url);
          fetch(message.url)
            .then((response) => response.text())
            .then((html) => callback({ ok: true, html, contentType: "text/html; charset=utf-8", finalUrl: message.url }))
            .catch(() => callback({ ok: false, html: "" }));
        }
      },
      storage: {
        local: {
          get(key, callback) {
            callback({ [key]: store[key] });
          },
          set(value, callback) {
            Object.assign(store, value);
            callback?.();
          },
          remove(keys, callback) {
            const values = Array.isArray(keys) ? keys : [keys];
            values.forEach((key) => delete store[key]);
            callback?.();
          }
        }
      }
    };
  });

  await page.goto("https://video.dmm.co.jp/bookmark-actress/");
  await page.addStyleTag({ content: contentCss });
  await page.addScriptTag({ content: contentScript });
  try {
    await page.waitForFunction(() => document.querySelectorAll(".fv-actress-favorites-button").length === 5
      && document.querySelectorAll(".fv-dash-actress-trigger").length === 1
      && document.querySelectorAll(".fv-unregistered-actress-trigger").length === 1);
  } catch (error) {
    const debug = await page.evaluate(() => ({
      url: location.href,
      body: document.body.innerHTML,
      actorLinks: [...document.querySelectorAll("a[href]")].map((link) => ({
        href: link.href,
        text: link.textContent
      })),
      buttons: document.querySelectorAll(".fv-actress-favorites-button").length
    }));
    console.error(JSON.stringify(debug, null, 2).slice(0, 4000));
    throw error;
  }

  assert(await page.locator("#fv-inline-root.fv-actress-index-tools").count() === 1, "actress page should mount the favorite product controls.");
  assert(await page.locator("text=古い全ページ取得").count() === 0, "stale favorite product controls should be removed on mount.");
  assert(await page.locator("text=古い動画ボタン").count() === 0, "stale actress card buttons should be removed on mount.");
  assert(await page.locator("text=古い出演者なし").count() === 0, "stale dash controls should be removed on mount.");
  assert(await page.locator(".fv-actress-favorites-button").count() === 5, "each actress card should have exactly one favorite video button.");
  assert(await page.locator("a.fv-actress-index-fetch", { hasText: "商品ページで取得" }).count() === 1, "actress page should have a favorite product page acquisition link.");
  const acquisitionHref = await page.locator("a.fv-actress-index-fetch").getAttribute("href");
  assert(new URL(acquisitionHref).pathname === "/bookmark/", `product acquisition link should open the favorite product page: ${acquisitionHref}`);
  assert(await page.locator(".fv-actress-index-reset", { hasText: "リセット" }).count() === 1, "actress page should have a favorite product reset button.");
  assert(await page.locator(".fv-dash-actress-card .fv-actress-favorites-button").count() === 0, "dash actress card should not get the normal favorite video button.");
  assert(await page.locator(".fv-dash-actress-card .fv-dash-actress-trigger").count() === 1, "dash actress card should get its compact trigger.");
  assert(await page.locator(".fv-dash-actress-trigger", { hasText: "出演者なし" }).count() === 1, "dash trigger should explain what it means.");
  assert(await page.locator("#fv-inline-root .fv-dash-actress-trigger").count() === 1, "dash trigger should sit in the extension toolbar.");
  assert(await page.locator("#fv-inline-root .fv-unregistered-actress-trigger", { hasText: "未登録出演者" }).count() === 1, "unregistered actress trigger should sit in the extension toolbar.");
  assert(await page.locator(".actress-tab .fv-dash-actress-trigger").count() === 0, "dash trigger should not modify the site actress tab.");
  assert(await page.locator(".fv-dash-tab-host, .fv-dash-heading-row").count() === 0, "site elements should not keep dash-control positioning classes.");
  const toolbarSnapshot = await page.locator(".fv-actress-index-actions").evaluate((actions) => ({
    labels: [...actions.children].map((node) => node.textContent.trim()),
    actionLabels: [...actions.querySelectorAll("a, button")].map((node) => node.textContent.trim()),
    heights: [...actions.querySelectorAll("a, button")].map((node) => node.getBoundingClientRect().height),
    wraps: getComputedStyle(actions).flexWrap,
    justify: getComputedStyle(actions).justifyContent,
    statusRight: actions.querySelector(".fv-actress-index-status")?.getBoundingClientRect().right || 0,
    firstActionLeft: actions.querySelector("a, button")?.getBoundingClientRect().left || 0,
    resetRight: actions.querySelector(".fv-actress-index-reset")?.getBoundingClientRect().right || 0,
    toolbarRight: actions.getBoundingClientRect().right
  }));
  assert(toolbarSnapshot.actionLabels[0] === "商品ページで取得", `product acquisition should be the first toolbar action: ${toolbarSnapshot.labels.join(" / ")}`);
  assert(toolbarSnapshot.actionLabels.at(-1) === "リセット", `reset should be the last toolbar action: ${toolbarSnapshot.labels.join(" / ")}`);
  assert(toolbarSnapshot.heights.every((height) => height <= 32), `toolbar actions should stay compact: ${toolbarSnapshot.heights.join(",")}`);
  assert(toolbarSnapshot.wraps === "wrap", `toolbar should wrap safely on narrow pages, got ${toolbarSnapshot.wraps}`);
  assert(toolbarSnapshot.justify === "flex-end", `toolbar buttons should be right-aligned, got ${toolbarSnapshot.justify}`);
  assert(toolbarSnapshot.statusRight <= toolbarSnapshot.firstActionLeft, "saved status should stay to the left of the right-aligned actions.");
  assert(Math.abs(toolbarSnapshot.toolbarRight - toolbarSnapshot.resetRight) < 2, "reset should align with the toolbar right edge.");

  assert(await page.locator(".image-link-card .fv-actress-favorites-button").count() === 1, "image-only actress card should get its own button.");
  assert(await page.locator(".no-actor-link-card .fv-actress-favorites-button").count() === 1, "fallback actress card should get its own button.");

  await page.evaluate(() => {
    const card = document.querySelector(".actress-card");
    const current = card?.querySelector(".fv-actress-favorites-button");
    if (!card || !current) return;
    const wrapper = document.createElement("span");
    const duplicate = document.createElement("button");
    duplicate.className = "fv-actress-favorites-button";
    duplicate.dataset.fvVersion = current.dataset.fvVersion;
    duplicate.dataset.fvActressKey = current.dataset.fvActressKey;
    duplicate.textContent = "後から増えた重複ボタン";
    wrapper.append(duplicate);
    card.append(wrapper);
  });
  await page.waitForFunction(() => document.querySelectorAll(".fv-actress-favorites-button").length === 5
    && !document.body.innerText.includes("後から増えた重複ボタン"));
  assert(await page.locator(".actress-card").first().locator(".fv-actress-favorites-button").count() === 1, "late nested duplicate should be reconciled to one button.");

  await page.locator(".fv-actress-index-reset").click();
  await page.waitForFunction(() => !window.__fvRuntimeStore.fvFavoriteProductIndexV1);
  const resetSnapshot = await page.evaluate(() => ({
    status: document.querySelector(".fv-actress-index-status")?.textContent || "",
    cached: window.__fvRuntimeStore.fvFavoriteProductIndexV1 || null
  }));
  assert(!resetSnapshot.cached, "top reset should remove the favorite product index cache.");
  assert(resetSnapshot.status.includes("リセットしました"), `top reset status should report completion: ${resetSnapshot.status}`);
  await page.evaluate(() => {
    window.__fvFetchLog.length = 0;
  });

  await page.locator(".fv-unregistered-actress-trigger").click();
  await page.waitForFunction(() => document.querySelector(".fv-actress-favorites-panel")?.dataset.fvLoading === "false");
  const emptySavedIndexSnapshot = await page.evaluate(() => ({
    text: document.querySelector(".fv-actress-favorites-panel")?.innerText || "",
    fetches: window.__fvFetchLog.slice()
  }));
  assert(emptySavedIndexSnapshot.text.includes("保存済みの商品がありません"), `empty saved index should finish with a visible empty state: ${emptySavedIndexSnapshot.text}`);
  assert(emptySavedIndexSnapshot.fetches.length === 0, `empty saved index should not start background fetching, got ${emptySavedIndexSnapshot.fetches.length}`);
  await page.locator(".fv-unregistered-actress-trigger").click();
  await page.waitForFunction(() => !document.querySelector(".fv-actress-favorites-panel"));

  await page.evaluate(() => {
    window.__fvRuntimeStore.fvFavoriteProductIndexV1 = {
      version: 1,
      checkedAt: Date.now(),
      entries: [
        {
          id: "single-a",
          title: "単体花子の作品",
          url: "https://video.dmm.co.jp/av/content/?id=single-a",
          image: "https://pics.example.test/single-a.jpg",
          meta: "100 円 〜",
          actors: [{ name: "単体花子", id: "101", url: "https://video.dmm.co.jp/av/list/?actress=101" }],
          source: "visible-dom",
          sourcePage: "https://video.dmm.co.jp/bookmark/?page=1",
          checkedAt: Date.now(),
          order: 0
        },
        {
          id: "multi-ab",
          title: "三人Bも出ている作品",
          url: "https://video.dmm.co.jp/av/content/?id=multi-ab",
          image: "https://pics.example.test/multi-ab.jpg",
          meta: "100 円 〜",
          actors: [
            { name: "三人A", id: "201", url: "https://video.dmm.co.jp/av/list/?actress=201" },
            { name: "三人B", id: "202", url: "https://video.dmm.co.jp/av/list/?actress=202" }
          ],
          source: "visible-dom",
          sourcePage: "https://video.dmm.co.jp/bookmark/?page=1",
          checkedAt: Date.now(),
          order: 1
        },
        {
          id: "ended-a",
          title: "販売終了の作品",
          url: "",
          image: "https://pics.example.test/ended-a.jpg",
          meta: "",
          ended: true,
          actors: [{ name: "単体花子", id: "101", url: "https://video.dmm.co.jp/av/list/?actress=101" }],
          source: "visible-dom",
          sourcePage: "https://video.dmm.co.jp/bookmark/?page=1",
          checkedAt: Date.now(),
          order: 2
        },
        {
          id: "dash-a",
          title: "出演者なしの作品",
          url: "https://video.dmm.co.jp/av/content/?id=dash-a",
          image: "https://pics.example.test/dash-a.jpg",
          meta: "100 円 〜",
          actors: [{ name: "----", id: "", url: "", key: "dash:----" }],
          dashActor: true,
          source: "visible-dom",
          sourcePage: "https://video.dmm.co.jp/bookmark/?page=1",
          checkedAt: Date.now(),
          order: 3
        },
        {
          id: "single-a-2",
          title: "単体花子の別作品",
          url: "https://video.dmm.co.jp/av/content/?id=single-a-2",
          image: "https://pics.example.test/single-a-2.jpg",
          meta: "200 円 〜",
          actors: [{ name: "単体花子", id: "101", url: "https://video.dmm.co.jp/av/list/?actress=101" }],
          source: "visible-dom",
          sourcePage: "https://video.dmm.co.jp/bookmark/?page=2",
          checkedAt: Date.now(),
          order: 4
        }
      ],
      meta: {
        source: "visible-dom",
        pages: 2,
        fetchedPages: 2,
        failedPages: 0,
        expectedProducts: 5,
        rootUrl: location.href
      }
    };
  });

  await page.locator(".fv-dash-actress-card .fv-dash-actress-trigger").click();
  await page.waitForFunction(() => {
    const panel = document.querySelector(".fv-actress-favorites-panel");
    return panel?.dataset.fvLoading === "false" && panel.innerText.includes("1件");
  });
  const dashSnapshot = await page.evaluate(() => ({
    text: document.querySelector(".fv-actress-favorites-panel")?.innerText || "",
    parentId: document.querySelector(".fv-actress-favorites-panel")?.parentElement?.id || "",
    cachedEntries: window.__fvRuntimeStore.fvFavoriteProductIndexV1?.entries?.length || 0,
    fetchedPages: window.__fvRuntimeStore.fvFavoriteProductIndexV1?.meta?.fetchedPages || 0,
    totalPages: window.__fvRuntimeStore.fvFavoriteProductIndexV1?.meta?.pages || 0,
    fetches: window.__fvFetchLog.slice()
  }));
  assert(dashSnapshot.text.includes("出演者なしの作品"), `dash product should be shown: ${dashSnapshot.text}`);
  assert(dashSnapshot.parentId === "fv-inline-root", `dash panel should stay inside the extension toolbar root, got ${dashSnapshot.parentId}`);
  assert(dashSnapshot.cachedEntries === 5, `dash filter should use all saved products, got ${dashSnapshot.cachedEntries}`);
  assert(dashSnapshot.fetchedPages === dashSnapshot.totalPages, `saved favorite product index should cover all pages, got ${dashSnapshot.fetchedPages}/${dashSnapshot.totalPages}`);
  assert(dashSnapshot.fetches.length === 0, `dash filter should not start background fetching, got ${dashSnapshot.fetches.length}`);
  assert(await page.locator(".fv-actress-panel-refresh").count() === 0, "favorite panels should not show the non-working background refresh button.");

  await page.locator(".fv-unregistered-actress-trigger").click();
  await page.waitForFunction(() => {
    const panel = document.querySelector(".fv-actress-favorites-panel");
    return panel?.dataset.fvLoading === "false" && panel.innerText.includes("1件");
  });
  const unregisteredSnapshot = await page.evaluate(() => ({
    text: document.querySelector(".fv-actress-favorites-panel")?.innerText || "",
    parentId: document.querySelector(".fv-actress-favorites-panel")?.parentElement?.id || "",
    fetches: window.__fvFetchLog.slice()
  }));
  assert(unregisteredSnapshot.text.includes("三人Bも出ている作品"), `product containing an unfavorited actress should be shown: ${unregisteredSnapshot.text}`);
  assert(!unregisteredSnapshot.text.includes("単体花子の作品"), `products whose actresses are all favorited should be excluded: ${unregisteredSnapshot.text}`);
  assert(!unregisteredSnapshot.text.includes("出演者なしの作品"), `dash-only products should stay in the separate dash filter: ${unregisteredSnapshot.text}`);
  assert(unregisteredSnapshot.parentId === "fv-inline-root", `unregistered actress panel should stay inside the extension toolbar root, got ${unregisteredSnapshot.parentId}`);
  assert(unregisteredSnapshot.fetches.length === 0, `unregistered actress filter should use saved data without background fetching, got ${unregisteredSnapshot.fetches.length}`);

  await page.locator(".actress-card").filter({ hasText: "単体花子" }).locator(".fv-actress-favorites-button").click();
  await page.waitForFunction(() => {
    const panel = document.querySelector(".fv-actress-favorites-panel");
    return panel?.dataset.fvLoading === "false" && panel.innerText.includes("3件");
  });
  const firstSnapshot = await page.evaluate(() => ({
    text: document.querySelector(".fv-actress-favorites-panel")?.innerText || "",
    parentClass: document.querySelector(".fv-actress-favorites-panel")?.parentElement?.className || "",
    fetches: window.__fvFetchLog.slice(),
    cachedEntries: window.__fvRuntimeStore.fvFavoriteProductIndexV1?.entries?.length || 0,
    secondImage: window.__fvRuntimeStore.fvFavoriteProductIndexV1?.entries?.find((entry) => entry.id === "single-a-2")?.image || "",
    endedEntry: window.__fvRuntimeStore.fvFavoriteProductIndexV1?.entries?.find((entry) => entry.id === "ended-a") || null
  }));
  assert(String(firstSnapshot.parentClass).includes("actress-list"), `row panel should be attached to the actress list, got ${firstSnapshot.parentClass}`);
  assert(firstSnapshot.text.includes("単体花子の作品"), `single actor product should be shown: ${firstSnapshot.text}`);
  assert(firstSnapshot.text.includes("単体花子の別作品"), `paginated favorite product should be shown: ${firstSnapshot.text}`);
  assert(firstSnapshot.text.includes("販売終了の作品") && firstSnapshot.text.includes("状態") && firstSnapshot.text.includes("販売終了"), `ended product should be visibly labeled: ${firstSnapshot.text}`);
  assert(firstSnapshot.cachedEntries === 5, `expected 5 cached index entries, got ${firstSnapshot.cachedEntries}`);
  assert(firstSnapshot.endedEntry?.ended === true && !firstSnapshot.endedEntry?.url, `ended product should be saved without requiring a content URL: ${JSON.stringify(firstSnapshot.endedEntry)}`);
  assert(firstSnapshot.secondImage.includes("single-a-2.jpg"), `VR placeholder should not be used as package image, got ${firstSnapshot.secondImage}`);
  assert(firstSnapshot.fetches.length === 0, `actress filter should use the saved index without background fetching, got ${firstSnapshot.fetches.length} fetches`);
  const favoriteListLayout = await page.locator(".fv-actress-favorites-panel").evaluate((panel) => {
    const list = panel.querySelector(".fv-actress-panel-list");
    const item = panel.querySelector(".fv-actress-favorite-item");
    const image = panel.querySelector(".fv-actress-favorite-image");
    const details = panel.querySelector(".fv-actress-favorite-details");
    return {
      listDisplay: getComputedStyle(list).display,
      listGridColumns: getComputedStyle(list).gridTemplateColumns,
      itemDisplay: getComputedStyle(item).display,
      itemDirection: getComputedStyle(item).flexDirection,
      itemBorder: getComputedStyle(item).borderTopStyle,
      detailsDisplay: getComputedStyle(details).display,
      checkboxes: panel.querySelectorAll("input[type='checkbox']").length,
      starLikeText: panel.innerText.includes("★") || panel.innerText.includes("☆"),
      panelWidth: panel.getBoundingClientRect().width,
      parentWidth: panel.parentElement?.getBoundingClientRect().width || 0,
      panelFlexBasis: getComputedStyle(panel).flexBasis,
      imageWidth: image.getBoundingClientRect().width,
      imageHeight: image.getBoundingClientRect().height
    };
  });
  assert(favoriteListLayout.listDisplay === "grid", `favorite list should be a horizontal card grid, got ${favoriteListLayout.listDisplay}`);
  assert(favoriteListLayout.panelWidth >= favoriteListLayout.parentWidth * 0.95, `favorite panel should span the actress list, got ${favoriteListLayout.panelWidth}/${favoriteListLayout.parentWidth}`);
  assert(favoriteListLayout.panelFlexBasis === "100%", `favorite panel should reserve a full flex row, got ${favoriteListLayout.panelFlexBasis}`);
  assert(favoriteListLayout.listGridColumns.split(" ").length >= 3, `favorite list should place more compact cards side by side, got ${favoriteListLayout.listGridColumns}`);
  assert(favoriteListLayout.itemDisplay === "flex", `favorite item should stack thumbnail and details, got ${favoriteListLayout.itemDisplay}`);
  assert(favoriteListLayout.itemDirection === "column", `favorite item details should sit below thumbnail, got ${favoriteListLayout.itemDirection}`);
  assert(favoriteListLayout.itemBorder !== "none", "favorite item should keep a light card border.");
  assert(favoriteListLayout.detailsDisplay === "grid", `favorite item details should be structured rows, got ${favoriteListLayout.detailsDisplay}`);
  assert(favoriteListLayout.checkboxes === 0, "favorite video panel should not add checkboxes.");
  assert(!favoriteListLayout.starLikeText, "favorite video panel should not add star controls.");
  assert(favoriteListLayout.imageWidth >= 140, `favorite package should still be readable, got width ${favoriteListLayout.imageWidth}`);
  assert(favoriteListLayout.imageHeight >= 200, `favorite package should still be tall, got height ${favoriteListLayout.imageHeight}`);
  assert(await page.locator(".actress-card").filter({ hasText: "単体花子" }).locator(".fv-actress-favorites-button", { hasText: "閉じる" }).count() === 1, "actor card button should switch to close.");
  const activeButtonState = await page.locator(".actress-card").filter({ hasText: "単体花子" }).locator(".fv-actress-favorites-button").evaluate((button) => ({
    minWidth: button.style.minWidth,
    text: button.textContent.trim()
  }));
  assert(activeButtonState.text === "閉じる", `active button should only show close text, got ${activeButtonState.text}`);
  assert(Boolean(activeButtonState.minWidth), "active close button should preserve the original button width.");
  assert(await page.locator(".fv-actress-panel-close").count() === 0, "panel should not have a separate close button.");
  await page.locator(".actress-card").filter({ hasText: "単体花子" }).locator(".fv-actress-favorites-button").click();
  await page.waitForFunction(() => !document.querySelector(".fv-actress-favorites-panel"));
  assert(await page.locator(".actress-card").filter({ hasText: "単体花子" }).locator(".fv-actress-favorites-button", { hasText: "お気に入り動画" }).count() === 1, "actor card button should return to favorite video label.");
  const closedButtonState = await page.locator(".actress-card").filter({ hasText: "単体花子" }).locator(".fv-actress-favorites-button").evaluate((button) => ({
    minWidth: button.style.minWidth,
    text: button.textContent.trim()
  }));
  assert(closedButtonState.text === "お気に入り動画", `closed button should show favorite video text, got ${closedButtonState.text}`);
  assert(!closedButtonState.minWidth, "closed button should clear the preserved width.");

  await page.locator(".actress-card").filter({ hasText: "三人B" }).locator(".fv-actress-favorites-button").click();
  await page.waitForFunction(() => {
    const panel = document.querySelector(".fv-actress-favorites-panel");
    return panel?.dataset.fvLoading === "false" && panel.innerText.includes("1件");
  });
  const secondSnapshot = await page.evaluate(() => ({
    text: document.querySelector(".fv-actress-favorites-panel")?.innerText || "",
    fetches: window.__fvFetchLog.slice()
  }));
  assert(secondSnapshot.text.includes("三人Bも出ている作品"), "multi actor product should match by actor link.");
  assert(secondSnapshot.fetches.length === firstSnapshot.fetches.length, "second actor should reuse the cached product index.");

  await page.locator(".actress-card").filter({ hasText: "該当なし" }).locator(".fv-actress-favorites-button").click();
  await page.waitForFunction(() => {
    const panel = document.querySelector(".fv-actress-favorites-panel");
    return panel?.dataset.fvLoading === "false" && panel.innerText.includes("該当する動画がありません");
  });
  const emptyDiagnostics = await page.evaluate(() => ({
    text: document.querySelector(".fv-actress-favorites-panel")?.innerText || "",
    copyButton: document.querySelectorAll(".fv-copy-favorite-diagnostics").length,
    detailsCount: document.querySelectorAll(".fv-diagnostics").length
  }));
  assert(emptyDiagnostics.text.includes("保存済み5件"), `empty state should explain the saved product set: ${emptyDiagnostics.text}`);
  assert(emptyDiagnostics.text.includes("状況をコピー"), "empty state should include a compact copy action.");
  assert(emptyDiagnostics.detailsCount === 0, "saved-only empty state should not show background-fetch diagnostics.");
  assert(emptyDiagnostics.copyButton === 1, "empty state should have one status copy button.");

  await page.locator(".fv-actress-index-reset").click();
  await page.waitForFunction(() => !window.__fvRuntimeStore.fvFavoriteProductIndexV1);
  await page.evaluate(() => {
    const registeredActor = { name: "単体花子", id: "101", url: "https://video.dmm.co.jp/av/list/?actress=101" };
    const entries = Array.from({ length: 567 }, (_, index) => ({
      id: `bulk-${index}`,
      title: `登録済み出演者の作品 ${index}`,
      url: `https://video.dmm.co.jp/av/content/?id=bulk-${index}`,
      image: "",
      meta: "",
      actors: [registeredActor],
      source: "visible-dom",
      sourcePage: `https://video.dmm.co.jp/bookmark/?page=${Math.floor(index / 25) + 1}`,
      checkedAt: Date.now(),
      order: index
    }));
    entries.push({
      id: "bulk-unregistered",
      title: "568件目の未登録出演者作品",
      url: "https://video.dmm.co.jp/av/content/?id=bulk-unregistered",
      image: "",
      meta: "",
      actors: [{ name: "未登録花子", id: "999", url: "https://video.dmm.co.jp/av/list/?actress=999" }],
      source: "visible-dom",
      sourcePage: "https://video.dmm.co.jp/bookmark/?page=23",
      checkedAt: Date.now(),
      order: 567
    });
    window.__fvRuntimeStore.fvFavoriteProductIndexV1 = {
      version: 1,
      checkedAt: Date.now(),
      entries,
      meta: { source: "visible-dom", pages: 23, fetchedPages: 23, failedPages: 0, expectedProducts: 568 }
    };
    window.__fvFetchLog.length = 0;
  });
  const bulkFilterStartedAt = Date.now();
  await page.locator(".fv-unregistered-actress-trigger").click();
  await page.waitForFunction(() => {
    const panel = document.querySelector(".fv-actress-favorites-panel");
    return panel?.dataset.fvLoading === "false" && panel.innerText.includes("568件目の未登録出演者作品");
  });
  const bulkFilterSnapshot = await page.evaluate((startedAt) => ({
    elapsed: Date.now() - startedAt,
    cards: document.querySelectorAll(".fv-actress-favorite-item").length,
    fetches: window.__fvFetchLog.slice()
  }), bulkFilterStartedAt);
  assert(bulkFilterSnapshot.cards === 1, `568 saved products should filter to one unregistered work, got ${bulkFilterSnapshot.cards}`);
  assert(bulkFilterSnapshot.fetches.length === 0, `bulk filtering should not fetch pages, got ${bulkFilterSnapshot.fetches.length}`);
  assert(bulkFilterSnapshot.elapsed < 1500, `568-product unregistered filter should finish quickly, got ${bulkFilterSnapshot.elapsed}ms`);

  await page.evaluate(() => {
    history.pushState({}, "", "/bookmark/");
    document.body.innerHTML = `<main><h1>お気に入りリスト</h1><ul class="favorite-list">
      <li class="product-card">
        <a class="package" href="/av/content/?id=spa-product"><img alt="SPA保存作品" src="https://pics.example.test/spa-product.jpg"></a>
        <a class="title" href="/av/content/?id=spa-product">SPA保存作品</a>
        <a class="actor" href="/av/list/?actress=101">単体花子</a>
      </li>
    </ul></main>`;
  });
  await page.waitForFunction(() => !document.querySelector("#fv-inline-root")
    && window.__fvRuntimeStore.fvFavoriteProductIndexV1?.entries?.some((entry) => entry.id === "spa-product"));
  await page.evaluate((html) => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    history.pushState({}, "", "/bookmark-actress/");
    document.body.innerHTML = doc.body.innerHTML;
  }, actressHtml());
  await page.waitForFunction(() => document.querySelectorAll("#fv-inline-root.fv-actress-index-tools").length === 1
    && document.querySelectorAll(".fv-actress-index-fetch").length === 1
    && document.querySelectorAll(".fv-unregistered-actress-trigger").length === 1);
  const spaReturnSnapshot = await page.evaluate(() => ({
    productRoots: document.querySelectorAll("#fv-inline-root.fv-inline-root").length,
    actressRoots: document.querySelectorAll("#fv-inline-root.fv-actress-index-tools").length,
    rightAligned: getComputedStyle(document.querySelector(".fv-actress-index-actions")).justifyContent
  }));
  assert(spaReturnSnapshot.productRoots === 0, "product-list UI should remain absent across SPA navigation.");
  assert(spaReturnSnapshot.actressRoots === 1, "actress controls should remount once after SPA navigation.");
  assert(spaReturnSnapshot.rightAligned === "flex-end", "remounted actress controls should remain right-aligned.");

  console.log("actress favorites runtime check passed");
} finally {
  await browser.close();
}
