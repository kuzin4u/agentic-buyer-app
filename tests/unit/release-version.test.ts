// Страж выпуска (Д12 `К3`): версия пакета и журнал версий не расходятся молча.
//
// Зачем он нужен, измеренным случаем: к 25.12.2026 установленный выпуск читал `0.1.1` от 16.11, а в `main` лежало
// 208 коммитов — весь показ. Ничто не краснело: номер версии и журнал никто ни с чем не сверял, и расхождение
// обнаружилось только при сборке выпуска. Это тот же класс, что расхождение № 95 Платформы, где самопроверка
// сообщала `0.51.0` при полностью исправной установке `v0.53.0`.
//
// Проверяется **форма целиком**, а не отсутствие признака: заголовок раздела сверяется с полным допустимым образцом
// «## <версия> — <дата> — <о чём>». Проверка «в журнале где-то встречается номер версии» прошла бы и тогда, когда
// номер стоит в чужом разделе или в тексте.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (name: string): string => readFileSync(join(process.cwd(), name), "utf8");

const pkg = JSON.parse(read("package.json")) as { version?: unknown };
const lock = JSON.parse(read("package-lock.json")) as {
  version?: unknown;
  packages?: Record<string, { version?: unknown }>;
};
const changelog = read("CHANGELOG.md");

/** Заголовки разделов журнала: `## <версия> — <дата> — <о чём>`; хвост «— <о чём>» необязателен (так у 0.1.1). */
const HEADING = /^## (\d+\.\d+\.\d+) — (\d{2}\.\d{2}\.\d{4})(?: — .+)?$/;

describe("выпуск: версия пакета и журнал версий сходятся (Д12 К3)", () => {
  it("версия пакета — три числа", () => {
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("package-lock несёт ту же версию в обоих местах: иначе установка ставит не то, что собрано", () => {
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages?.[""]?.version).toBe(pkg.version);
  });

  it("у текущей версии есть свой раздел журнала, и его заголовок — верной формы целиком", () => {
    const headings = changelog.split("\n").filter((l) => l.startsWith("## "));
    const mine = headings.filter((l) => l.startsWith(`## ${String(pkg.version)} `));
    expect(mine, `в CHANGELOG нет раздела версии ${String(pkg.version)}`).toHaveLength(1);
    expect(mine[0]).toMatch(HEADING);
  });

  it("текущая версия стоит первым разделом журнала: свежий выпуск не прячется ниже прежних", () => {
    const first = changelog.split("\n").find((l) => l.startsWith("## "));
    expect(first?.match(HEADING)?.[1]).toBe(pkg.version);
  });

  it("каждый заголовок раздела разобран формой — ни одного вольного", () => {
    const bad = changelog.split("\n").filter((l) => l.startsWith("## ") && !HEADING.test(l));
    expect(bad).toEqual([]);
  });

  it("номера разделов не повторяются: два раздела одной версии означают два разных рассказа об одном коде", () => {
    const nums = changelog.split("\n").flatMap((l) => l.match(HEADING)?.[1] ?? []);
    expect(nums).toEqual([...new Set(nums)]);
  });
});
