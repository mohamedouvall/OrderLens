import { useState } from "react";
import groups from "./practiceScenarios.json";
import { useLocale } from "./i18n";
import { apiRoot } from "./workspace";

export type PracticeScenario = (typeof groups)[number]["scenarios"][number];
const scenarios = groups.flatMap((group) => group.scenarios);
const number = (scenario: PracticeScenario) =>
  String(scenario.id).padStart(3, "0");

export function PracticeHint({
  scenario,
  dismiss,
}: {
  scenario: PracticeScenario;
  dismiss: () => void;
}) {
  const { locale } = useLocale();
  const turkish = locale === "tr-TR";
  const copy = scenario[turkish ? "tr" : "en"];
  return (
    <aside
      className="practice-hint"
      aria-label={turkish ? "Etkin senaryo" : "Active scenario"}
    >
      <div className="panel-head">
        <strong>
          {number(scenario)} · {copy.title}
        </strong>
        <button type="button" onClick={dismiss}>
          {turkish ? "Kılavuzu gizle" : "Hide guide"}
        </button>
      </div>
      <p>{copy.action}</p>
      <p>
        <strong>{turkish ? "Beklenen sonuç" : "Expected result"}</strong> ·{" "}
        {copy.check}
      </p>
    </aside>
  );
}

type Props = {
  choice: number;
  choose: (id: number) => void;
  start: (scenario: PracticeScenario) => void;
  reset: () => void;
  busy: boolean;
};

export function PracticeGuide({ choice, choose, start, reset, busy }: Props) {
  const { tr, locale } = useLocale();
  const lang = locale === "tr-TR" ? "tr" : "en";
  const turkish = lang === "tr";
  const [query, setQuery] = useState("");
  const group =
    groups.find((g) => g.scenarios.some((s) => s.id === choice)) ?? groups[0];
  function search(value: string) {
    const term = value.trim();
    return scenarios.filter((s) => {
      const text = [
        number(s),
        s[lang].title,
        s[lang].action,
        s[lang].check,
        s.start,
        tr(s.start),
      ].join(" ");
      return (
        text
          .toLocaleLowerCase(locale)
          .includes(term.toLocaleLowerCase(locale)) ||
        text.toLowerCase().includes(term.toLowerCase())
      );
    });
  }
  const results = query.trim() ? search(query) : group.scenarios;
  const selected = results.find((s) => s.id === choice) ?? results[0];
  const index = results.indexOf(selected);
  return (
    <details className="practice-guide panel">
      <summary>
        {tr("Practice scenarios")} ({scenarios.length})
      </summary>
      <p>
        {turkish
          ? "Her senaryo başlangıç verileriyle tek başına uygulanabilir. Önceki denemeler aynı kayıtları değiştirdiyse aşağıdaki sıfırlama düğmesiyle deneme alanını geri yükleyebilirsiniz."
          : "Each scenario starts from the original practice data. If an earlier exercise changed the same records, use Reset practice data below to restore the starting point."}
      </p>
      <div className="guide-controls">
        <label>
          {turkish ? "Senaryo ara" : "Search scenarios"}
          <input
            type="search"
            value={query}
            onChange={(e) => {
              const value = e.target.value;
              setQuery(value);
              if (value.trim()) {
                const found = search(value);
                if (found.length && !found.some((s) => s.id === choice))
                  choose(found[0].id);
              }
            }}
          />
        </label>
        <label>
          {turkish ? "Konu" : "Topic"}
          <select
            aria-label={turkish ? "Konu" : "Topic"}
            value={query.trim() ? "" : group.en}
            onChange={(e) => {
              const target = groups.find((g) => g.en === e.target.value);
              if (target) {
                setQuery("");
                choose(target.scenarios[0].id);
              }
            }}
          >
            {query.trim() && (
              <option value="">
                {turkish ? "Tüm konularda arama" : "Searching all topics"}
              </option>
            )}
            {groups.map((g) => (
              <option value={g.en} key={g.en}>
                {g[lang]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {turkish ? "Senaryo" : "Scenario"}
          <select
            aria-label={turkish ? "Senaryo" : "Scenario"}
            disabled={!results.length}
            value={selected?.id ?? ""}
            onChange={(e) => choose(Number(e.target.value))}
          >
            {!results.length && <option value="">—</option>}
            {results.map((s) => (
              <option value={s.id} key={s.id}>
                {number(s)} · {s[lang].title}
              </option>
            ))}
          </select>
        </label>
      </div>
      {selected ? (
        <article className="scenario-detail">
          <h3>
            {number(selected)} · {selected[lang].title}
          </h3>
          <p>{selected[lang].action}</p>
          <p>
            <strong>{turkish ? "Beklenen sonuç" : "Expected result"}</strong> ·{" "}
            {selected[lang].check}
          </p>
          <div className="button-group">
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={(event) => {
                if (selected.start === "Overview") {
                  const library = event.currentTarget.closest("details");
                  if (library) library.open = false;
                }
                start(selected);
              }}
            >
              {selected.start.startsWith("LAB-") ||
              selected.start.startsWith("SAMPLE-")
                ? selected.start
                : tr(selected.start)}{" "}
              →
            </button>
            <button
              type="button"
              disabled={index <= 0}
              onClick={() => choose(results[index - 1].id)}
            >
              {tr("Previous")}
            </button>
            <button
              type="button"
              disabled={index + 1 >= results.length}
              onClick={() => choose(results[index + 1].id)}
            >
              {tr("Next")}
            </button>
          </div>
        </article>
      ) : (
        <p role="status">
          {turkish
            ? "Eşleşen senaryo yok. Başka bir sözcük veya senaryo numarası deneyin."
            : "No matching scenarios. Try a different word or scenario number."}
        </p>
      )}
      <h3>{tr("Import rehearsal")}</h3>
      <div className="button-group">
        <a href={apiRoot + "/practice/sample?format=csv"} download>
          CSV
        </a>
        <a href={apiRoot + "/practice/sample?format=xlsx"} download>
          XLSX
        </a>
        <button type="button" disabled={busy} onClick={reset}>
          {tr("Reset practice data")}
        </button>
      </div>
    </details>
  );
}
