// Лента «Контроля» (К2.3б DEMO-2; Р-1391, Р-1395, Р-1396): прогоны сюжетов поверх ленты интерпретаций К1.4 — нарезка по
// меткам (К2.3а), пересчёт контролёром (К2.2) на каждой записи и по таймеру до срока, вердикт владельца, выгрузка для акта
// ACC-1. Переходит в «Контроль» пульта (П-4) без переделки. Код агента и Платформы не импортируется (Р-1246 п. 3).
//
// Вердикт (Р-1391, ответ 4; Р-1396): ставит только владелец, только после срока ожидания, фиксирует итог, при котором
// поставлен, вместе с пометкой раннего запуска. Хранится в памяти процесса — при перезапуске стенда пропадает (STATUS
// «Открыто», после MVP). Перезапуск источника (новые seq) сбрасывает прогоны и вердикты.
//
// Ранний запуск (ревью К2.3а № 2, Р-1396 п. 2): если следующий сюжет начат раньше срока ожидания предыдущего, событие
// Платформы предыдущего могло попасть в следующий прогон — оба помечаются; пометка видна у вердикта и в выгрузке. Относить
// события к прогону по идентификаторам — П-4 (STATUS «Открыто»).
import { randomUUID } from "node:crypto";
import { control, DEFAULT_WAIT_MS, faultOf, runDeadline, splitRuns, type CheckState, type ControlResult, type FaultRun } from "./control.js";
import type { FeedEvent, InterpretFeed } from "./feed.js";
import type { Interpretation } from "./interpret.js";
import type { Texts } from "./passports.js";
import { CONTROL } from "./phrases.js";
import { storyOf, type Story } from "./story.js";
// Рассказ прогона (Д15) — у каждого прогона, рядом с особым случаем.
import { runStory, type RunStory } from "./run-story.js";
import type { WireLang } from "./wire.js";

export type Decision = "accepted" | "rejected";

export interface OwnerVerdict {
  readonly decision: Decision;
  /** Когда поставлен — по часам шины. */
  readonly at: string;
  /** Итог контролёра, при котором поставлен. */
  readonly state: CheckState;
  readonly accepted: number;
  readonly total: number;
  /** Пометки раннего запуска на момент вердикта. */
  readonly early: { readonly next: boolean; readonly prev: boolean };
}

export interface RunView {
  /** Ключ прогона — seq метки начала. */
  readonly key: number;
  readonly name: string;
  readonly no?: number;
  readonly title?: Texts;
  readonly startedAt: string;
  /** Итог контролёра; нет — паспорта нет, прогон не сверяется. */
  readonly result?: ControlResult;
  /** Срок ожидания вышел: только тогда владелец ставит вердикт (Р-1391, Р-1396; ревью К2.3б № 1 — по сроку, не по итогу:
   *  «не принято» бывает и до срока, а пометка раннего запуска до срока ещё может измениться). */
  readonly closed: boolean;
  readonly early: { readonly next: boolean; readonly prev: boolean };
  readonly verdict?: OwnerVerdict;
  /** Прогон драйвера нарушителя «ПР» (`run.fault`, П-4.1а): код теста и исход; паспорта у него нет. */
  readonly fault?: FaultRun;
  /** Прогон при эмуляторе клиента «Авто» (П5 п. 3, Р-1507): пометка в акте ACC-1; на экране — П-11.5 (Р-1512). */
  readonly clientAuto?: true;
  /** Случай для показа зрителю (Г5.2): ход событий словами ленты и существенный момент. Появляется по **слову ядра** об
   *  остановке с неподтверждённым итогом (`storyOf`); срок прогона в условие не входит — пока ядро не сказало, случая
   *  нет, а сказало — срок вышел у него (находка № 9 пятого ревью: комментарий описывал снятое условие). */
  readonly story?: Story;
  /** Рассказ прогона (Д15): ход событий у **каждого** прогона, а не только у опознанного случая. Поле отдельное от
   *  `story` нарочно: `story` появляется по слову ядра и говорит о существенном моменте, а `runStory` — обо всём ходе.
   *  Сливать их значило бы показывать особый случай там, где ядро о нём не говорило; особый случай входит в рассказ своим
   *  полем (`RunStory.special`), так что на экране они не спорят. */
  readonly runStory: RunStory;
}

/** `epoch` — поколение ленты: новое при создании и при перезапуске источника (номера seq начинаются заново). Экран шлёт
 *  его с вердиктом; вердикт со страницы прежнего поколения не ложится на новый прогон с тем же номером (ревью К2.3б № 7). */
export type ControlFeedEvent = { readonly type: "runs"; readonly epoch: string; readonly runs: readonly RunView[] };

export type VerdictResult =
  | { readonly ok: true; readonly verdict: OwnerVerdict }
  | { readonly ok: false; readonly code: "STALE" | "UNKNOWN_RUN" | "NO_PASSPORT" | "WAITING" | "ALREADY_SET" };

export interface ControlFeed {
  runs(): readonly RunView[];
  epoch(): string;
  subscribe(l: (e: ControlFeedEvent) => void): () => void;
  verdict(epoch: string, key: number, decision: Decision): VerdictResult;
  /** Markdown-таблица для акта ACC-1 на языке экрана. */
  markdown(lang: WireLang): string;
  close(): void;
}

export interface ControlFeedOptions {
  /** Сейчас — по часам шины (локальный стенд — часы процесса). */
  readonly now: () => Date;
  readonly waitMs?: number;
  /** Период пересчёта по таймеру, пока у прогонов идёт срок; 0 — без таймера (тест вызывает пересчёт сам). */
  readonly tickMs?: number;
  /** Сколько молчания позволено сюжету, который ждёт конца срока поручения, мс: срок стенда с запасом (`П-1`).
   *  Передаёт тот, кто срок задаёт; прочих сюжетов не касается. */
  readonly expiryWaitMs?: number;
}

export function createControlFeed(feed: InterpretFeed, o: ControlFeedOptions): ControlFeed & { recompute(): void } {
  const waitMs = o.waitMs ?? DEFAULT_WAIT_MS;
  const items = new Map<number, Interpretation>();
  const verdicts = new Map<number, OwnerVerdict>();
  const listeners = new Set<(e: ControlFeedEvent) => void>();
  let views: RunView[] = [];
  let last = "";
  let epoch = randomUUID();

  for (const r of feed.list()) items.set(r.seq, r);

  const recompute = () => {
    const now = o.now();
    const runs = splitRuns([...items.values()]);
    const results = runs.map((r) =>
      r.passport
        ? control(r.passport, r.items, { now, startedAt: r.startedAt, waitMs, ...(o.expiryWaitMs !== undefined && { expiryWaitMs: o.expiryWaitMs }) })
        : undefined,
    );
    // Срок прогона без паспорта — по тому же правилу, что у контролёра: от последней записи, а не от метки (ревью К2.3б № 6,
    // П-4.3); прогон «ПР» длинный, и от метки пометка раннего запуска у следующего вставала ложно или не вставала.
    const deadlines = runs.map((r, i) => (results[i] ? Date.parse(results[i]!.deadline) : runDeadline(r.items, r.startedAt, waitMs)));
    views = runs.map((r, i) => {
      const deadline = deadlines[i]!;
      const next = runs[i + 1];
      const prevDeadline = i > 0 ? deadlines[i - 1] : undefined;
      const v = verdicts.get(r.startSeq);
      const fault = faultOf(r);
      const closed = now.getTime() >= deadline;
      const story = storyOf(r.items);
      return {
        ...(story && { story }),
        runStory: runStory(r),
        ...(fault && { fault }),
        ...(r.clientAuto && { clientAuto: true as const }),
        key: r.startSeq,
        name: r.name,
        ...(r.passport && { no: r.passport.no, title: r.passport.title }),
        startedAt: r.startedAt.toISOString(),
        ...(results[i] && { result: results[i] }),
        closed,
        early: { next: next !== undefined && next.startedAt.getTime() < deadline, prev: prevDeadline !== undefined && r.startedAt.getTime() < prevDeadline },
        ...(v && { verdict: v }),
      };
    });
    const json = epoch + JSON.stringify(views);
    if (json === last) return;
    last = json;
    for (const l of listeners) {
      try {
        l({ type: "runs", epoch, runs: views });
      } catch {
        // Слушатель (соединение экрана) упал — остальные получают дальше.
      }
    }
  };

  const off = feed.subscribe((e: FeedEvent) => {
    if (e.type === "item") items.set(e.item.seq, e.item);
    else if (e.type === "reset") {
      items.clear();
      verdicts.clear();
      epoch = randomUUID();
    } else return;
    recompute();
  });
  const timer = o.tickMs === 0 ? undefined : setInterval(() => recompute(), o.tickMs ?? 1000);
  timer?.unref();
  recompute();

  const L = (k: keyof typeof CONTROL, lang: WireLang) => CONTROL[k][lang];
  const cell = markdownCell;
  const faultTitle = (f: FaultRun, lang: WireLang) => `${L("fault.title", lang)} — ${f.test ?? L("fault.test.missing", lang)}`;
  const faultText = (f: FaultRun, lang: WireLang) =>
    (f.outcome ? L(`fault.outcome.${f.outcome}`, lang) : L("fault.outcome.none", lang)) + (f.code !== undefined ? ` — ${f.code}` : "");

  return {
    runs: () => views,
    epoch: () => epoch,
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    verdict(from, key, decision) {
      recompute();
      if (from !== epoch) return { ok: false, code: "STALE" };
      const v = views.find((x) => x.key === key);
      if (!v) return { ok: false, code: "UNKNOWN_RUN" };
      if (!v.result) return { ok: false, code: "NO_PASSPORT" };
      if (!v.closed) return { ok: false, code: "WAITING" };
      if (verdicts.has(key)) return { ok: false, code: "ALREADY_SET" };
      const verdict: OwnerVerdict = {
        decision,
        at: o.now().toISOString(),
        state: v.result.state,
        accepted: v.result.accepted,
        total: v.result.total,
        early: v.early,
      };
      verdicts.set(key, verdict);
      recompute();
      return { ok: true, verdict };
    },
    markdown(lang) {
      const head = (["col.no", "col.scenario", "col.started", "col.state", "col.accepted", "col.verdict", "col.notes", "col.failed"] as const).map((k) => L(k, lang));
      const rows = views.map((v) => {
        const notes = [v.clientAuto && L("client.auto", lang), v.early.next && L("early.next", lang), v.early.prev && L("early.prev", lang)].filter(Boolean).join("; ");
        // Прогон «ПР» (П-4.1а): «Нарушитель (ПР) — Н-xx» и исход по последнему шагу исхода; вердикта нет — паспорта нет.
        if (!v.result && v.fault) return [String(v.key), faultTitle(v.fault, lang), v.startedAt, faultText(v.fault, lang), "—", "—", notes || L("export.none", lang), "—"];
        if (!v.result) return [String(v.key), v.name, v.startedAt, L("no.passport", lang), "—", "—", notes || L("export.none", lang), "—"];
        const r = v.result;
        const failed = r.items
          .filter((i) => i.state !== "accepted")
          .map((i) => `${i.what[lang]} — ${L(`state.${i.state}`, lang)}${i.reasons.length ? ` (${i.reasons.map((x) => L(`reason.${x}`, lang)).join(", ")})` : ""}`)
          .join("; ");
        const verdict = v.verdict
          ? `${L(v.verdict.decision === "accepted" ? "verdict.accepted" : "verdict.rejected", lang)}, ${v.verdict.at} — ${L("verdict.at", lang)} ${L("q.open", lang)}${L(`state.${v.verdict.state}`, lang)}${L("q.close", lang)}, ${v.verdict.accepted} ${L("of", lang)} ${v.verdict.total}`
          : L("export.no_verdict", lang);
        return [String(v.key), v.title![lang], v.startedAt, L(`state.${r.state}`, lang), `${r.accepted} ${L("of", lang)} ${r.total}`, verdict, notes || L("export.none", lang), failed || L("export.none", lang)];
      });
      return [
        `# ${L("export.title", lang)}`,
        "",
        `| ${head.join(" | ")} |`,
        `|${head.map(() => "---").join("|")}|`,
        ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`),
        "",
      ].join("\n");
    },
    close() {
      off();
      if (timer) clearInterval(timer);
      listeners.clear();
    },
    recompute,
  };
}

/** Ячейка Markdown-таблицы выгрузки для акта ACC-1 (К2.3в; находка CodeQL `js/incomplete-sanitization` на PR #7):
 *  сначала «\» — иначе «\|» из входа стал бы «\\|», то есть экранированная косая и настоящий разделитель колонки; затем «|»;
 *  прочая разметка Markdown «` [ ] * _» — обратной косой (П-4.3, ревью К2.3в № 2); перевод строки — пробел; затем «&»
 *  (первым из сущностей), «<», «>» — чтобы HTML в акте не отрисовывался. Автоссылки GFM и «~~» не нейтрализуются — STATUS
 *  «Открыто» (ревью П-4.3 № 3). */
export function markdownCell(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    // Прочая разметка Markdown — текстом: имя прогона из метки шины не станет ссылкой или выделением (ревью К2.3в № 2, П-4.3).
    .replace(/[`[\]*_]/g, (c) => "\\" + c)
    .replace(/[\r\n]+/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
