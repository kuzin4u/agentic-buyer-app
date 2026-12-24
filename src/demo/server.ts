// Сервер экранов демо-стенда (П2 п. 2): node:http, только 127.0.0.1. Страница монитора на ru или en (?lang=), бренд из
// конфигурации, лента — SSE (/events). CSP — только 'self': скрипт, стили и цвета бренда отдаются файлами, без inline.
// На странице нет данных витрин в разметке: ленту строит скрипт через textContent (инвариант 4).
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, resolve, sep } from "node:path";
import { parseBrand, type Brand } from "../brand.js";
import { createInterpretFeed, type FeedEvent, type InterpretFeed } from "../dashboards/feed.js";
import type { Role } from "../dashboards/interpret.js";
import { localStandSource } from "../dashboards/source.js";
// Д16: девять ролей и участники маршрутов — одна таблица на пульт и монитор (`src/dashboards/parties.ts`).
import { CALL_PARTIES, EVENT_PARTIES, PARTIES } from "../dashboards/parties.js";
import { INSTANCE_HEADER, STAND_LOG_HEADER, type DiagSnapshot } from "../dashboards/wire.js";
import type { BusItem, MonitorBus } from "./bus.js";
import { isStandFaultBy, isStandFaultTest, type StandFaultBy, type StandFaultResult, type StandFaultTest } from "./stand-faults.js";
import { createControlFeed, type ControlFeed, type ControlFeedEvent } from "../dashboards/control-feed.js";
import { interpretPage } from "./dash.js";
import { controlPage } from "./dash-control.js";
import { pultPage } from "./dash-pult.js";
import { createPultFeed, type PultFeed, type PultFeedEvent } from "../pult/feed.js";
import { createFeedsFeed, feedsLabels, type FeedsEvent, type FeedsFeed } from "../pult/feeds.js";
import type { PultActions } from "../pult/actions.js";
import { actFailureLog, actFailWhat, createActProvenance, pultAct, type ActProvenance } from "./pult-act.js";
import { routeReport } from "./pult-report.js";
import { switcherHtml } from "./switcher.js";
import { MESSAGES, langOf, t, type Lang, type MessageKey } from "./i18n.js";
import { escapeHtml, jsonForScript } from "./html.js";
import { formatMoney } from "./money.js";
import { PLATFORM_VERSION } from "./platform.js";
import { isFaultTest, type FaultStart, type FaultTest } from "./fault-tests.js";
import type { IntentCard, ScenarioName, ScenarioStart } from "./scenarios.js";
import type { DemoUrls } from "./stand.js";

const PUBLIC = (name: string) => readFileSync(new URL(`./public/${name}`, import.meta.url), "utf8");

const CSP = "default-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";


/** Бренд из файла конфигурации. Логотип — только файл внутри config/ (на стенде нет внешних адресов); иначе — без картинки. */
export function loadBrand(path: string): { brand: Brand; logoFile: string | null } {
  const brand = parseBrand(JSON.parse(readFileSync(path, "utf8")));
  const configDir = resolve("config");
  const file = resolve(brand.logo);
  const logoFile = file.startsWith(configDir + sep) && [".svg", ".png"].includes(extname(file)) ? file : null;
  return { brand, logoFile };
}

/** Сюжет 6–10 на мониторе: имя кнопки и карточка своего поручения (Т3а: видна до нажатия кнопки). */
export interface MoreScenario {
  readonly name: ScenarioName;
  readonly card?: IntentCard;
}

/** Сюжеты 1–5 — кнопки разметкой страницы ниже; 6–10 — из `moreScenarios`. */
const BASE_SCENARIOS: readonly ScenarioName[] = ["intent", "purchase", "limit", "upk", "revoke"];

export interface MonitorServerOptions {
  bus: MonitorBus;
  urls: DemoUrls;
  agentCode: string;
  brandPath: string;
  defaultLang?: Lang;
  port?: number;
  /** Сюжеты (К2.1); нет — кнопок нет, POST /scenario/* — 405. */
  scenarios?: { start(name: ScenarioName): ScenarioStart; answerCart(agree: boolean): ScenarioStart; abort(): ScenarioStart };
  /** Карточка поручения сюжета 1 — показывается человеку до нажатия кнопки (Т3а: keyTermsShown, ревью К2.1 № 1). */
  intentCard?: IntentCard;
  /** Карточка поручения сюжета 4 — у кнопки 4. */
  intentCardUpk?: IntentCard;
  /** Сюжеты 6–10 для тестов пульта (П-11.1, Р-1457): кнопка, пояснение и карточка поручения, если у сюжета своё поручение.
   *  Тексты — `scenario.<имя>`, `scenario.<имя>_note`, `card.intent_<имя>.title` словаря. Маршрут `/scenario/<имя>` — только
   *  для сюжетов 1–5 и этих. */
  moreScenarios?: readonly MoreScenario[];
  /** Новая одноразовая ссылка входа на экран мандатов банка стенда (полный адрес). Нет — ссылка ведёт на экран без входа. */
  bankLogin?: () => string;
  /** Режим сбоев стенда (`DEMO_FAULTS=1`, П-1.3): строка «режим сбоев: вкл.» на мониторе и пульте. */
  faults?: boolean;
  /** Кнопки реакции пульта (П-8.1, Р-1526 В2) — порт к действиям стенда; только в режиме показа или сбоев: маршрут
   *  `POST /pult/act/<действие>`. Нет — маршрута нет (404), кнопок на пульте нет. */
  pultActions?: PultActions;
  /** Режим показа людям (`DEMO_ACTIONS=1`): строка «режим показа: вкл.» на мониторе и пульте. */
  actionsMode?: boolean;
  /** Срок удержания заказа и запроса подтверждения стенда, с (`stand.params.order_hold_sec`) — в строке режима сбоев. */
  holdSec?: number;
  /** Драйвер нарушителя «ПР» (П7) — только при режиме сбоев: маршрут `POST /fault/<Н-xx>`. Нет — маршрута нет (404). */
  faulty?: {
    start(test: FaultTest, o?: { humanArm?: { readonly shop_id?: string; readonly merchant_id?: string } }): FaultStart;
    abort(): { ok: true } | { ok: false; code: "NOT_AWAITING" };
  };
  /** Эмулятор клиента «Решения людей: Авто» (П5, доп. 1) — только при режиме сбоев: маршрут `POST /client/auto/on|off`
   *  (Р-1499). Нет — маршрута нет (404). Сервер только передаёт команду: за клиента он ничего не делает. */
  clientEmulator?: { setAuto(on: boolean): boolean; readonly auto?: boolean };
  /** Взвод и снятие сбоев стенда «П» (П-11.2б) — только при режиме сбоев: маршрут `POST /stand-fault/<Н-xx>/arm|disarm`.
   *  Нет — маршрута нет (404). Признак `by` — кто взвёл (провенанс взвода): обязателен, умолчания нет. */
  standFaults?: {
    arm(test: StandFaultTest, q: URLSearchParams, by: StandFaultBy): StandFaultResult;
    disarm(test: StandFaultTest, by: StandFaultBy): StandFaultResult;
    armedTarget(test: StandFaultTest): { readonly shop_id?: string; readonly merchant_id?: string } | undefined;
  };
  /** Снимок реестров диагностики для дашбордов DEMO-2 (`GET /api/diag`, Р-1273 п. 3). Нет — 404. */
  diag?: DiagSnapshot;
  /** Экран «Интерпретация» DEMO-2 (К1.4): лента строится из шины этого же сервера через адаптер источника `localStandSource`
   *  (Р-1246 п. 3) — экран не читает шину напрямую. Нет — маршрутов `/dash/*` нет (404). */
  dashboards?: {
    /** Роли-эмуляторы источника (локальный стенд — банк и продавцы). */
    emulated: readonly Role[];
    /** Заголовки карточек С-xx библиотеки ситуаций. */
    situations: Readonly<Record<string, string>>;
    /** Учебные витрины: merchant_id → префиксы кодов учебного сбоя (З10). */
    training?: Readonly<Record<string, readonly string[]>>;
    /** Часы шины для «Контроля» (К2.3б): срок ожидания и время вердикта — по тем же часам, что штампуют записи. */
    now?: () => Date;
    /** Сколько молчания позволено сюжету, который ждёт конца срока поручения, мс (`П-1`): срок стенда с запасом.
     *  Задаёт тот, кто задаёт сам срок, — демо-стенд со своим `expirySec`; на показе 180 с, в живом тесте 6 с. */
    expiryWaitMs?: number;
  };
}

export interface MonitorServer {
  readonly url: string;
  readonly server: Server;
  /** Провенанс прогона (П26): в этом прогоне нажимал тест. Единственный источник признака для акта ACC-1 — и у маршрута
   *  отчёта, и у прогона 25 тестов, который собирает акт сам (ревью Б-К4, повторное, блокер 1: второй источник — подсчёт
   *  по окну журнала реакций — давал бы ложное «да», когда нажатия вытесняются окном).
   *  **Только чтение** (ревью слияния PR #20, № 2): `press()` и `shown()` наружу не отдаются — ими пользуются маршруты
   *  внутри сервера. Иначе любой вызывающий внутри процесса поднял бы признак без нажатия или перештамповал показанный
   *  снимок, то есть воспроизвёл блокер Б1 через другой вход. */
  readonly provenance: Pick<ActProvenance, "byTest" | "byTestAt">;
  close(): Promise<void>;
}

/** Карточка поручения (Т3а): видна до кнопки сюжета, значения — из конфигурации сюжета, не из данных витрин. */
function intentCardHtml(lang: Lang, card: IntentCard, id: string, titleKey: Parameters<typeof t>[1]): string {
  const e = (k: Parameters<typeof t>[1]) => escapeHtml(t(lang, k));
  return `<dl class="card" id="${id}">
    <dt>${e(titleKey)}</dt>
    <dd>${e("card.subject")}: ${escapeHtml(card.subject)}</dd>
    <dd>${e("card.limit")}: ${escapeHtml(formatMoney({ minor: card.limit.amount, currency: card.limit.currency }, lang))}</dd>
    ${
      // Срок в секундах — у поручения сюжета 10 «срок поручения истёк» (П-11.1д); иначе — в днях.
      card.validSec !== undefined ? `<dd>${e("card.valid_sec")}: ${card.validSec}</dd>` : `<dd>${e("card.valid_days")}: ${card.validDays}</dd>`
    }
    ${
      // Область продавцов — ключевое условие поручения (Т3а): у поручения не на всех продавцов — кто именно (данные витрин
      // стенда, экранируются; ревью П-11.1в № 4).
      card.scopeLabels
        ? `<dd>${e("card.scope")}: ${escapeHtml(card.scopeLabels.join(", "))}</dd>`
        : `<dd>${e("card.merchants")}: ${card.merchants}</dd>`
    }
    <dd>${e("card.single_use")}</dd>
  </dl>`;
}

/** Кнопка сюжета 6–10 с пояснением; карточка поручения — до кнопки. Ключи словаря — по имени сюжета: компилятор их не
 *  проверяет, проверяет тест (`tests/demo/more-scenarios.test.ts`); имя — из перечня кода, в разметке всё равно
 *  экранируется (ревью П-11.1а № 6). */
function moreScenarioHtml(lang: Lang, s: MoreScenario): string {
  const e = (k: string) => escapeHtml(t(lang, k as MessageKey));
  const name = escapeHtml(s.name);
  const card = s.card ? intentCardHtml(lang, s.card, `intent-card-${name}`, `card.intent_${s.name}.title` as MessageKey) : "";
  return `${card}<button type="button" data-scenario="${name}">${e(`scenario.${s.name}`)}</button>
  <p class="hint">${e(`scenario.${s.name}_note`)}</p>`;
}

/** Страница монитора. «Витрины продавцов» — страница для человека на языке монитора (`/shops?lang=…`, Платформа v0.47.0,
 *  З12, передача #10), а не JSON агента `/v1/shops`. */
function page(lang: Lang, o: MonitorServerOptions, brand: Brand, hasLogo: boolean): string {
  const e = (k: Parameters<typeof t>[1]) => escapeHtml(t(lang, k));
  const emu = `<span class="badge emu">${e("badge.emulator")}</span>`;
  const real = `<span class="badge real">${e("badge.real")}</span>`;
  const link = (href: string, label: string, badge: string) =>
    `<li><a href="${escapeHtml(href)}" target="_blank" rel="noopener">${label}</a> ${badge}</li>`;
  const other: Lang = lang === "ru" ? "en" : "ru";
  // Колонка «Участники» (Д16 п. 4) стоит после «Что»: участники — свойство маршрута, и читать их рядом с ним, а не в конце
  // строки за суммой и идентификаторами.
  const cols = (["col.time", "col.class", "col.source", "col.what", "col.parties", "col.status", "col.code", "col.amount", "col.ids"] as const)
    .map((k) => `<th>${e(k)}</th>`)
    .join("");
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e("page.title")}</title>
<link rel="stylesheet" href="/brand.css">
<link rel="stylesheet" href="/monitor.css">
</head>
<body>
<header>
  ${hasLogo ? `<img class="logo" src="/brand/logo" alt="${escapeHtml(brand.name)}">` : ""}
  <div class="brand-name">${escapeHtml(brand.name)} ${emu}</div>
  <h1>${e("page.title")}</h1>
  <nav class="lang">${o.dashboards ? `${switcherHtml("monitor", lang)} · ` : ""}${e("page.lang")}: <strong>${lang}</strong> · <a href="/?lang=${other}">${other}</a></nav>
</header>
<p class="subtitle">${e("page.subtitle")}</p>
${o.faults ? `<p class="faults-mode" role="status"><strong>${e("mode.faults")}</strong> — ${o.holdSec !== undefined ? e("mode.faults_note").replace("{sec}", String(o.holdSec)) : e("mode.faults_note_plain")}</p>` : ""}
${o.actionsMode ? `<p class="faults-mode" role="status"><strong>${e("mode.actions")}</strong> — ${e("mode.actions_note")}</p>` : ""}
<ul class="links">
  <li>${e("link.agent")}: <code>${escapeHtml(o.agentCode)}</code> ${real}</li>
  ${link(o.bankLogin ? "/bank-login" : o.urls.bankApp, e("link.bank"), emu)}
  <li><span class="link-off" aria-describedby="upk-note">${e("link.upk")}</span> ${emu} <span class="hint" id="upk-note">${e("link.upk_note")}</span></li>
  ${link(`${o.urls.merchants}/shops?lang=${lang}`, e("link.merchants"), emu)}
</ul>
${
  o.scenarios
    ? `<section class="scenarios">
  <h2>${e("scenario.title")}</h2>
  <p class="hint">${e("scenario.hint")}</p>
  ${o.intentCard ? intentCardHtml(lang, o.intentCard, "intent-card", "card.intent.title") : ""}
  <button type="button" data-scenario="intent">${e("scenario.intent")}</button>
  <button type="button" data-scenario="purchase">${e("scenario.purchase")}</button>
  <p class="hint mode-note">${e("scenario.purchase_note").replace("{platform}", escapeHtml(PLATFORM_VERSION))}</p>
  <button type="button" data-scenario="limit">${e("scenario.limit")}</button>
  <p class="hint">${e("scenario.limit_note")}</p>
  ${o.intentCardUpk ? intentCardHtml(lang, o.intentCardUpk, "intent-card-upk", "card.intent_upk.title") : ""}
  <button type="button" data-scenario="upk">${e("scenario.upk")}</button>
  <p class="hint">${e("scenario.upk_note")}</p>
  <button type="button" data-scenario="revoke">${e("scenario.revoke")}</button>
  <p class="hint">${e("scenario.revoke_note")}</p>
  ${(o.moreScenarios ?? []).map((s) => moreScenarioHtml(lang, s)).join("\n  ")}
  <div id="upk-panel" class="card" hidden>
    <dl>
      <dt>${e("upk.panel.title")} <span class="badge emu">${e("badge.emulator")}</span></dt>
      <dd><a id="upk-link" target="_blank" rel="noopener">${e("upk.link")}</a> <span class="badge emu">${e("badge.emulator")}</span></dd>
      <dd>${e("upk.sms")}: <strong id="upk-code"></strong></dd>
      <dd>${e("upk.hint")}</dd>
    </dl>
  </div>
  <div id="cart-card" class="card" hidden>
    <dl>
      <dt>${e("card.cart.title")}</dt>
      <dd data-tpl="card.line.item"></dd>
      <dd data-tpl="card.line.merchant"></dd>
      <dd data-tpl="card.line.price"></dd>
      <dd data-tpl="card.line.total"></dd>
      <dd data-tpl="card.line.delivery" data-tpl-none="card.line.no_delivery"></dd>
      <dd>${e("card.delivery_note")}</dd>
    </dl>
    <button type="button" data-cart="accept">${e("card.accept")}</button>
    <button type="button" data-cart="decline" class="secondary">${e("card.decline")}</button>
  </div>
  <button type="button" data-scenario="abort" class="secondary">${e("scenario.abort")}</button>
  <p id="scenario-msg" class="status" hidden></p>
</section>`
    : ""
}
<main>
  <section>
    <h2>${e("monitor.title")}</h2>
    <p id="status" class="status" hidden></p>
    <!-- Полоса операции над лентой (Д16 п. 4): название шага и его участники; заполняется monitor.js по последней записи. -->
    <div id="band" hidden>
      <h3>${e("band.title")}</h3>
      <p id="band-step"></p>
      <ol id="band-parties"></ol>
      <p id="band-sign"></p>
    </div>
    <table id="monitor"><thead><tr>${cols}</tr></thead><tbody></tbody></table>
    <p id="monitor-empty" class="empty">${e("monitor.empty")}</p>
  </section>
  <section>
    <h2>${e("orders.title")} <span class="badge emu">${e("badge.emulator")}</span></h2>
    <p class="hint">${e("orders.hint")}</p>
    <table id="orders"><thead><tr><th>${e("orders.col.order")}</th><th>${e("orders.col.merchant")}</th><th>${e("orders.col.item")}</th><th>${e("orders.col.total")}</th><th>${e("orders.col.shop_reply")}</th><th>${e("orders.col.outcome")}</th></tr></thead><tbody></tbody></table>
    <p id="orders-empty" class="empty">${e("orders.empty")}</p>
  </section>
  <section>
    <h2>${e("console.title")}</h2>
    <ol id="console"></ol>
    <p id="console-empty" class="empty">${e("console.empty")}</p>
  </section>
  <!-- Легенда девяти ролей (Д16 п. 5): список заполняет monitor.js из данных ниже — названия ролей живут в одной таблице с
       участниками маршрутов, а не двумя копиями в словарях страниц. -->
  <section>
    <h2>${e("legend.title")}</h2>
    <ol id="legend"></ol>
  </section>
</main>
<script id="i18n" type="application/json">${jsonForScript({
      lang,
      messages: MESSAGES[lang],
      // Д16: роли и участники маршрутов — данными на страницу; выводятся только через textContent (инвариант 4).
      parties: {
        roles: PARTIES.map((p) => ({ code: p.code, title: p.title[lang], color: p.color, ...(p.absent === true && { absent: true }) })),
        calls: CALL_PARTIES,
        events: EVENT_PARTIES,
      },
    })}</script>
<script src="/monitor.js"></script>
</body>
</html>`;
}

/** Запись в поток SSE — только в открытый: событие в окне между `r.end()` при закрытии сервера и закрытием сокета не
 *  пишется (иначе ERR_STREAM_WRITE_AFTER_END без обработчика роняет процесс; повторное ревью К1.4б № 1, П-1.3). Все ленты
 *  сервера пишут только через неё. Вернуть — записано ли. */
/**
 * Страницы для человека и подписи их адресов в выводе `npm run demo` (Г5.2).
 *
 * Перечень один на приложение: вывод строит строки отсюда, а тест отсюда же сверяет, что **каждая** страница сервером
 * отдаётся и в выводе названа. До Г5.2 перечня не было, и экран «Контроль» — тот, на котором зритель читает рассказ о
 * случае — в выводе не печатался вовсе: показ, которого не найти, показом не является.
 */
export const VIEWER_PAGES: readonly { readonly path: string; readonly label: "cli.pult" | "cli.monitor" | "cli.interpret" | "cli.control" }[] = [
  { path: "/pult", label: "cli.pult" },
  { path: "/", label: "cli.monitor" },
  { path: "/dash/interpret", label: "cli.interpret" },
  { path: "/dash/control", label: "cli.control" },
];

export function sseWrite(res: Pick<ServerResponse, "write" | "writableEnded" | "destroyed">, data: unknown): boolean {
  if (res.writableEnded || res.destroyed) return false;
  res.write(`data: ${JSON.stringify(data)}\n\n`);
  return true;
}

function brandCss(b: Brand): string {
  // Значения цветов уже проверены parseBrand (#RRGGBB) — подстановка в CSS безопасна.
  return `:root{--brand-primary:${b.colors.primary};--brand-on-primary:${b.colors.onPrimary};--brand-accent:${b.colors.accent}}\n`;
}

export async function startMonitorServer(o: MonitorServerOptions): Promise<MonitorServer> {
  const { brand, logoFile } = loadBrand(o.brandPath);
  const js = PUBLIC("monitor.js");
  const css = PUBLIC("monitor.css");
  const logo = logoFile ? readFileSync(logoFile) : null;
  // Снимок неизменен за время работы стенда — сериализуется один раз.
  const diagJson = o.diag ? JSON.stringify(o.diag) : null;
  // Номер экземпляра шины: адаптер дашбордов по нему видит, что стенд перезапущен и номера seq начались заново.
  const instance = randomUUID();
  const sse = new Set<ServerResponse>();
  const dashJs = o.dashboards ? PUBLIC("dash/interpret.js") : "";
  const dashCss = o.dashboards ? PUBLIC("dash/dash.css") : "";
  const controlJs = o.dashboards ? PUBLIC("dash/control.js") : "";
  const pultJs = o.dashboards ? PUBLIC("pult/pult.js") : "";
  const pultFocusJs = o.dashboards ? PUBLIC("pult/focus.js") : "";
  const pultFeedsJs = o.dashboards ? PUBLIC("pult/feeds.js") : "";
  const pultKeysJs = o.dashboards ? PUBLIC("pult/keys.js") : "";
  const pultHelpJs = o.dashboards ? PUBLIC("pult/help.js") : "";
  const pultCss = o.dashboards ? PUBLIC("pult/pult.css") : "";
  const scenarioNames: ReadonlySet<string> = new Set([...BASE_SCENARIOS, ...(o.moreScenarios ?? []).map((s) => s.name)]);
  /** Лента «Интерпретации» — создаётся после запуска сервера (адаптеру нужен его адрес). */
  let feed: InterpretFeed | undefined;
  /** Лента «Контроля» поверх ленты «Интерпретации» (К2.3б). */
  let control: (ControlFeed & { recompute(): void }) | undefined;
  /** Лента пульта поверх ленты «Интерпретации» (П-2.1): модель транзакций и доска. */
  let pult: PultFeed | undefined;
  /** «Ленты» пульта (П-5.2) поверх ленты «Интерпретации»: своя лента `/pult/feeds`, логику ленты пульта не трогает. */
  let feeds: FeedsFeed | undefined;
  /** Провенанс прогона (П26): живёт столько же, сколько стенд — перезапуск стенда начинает прогон заново. */
  const provenance = createActProvenance();

  const send = (res: ServerResponse, status: number, type: string, body: string | Buffer, extra: Readonly<Record<string, string>> = {}) => {
    res.writeHead(status, {
      "content-type": type,
      "content-security-policy": CSP,
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
      ...extra,
    });
    res.end(body);
  };

  // Служебные ответы (400, 404, 405, 421) человек тоже может увидеть в браузере — текст из словаря (ревью К1.3 № 8).
  const plain = "text/plain; charset=utf-8";
  const fallback: Lang = o.defaultLang ?? "ru";
  let hosts: ReadonlySet<string> = new Set();
  let origins: ReadonlySet<string> = new Set();
  const handle = (req: IncomingMessage, res: ServerResponse) => {
    // Только Host самого монитора: чужая страница через подмену DNS (DNS rebinding) ленту не прочитает (ревью К1.3 № 11).
    if (!hosts.has(req.headers.host ?? "")) return send(res, 421, plain, t(fallback, "http.misdirected"));
    // Неразбираемый адрес запроса — 400, а не исключение, которое уронит процесс (повторное ревью К1.3, находка 1).
    let u: URL;
    try {
      u = new URL(req.url ?? "/", "http://127.0.0.1");
    } catch {
      return send(res, 400, plain, t(fallback, "http.bad_request"));
    }
    const lang = langOf(u.searchParams.get("lang"), fallback);
    // Запуск сюжета — только со страницы монитора: Origin — адрес самого монитора (чужая страница кнопку не нажмёт).
    // Имя сюжета — только из перечня (1–5 и `moreScenarios`): иное имя маршрутом сюжетов не считается.
    const scenario = /^\/scenario\/([a-z_]+|cart\/accept|cart\/decline)$/.exec(u.pathname);
    const known = scenario !== null && (scenario[1]!.startsWith("cart/") || scenario[1] === "abort" || scenarioNames.has(scenario[1]!));
    if (req.method === "POST" && scenario && known && o.scenarios) {
      if (!origins.has(req.headers.origin ?? "")) return send(res, 403, plain, t(lang, "http.forbidden"));
      const what = scenario[1]!;
      // Ответ на карточку корзины — действие человека на этой странице (Р-1248 п. 1); сюжет его только ждёт.
      // «Прервать» — и сюжет, и нарушение «ПР» (драйвер ждёт клиента до 180 с; решение владельца 3, чат 11.11): сюжета нет —
      // прерывается нарушение.
      const abortBoth = (): ScenarioStart => {
        const s = o.scenarios!.abort();
        if (s.ok || !o.faulty) return s;
        const f = o.faulty.abort();
        return f.ok ? f : s;
      };
      const r =
        what === "abort"
          ? abortBoth()
          : what.startsWith("cart/")
            ? o.scenarios.answerCart(what === "cart/accept")
            : o.scenarios.start(what as ScenarioName);
      return send(res, r.ok ? 202 : 409, "application/json; charset=utf-8", JSON.stringify(r));
    }
    // Нарушение «ПР» (П7, Р-1482): только POST, только при драйвере (режим сбоев), только со страниц этого сервера (Origin),
    // имя теста — только из перечня драйвера. Без драйвера маршрута нет — ответ 404, как у любого неизвестного адреса.
    // Без драйвера — 404 на любой метод (П7 п. 2): маршрута нет, а не «метод не тот».
    if (!o.faulty && u.pathname.startsWith("/fault/")) return send(res, 404, plain, t(lang, "http.not_found"));
    if (req.method === "POST" && o.faulty && u.pathname.startsWith("/fault/")) {
      let test: string;
      try {
        test = decodeURIComponent(u.pathname.slice("/fault/".length));
      } catch {
        return send(res, 400, plain, t(lang, "http.bad_request"));
      }
      if (isFaultTest(test)) {
        if (!origins.has(req.headers.origin ?? "")) return send(res, 403, plain, t(lang, "http.forbidden"));
        // Куда сбой этого теста взвёл человек (П-11.2г, Р-1520): драйвер идёт только по взводу на витрину нарушителя.
        const humanArm = isStandFaultTest(test) ? o.standFaults?.armedTarget(test) : undefined;
        const r = o.faulty.start(test, humanArm ? { humanArm } : {});
        return send(res, r.ok ? 202 : 409, "application/json; charset=utf-8", JSON.stringify(r));
      }
      // Имя вне перечня «ПР» (сбои стенда «П», иное) — маршрута нет.
      return send(res, 404, plain, t(lang, "http.not_found"));
    }
    // Сбой стенда «П» человеком (П-11.2б, В10): только POST, только при режиме сбоев, только со страниц этого сервера (Origin);
    // тест — только из перечня «П», настройки — параметрами адреса из перечня теста. Всё прочее под `/stand-fault/` — 404; без
    // режима сбоев — 404 на любой путь, до разбора (как `/fault/`). Путь сверяется сырым — раскодируется только сегмент теста,
    // `%2F` разделителем не становится (ревью П-11.2б № 3).
    if (u.pathname.startsWith("/stand-fault/")) {
      if (!o.standFaults) return send(res, 404, plain, t(lang, "http.not_found"));
      const m = /^\/stand-fault\/([^/]+)\/(arm|disarm)$/.exec(u.pathname);
      let test: string | undefined;
      try {
        test = m ? decodeURIComponent(m[1]!) : undefined;
      } catch {
        test = undefined;
      }
      if (req.method !== "POST" || !m || test === undefined || !isStandFaultTest(test)) return send(res, 404, plain, t(lang, "http.not_found"));
      if (!origins.has(req.headers.origin ?? "")) return send(res, 403, plain, t(lang, "http.forbidden"));
      // Кто взвёл (провенанс взвода, решение владельца 08.12.2026): признак обязателен и умолчания не имеет — ни у взвода,
      // ни у снятия. Повтор параметра (`by=operator&by=test`) — отказ, как у кнопок реакции (ревью Б-К4 № Н2): какое из двух
      // считать взводом, маршрут не решает. Нет признака или он не из перечня — 400 BAD_OPTION, до обращения к стенду.
      // Форма отказа — не своя, а **выведенная из источника** того же понятия (`pult-act.ts`, Р-1723): признака нет —
      // `BY_REQUIRED`, значение не из перечня или параметр повторён — `BAD_PARAMS`. Повтор (`by=operator&by=test`) — отказ:
      // какое из двух считать взводом, маршрут не решает. Слить всё в `BAD_OPTION` нельзя: человек на пульте не отличил бы
      // забытый признак от настройки не из перечня стенда, а это разные его ошибки.
      const all = u.searchParams.getAll("by");
      const one = all.length > 1 ? "" : (all[0] ?? null);
      if (one === null) return send(res, 400, "application/json; charset=utf-8", JSON.stringify({ ok: false, code: "BY_REQUIRED" }));
      if (!isStandFaultBy(one)) return send(res, 400, "application/json; charset=utf-8", JSON.stringify({ ok: false, code: "BAD_PARAMS" }));
      const by: StandFaultBy = one;
      // Провенанс прогона (П26): признак липкий — взвод с `by=test` поднимает «роль оператора играл прогон» навсегда, и
      // акт выходит с пометкой. Поднимается и взводом, и снятием: сбой, снятый прогоном, — такое же его действие.
      provenance.press(by);
      const r = m[2] === "arm" ? o.standFaults.arm(test, u.searchParams, by) : o.standFaults.disarm(test, by);
      return send(res, r.ok ? 200 : r.code === "BAD_OPTION" ? 400 : 409, "application/json; charset=utf-8", JSON.stringify(r));
    }
    // «Решения людей: Авто» (П5 п. 4, доп. 1; Р-1499): только POST, только при эмуляторе (его создаёт лишь сборка `run.ts` при
    // режиме сбоев), только со страниц этого сервера (Origin), без тела. Всё прочее под `/client/` — 404 на любой метод, и при
    // эмуляторе тоже: маршрута нет, а не «метод не тот» (намеренное отличие от `/fault/`, где иной метод получает 405). После
    // закрытия эмулятора (окно до закрытия сервера) ответ — `{auto: false}`.
    if (u.pathname.startsWith("/client/")) {
      const auto = /^\/client\/auto\/(on|off)$/.exec(u.pathname);
      if (req.method !== "POST" || !o.clientEmulator || !auto) return send(res, 404, plain, t(lang, "http.not_found"));
      if (!origins.has(req.headers.origin ?? "")) return send(res, 403, plain, t(lang, "http.forbidden"));
      return send(res, 200, "application/json; charset=utf-8", JSON.stringify({ auto: o.clientEmulator.setAuto(auto[1] === "on") }));
    }
    // Кнопки реакции пульта (П-8.1, Р-1526): только POST, только при действиях стенда (режим показа или сбоев), только со
    // страниц этого сервера (Origin); параметры — номера объекта адресом. Без действий — 404 на любой путь под `/pult/act/`.
    // Разбор и вызов порта — `pult-act.ts`; ответ стенда — как есть.
    if (u.pathname.startsWith("/pult/act/")) {
      if (req.method !== "POST" || !o.pultActions || !pult) return send(res, 404, plain, t(lang, "http.not_found"));
      if (!origins.has(req.headers.origin ?? "")) return send(res, 403, plain, t(lang, "http.forbidden"));
      const now = o.dashboards?.now ?? (() => new Date());
      // Сбой обработки — 500 с телом, а не повисший запрос и не необработанный отказ, который уронил бы процесс стенда.
      // Сбой и самой отправки ответа (клиент закрыл соединение) — тоже сюда (ревью П-8.1 № 7).
      const what = u.pathname.slice("/pult/act/".length);
      // Провенанс нажатия обязателен в режиме сбоев (П26): признак передаёт нажимающий, умолчания нет; нажатие с признаком
      // «тест» поднимает липкий признак прогона — его и ставит акт, не считая нажатия в окне журнала реакций.
      void pultAct(what, u.searchParams, o.pultActions, pult, now, { faults: o.faults === true, provenance })
        .then((r) => send(res, r.status, "application/json; charset=utf-8", JSON.stringify(r.body)))
        .catch((e: unknown) => {
          // Причина сбоя — в журнал сервера (Б1, ревью Б1 № 3): без неё `ACTION_FAILED` не объясним ничем. В строку идёт
          // **разобранное** действие, а не отрезок пути от клиента: номера объектов и чужой текст в журнал не попадают
          // (инвариант 1; ревью Б-К1 № 1).
          console.error(actFailureLog(actFailWhat(what), e, lang));
          if (!res.headersSent) send(res, 500, "application/json; charset=utf-8", JSON.stringify({ error: "ACTION_FAILED" }));
        });
      return;
    }
    // Вердикт владельца (К2.3б) — только со страниц этого сервера (Origin), как кнопки сюжетов; тело — {key, decision}.
    if (req.method === "POST" && u.pathname === "/dash/control/verdict" && control) {
      if (!origins.has(req.headers.origin ?? "")) return send(res, 403, plain, t(lang, "http.forbidden"));
      const c = control;
      let body = "";
      let tooBig = false;
      req.setEncoding("utf8");
      req.on("data", (chunk: string) => {
        body += chunk;
        if (body.length > 1024) {
          tooBig = true;
          req.destroy();
        }
      });
      req.on("end", () => {
        if (tooBig) return;
        // Форма тела проверяется до чтения полей: null, массив, число — 400, а не исключение в обработчике (ревью К2.3б № 4).
        try {
          const v: unknown = JSON.parse(body);
          if (typeof v !== "object" || v === null || Array.isArray(v)) return send(res, 400, plain, t(lang, "http.bad_request"));
          const { epoch, key, decision } = v as { epoch?: unknown; key?: unknown; decision?: unknown };
          if (typeof epoch !== "string" || !Number.isSafeInteger(key) || (decision !== "accepted" && decision !== "rejected"))
            return send(res, 400, plain, t(lang, "http.bad_request"));
          const r = c.verdict(epoch, key as number, decision);
          return send(res, r.ok ? 200 : 409, "application/json; charset=utf-8", JSON.stringify(r));
        } catch {
          return send(res, 400, plain, t(lang, "http.bad_request"));
        }
      });
      // Тело больше 1 КБ — соединение рвётся (req.destroy); ответ не отправляется.
      return;
    }
    if (req.method !== "GET") return send(res, 405, plain, t(lang, "http.method_not_allowed"));
    if (u.pathname === "/bank-login" && o.bankLogin) {
      // Вход — только переходом со страницы монитора или вводом адреса: чужая страница (ссылка, <img>, предзагрузка)
      // сессию банка не создаёт (ревью К2.1 № 3). Без заголовка — не браузер (тест, curl): пропускается.
      const site = req.headers["sec-fetch-site"];
      if (site !== undefined && site !== "same-origin" && site !== "none") return send(res, 403, plain, t(lang, "http.forbidden"));
      // Одноразовая ссылка входа: в ленту и журнал не пишется, страница монитора её не хранит.
      res.writeHead(303, { location: o.bankLogin(), "cache-control": "no-store", "referrer-policy": "no-referrer" });
      return res.end();
    }
    if (feed && o.dashboards) {
      switch (u.pathname) {
        case "/dash/interpret":
          return send(res, 200, "text/html; charset=utf-8", interpretPage(lang, brand, logo !== null, o.dashboards.situations));
        case "/dash/interpret.js":
          return send(res, 200, "text/javascript; charset=utf-8", dashJs);
        case "/dash/dash.css":
          return send(res, 200, "text/css; charset=utf-8", dashCss);
        case "/dash/control":
          return send(res, 200, "text/html; charset=utf-8", controlPage(lang, brand, logo !== null));
        case "/dash/control.js":
          return send(res, 200, "text/javascript; charset=utf-8", controlJs);
        case "/dash/control/acc1.md":
          return send(res, 200, "text/markdown; charset=utf-8", control!.markdown(lang));
        case "/dash/control/events": {
          const c = control!;
          res.writeHead(200, {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
            connection: "keep-alive",
          });
          sseWrite(res, { type: "runs", epoch: c.epoch(), runs: c.runs() });
          const off = c.subscribe((e: ControlFeedEvent) => void sseWrite(res, e));
          sse.add(res);
          req.on("close", () => {
            off();
            sse.delete(res);
          });
          return;
        }
        case "/pult":
          return send(res, 200, "text/html; charset=utf-8", pultPage(lang, brand, logo !== null, { faults: o.faults === true, actions: o.pultActions !== undefined, actionsMode: o.actionsMode === true, ...(o.holdSec !== undefined && { holdSec: o.holdSec }), ...(o.clientEmulator?.auto !== undefined && { clientAuto: o.clientEmulator.auto }) }));
        case "/pult/pult.js":
          return send(res, 200, "text/javascript; charset=utf-8", pultJs);
        case "/pult/focus.js":
          return send(res, 200, "text/javascript; charset=utf-8", pultFocusJs);
        case "/pult/feeds.js":
          return send(res, 200, "text/javascript; charset=utf-8", pultFeedsJs);
        case "/pult/keys.js":
          return send(res, 200, "text/javascript; charset=utf-8", pultKeysJs);
        case "/pult/help.js":
          return send(res, 200, "text/javascript; charset=utf-8", pultHelpJs);
        case "/pult/feeds": {
          // «Ленты» (П-5.2, Р-1523 В17 (а)): подписи на языке страницы, текущий вид, затем новые виды. Только чтение; запись —
          // только в открытый поток (sseWrite). Журнала стенда и полей вне интерпретаций здесь нет.
          const fd = feeds!;
          res.writeHead(200, {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
            connection: "keep-alive",
          });
          sseWrite(res, { type: "hello", labels: feedsLabels(lang) });
          sseWrite(res, { type: "feeds", view: fd.view() });
          const off = fd.subscribe((e: FeedsEvent) => void sseWrite(res, e));
          sse.add(res);
          req.on("close", () => {
            off();
            sse.delete(res);
          });
          return;
        }
        case "/pult/pult.css":
          return send(res, 200, "text/css; charset=utf-8", pultCss);
        case "/pult/report": {
          // «Отчёт» (П-6.2, Р-1552): снимок по запросу; выгрузки акта ACC-1 окна Б — файлом. Только чтение.
          if (!pult) return send(res, 404, plain, t(lang, "http.not_found"));
          let r;
          try {
            // П13: выгрузка — только показанный снимок (`at`), json — собрать новый.
            // Провенанс прогона (П26) — липкий признак сборки стенда: акт помечает прогон, в котором нажимал тест.
            r = routeReport(pult, u.searchParams.get("format"), u.searchParams.get("at"), lang, provenance);
          } catch {
            return send(res, 500, "application/json; charset=utf-8", JSON.stringify({ error: "REPORT_FAILED" }));
          }
          // Заголовки — общие `send` (CSP, nosniff, no-store); у выгрузки ещё вложение файлом (ревью П-6.2 № 3).
          return send(res, r.status, r.type, r.body, r.filename === undefined ? {} : { "content-disposition": `attachment; filename="${r.filename}"` });
        }
        case "/pult/events": {
          // Состояние шины и доска «Ход по стадиям» (П-2.1). Запись — только в открытый поток (sseWrite).
          const f = feed;
          const p = pult!;
          res.writeHead(200, {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
            connection: "keep-alive",
          });
          // Режим эмулятора клиента — у источника при каждом подключении (ревью кирпича 2 № 11, П5 п. 3): после перезапуска
          // стенда при открытом пульте новый эмулятор во «Вручную» без шага режима, и страница узнаёт это при переподключении.
          sseWrite(res, { type: "hello", status: f.status(), faults: o.faults === true, ...(o.clientEmulator?.auto !== undefined && { clientAuto: o.clientEmulator.auto }) });
          sseWrite(res, { type: "board", board: p.board() });
          const off = p.subscribe((e: PultFeedEvent) => void sseWrite(res, e));
          sse.add(res);
          req.on("close", () => {
            off();
            sse.delete(res);
          });
          return;
        }
        case "/dash/interpret/events": {
          const f = feed;
          res.writeHead(200, {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
            connection: "keep-alive",
          });
          sseWrite(res, { type: "snapshot", items: f.list(), status: f.status(), diag: f.diag() });
          // Журнал стенда (`stand`, П-11.2а) экрану «Интерпретация» не нужен — он для движка пульта.
          const off = f.subscribe((e: FeedEvent) => void (e.type !== "stand" && sseWrite(res, e)));
          sse.add(res);
          req.on("close", () => {
            off();
            sse.delete(res);
          });
          return;
        }
      }
    }
    switch (u.pathname) {
      case "/":
        return send(res, 200, "text/html; charset=utf-8", page(lang, o, brand, logo !== null));
      case "/monitor.js":
        return send(res, 200, "text/javascript; charset=utf-8", js);
      case "/monitor.css":
        return send(res, 200, "text/css; charset=utf-8", css);
      case "/brand.css":
        return send(res, 200, "text/css; charset=utf-8", brandCss(brand));
      case "/brand/logo":
        if (!logo || !logoFile) return send(res, 404, plain, t(lang, "http.not_found"));
        return send(res, 200, extname(logoFile) === ".svg" ? "image/svg+xml" : "image/png", logo);
      case "/api/diag":
        if (!diagJson) return send(res, 404, plain, t(lang, "http.not_found"));
        return send(res, 200, "application/json; charset=utf-8", diagJson);
      case "/events": {
        res.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
          connection: "keep-alive",
          [INSTANCE_HEADER]: instance,
        });
        // Журнал стенда (поток `stand`, П-11.2а) — только по заголовку STAND_LOG_HEADER (источник дашбордов): страница монитора
        // его не просит и неизвестный поток не рисует строкой консоли (ревью П-11.2а № 1).
        const withStand = req.headers[STAND_LOG_HEADER] === "1";
        const pass = (item: BusItem) => withStand || item.stream !== "stand";
        for (const item of o.bus.history()) if (pass(item)) sseWrite(res, item);
        const off = o.bus.subscribe((item) => void (pass(item) && sseWrite(res, item)));
        sse.add(res);
        req.on("close", () => {
          off();
          sse.delete(res);
        });
        return;
      }
      default:
        return send(res, 404, plain, t(lang, "http.not_found"));
    }
  };

  const server = createServer(handle);
  await new Promise<void>((ok, fail) => {
    server.once("error", fail);
    server.listen(o.port ?? 0, "127.0.0.1", () => ok());
  });
  const { port } = server.address() as AddressInfo;
  hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  origins = new Set([...hosts].map((h) => `http://${h}`));
  const url = `http://127.0.0.1:${port}`;
  if (o.dashboards) {
    feed = createInterpretFeed(localStandSource(url), {
      emulated: o.dashboards.emulated,
      ...(o.dashboards.training && { training: o.dashboards.training }),
    });
    control = createControlFeed(feed, {
      now: o.dashboards.now ?? (() => new Date()),
      ...(o.dashboards.expiryWaitMs !== undefined && { expiryWaitMs: o.dashboards.expiryWaitMs }),
    });
    // Журнал стенда — движку пульта только в режиме сбоев (Р-1514; П-8.2, Р-1531): без флага журнал недоступен.
    pult = createPultFeed(feed, { now: o.dashboards.now ?? (() => new Date()), ...(o.faults === true && { standLog: true }) });
    feeds = createFeedsFeed(feed);
  }
  return {
    url,
    server,
    provenance,
    close: async () => {
      // Сначала лента дашбордов (её адаптер держит соединение /events с этим же сервером), затем сервер.
      // Мягкое закрытие (К1.4б, Р-1336): простаивающие соединения закрываются сразу; оставшиеся рвутся через ≈ 0,5 с —
      // время дописать конец потоков SSE после r.end(). Лента закрывается первой и не ждёт этот сервер: её адаптер рвёт
      // чтение /events сам (reader.cancel, К1.4г) — иначе на Node 20 и 22 закрытие ждало бы само себя.
      control?.close();
      pult?.close();
      feeds?.close();
      await feed?.close().catch(() => undefined);
      await new Promise<void>((ok) => {
        for (const r of sse) r.end();
        const force = setTimeout(() => server.closeAllConnections(), 500);
        force.unref();
        server.close(() => {
          clearTimeout(force);
          ok();
        });
        server.closeIdleConnections();
      });
    },
  };
}
