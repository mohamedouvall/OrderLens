import { useEffect, useState } from "react";
import type { Order } from "./App";
import { useLocale } from "./i18n";
import { api } from "./workspace";

type Pick = {
  sku: string;
  product_name: string;
  quantity: number;
  location: string;
  available: number | null;
};

export function Preparation({ orders }: { orders: Order[] }) {
  const { tr } = useLocale();
  const [selected, setSelected] = useState<number[]>([]);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [checked, setChecked] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const eligible = orders.filter(
    (o) =>
      ["NEW", "PREPARING", "READY_TO_SHIP"].includes(o.fulfillment) &&
      ["NEW", "CONFIRMED", "PREPARING", "READY_TO_SHIP"].includes(o.status),
  );
  const chosen = eligible.filter((o) => selected.includes(o.id));
  const selection = JSON.stringify(
    chosen.map((o) => ({
      id: o.id,
      items: o.items.map((i) => [i.sku, i.quantity]),
    })),
  );
  useEffect(() => {
    const controller = new AbortController();
    setReady(false);
    setPicks([]);
    setChecked([]);
    setError("");
    const ids = (JSON.parse(selection) as { id: number }[]).map((o) => o.id);
    if (ids.length)
      api<Pick[]>("/exports/picking-list", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ids),
        signal: controller.signal,
      })
        .then((items) => {
          if (!controller.signal.aborted) {
            setPicks(items);
            setReady(true);
          }
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        });
    return () => controller.abort();
  }, [selection]);
  return (
    <details className="panel preparation">
      <summary>{tr("Picking and packing")}</summary>
      <fieldset>
        <legend>{tr("Select orders for preparation")}</legend>
        {eligible.map((o) => (
          <label key={o.id}>
            <input
              type="checkbox"
              checked={selected.includes(o.id)}
              onChange={(e) =>
                setSelected((old) =>
                  e.target.checked
                    ? [...old, o.id]
                    : old.filter((id) => id !== o.id),
                )
              }
            />
            {o.external_id}
          </label>
        ))}
      </fieldset>
      {error && <p role="alert">{tr(error)}</p>}
      {ready && (
        <div className="print-sheet">
          <h2>{tr("Picking list")}</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {["Picked", "SKU", "Product", "Quantity", "Location"].map(
                    (s) => (
                      <th key={s}>{tr(s)}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {picks.map((p) => (
                  <tr key={p.sku}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={tr("Picked") + " " + p.sku}
                        checked={checked.includes(p.sku)}
                        onChange={(e) =>
                          setChecked((old) =>
                            e.target.checked
                              ? [...old, p.sku]
                              : old.filter((s) => s !== p.sku),
                          )
                        }
                      />
                    </td>
                    <td>{p.sku}</td>
                    <td>{p.product_name}</td>
                    <td>{p.quantity}</td>
                    <td>{p.location || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h2>{tr("Packing list")}</h2>
          {chosen.map((o) => (
            <article key={o.id}>
              <strong>{o.external_id}</strong> · {o.marketplace}
              <ul>
                {o.items.map((i) => (
                  <li key={i.id}>
                    {i.quantity} × {i.sku} · {i.product_name}
                  </li>
                ))}
              </ul>
            </article>
          ))}
          <button type="button" onClick={() => window.print()}>
            {tr("Print lists")}
          </button>
        </div>
      )}
    </details>
  );
}
