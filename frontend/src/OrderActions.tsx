import { useState } from "react";
import { useLocale } from "./i18n";
import { api } from "./workspace";
import type { Order } from "./App";

export function OrderActions({
  order,
  busy,
  perform,
}: {
  order: Order;
  busy: boolean;
  perform: (action: () => Promise<unknown>) => void;
}) {
  const { tr } = useLocale();
  const [itemId, setItemId] = useState(order.items[0]?.id ?? 0);
  const [qty, setQty] = useState("1");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const stages = ["NEW", "PREPARING", "READY_TO_SHIP", "SHIPPED", "COMPLETED"];
  const next = stages[stages.indexOf(order.fulfillment) + 1];
  const terminal = [
    "SHIPPED",
    "DELIVERED",
    "RETURN_REQUESTED",
    "RETURNED",
    "CANCELLED",
  ].includes(order.status);
  const dispatched =
    ["SHIPPED", "COMPLETED"].includes(order.fulfillment) ||
    ["SHIPPED", "DELIVERED", "RETURN_REQUESTED", "RETURNED"].includes(
      order.status,
    );
  function act(path: string, method: string, body?: object) {
    setMessage("");
    perform(async () => {
      await api(path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setMessage(tr("Saved"));
    });
  }
  return (
    <section className="order-actions">
      <h3>{tr("Order actions")}</h3>
      <div className="button-group">
        {!dispatched && !terminal && (
          <button
            disabled={busy}
            onClick={() => act("/orders/" + order.id + "/reserve", "POST")}
          >
            {tr("Reserve stock")}
          </button>
        )}
        {!terminal && next && (
          <button
            disabled={busy}
            onClick={() =>
              act("/orders/" + order.id + "/fulfillment", "PATCH", {
                stage: next,
              })
            }
          >
            {tr("Move to")} {tr(next)}
          </button>
        )}
        {!dispatched && !terminal && (
          <button
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  tr("Cancel this order and release its reservation?"),
                )
              )
                act("/orders/" + order.id + "/cancel", "POST");
            }}
          >
            {tr("Cancel order")}
          </button>
        )}
      </div>
      {dispatched && order.status !== "CANCELLED" && (
        <form
          className="return-form"
          onSubmit={(e) => {
            e.preventDefault();
            act("/returns", "POST", {
              order_id: order.id,
              item_id: itemId,
              quantity: Number(qty),
              reason,
            });
          }}
        >
          <label>
            {tr("Item")}
            <select
              value={itemId}
              onChange={(e) => {
                setItemId(Number(e.target.value));
                setQty("1");
              }}
            >
              {order.items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.sku} · {i.product_name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr("Returned quantity")}
            <input
              type="number"
              min="1"
              max={order.items.find((i) => i.id === itemId)?.quantity}
              step="1"
              required
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
          </label>
          <label>
            {tr("Reason")}
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button disabled={busy}>{tr("Record return")}</button>
        </form>
      )}
      <span role="status">{message}</span>
    </section>
  );
}
