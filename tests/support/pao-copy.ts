// Поиск копии ПАО, которую ядро агента везёт с собой, — **по образцу, а не по номеру версии** (кирпич ПД9.4).
//
// Почему так. Пути с номером (`agent-protocol.v1.4.0.yaml`, `AGENT-PROTOCOL.v1.4.md`) были записаны в тестах прямо, и
// при переходе ядра на копию 1.5.0 три проверки упали с `ENOENT` — то есть сломались не от расхождения правил, а от
// выпуска. Номер версии в пути — ровно тот класс, который устаревает при каждом выпуске и требует правки тестов «за
// компанию»; здесь он хотя бы краснеет, но краснеет не о том.
//
// Образец оставляет ошибку осмысленной: копий ожидается **ровно одна**. Две — ядро везёт две версии, и какую из них
// сверять, решать не тесту; ноль — копии нет вовсе. Оба случая называются словами, а не падают `ENOENT` по
// придуманному имени.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

function protocolDir(): string {
  const pkg = createRequire(import.meta.url).resolve("agentic-buyer-ref/package.json");
  return join(dirname(pkg), "docs/core/protocol");
}

function only(re: RegExp, what: string): string {
  const dir = protocolDir();
  const hits = readdirSync(dir).filter((f) => re.test(f));
  if (hits.length !== 1) throw new Error(`${what}: в ${dir} найдено ${hits.length} файлов по образцу ${re} — ожидалась ровно одна копия (${hits.join(", ")})`);
  return join(dir, hits[0]!);
}

/** Путь к копии контракта ПАО в YAML (`agent-protocol.v<версия>.yaml`). */
export function paoYamlPath(): string {
  return only(/^agent-protocol\.v\d+\.\d+\.\d+\.yaml$/, "копия контракта ПАО");
}

/** Путь к копии текста протокола (`AGENT-PROTOCOL.v<версия>.md`). */
export function paoDocPath(): string {
  return only(/^AGENT-PROTOCOL\.v\d+\.\d+\.md$/, "копия текста протокола ПАО");
}

export const readPaoYaml = (): string => readFileSync(paoYamlPath(), "utf8");
export const readPaoDoc = (): string => readFileSync(paoDocPath(), "utf8");
