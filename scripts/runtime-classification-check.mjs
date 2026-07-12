import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const root = path.resolve(new URL("..", import.meta.url).pathname);
const contentScript = fs.readFileSync(path.join(root, "extension/content.js"), "utf8");
const contentCss = fs.readFileSync(path.join(root, "extension/content.css"), "utf8");

const details = {
  dash: [],
  single: ["単体花子"],
  titleMulti: [],
  multi3: ["三人A", "三人B", "三人C"],
  over4: ["四人A", "四人B", "四人C", "四人D"],
  failed: null,
  newone: ["新規花子"],
  wrongFrame: ["海老咲あお"]
};

function actorLinks(names) {
  return names
    .map((name, index) => `<a href="/av/list/?actress=${1000 + index}">${name}</a>`)
    .join(" ");
}

function productCard(id, title, actor, extra = "") {
  const actorId = String(Math.abs([...id].reduce((total, char) => total + char.charCodeAt(0), 1000)));
  const actorHtml = actor ? `<a href="/av/list/?actress=${actorId}">${actor}</a>` : "<span>----</span>";
  return `
    <li class="product-card">
      <a class="package" href="/av/content/?id=${id}">
        <img alt="${title}" src="https://example.test/${id}.jpg">
      </a>
      <a class="title" href="/av/content/?id=${id}">${title}</a>
      ${actorHtml}
      <a class="genre" href="/av/list/?genre=307935">8KVR</a>
      <a class="director" href="/av/list/?director=104016">Eight</a>
      ${extra}
    </li>
  `;
}

function bookmarkHtml(includeNew = false) {
  return `
<!doctype html>
<html lang="ja">
<body>
  <main>
    <h1>お気に入りリスト</h1>
    <ul class="favorite-list">
      ${productCard("dash", "ダッシュ作品", "")}
      ${productCard("single", "単体作品", "単体花子")}
      ${productCard("titleMulti", "タイトル複数 三人A 単体花子", "三人A")}
      ${productCard("multi3", "三人作品", "三人A")}
      ${productCard("over4", "四人作品", "四人A")}
      ${productCard("failed", "取得失敗作品", "失敗花子")}
      ${includeNew ? productCard("newone", "新規作品", "新規花子") : ""}
    </ul>
  </main>
</body>
</html>
`;
}

function detailHtml(id) {
  return `
<!doctype html>
<html lang="ja">
<body>
  <main>
    <h1>${id}</h1>
    <table>
      <tr>
        <th>出演者</th>
        <td>
          ${actorLinks(details[id] || [])}
          <a href="/av/list/?genre=307935">8KVR</a>
          <a href="/av/list/?director=104016">Eight</a>
        </td>
      </tr>
    </table>
  </main>
</body>
</html>
`;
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
  let includeNewFavorite = false;
  page.on("pageerror", (error) => {
    console.error(`pageerror: ${error.message}`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") console.error(`console: ${message.text()}`);
  });

  await page.route("**/*", (route) => {
    route.fulfill({ status: 204, body: "" });
  });
  await page.route(/https:\/\/video\.dmm\.co\.jp\/bookmark\/?.*/, (route) => {
    route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: bookmarkHtml(includeNewFavorite) });
  });
  await page.route("https://video.dmm.co.jp/av/content/**", (route) => {
    const id = new URL(route.request().url()).searchParams.get("id");
    if (id === "failed") {
      route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "" });
      return;
    }
    const detailId = route.request().resourceType() === "document" && id === "single" ? "wrongFrame" : id;
    route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: detailHtml(detailId) });
  });
  await page.route("https://www.dmm.co.jp/**", (route) => {
    const cid = route.request().url().match(/cid=([^/]+)/)?.[1] || "";
    if (decodeURIComponent(cid) === "failed") {
      route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "" });
      return;
    }
    route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: detailHtml(decodeURIComponent(cid)) });
  });

  await page.addInitScript(() => {
    const store = {
      fvDetailClassificationsV13: {
        "id:single": {
          actors: ["海老咲あお"],
          rawActorCount: 1,
          status: "single",
          url: "https://video.dmm.co.jp/av/content/?id=single"
        }
      }
    };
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
            .then((html) => callback({ ok: true, html }))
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
          }
        }
      }
    };
  });

  await page.goto("https://video.dmm.co.jp/bookmark/");
  await page.addStyleTag({ content: contentCss });
  await page.addScriptTag({ content: contentScript });
  await page.waitForFunction(() => window.__fvRuntimeStore.fvFavoriteProductIndexV1?.entries?.length === 6);

  const initialSnapshot = await page.evaluate(() => ({
    roots: document.querySelectorAll("#fv-inline-root").length,
    extensionButtons: document.querySelectorAll("[class^='fv-'] button, [class*=' fv-'] button").length,
    savedEntries: window.__fvRuntimeStore.fvFavoriteProductIndexV1?.entries?.length || 0,
    fetches: window.__fvFetchLog.slice(),
    sourceVisible: [...document.querySelectorAll(".product-card")].every((node) => getComputedStyle(node).display !== "none")
  }));
  assert(initialSnapshot.roots === 0, "product list should not render the extension UI root.");
  assert(initialSnapshot.extensionButtons === 0, "product list should not render extension buttons.");
  assert(initialSnapshot.savedEntries === 6, `visible product capture should save six entries, got ${initialSnapshot.savedEntries}`);
  assert(initialSnapshot.fetches.length === 0, `visible product capture should not fetch in the background, got ${initialSnapshot.fetches.length}`);
  assert(initialSnapshot.sourceVisible, "native product cards should remain visible.");

  await page.evaluate(() => {
    const list = document.querySelector(".favorite-list");
    list?.insertAdjacentHTML("beforeend", `
      <li class="product-card">
        <a class="package" href="/av/content/?id=newone"><img alt="新規作品" src="https://example.test/newone.jpg"></a>
        <a class="title" href="/av/content/?id=newone">新規作品</a>
        <a href="/av/list/?actress=9999">新規花子</a>
      </li>
    `);
  });
  await page.waitForFunction(() => window.__fvRuntimeStore.fvFavoriteProductIndexV1?.entries?.some((entry) => entry.id === "newone"));
  const updatedSnapshot = await page.evaluate(() => ({
    roots: document.querySelectorAll("#fv-inline-root").length,
    savedEntries: window.__fvRuntimeStore.fvFavoriteProductIndexV1?.entries?.length || 0,
    fetches: window.__fvFetchLog.slice()
  }));
  assert(updatedSnapshot.roots === 0, "product list should stay UI-free after DOM updates.");
  assert(updatedSnapshot.savedEntries === 7, `DOM updates should merge the seventh saved entry, got ${updatedSnapshot.savedEntries}`);
  assert(updatedSnapshot.fetches.length === 0, "DOM updates should not start background requests.");

  console.log("runtime classification check passed");
} finally {
  await browser.close();
}
