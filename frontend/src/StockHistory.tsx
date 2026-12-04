import { useEffect, useState } from "react";
import { api, apiRoot } from "./workspace";
import { useLocale } from "./i18n";

type Movement = {
  id: number;
  sku: string;
  kind: string;
  quantity: number;
  created_at: string;
};
export function StockHistory({
  revision,
  archived,
}: {
  revision: number;
  archived: boolean;
}) {
  const { tr, locale } = useLocale();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Movement[]>([]);
  const [sku, setSku] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    setError("");
    api<Movement[]>("/inventory/movements", { signal: abort.signal })
      .then(setRows)
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [open, revision]);
  return (
    <details
      className="panel stock-history"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>{tr("Stock movements")}</summary>
      <div className="history-tools">
        <label>
          {tr("Search SKU")}
          <input value={sku} onChange={(e) => setSku(e.target.value)} />
        </label>
        <a
          href={apiRoot + "/exports/inventory?format=csv&archived=" + archived}
        >
          {tr("Inventory CSV")}
        </a>
        <a
          href={apiRoot + "/exports/inventory?format=xlsx&archived=" + archived}
        >
          {tr("Inventory XLSX")}
        </a>
      </div>
      {error && <p role="alert">{tr(error)}</p>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {["Date", "SKU", "Movement", "Quantity"].map((key) => (
                <th key={key}>{tr(key)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((r) => r.sku.toLowerCase().includes(sku.toLowerCase()))
              .map((r) => (
                <tr key={r.id}>
                  <td>{new Date(r.created_at).toLocaleString(locale)}</td>
                  <td>{r.sku}</td>
                  <td>{tr(r.kind)}</td>
                  <td>{r.quantity}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
