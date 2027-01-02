/*
 * Яндекс Метрика и плашка cookie (#386, #391) — один файл для приложения и статических SEO-страниц.
 *
 * - До «Принять» к Яндексу не уходит ни одного запроса; выбор — `localStorage["yuny.cookies"]`.
 * - Автоотправка выключена (`defer`): просмотр шлём сами, когда адрес устоялся, — поэтому редиректы
 *   `/` → `/welcome` и первая загрузка не считаются дважды.
 * - Адрес чистим (`clean`): без токенов, id и параметров. Но сам tag.js и Вебвизор читают
 *   `location.href` — поэтому, пока в адресной строке секрет (`unsafe`), счётчик не запускаем,
 *   а при переходе на страницу с токеном — гасим.
 * - Вебвизор пишет только экраны из `RECORD`. На остальных (настройки, папки, чат, свои тексты) он
 *   выключен целиком: скрытый текст он не пишет, а `aria-label` пишет, и там бывают почта и названия.
 *   На записываемых экранах приложения текст скрыт (`ym-hide-content` на body), открыты только экраны
 *   без личных данных (`ym-show-content`, `shared/platform/replay.tsx`); ввод в поля не пишется.
 *
 * Подключает `scripts/metrika-inject.mjs`: с `data-app` — приложение (адреса сообщает оно само через
 * `yunyMetrika.route`), без него — статическая страница.
 */
(function () {
  "use strict";
  let ID = 113430235;
  let TAG = "https://mc.yandex.ru/metrika/tag.js?id=" + ID;
  let CHOICE = "yuny.cookies";
  let SOURCE = "yuny.source";
  /** Столько адрес должен не меняться, чтобы стать просмотром. */
  let SETTLE_MS = 400;
  let UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  let script = document.currentScript;
  let app = !!script && script.hasAttribute("data-app");

  // ── Адреса ───────────────────────────────────────────────────────────────
  /** Разделы, где весь путь публичный; у остальных в Метрику уходит только первый кусок. */
  let OPEN = /^\/(texts|topics|legal|settings|billing|dictionary|chtenie|hsk-3-0|podgotovka-k-hsk)(\/|$)/;
  let SECRET = /^\/(share|invite|reset-password)(\/|$)/;
  /** Параметры без личного; любой другой — счётчик ждёт, пока адрес сменится. */
  let SAFE_PARAM =
    /^(utm_[a-z]+|yclid|ysclid|gclid|fbclid|from|v|level|mode|kind|step|minutes|count|extra|onboarding|rest|run|save|goal|focus|word|reading|folder|topicWords|topicPhrases)$/;

  /** Экраны приложения, которые пишет Вебвизор; новый экран по умолчанию не пишется. */
  const RECORD =
    /^\/(welcome|guest|teachers|legal|texts|topics|hsk-lists|sign-up|sign-in|forgot-password|home|study|practice|plus|onboarding)(\/|$)/;
  const records = (path) => !app || RECORD.test(path);

  function clean(path) {
    path = String(path || "/").split(/[?#]/)[0];
    if (OPEN.test(path)) return path;
    return "/" + (path.split("/")[1] || "");
  }
  function params(search) {
    let out = {};
    String(search || "")
      .replace(/^\?/, "")
      .split("&")
      .forEach(function (pair) {
        if (!pair) return;
        let i = pair.indexOf("=");
        let key = i < 0 ? pair : pair.slice(0, i);
        try {
          out[decodeURIComponent(key)] = decodeURIComponent((i < 0 ? "" : pair.slice(i + 1)).replace(/\+/g, " "));
        } catch {
          out[key] = "";
        }
      });
    return out;
  }
  function unsafe(loc) {
    if (SECRET.test(loc.pathname) || loc.hash.indexOf("=") >= 0) return true;
    let q = params(loc.search);
    return Object.keys(q).some(function (k) {
      return !SAFE_PARAM.test(k) || q[k].indexOf("@") >= 0;
    });
  }

  // ── Откуда пришёл: снимок до того, как приложение почистит адрес ──────────
  let landing = (function () {
    let q = params(location.search);
    let utm = {};
    UTM.forEach(function (k) {
      // Почта в метке — чужая ошибка в рассылке, ни к нам, ни в Метрику её не берём.
      if (q[k] && q[k].indexOf("@") < 0) utm[k] = q[k].slice(0, 100);
    });
    let ref = null;
    try {
      ref = document.referrer ? new URL(document.referrer) : null;
    } catch {
      ref = null;
    }
    // Возврат со страницы входа Google / Яндекса / VK — не источник визита.
    let back =
      /(access_token|error)=/.test(location.hash) ||
      (!!ref && /(^accounts\.google\.|^oauth\.yandex\.|^id\.vk\.|\.supabase\.co$)/.test(ref.hostname));
    if (back) ref = null;
    let own = !!ref && ref.host === location.host;
    return {
      utm: utm,
      yclid: /^\d{1,30}$/.test(q.yclid || "") ? q.yclid : "",
      referrer: ref ? ref.origin + (own ? clean(ref.pathname) : ref.pathname) : "",
      host: ref && !own ? ref.hostname.slice(0, 100) : "",
      page: clean(location.pathname).slice(0, 200),
      // Переход внутри сайта без меток: настоящий источник остался на прошлой странице.
      known: !back && (!own || Object.keys(utm).length > 0),
    };
  })();

  // ── Выбор ────────────────────────────────────────────────────────────────
  let memory = null;
  function read(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  function write(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      /* хранилище закрыто — выбор живёт до перезагрузки */
    }
  }
  function choice() {
    return read(CHOICE) || memory;
  }
  function allowed() {
    return choice() === "all";
  }
  function keepSource() {
    if (!landing.known || read(SOURCE)) return;
    let s = { referrer_host: landing.host, landing_path: landing.page, first_seen_at: new Date().toISOString() };
    UTM.forEach(function (k) {
      if (landing.utm[k]) s[k] = landing.utm[k];
    });
    write(SOURCE, JSON.stringify(s));
  }

  // ── Фильтр запросов ──────────────────────────────────────────────────────
  // tag.js и с `defer` берёт `location.href` сам (карта кликов, Вебвизор) — там бывает `?word=`.
  // Адреса и почты чистим на выходе, только в запросах к Яндексу; остальные запросы не трогаем.
  const TO_YANDEX = /^(https?:)?\/\/([a-z0-9-]+\.)*(yandex\.[a-z.]+|webvisor\.(org|com))\//;
  const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const OWN = new RegExp(literal(location.origin) + "(?![a-z0-9.:-])[^\"'\\\\\\s<>]*", "g");
  const OWN_ENCODED = new RegExp(literal(encodeURIComponent(location.origin)) + "(?![a-z0-9.-])[^&\"'\\\\\\s<>]*", "gi");

  /** Свой адрес — как в просмотрах (`clean`), из параметров только метки рекламы; у чужого — без параметров. */
  function maskUrl(url) {
    const bare = url.split(/[?#]/)[0];
    if (bare !== location.origin && bare.indexOf(location.origin + "/") !== 0) return bare;
    const tags = (url.split("#")[0].split("?")[1] || "").split("&").filter((p) => /^(utm_[a-z]+|yclid)=[^@]*$/.test(p) && !/%40/.test(p));
    return location.origin + clean(bare.slice(location.origin.length)) + (tags.length ? "?" + tags.join("&") : "");
  }
  function maskEncoded(value) {
    try {
      return encodeURIComponent(maskUrl(decodeURIComponent(value)));
    } catch {
      return ""; // битая кодировка — лучше пусто
    }
  }
  const maskQuery = (text) => text.replace(/([?&]|^)(page-url|page-ref)=([^&]*)/g, (_, lead, key, value) => lead + key + "=" + maskEncoded(value));
  function maskBody(body) {
    if (body === null || body === undefined) return body;
    if (typeof body !== "string") return ""; // двоичное не прочитать — не отправляем
    return maskQuery(body)
      .replace(OWN, maskUrl)
      .replace(OWN_ENCODED, maskEncoded)
      .replace(/[\w.+-]+(@|%40)[\w-]+(\.[\w-]+)+/g, "[email]");
  }
  const toYandex = (url) => TO_YANDEX.test(String(url));

  let guarded = false;
  function guard() {
    if (guarded) return;
    guarded = true;
    const xhr = window.XMLHttpRequest.prototype;
    const open = xhr.open;
    const send = xhr.send;
    const ours = new WeakSet();
    xhr.open = function (method, url, ...rest) {
      if (!toYandex(url)) {
        ours.delete(this);
        return open.call(this, method, url, ...rest);
      }
      ours.add(this);
      return open.call(this, method, maskQuery(String(url)), ...rest);
    };
    xhr.send = function (body) {
      return send.call(this, ours.has(this) ? maskBody(body) : body);
    };
    const request = window.fetch;
    window.fetch = function (url, init) {
      if (typeof url !== "string" || !toYandex(url)) return request.apply(window, arguments);
      return request.call(window, maskQuery(url), init && init.body ? { ...init, body: maskBody(init.body) } : init);
    };
    const nav = window.navigator;
    const beacon = nav.sendBeacon;
    if (beacon)
      nav.sendBeacon = function (url, body) {
        return toYandex(url) ? beacon.call(nav, maskQuery(String(url)), maskBody(body)) : beacon.apply(nav, arguments);
      };
    [window.HTMLImageElement, window.HTMLScriptElement].forEach((type) => {
      const src = Object.getOwnPropertyDescriptor(type.prototype, "src");
      Object.defineProperty(type.prototype, "src", {
        ...src,
        set(url) {
          src.set.call(this, toYandex(url) ? maskQuery(String(url)) : url);
        },
      });
    });
  }

  // ── Счётчик ──────────────────────────────────────────────────────────────
  let running = false;
  let recording = false;
  let queue = [];
  let timer = null;
  let lastUrl = "";

  function ym() {
    if (!window.ym) {
      window.ym = function () {
        (window.ym.a = window.ym.a || []).push(arguments);
      };
      window.ym.l = +new Date();
    }
    window.ym.apply(null, arguments);
  }
  function start(url, referrer, path) {
    const record = records(path);
    if (running && recording === record) return;
    stop();
    guard();
    running = true;
    recording = record;
    if (app) document.body.classList.add("ym-hide-content");
    ym(ID, "init", {
      defer: true,
      url: url,
      referrer: referrer,
      webvisor: record,
      clickmap: true,
      // Ссылки наружу бывают с ключом (вход через бота) — их адреса не отправляем.
      trackLinks: false,
      accurateTrackBounce: true,
    });
    if (!document.querySelector('script[src="' + TAG + '"]')) {
      let s = document.createElement("script");
      s.async = true;
      s.src = TAG;
      document.head.appendChild(s);
    }
  }
  /**
   * При остановке Вебвизор досылает запись с тем адресом, что сейчас в строке, — а он уже новый.
   * На этот миг возвращаем последний чистый.
   */
  function stop() {
    if (!running) return;
    running = false;
    const real = location.href;
    const state = history.state;
    if (lastUrl) history.replaceState(state, "", lastUrl);
    ym(ID, "destruct");
    history.replaceState(state, "", real);
  }
  function flush() {
    clearTimeout(timer);
    timer = null;
    if (!queue.length) return;
    if (!allowed()) {
      queue = [];
      return;
    }
    // Токен ещё в адресе (вход через Google убирает его сам) — подождём.
    if (unsafe(location)) {
      timer = setTimeout(flush, 500);
      return;
    }
    queue.splice(0).forEach(function (e) {
      if (!e.path) {
        start(lastUrl || location.origin + clean(location.pathname), landing.referrer, clean(location.pathname));
        ym(ID, "reachGoal", e.goal, e.params);
        return;
      }
      let url = location.origin + e.path;
      let referer = lastUrl || landing.referrer;
      if (!lastUrl) {
        // Метки рекламы — только в первом просмотре: по ним Метрика определяет источник.
        let q = Object.keys(landing.utm).map(function (k) {
          return k + "=" + encodeURIComponent(landing.utm[k]);
        });
        if (landing.yclid) q.push("yclid=" + landing.yclid);
        if (q.length) url += "?" + q.join("&");
      }
      start(url, referer, e.path);
      ym(ID, "hit", url, { referer: referer });
      lastUrl = location.origin + e.path;
    });
  }
  function push(e) {
    if (!allowed()) return;
    queue.push(e);
    flush();
  }

  let current = null;
  let shown = null;
  let settle = null;
  let first = true;
  /** Цели до первого просмотра: уйди они раньше, визит начался бы без источника. */
  let early = [];
  function view() {
    if (current === null || shown === current || !allowed()) return;
    shown = current;
    push({ path: clean(current) });
    if (first) {
      first = false;
      push({ goal: "first_screen" });
      early.splice(0).forEach(push);
    }
  }
  /** Приложение сменило адрес. `/` — всегда редирект, просмотром не бывает. */
  function route(path) {
    // Сразу, до того как новый экран попадёт в запись.
    if (SECRET.test(path) || (recording && !records(path))) stop();
    clearTimeout(settle);
    if (path === "/") return;
    settle = setTimeout(function () {
      current = path;
      view();
    }, SETTLE_MS);
  }
  /**
   * Приложение само идёт на адрес с токеном (вернулись на `/share/…` после входа), а счётчик работает.
   * Гасить его в этот момент поздно: Вебвизор досылает запись уже с новым адресом (проверено на tag.js
   * 2026-12-23). Поэтому — полная загрузка: на новой странице счётчик не запустится.
   */
  function enter(path) {
    if (!running || !SECRET.test(path)) return false;
    location.replace(path);
    return true;
  }
  function goal(name, extra) {
    let e = { goal: name, params: extra };
    if (first && allowed()) early.push(e);
    else push(e);
  }

  // ── Плашка ───────────────────────────────────────────────────────────────
  // Цвета — «Тушь» (shared/config/tokens.ts), как в SEO_CSS.
  let LIGHT = "--b:#fdfbf7;--l:#1f1b1624;--t:#1f1b16;--c:#b3261e;--o:#fdfbf7";
  let DARK = "--b:#1c1a18;--l:#efe9de24;--t:#efe9de;--c:#e86550;--o:#161513";
  let CSS = [
    "#yuny-cookies{" + LIGHT + ";position:fixed;z-index:900;left:12px;right:12px;bottom:calc(76px + env(safe-area-inset-bottom,0px));box-sizing:border-box;max-width:480px;margin:0 auto;padding:16px;border:1px solid var(--l);border-radius:16px;background:var(--b);color:var(--t);box-shadow:0 4px 24px #0000002e;font:400 15px/22px IBMPlexSans_400Regular,'IBM Plex Sans',system-ui,sans-serif}",
    app ? "html.dark #yuny-cookies{" + DARK + "}" : "@media(prefers-color-scheme:dark){#yuny-cookies{" + DARK + "}}",
    "#yuny-cookies p{margin:0 0 12px}",
    "#yuny-cookies a{color:var(--t);text-decoration:underline;text-decoration-color:var(--c);text-underline-offset:3px}",
    "#yuny-cookies div{display:flex;gap:8px}",
    "#yuny-cookies button{flex:1 1 0;min-height:48px;padding:8px 12px;border-radius:999px;border:1px solid var(--t);background:transparent;color:var(--t);font:600 15px/20px IBMPlexSans_600SemiBold,'IBM Plex Sans',system-ui,sans-serif;cursor:pointer}",
    "#yuny-cookies button[data-c=all]{background:var(--t);color:var(--o)}",
    "#yuny-cookies :focus-visible{outline:2px solid var(--c);outline-offset:2px}",
    "#yuny-cookies.typing{display:none}",
    "@media(min-width:768px){#yuny-cookies{left:auto;right:24px;bottom:24px;width:420px}}",
  ].join("");
  let box = null;

  function close() {
    if (!box) return;
    box.remove();
    box = null;
    if (!app) document.body.style.paddingBottom = "";
  }
  function decide(value) {
    let was = allowed();
    memory = value;
    write(CHOICE, value);
    close();
    if (value === "all") {
      keepSource();
      if (!was) view();
      return;
    }
    // Отзыв: источник и cookie Метрики — прочь; работающий счётчик снимает перезагрузка.
    write(SOURCE, null);
    if (!was) return;
    stop();
    let host = location.hostname;
    document.cookie.split(";").forEach(function (c) {
      let name = c.split("=")[0].trim();
      if (name.indexOf("_ym") !== 0) return;
      ["", ";domain=" + host, ";domain=." + host].forEach(function (d) {
        document.cookie = name + "=;path=/;max-age=0" + d;
      });
    });
    try {
      Object.keys(localStorage).forEach(function (k) {
        if (k.indexOf("_ym") === 0) localStorage.removeItem(k);
      });
    } catch {
      /* см. write */
    }
    location.reload();
  }
  /** `focus` — открыли из настроек: фокус в плашку. Сама по себе она фокус не забирает. */
  function open(focus) {
    if (!box) {
      if (!document.getElementById("yuny-cookies-css")) {
        let css = document.createElement("style");
        css.id = "yuny-cookies-css";
        css.textContent = CSS;
        document.head.appendChild(css);
      }
      box = document.createElement("section");
      box.id = "yuny-cookies";
      box.setAttribute("aria-label", "Файлы cookie");
      box.innerHTML =
        '<p>С вашего согласия Яндекс Метрика считает посещения и записывает действия на сайте. Так мы видим, что исправить. <a href="/legal/privacy" target="_blank" rel="noopener">Подробнее</a></p>' +
        '<div><button type="button" data-c="necessary">Только нужные</button><button type="button" data-c="all">Принять</button></div>';
      box.addEventListener("click", function (e) {
        let b = e.target.closest && e.target.closest("button[data-c]");
        if (b) decide(b.getAttribute("data-c"));
      });
      document.body.appendChild(box);
      // Статическая страница прокручивается целиком: подвал не должен остаться под плашкой.
      if (!app) document.body.style.paddingBottom = box.offsetHeight + 100 + "px";
    }
    if (focus) box.querySelector("button").focus();
  }

  /** Ввод не пишем. React при перерисовке поля переписывает `class` — следим и возвращаем метку. */
  const watched = new WeakSet();
  function hideKeys(field) {
    field.classList.add("ym-disable-keys");
    if (watched.has(field)) return;
    watched.add(field);
    new MutationObserver(function () {
      if (!field.classList.contains("ym-disable-keys")) field.classList.add("ym-disable-keys");
    }).observe(field, { attributes: true, attributeFilter: ["class"] });
  }
  document.addEventListener("focusin", function (e) {
    let field = !!e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
    if (field) hideKeys(e.target);
    // Узкий экран: клавиатура поднимает плашку на поля.
    if (box) box.classList.toggle("typing", field && window.innerWidth < 768);
  });
  document.addEventListener("focusout", function () {
    if (box) box.classList.remove("typing");
  });
  document.addEventListener("click", function (e) {
    let link = e.target.closest && e.target.closest("[data-cookies]");
    if (!link) return;
    e.preventDefault();
    open(true);
  });

  window.yunyMetrika = {
    route: route,
    goal: goal,
    enter: enter,
    allowed: allowed,
    openChoice: function () {
      open(true);
    },
    /** Источник для нового аккаунта; без «Принять» — `null`. */
    source: function () {
      if (!allowed()) return null;
      try {
        return JSON.parse(read(SOURCE) || "{}");
      } catch {
        return {};
      }
    },
    clean: clean,
    maskQuery: maskQuery,
    maskBody: maskBody,
    unsafe: unsafe,
  };

  if (allowed()) keepSource();
  else if (!choice()) open(false);
  if (!app) {
    current = location.pathname;
    view();
  }
})();
