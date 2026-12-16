// ПД9.3: доказательство, что по проводу идёт ПОЛНЫЙ профиль RFC 9421, а не прежний профиль РП16.
//
// Почему проверка смотрит в сеть, а не в настройку: «включено в конфиге» доказательством не является — настройку можно
// прочитать и не применить, и такой промах зелёным тестом не отличить от исполненного (класс, из-за которого правило
// К105.1 в Платформе и появилось). Поэтому здесь снимаются заголовки настоящих обращений агента к ПАО стенда.
//
// Признак профиля — из копии ПАО 1.5.0 §2 и назван в самом ядре агента (`signatures-9421.ts`): «есть `x-timestamp` и
// `x-nonce` — прежний профиль, нет — полный; смешивать нельзя». То есть отсутствие этих двух заголовков при наличии
// `signature` и `signature-input` — не косвенный довод, а прямой признак из контракта.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDemo, type Demo } from "../../src/demo/run.js";
import { PAO_CONFIGURATION_PATH, RESPONSE_VERIFICATION_GAP } from "../../src/demo/stand.js";

describe("ПД9.3: по проводу идёт полный профиль RFC 9421", () => {
  let demo: Demo;
  const seen: Record<string, string>[] = [];

  beforeAll(async () => {
    // Перехват ставится ДО подъёма стенда: подписанные обращения агент делает уже при старте (самопроверка по
    // `GET /pao/v1/agent`), и ждать для этого прохождения сюжета с подписью человеком незачем.
    // Перехват на уровне сети: подменяется глобальный fetch, чтобы снять ровно то, что уходит в сокет. Агент ходит
    // своим клиентом ядра, и заголовки собирает он сам — сборка приложения к ним не прикасается.
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/pao/v1/")) {
        const h: Record<string, string> = {};
        const raw = init?.headers;
        if (raw !== undefined) for (const [k, v] of Object.entries(raw as Record<string, string>)) h[k.toLowerCase()] = String(v);
        seen.push(h);
      }
      return original(input, init);
    }) as typeof fetch;
    demo = await startDemo();
  }, 60_000);

  afterAll(async () => {
    await demo?.close();
  });

  it("выключенная проверка подписи ответов названа словами и не может остаться молчащей (условие 2, ПД9.5)", () => {
    // Пока `verifyResponses` выключен, дыра обязана быть видна в прогоне, а не только в комментарии: зелёный прогон
    // сам по себе читается как «подпись ответов проверяется».
    if (!RESPONSE_VERIFICATION_GAP.verifyResponses) {
      // Причина названа словами и указывает на задачу, которая дыру закрывает, — иначе «временно» становится вечным.
      expect(RESPONSE_VERIFICATION_GAP.why).toContain("agentic-buyer-ref#130");
      expect(RESPONSE_VERIFICATION_GAP.why).toContain("НЕ проверяется");
      // И вторая половина профиля при этом обязана быть включена: выключить обе — значит остаться на прежнем профиле.
      expect(RESPONSE_VERIFICATION_GAP.signRequests).toBe(true);

      // **Адрес закрывающего кирпича обязан указывать вперёд, а не на себя** (находка ревью `7782150439`): в первой
      // редакции стоял код кирпича, которым величина и заведена, — читающий нашёл бы закрытый кирпич и решил, что
      // возврат уже сделан. Исправить номер руками мало: пока он не сверяется с историей, следующая такая же ошибка
      // пройдёт молча. Поэтому сверяем с `git log`: кирпича с этим кодом быть ещё не должно.
      const log = execFileSync("git", ["log", "--format=%s", "-80"], { encoding: "utf8" });
      const done = log.split("\n").some((s) => s.startsWith(`${RESPONSE_VERIFICATION_GAP.closedBy} `));
      expect(done, `кирпич ${RESPONSE_VERIFICATION_GAP.closedBy} уже в истории — адрес закрытия дыры указывает назад`).toBe(false);
    } else {
      // Дыра закрыта (кирпич ПД9.5 исполнен) — тогда и запись о ней, и предупреждение в stderr обязаны уйти, иначе
      // стенд будет пугать несуществующим. Проверка краснеет ровно на этом, а не «когда-нибудь вспомним».
      const src = readFileSync(join(dirname(new URL(import.meta.url).pathname), "../../src/demo/stand.ts"), "utf8");
      expect(src, "verifyResponses включён, а предупреждение о дыре осталось в сборке").not.toContain("RESPONSE_VERIFICATION_GAP.why");
    }
  });

  it("адрес конфигурации сборки совпадает с адресом, по которому ходит ядро агента", () => {
    // Страж литерала: в `stand.ts` путь записан строкой, потому что импорт типа из ядра подписи запрещён границей
    // драйвера (П7 п. 6, дополнение 1). Источником истины остаётся адаптер ядра агента — его и читаем. Разойдётся
    // контракт — краснеет здесь, а не 404-м посреди сюжета.
    const pkg = createRequire(import.meta.url).resolve("agentic-buyer-ref/package.json");
    const adapter = readFileSync(join(dirname(pkg), "src/agent/adapters/pao/adapter.ts"), "utf8");
    expect(adapter).toContain(`GET ${PAO_CONFIGURATION_PATH}`);
  });

  it("подписанные обращения агента несут signature/signature-input и НЕ несут полей прежнего профиля", async () => {
    const signed = seen.filter((h) => h["signature"] !== undefined);
    expect(signed.length).toBeGreaterThan(0);

    for (const h of signed) {
      // Полный профиль: подпись и её описание есть.
      expect(h["signature-input"]).toBeDefined();
      // Прежний профиль РП16 опознаётся по этим двум полям — их быть не должно ни у одного обращения.
      expect(h["x-timestamp"]).toBeUndefined();
      expect(h["x-nonce"]).toBeUndefined();
      // Состав компонентов полного профиля по §2: четыре, и `content-digest` стоит даже у обращения без тела.
      expect(h["signature-input"]).toContain("content-digest");
      expect(h["signature-input"]).toContain("x-agent-code");
      expect(h["content-digest"]).toBeDefined();
      // `nonce` у полного профиля — параметр подписи, а не заголовок: признак, которым профили и различаются.
      expect(h["signature-input"]).toContain("nonce=");
    }
  }, 120_000);
});
