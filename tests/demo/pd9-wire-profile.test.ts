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

  it("обе половины профиля RFC 9421 включены, и о дыре ничего не осталось (ПД9.8)", () => {
    // **Дыра закрыта кирпичом `ПД9.8`** (ядро `agentic-buyer-ref#130` слито 17.12): проверка подписи ответов
    // применяется только к подписываемым операциям, поэтому `verifyResponses` можно держать включённым.
    expect(RESPONSE_VERIFICATION_GAP.verifyResponses, "проверка подписи ответов выключена — возврат к дыре").toBe(true);
    expect(RESPONSE_VERIFICATION_GAP.signRequests, "подпись обращений выключена — профиль не полный").toBe(true);

    // Второе условие держит **симметрию**: выключение обязано стоить красного прогона, а включение — обязано убрать всё,
    // что о дыре сообщало. Иначе стенд пугает несуществующим, а это такая же неправда, как молчать о существующей.
    const src = readFileSync(join(dirname(new URL(import.meta.url).pathname), "../../src/demo/stand.ts"), "utf8");
    expect(src, "дыра закрыта, а предупреждение о ней осталось в сборке").not.toContain("RESPONSE_VERIFICATION_GAP.why");
    expect(src, "дыра закрыта, а поле `why` осталось в величине").not.toMatch(/^\s*why:/m);
    expect(src, "дыра закрыта, а адрес закрывающего кирпича остался").not.toMatch(/^\s*closedBy:/m);

    // И сам закрывающий кирпич обязан быть в истории — обратная сторона проверки `ПД9.5`, где его там быть не должно
    // было. Тогда адрес указывал вперёд на невыполненное; теперь он указывает назад на выполненное, и это проверяется,
    // а не берётся на веру.
    //
    // **Код здесь `ПД9.8`, а не `ПД9.6`, и это не описка.** Задача от чата называла возврат «`ПД9.6`», но код `ПД9.6`
    // был истрачен 17.12 коммитом `03a8375` — кирпичом, который чинил САМ АДРЕС. Проверка, написанная на `ПД9.6`,
    // зеленела бы по тому старому коммиту: зелёная не потому, что работа сделана, а потому, что код совпал. Это тот же
    // класс, что и находка `7782150439`, только изнутри проверки, а не в комментарии, — поэтому включение получило
    // свободный код `ПД9.8` (`ПД9.7` занят обновлением `vite`).
    const log = execFileSync("git", ["log", "--format=%s", "-80"], { encoding: "utf8" });
    expect(
      log.split("\n").some((s) => s.startsWith("ПД9.8 ")),
      "verifyResponses включён, но кирпича ПД9.8 в истории нет — значит включено не тем кирпичом, которым объявлено",
    ).toBe(true);
  });

  it("конфигурация ПАО читается при включённой проверке ответов — то самое, что раньше ломалось (ПД9.8)", () => {
    // **Прямое измерение закрытого расхождения, а не довод от зелёного прогона.** До правки ядра `verifyResponses: true`
    // бракoвал ответ `GET /.well-known/pao-configuration` — операции без подписи по контракту, — и обращение ложилось в
    // журнал агента как `result: "unknown"`, `reason: "NO_RESPONSE"`: «ответа не было», хотя стенд отвечал 200. Это и
    // была цена, из-за которой половину профиля держали выключенной.
    //
    // Проверять нужно именно журнал, а не отсутствие падений: при `NO_RESPONSE` сюжет покупки проходит целиком —
    // ломается только проверка версии ПАО при подключении, то есть ровно тот класс, где неисполненная мера неотличима
    // от исполненной. Зелёные сюжеты о ней не говорят ничего.
    const calls = demo.stand.journal.entries.filter(
      (e) => e.kind === "pao.call" && String((e as { method?: string }).method ?? "").includes("/.well-known/pao-configuration"),
    );
    expect(calls.length, "агент ни разу не читал конфигурацию ПАО — проверять нечего").toBeGreaterThan(0);
    for (const e of calls) {
      expect(e, "чтение конфигурации ПАО забраковано при включённой проверке подписи ответов").toMatchObject({ result: "ok" });
      expect(JSON.stringify(e), "в записи о чтении конфигурации остался NO_RESPONSE").not.toContain("NO_RESPONSE");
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
