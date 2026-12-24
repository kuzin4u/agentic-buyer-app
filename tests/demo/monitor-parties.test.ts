// Д16, К5 и К6: монитор стенда — колонка «Участники», полоса операции над лентой и легенда девяти ролей.
//
// Проверяется страница и её данные, а не вид: что колонка стоит на своём месте, что роли приходят одной таблицей из
// `parties.ts` (а не второй копией в словаре страницы) и что вывод идёт только через textContent (инвариант 4).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MonitorBus } from "../../src/demo/bus.js";
import { startMonitorServer } from "../../src/demo/server.js";
import { MESSAGES } from "../../src/demo/i18n.js";
import { CALL_PARTIES, EVENT_PARTIES, PARTIES } from "../../src/dashboards/parties.js";

let base = "";
let stop: (() => Promise<void>) | undefined;

beforeAll(async () => {
  const bus = new MonitorBus({
    calls: () => [],
    merchantCalls: () => [],
    journal: () => [],
    listenFeed: () => () => undefined,
    isAgentKid: () => false,
    confirmation: async () => undefined,
    now: () => new Date("2026-12-24T00:00:00Z"),
  });
  const server = await startMonitorServer({
    bus,
    urls: { pao: "http://127.0.0.1:1", merchants: "http://127.0.0.1:2", bankApp: "http://127.0.0.1:3", upk: "http://127.0.0.1:4" },
    agentCode: "agent:x",
    brandPath: "config/brand.demo.json",
  });
  base = server.url;
  stop = () => server.close();
});

afterAll(async () => {
  if (stop) await stop();
});

const pageText = async (lang: "ru" | "en") => {
  const res = await fetch(`${base}/?lang=${lang}`);
  expect(res.status).toBe(200);
  return res.text();
};

describe("участники операции на мониторе стенда (Д16, К5 и К6)", () => {
  it("колонка «Участники» стоит сразу за «Что» — рядом с маршрутом, а не в конце строки", async () => {
    const html = await pageText("ru");
    const head = html.slice(html.indexOf('<table id="monitor">'), html.indexOf("</thead>"));
    const cols = [...head.matchAll(/<th>([^<]*)<\/th>/g)].map((x) => x[1]);
    expect(cols).toEqual(["Время", "Класс", "Источник", "Что", "Участники", "Статус", "Код", "Сумма", "Идентификаторы"]);
    expect(cols.indexOf("Участники")).toBe(cols.indexOf("Что") + 1);
  });

  it("полоса операции и легенда есть на странице и пусты до первой записи", async () => {
    const html = await pageText("ru");
    expect(html).toContain('<div id="band" hidden>');
    expect(html).toContain('<p id="band-step"></p>');
    expect(html).toContain('<ol id="band-parties"></ol>');
    expect(html).toContain('<ol id="legend"></ol>');
    expect(html).toContain("Участники операции");
    expect(html).toContain("Девять ролей");
  });

  it("роли и таблицы маршрутов приходят данными из parties.ts — одной таблицей, а не копией в словаре", async () => {
    const html = await pageText("ru");
    const json = html.slice(html.indexOf('<script id="i18n" type="application/json">') + '<script id="i18n" type="application/json">'.length);
    const cfg = JSON.parse(json.slice(0, json.indexOf("</script>"))) as {
      parties: { roles: readonly { code: string; title: string; absent?: true }[]; calls: Record<string, unknown>; events: Record<string, unknown> };
    };
    expect(cfg.parties.roles.map((r) => r.code)).toEqual(PARTIES.map((p) => p.code));
    expect(cfg.parties.roles.find((r) => r.code === "АГ")?.title).toBe("агент");
    expect(cfg.parties.roles.filter((r) => r.absent === true).map((r) => r.code)).toEqual(["ИЗ"]);
    // таблицы маршрутов идут целиком: страница не решает, какие шаги показывать
    expect(Object.keys(cfg.parties.calls).sort()).toEqual(Object.keys(CALL_PARTIES).sort());
    expect(Object.keys(cfg.parties.events).sort()).toEqual(Object.keys(EVENT_PARTIES).sort());
  });

  it("на английской странице названия ролей английские — из той же таблицы, перевода на ходу нет", async () => {
    const html = await pageText("en");
    const json = html.slice(html.indexOf('<script id="i18n" type="application/json">') + '<script id="i18n" type="application/json">'.length);
    const cfg = JSON.parse(json.slice(0, json.indexOf("</script>"))) as { parties: { roles: readonly { code: string; title: string }[] } };
    expect(cfg.parties.roles.find((r) => r.code === "АГ")?.title).toBe("agent");
    expect(cfg.parties.roles.find((r) => r.code === "ЭК")?.title).toBe("acquiring bank");
    expect(html).toContain("Operation parties");
    expect(html).toContain("Nine roles");
  });

  it("словари ru и en держат все новые ключи участников", () => {
    for (const k of ["col.parties", "band.title", "band.none", "band.signed", "band.checked", "band.unsigned", "legend.title", "legend.absent"] as const) {
      for (const lang of ["ru", "en"] as const) expect(MESSAGES[lang][k], `${lang} ${k}`).toBeTruthy();
    }
  });

  it("инвариант 4: участники выводятся только через textContent — innerHTML и сборки разметки из строк в monitor.js нет", () => {
    const src = readFileSync(join(import.meta.dirname, "../../src/demo/public/monitor.js"), "utf8");
    expect(src).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
    // участники ставятся через textContent и className, элементы создаются createElement
    expect(src).toContain("td.textContent = row.parties.join");
    expect(src).toContain("li.textContent = roleText(code)");
  });
});
