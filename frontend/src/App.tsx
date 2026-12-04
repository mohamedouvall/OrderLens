import {
  api,
  apiRoot,
  practice,
  practiceClosedKey,
  practiceIsClosed,
  updateKey,
} from "./workspace";
import {
  PracticeGuide,
  PracticeHint,
  type PracticeScenario,
} from "./PracticeGuide";
import { OrderActions } from "./OrderActions";
import { Preparation } from "./Preparation";
import { StockHistory } from "./StockHistory";
import { useEffect, useState } from "react";
import { LanguageContext, useLocale } from "./i18n";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  LayoutDashboard,
  ShoppingBag,
  Columns3,
  Truck,
  Boxes,
  RotateCcw,
  ChartNoAxesCombined,
  FileUp,
  Settings,
  Info,
  Search,
  Download,
  ChevronRight,
  Plus,
  AlertTriangle,
} from "lucide-react";

export type Order = {
  id: number;
  marketplace: string;
  store: string;
  external_id: string;
  ordered_at: string;
  status: string;
  source_status: string;
  fulfillment: string;
  currency: string;
  total_minor: number;
  shipping_deadline: string;
  shipping_provider: string;
  tracking_number: string;
  notes: string;
  items: {
    id: number;
    sku: string;
    product_name: string;
    quantity: number;
    unit_price_minor: number;
  }[];
};
type Inv = {
  archived: boolean;
  id: number;
  sku: string;
  product_name: string;
  category: string;
  location: string;
  on_hand: number;
  reserved: number;
  minimum: number;
  available: number;
};
type Summary = {
  total_orders: number;
  preparing: number;
  awaiting_shipment: number;
  overdue: number;
  delivered: number;
  cancelled: number;
  returned: number;
  unknown: number;
  low_stock: number;
  money: Record<
    string,
    { gross: number; cancelled: number; completed: number }
  >;
  marketplaces: Record<string, number>;
  over_time: Record<string, number>;
};
const nav = [
  ["Overview", LayoutDashboard],
  ["Orders", ShoppingBag],
  ["Fulfillment", Columns3],
  ["Shipping", Truck],
  ["Inventory", Boxes],
  ["Returns", RotateCcw],
  ["Analytics", ChartNoAxesCombined],
  ["Import / Export", FileUp],
  ["Settings", Settings],
  ["About", Info],
] as const;
const labels = {
  en: {
    subtitle: "Every order. Every marketplace. One dashboard.",
    search: "Search order ID or SKU",
    import: "Import orders",
    recent: "Recent orders",
    alerts: "Operational alerts",
  },
  tr: {
    subtitle: "Tüm siparişler. Tüm pazaryerleri. Tek panel.",
    search: "Sipariş numarası veya SKU ara",
    import: "Siparişleri içe aktar",
    recent: "Son siparişler",
    alerts: "Operasyon uyarıları",
  },
};
export function App() {
  const [practiceClosed, setPracticeClosed] = useState(practiceIsClosed);
  const [showArchived, setShowArchived] = useState(false);
  function closePractice() {
    localStorage.setItem(practiceClosedKey, "1");
    setPracticeClosed(true);
    if (practice) window.location.replace("?");
  }
  useEffect(() => {
    function sync() {
      const closed = practiceIsClosed();
      setPracticeClosed(closed);
      if (practice && closed) window.location.replace("?");
    }
    function storage(e: StorageEvent) {
      if (e.key === practiceClosedKey || e.key === null) sync();
    }
    window.addEventListener("storage", storage);
    window.addEventListener("pageshow", sync);
    return () => {
      window.removeEventListener("storage", storage);
      window.removeEventListener("pageshow", sync);
    };
  }, []);
  const [guideChoice, setGuideChoice] = useState(1);
  const [activeScenario, setActiveScenario] = useState<PracticeScenario | null>(
    null,
  );
  const [page, setPage] = useState("Overview"),
    [lang, setLang] = useState<"en" | "tr">(
      typeof localStorage !== "undefined" &&
        localStorage.getItem("orderlens-lang") === "tr"
        ? "tr"
        : "en",
    ),
    [summary, setSummary] = useState<Summary | null>(null),
    [orders, setOrders] = useState<Order[]>([]),
    [total, setTotal] = useState(0),
    [inventory, setInventory] = useState<Inv[]>([]),
    [returns, setReturns] = useState<
      {
        id: number;
        order_id: number;
        item_id: number;
        external_order_id: string;
        sku: string;
        quantity: number;
        reason: string;
        status: string;
      }[]
    >([]),
    [imports, setImports] = useState<
      {
        id: number;
        filename: string;
        created_at: string;
        marketplace: string;
        store: string;
        skipped_orders: number;
        new_orders: number;
        updated_orders: number;
        duplicate_orders: number;
        rejected_rows: number;
      }[]
    >([]),
    [alerts, setAlerts] = useState<{ message: string; href: string }[]>([]),
    [selected, setSelected] = useState<Order | null>(null),
    [q, setQ] = useState(""),
    [marketplace, setMarketplace] = useState(""),
    [status, setStatus] = useState(""),
    [pageNo, setPageNo] = useState(1),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState<Order[]>([]),
    [recent, setRecent] = useState<Order[]>([]),
    [lowOnly, setLowOnly] = useState(false),
    [lateOnly, setLateOnly] = useState(false);
  const [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState<{
      columns: string[];
      mapping: Record<string, string>;
      rows: Record<string, string>[];
      row_count: number;
      valid_rows?: number;
      order_counts?: { new: number; changed: number; duplicate: number };
      proposed_updates?: { order_id: string; fields: string[] }[];
      errors?: { row: number; reasons: string[] }[];
    } | null>(null),
    [mapping, setMapping] = useState<Record<string, string>>({}),
    [store, setStore] = useState(practice ? "Practice" : "default"),
    [importMarket, setImportMarket] = useState("Trendyol"),
    [updateExisting, setUpdateExisting] = useState(false),
    [result, setResult] = useState<{
      new_orders: number;
      updated_orders: number;
      skipped_orders: number;
      duplicate_orders: number;
      rejected_rows: number;
      errors: { row: number; reasons: string[] }[];
    } | null>(null);
  const { tr, currency, date, locale } = useLocale(lang);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const [revision, setRevision] = useState(0);
  const [resetVersion, setResetVersion] = useState(0);
  const [orderFilters, setOrderFilters] = useState({
    start: "",
    end: "",
    fulfillment: "",
    sort: "newest",
  });
  const orderQuery = new URLSearchParams({
    q,
    marketplace,
    status,
    ...orderFilters,
  }).toString();
  function changeFilter(key: keyof typeof orderFilters, value: string) {
    setOrderFilters((previous) => ({ ...previous, [key]: value }));
    setPageNo(1);
  }
  function clearFilters() {
    setQ("");
    setMarketplace("");
    setStatus("");
    setPageNo(1);
    setOrderFilters({ start: "", end: "", fulfillment: "", sort: "newest" });
  }
  const filtered = Boolean(
    q ||
    marketplace ||
    status ||
    orderFilters.start ||
    orderFilters.end ||
    orderFilters.fulfillment,
  );
  const selectedId = selected?.id;
  useEffect(() => {
    const abort = new AbortController();
    let latest = 0;
    function remote(event: StorageEvent) {
      if (event.key !== updateKey || !event.newValue) return;
      const change = ++latest;
      setRevision((n) => n + 1);
      if (JSON.parse(event.newValue).path === "/practice/reset") {
        setActiveScenario(null);
        setImportMarket("Trendyol");
        setStore("Practice");
        setUpdateExisting(false);
        setSelected(null);
        setPreview(null);
        setResult(null);
        setFile(null);
        setMapping({});
        setResetVersion((n) => n + 1);
        return;
      }
      if (selectedId)
        api<Order>("/orders/" + selectedId, { signal: abort.signal })
          .then((order) => {
            if (change === latest && !abort.signal.aborted)
              setSelected((current) =>
                current?.id === order.id ? order : current,
              );
          })
          .catch((e) => {
            if (!abort.signal.aborted) setError(e.message);
          });
    }
    window.addEventListener("storage", remote);
    return () => {
      abort.abort();
      window.removeEventListener("storage", remote);
    };
  }, [selectedId]);
  const refresh = () => {
    let active = true;
    const controller = new AbortController();
    const opts = { signal: controller.signal };
    const fail = (e: Error) => {
      if (active) setError(e.message);
    };
    api<Order[]>("/shipments", opts).then(setQueue).catch(fail);
    api<{ items: Order[] }>("/orders?size=6", opts)
      .then((d) => setRecent(d.items))
      .catch(fail);
    api<Summary>("/analytics/summary", opts).then(setSummary).catch(fail);
    api<{ items: Order[]; total: number }>(
      `/orders?${orderQuery}&page=${pageNo}`,
      opts,
    )
      .then((d) => {
        setOrders(d.items);
        setTotal(d.total);
      })
      .catch(fail);
    api<Inv[]>("/inventory?archived=" + showArchived, opts)
      .then(setInventory)
      .catch(fail);
    api<typeof returns>("/returns", opts).then(setReturns).catch(fail);
    api<typeof imports>("/imports", opts).then(setImports).catch(fail);
    api<typeof alerts>("/assistant", opts).then(setAlerts).catch(fail);
    return () => {
      active = false;
      controller.abort();
    };
  };
  useEffect(refresh, [orderQuery, pageNo, revision, showArchived]);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      setRevision((n) => n + 1);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const patch = async (id: number, body: object) => {
    const updated = await api<Order>(`/orders/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setSelected((current) => (current?.id === id ? updated : current));
  };
  const move = async (o: Order, stage: string) =>
    run(async () => {
      await api(`/orders/${o.id}/fulfillment`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage }),
      });
    });
  const fields = [
    "order_id",
    "order_date",
    "order_status",
    "order_item_id",
    "sku",
    "product_name",
    "quantity",
    "unit_price",
    "currency",
    "order_total",
    "customer_name",
    "shipping_address",
    "shipping_provider",
    "tracking_number",
    "shipping_deadline",
  ];
  const previewFile = () => {
    if (!file) return;
    run(async () => {
      const fd = new FormData();
      fd.append("file", file);
      const p = await api<typeof preview>("/imports/preview", {
        method: "POST",
        body: fd,
      });
      setPreview(p);
      setMapping(p!.mapping);
      setResult(null);
    });
  };
  const validateFile = () => {
    if (!file) return;
    run(async () => {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mapping", JSON.stringify(mapping));
      fd.append("marketplace", importMarket);
      fd.append("store", store);
      setPreview(
        await api<typeof preview>("/imports/preview", {
          method: "POST",
          body: fd,
        }),
      );
    });
  };
  const confirm = () => {
    if (!file) return;
    run(async () => {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("marketplace", importMarket);
      fd.append("store", store);
      fd.append("mapping", JSON.stringify(mapping));
      fd.append("update_existing", String(updateExisting));
      setResult(
        await api<typeof result>("/imports/confirm", {
          method: "POST",
          body: fd,
        }),
      );
    });
  };
  function downloadErrors(errors: { row: number; reasons: string[] }[]) {
    const rows = errors.map((error) => ({
      ...error,
      reasons: error.reasons.map(tr),
    }));
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "import-errors.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const exportOrders = (format: string) => {
    const params = new URLSearchParams(page === "Orders" ? orderQuery : "");
    params.set("format", format);
    window.open(apiRoot + "/exports/orders?" + params, "_blank");
  };

  const t = labels[lang];
  return (
    <LanguageContext.Provider value={lang}>
      <div className="shell">
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-mark">
              O<span>◉</span>
            </div>
            <div>
              <strong>OrderLens</strong>
              <small>{tr("OPERATIONS HUB")}</small>
            </div>
          </div>
          <nav>
            {nav.map(([name, Icon]) => (
              <button
                key={name}
                aria-label={tr(name)}
                title={tr(name)}
                className={page === name ? "active" : ""}
                onClick={() => {
                  setPage(name);
                  setSelected(null);
                  setLowOnly(false);
                  setLateOnly(false);
                }}
              >
                <Icon size={18} />
                <span>{tr(name)}</span>
              </button>
            ))}
          </nav>
          <div className="side-bottom">
            <div className="local-dot" /> {tr("Local workspace")}{" "}
            <small>{tr("Private · On this device")}</small>
          </div>
        </aside>
        <main>
          <header className="topbar">
            <div>
              <div className="eyebrow">
                {tr(practice ? "Practice workspace" : "My workspace")} /{" "}
                {tr(page).toLocaleUpperCase(locale)}
              </div>
              <h1>{tr(page)}</h1>
              <p>
                {page === "Overview"
                  ? t.subtitle
                  : tr("Manage your marketplace operations in one place.")}
              </p>
            </div>
            <div className="top-actions">
              {practice ? (
                <button className="workspace-switch" onClick={closePractice}>
                  {tr("Close practice workspace")}
                </button>
              ) : (
                !practiceClosed && (
                  <a className="workspace-switch" href="?workspace=practice">
                    {tr("Open practice workspace")}
                  </a>
                )
              )}
              <select
                aria-label={tr("Language")}
                value={lang}
                onChange={(e) => {
                  setLang(e.target.value as "en" | "tr");
                  localStorage.setItem("orderlens-lang", e.target.value);
                }}
              >
                <option value="en">EN</option>
                <option value="tr">TR</option>
              </select>
              <button
                className="primary"
                onClick={() => setPage("Import / Export")}
              >
                <Plus size={16} />
                {t.import}
              </button>
            </div>
          </header>
          {error && !selected && (
            <div className="error" role="alert">
              {tr(error)}
              <button onClick={() => setError("")}>×</button>
            </div>
          )}
          {practice && page === "Overview" && (
            <PracticeGuide
              busy={busy}
              choice={guideChoice}
              choose={setGuideChoice}
              start={(scenario) => {
                const key = scenario.start;
                setActiveScenario(scenario);
                if (nav.some(([name]) => name === key)) {
                  clearFilters();
                  setLateOnly(false);
                  setLowOnly(false);
                  setSelected(null);
                  setPage(key);
                  return;
                }
                run(async () => {
                  const matches = await api<{ items: Order[] }>(
                    "/orders?q=" + encodeURIComponent(key),
                  );
                  const order = matches.items.find(
                    (o) => o.external_id === key,
                  );
                  if (order)
                    setSelected(await api<Order>("/orders/" + order.id));
                  else
                    throw new Error(
                      tr(
                        "Practice order unavailable. Restore practice data and try again.",
                      ),
                    );
                });
              }}
              reset={() => {
                if (
                  window.confirm(
                    tr(
                      "Restore the practice starting data and discard practice edits?",
                    ),
                  )
                )
                  run(async () => {
                    await api("/practice/reset", { method: "POST" });
                    setActiveScenario(null);
                    setImportMarket("Trendyol");
                    setStore("Practice");
                    setUpdateExisting(false);
                    setSelected(null);
                    setFile(null);
                    setPreview(null);
                    setResult(null);
                    setMapping({});
                    clearFilters();
                  });
              }}
            />
          )}
          {practice && activeScenario && !selected && (
            <PracticeHint
              scenario={activeScenario}
              dismiss={() => setActiveScenario(null)}
            />
          )}
          {page === "Overview" && (
            <>
              <section className="metrics">
                <Metric
                  label={tr("Total orders")}
                  value={summary?.total_orders ?? 0}
                  detail={tr("Across all sources")}
                />
                <Metric
                  label={tr("Needs preparation")}
                  value={summary?.preparing ?? 0}
                  detail={tr("New and in progress")}
                />
                <Metric
                  label={tr("Awaiting shipment")}
                  value={summary?.awaiting_shipment ?? 0}
                  detail={tr("Ready to dispatch")}
                />
                <Metric
                  label={tr("Overdue")}
                  value={summary?.overdue ?? 0}
                  detail={tr("Past imported deadline")}
                  danger
                />
              </section>
              <div className="grid-two">
                <section className="panel chart">
                  <div className="panel-head">
                    <div>
                      <h2>{tr("Orders over time")}</h2>
                      <p>{tr("Imported order dates")}</p>
                    </div>
                  </div>
                  {summary && Object.keys(summary.over_time).length ? (
                    <ResponsiveContainer width="100%" height={250}>
                      <AreaChart
                        data={Object.entries(summary.over_time)
                          .sort()
                          .map(([date, count]) => ({ date, count }))}
                      >
                        <defs>
                          <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                            <stop
                              offset="0%"
                              stopColor="#4f46e5"
                              stopOpacity={0.22}
                            />
                            <stop
                              offset="100%"
                              stopColor="#4f46e5"
                              stopOpacity={0}
                            />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke="#eef0f4" vertical={false} />
                        <XAxis
                          tickFormatter={date}
                          dataKey="date"
                          tick={{ fontSize: 11 }}
                        />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip labelFormatter={(v) => date(String(v))} />
                        <Area
                          isAnimationActive={false}
                          name={tr("Order count")}
                          type="monotone"
                          dataKey="count"
                          stroke="#4f46e5"
                          fill="url(#fill)"
                          strokeWidth={2}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : (
                    <Empty text={tr("Import orders to see the trend.")} />
                  )}
                </section>
                <section className="panel">
                  <div className="panel-head">
                    <div>
                      <h2>{t.alerts}</h2>
                      <p>{tr("Based on your local records")}</p>
                    </div>
                  </div>
                  {alerts.length ? (
                    alerts.map((a, i) => (
                      <button
                        className="alert-row"
                        key={i}
                        onClick={() => {
                          setQ("");
                          setOrderFilters({
                            start: "",
                            end: "",
                            fulfillment: "",
                            sort: "newest",
                          });
                          setMarketplace("");
                          setPageNo(1);
                          setStatus(
                            a.href.includes("UNKNOWN") ? "UNKNOWN" : "",
                          );
                          setLateOnly(a.href.includes("shipping"));
                          setLowOnly(a.href.includes("inventory"));
                          setShowArchived(false);
                          setPage(
                            a.href.includes("inventory")
                              ? "Inventory"
                              : a.href.includes("shipping")
                                ? "Shipping"
                                : "Orders",
                          );
                        }}
                      >
                        <AlertTriangle size={18} />
                        <span>{tr(a.message)}</span>
                        <ChevronRight size={16} />
                      </button>
                    ))
                  ) : (
                    <Empty text={tr("No operational alerts right now.")} />
                  )}
                  <div className="divider" />
                  <h3>{tr("Marketplace mix")}</h3>
                  {Object.entries(summary?.marketplaces || {}).map(([m, n]) => (
                    <div className="mix" key={m}>
                      <span>{tr(m)}</span>
                      <strong>{n}</strong>
                    </div>
                  ))}
                </section>
              </div>
              <section className="panel">
                <div className="panel-head">
                  <div>
                    <h2>{t.recent}</h2>
                    <p>{tr("Latest imported activity")}</p>
                  </div>
                  <button
                    className="text-button"
                    onClick={() => setPage("Orders")}
                  >
                    {tr("View all")} <ChevronRight size={15} />
                  </button>
                </div>
                <OrderTable
                  orders={recent}
                  onOpen={(o) =>
                    run(async () =>
                      setSelected(await api<Order>(`/orders/${o.id}`)),
                    )
                  }
                />
              </section>
            </>
          )}
          {page === "Orders" && (
            <section className="panel orders-panel">
              <div className="panel-head">
                <div>
                  <h2>{tr("All orders")}</h2>
                  <p>
                    {total} {tr("orders across your marketplaces")}
                  </p>
                </div>
                <div className="button-group">
                  {(filtered || orderFilters.sort !== "newest") && (
                    <button onClick={clearFilters}>
                      {tr("Clear filters")}
                    </button>
                  )}
                  <button onClick={() => exportOrders("csv")}>
                    <Download size={15} /> CSV
                  </button>
                  <button onClick={() => exportOrders("xlsx")}>
                    <Download size={15} /> XLSX
                  </button>
                </div>
              </div>
              <div className="order-toolbar">
                <label className="search-field">
                  {tr("Search")}
                  <span className="search-input">
                    <Search size={16} />
                    <input
                      placeholder={t.search}
                      value={q}
                      onChange={(e) => {
                        setQ(e.target.value);
                        setPageNo(1);
                      }}
                    />
                  </span>
                </label>
                <label>
                  {tr("Marketplace")}
                  <select
                    aria-label={tr("Marketplace filter")}
                    value={marketplace}
                    onChange={(e) => {
                      setMarketplace(e.target.value);
                      setPageNo(1);
                    }}
                  >
                    <option value="">{tr("All marketplaces")}</option>
                    {[
                      "Trendyol",
                      "Hepsiburada",
                      "Amazon",
                      "n11",
                      "Independent store",
                      "Custom",
                    ].map((x) => (
                      <option key={x} value={x}>
                        {tr(x)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {tr("Status")}
                  <select
                    aria-label={tr("Status filter")}
                    value={status}
                    onChange={(e) => {
                      setStatus(e.target.value);
                      setPageNo(1);
                    }}
                  >
                    <option value="">{tr("All statuses")}</option>
                    {[
                      "NEW",
                      "CONFIRMED",
                      "PREPARING",
                      "READY_TO_SHIP",
                      "SHIPPED",
                      "DELIVERED",
                      "CANCELLED",
                      "RETURN_REQUESTED",
                      "RETURNED",
                      "UNKNOWN",
                    ].map((x) => (
                      <option key={x} value={x}>
                        {tr(x)}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  {tr("From date")}
                  <input
                    type="date"
                    max={orderFilters.end}
                    value={orderFilters.start}
                    onChange={(e) => changeFilter("start", e.target.value)}
                  />
                </label>
                <label>
                  {tr("Through date")}
                  <input
                    type="date"
                    min={orderFilters.start}
                    value={orderFilters.end}
                    onChange={(e) => changeFilter("end", e.target.value)}
                  />
                </label>
                <label>
                  {tr("Fulfillment")}
                  <select
                    value={orderFilters.fulfillment}
                    onChange={(e) =>
                      changeFilter("fulfillment", e.target.value)
                    }
                  >
                    <option value="">{tr("All stages")}</option>
                    {[
                      "NEW",
                      "PREPARING",
                      "READY_TO_SHIP",
                      "SHIPPED",
                      "COMPLETED",
                    ].map((stage) => (
                      <option key={stage} value={stage}>
                        {tr(stage)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {tr("Sort by")}
                  <select
                    value={orderFilters.sort}
                    onChange={(e) => changeFilter("sort", e.target.value)}
                  >
                    {Object.entries({
                      newest: "Newest first",
                      oldest: "Oldest first",
                      deadline: "Shipping deadline",
                      value: "Highest order value",
                    }).map(([key, label]) => (
                      <option key={key} value={key}>
                        {tr(label)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <OrderTable
                orders={orders}
                filtered={filtered}
                onOpen={(o) =>
                  run(async () =>
                    setSelected(await api<Order>(`/orders/${o.id}`)),
                  )
                }
              />
              <div className="pager">
                <button
                  disabled={pageNo === 1}
                  onClick={() => setPageNo(pageNo - 1)}
                >
                  {tr("Previous")}
                </button>
                <span>
                  {tr("Page")} {pageNo} {tr("of")}{" "}
                  {Math.max(1, Math.ceil(total / 25))}
                </span>
                <button
                  disabled={pageNo * 25 >= total}
                  onClick={() => setPageNo(pageNo + 1)}
                >
                  {tr("Next")}
                </button>
              </div>
            </section>
          )}
          {page === "Fulfillment" && (
            <Preparation key={resetVersion} orders={queue} />
          )}
          {page === "Fulfillment" && (
            <div className="board">
              {[
                "NEW",
                "PREPARING",
                "READY_TO_SHIP",
                "SHIPPED",
                "COMPLETED",
              ].map((stage, j) => (
                <section className="lane" key={stage}>
                  <div className="lane-head">
                    <strong>{tr(stage).replaceAll("_", " ")}</strong>
                    <span>
                      {
                        queue.filter(
                          (o) =>
                            !["SHIPPED", "DELIVERED"].includes(o.status) &&
                            o.fulfillment === stage,
                        ).length
                      }
                    </span>
                  </div>
                  {queue
                    .filter(
                      (o) =>
                        !["SHIPPED", "DELIVERED"].includes(o.status) &&
                        o.fulfillment === stage,
                    )
                    .map((o) => (
                      <article className="task" key={o.id}>
                        <div className="task-top">
                          <span className="badge market">
                            {tr(o.marketplace)}
                          </span>
                          <span>{date(o.ordered_at)}</span>
                        </div>
                        <strong>{o.external_id}</strong>
                        <p>
                          {o.items.reduce((n, i) => n + i.quantity, 0)}{" "}
                          {tr("items ·")} {currency(o.total_minor, o.currency)}
                        </p>
                        <small>
                          {tr("Deadline:")} {date(o.shipping_deadline)}
                        </small>
                        {j < 4 && (
                          <button
                            disabled={busy}
                            onClick={() =>
                              move(
                                o,
                                [
                                  "PREPARING",
                                  "READY_TO_SHIP",
                                  "SHIPPED",
                                  "COMPLETED",
                                ][j],
                              )
                            }
                          >
                            {tr("Move to")}{" "}
                            {tr(
                              ["Preparing", "Ready", "Shipped", "Completed"][j],
                            )}{" "}
                            →
                          </button>
                        )}
                      </article>
                    ))}
                </section>
              ))}
            </div>
          )}
          {page === "Shipping" && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>{tr("Shipping desk")}</h2>
                  <p>{tr("Deadlines and tracking are maintained locally")}</p>
                </div>
              </div>
              <OrderTable
                orders={queue.filter(
                  (o) =>
                    !lateOnly ||
                    (o.shipping_deadline &&
                      o.shipping_deadline <
                        new Date().toISOString().slice(0, 10) &&
                      !["SHIPPED", "DELIVERED"].includes(o.status) &&
                      !["SHIPPED", "COMPLETED"].includes(o.fulfillment)),
                )}
                onOpen={(o) =>
                  run(async () =>
                    setSelected(await api<Order>(`/orders/${o.id}`)),
                  )
                }
              />
            </section>
          )}
          {page === "Inventory" && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>{tr("Inventory")}</h2>
                  <p>{tr("Local estimates based on recorded movements")}</p>
                </div>
                <button
                  onClick={() => {
                    const sku = prompt("SKU");
                    if (!sku) return;
                    const product_name = prompt(tr("Product name")) || "";
                    const on_hand = Number(prompt(tr("On-hand quantity")) || 0);
                    run(() =>
                      api("/inventory", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ sku, product_name, on_hand }),
                      }),
                    );
                  }}
                >
                  <Plus size={15} /> {tr("Add SKU")}
                </button>
              </div>
              <label className="stock-view">
                {tr("Stock cards")}
                <select
                  value={showArchived ? "archived" : "active"}
                  onChange={(e) => {
                    setLowOnly(false);
                    setShowArchived(e.target.value === "archived");
                  }}
                >
                  <option value="active">{tr("Active items")}</option>
                  <option value="archived">{tr("Archived items")}</option>
                </select>
              </label>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>{tr("Product")}</th>
                      <th>{tr("Location")}</th>
                      <th>{tr("On hand")}</th>
                      <th>{tr("Reserved")}</th>
                      <th>{tr("Available")}</th>
                      <th>{tr("Minimum")}</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {inventory
                      .filter(
                        (i) =>
                          Boolean(i.archived) === showArchived &&
                          (!lowOnly || i.available <= i.minimum),
                      )
                      .map((i) => (
                        <tr key={i.id}>
                          <td className="strong">{i.sku}</td>
                          <td>{i.product_name}</td>
                          <td>{i.location || "—"}</td>
                          <td>{i.on_hand}</td>
                          <td>{i.reserved}</td>
                          <td>
                            <span
                              className={
                                i.available <= i.minimum
                                  ? "badge critical"
                                  : "badge good"
                              }
                            >
                              {i.available}
                            </span>
                          </td>
                          <td>{i.minimum}</td>
                          <td>
                            {!i.archived && (
                              <button
                                className="text-button"
                                onClick={() => {
                                  const quantity = Number(
                                    prompt(tr("Adjustment quantity (+/-)")),
                                  );
                                  if (!quantity) return;
                                  run(() =>
                                    api("/inventory/adjustments", {
                                      method: "POST",
                                      headers: {
                                        "Content-Type": "application/json",
                                      },
                                      body: JSON.stringify({
                                        sku: i.sku,
                                        quantity,
                                        reference: crypto.randomUUID(),
                                      }),
                                    }),
                                  );
                                }}
                              >
                                {tr("Adjust")}
                              </button>
                            )}
                            <button
                              className="text-button"
                              disabled={busy}
                              onClick={() =>
                                run(() =>
                                  api("/inventory/" + i.id + "/archive", {
                                    method: "PATCH",
                                    headers: {
                                      "Content-Type": "application/json",
                                    },
                                    body: JSON.stringify({
                                      archived: !i.archived,
                                    }),
                                  }),
                                )
                              }
                            >
                              {tr(i.archived ? "Restore item" : "Archive item")}
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                {!inventory.length && (
                  <Empty
                    text={tr(
                      showArchived
                        ? "No archived items."
                        : "Add a SKU to start tracking local stock.",
                    )}
                  />
                )}
              </div>
            </section>
          )}
          {page === "Inventory" && (
            <StockHistory revision={revision} archived={showArchived} />
          )}
          {page === "Returns" && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>{tr("Returns")}</h2>
                  <p>{tr("Inspect products before restocking")}</p>
                </div>
                <button
                  onClick={() => {
                    const order_id = Number(prompt(tr("Order ID")));
                    const item_id = Number(prompt(tr("Order item ID")));
                    const quantity = Number(prompt(tr("Returned quantity")));
                    if (!order_id || !item_id || !quantity) return;
                    run(() =>
                      api("/returns", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ order_id, item_id, quantity }),
                      }),
                    );
                  }}
                >
                  <Plus size={15} /> {tr("Record return")}
                </button>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{tr("Return")}</th>
                      <th>{tr("Order")}</th>
                      <th>{tr("Item")}</th>
                      <th>{tr("Quantity")}</th>
                      <th>{tr("Reason")}</th>
                      <th>{tr("Status")}</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {returns.map((r) => (
                      <tr key={r.id}>
                        <td>#{r.id}</td>
                        <td>{r.external_order_id}</td>
                        <td>{r.sku}</td>
                        <td>{r.quantity}</td>
                        <td>{r.reason || "—"}</td>
                        <td>
                          <span className="badge neutral">{tr(r.status)}</span>
                        </td>
                        <td>
                          <select
                            aria-label={tr("Change return status")}
                            value={r.status}
                            onChange={(e) => {
                              const next = e.target.value;
                              if (
                                next === "RESTOCKED" &&
                                !window.confirm(
                                  tr(
                                    "Record received and approved for resale?",
                                  ),
                                )
                              )
                                return;
                              run(() =>
                                api(`/returns/${r.id}`, {
                                  method: "PATCH",
                                  headers: {
                                    "Content-Type": "application/json",
                                  },
                                  body: JSON.stringify({
                                    status: next,
                                    resalable: next === "RESTOCKED",
                                  }),
                                }),
                              );
                            }}
                          >
                            {[
                              "REQUESTED",
                              "AWAITING_RECEIPT",
                              "RECEIVED",
                              "INSPECTED",
                              "RESTOCKED",
                              "UNSELLABLE",
                              "CLOSED",
                            ].map((s) => (
                              <option key={s} value={s}>
                                {tr(s)}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!returns.length && <Empty text={tr("No returns recorded.")} />}
              </div>
            </section>
          )}
          {page === "Analytics" && (
            <>
              <section className="metrics">
                <Metric
                  label={tr("Delivered")}
                  value={summary?.delivered ?? 0}
                />
                <Metric
                  label={tr("Cancelled")}
                  value={summary?.cancelled ?? 0}
                />
                <Metric label={tr("Returned")} value={summary?.returned ?? 0} />
                <Metric
                  label={tr("Low stock")}
                  value={summary?.low_stock ?? 0}
                />
              </section>
              <section className="panel">
                <h2>{tr("Order value by currency")}</h2>
                <p className="muted">
                  {tr(
                    "Gross imported order value is not profit or verified payout.",
                  )}
                </p>
                <div className="money-grid">
                  {Object.entries(summary?.money || {}).map(([c, v]) => (
                    <div className="money-card" key={c}>
                      <strong>{c}</strong>
                      <p>
                        {tr("Gross")} <b>{currency(v.gross, c)}</b>
                      </p>
                      <p>
                        {tr("Cancelled")} <b>{currency(v.cancelled, c)}</b>
                      </p>
                      <p>
                        {tr("Completed")} <b>{currency(v.completed, c)}</b>
                      </p>
                    </div>
                  ))}
                </div>
                {!Object.keys(summary?.money || {}).length && (
                  <Empty text={tr("Import orders to see analytics.")} />
                )}
              </section>
            </>
          )}
          {page === "Import / Export" && (
            <div className="grid-two">
              <section className="panel import-panel">
                <div className="panel-head">
                  <div>
                    <h2>{tr("Import orders")}</h2>
                    <p>{tr("CSV or XLSX · up to 10 MB and 10,000 rows")}</p>
                  </div>
                </div>
                {practice && (
                  <p className="button-group">
                    {tr("Import rehearsal")}{" "}
                    <a href={apiRoot + "/practice/sample?format=csv"} download>
                      CSV
                    </a>
                    <a href={apiRoot + "/practice/sample?format=xlsx"} download>
                      XLSX
                    </a>
                  </p>
                )}
                <div className="form-grid">
                  <label>
                    {tr("Marketplace")}
                    <select
                      value={importMarket}
                      onChange={(e) => {
                        setImportMarket(e.target.value);
                        setPreview(null);
                        setResult(null);
                      }}
                    >
                      {[
                        "Trendyol",
                        "Hepsiburada",
                        "Amazon",
                        "n11",
                        "Independent store",
                        "Custom",
                      ].map((x) => (
                        <option key={x} value={x}>
                          {tr(x)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {tr("Store reference")}
                    <input
                      value={store}
                      onChange={(e) => {
                        setStore(e.target.value);
                        setPreview(null);
                        setResult(null);
                      }}
                    />
                  </label>
                </div>
                <label className="drop">
                  <FileUp size={28} />
                  <strong>{tr("Choose order file")}</strong>
                  <span>{file?.name || tr("CSV or Excel spreadsheet")}</span>
                  <input
                    type="file"
                    key={resetVersion}
                    accept=".csv,.xlsx"
                    onChange={(e) => {
                      setFile(e.target.files?.[0] || null);
                      setPreview(null);
                      setResult(null);
                    }}
                  />
                </label>
                <button
                  className="primary"
                  disabled={!file || busy}
                  onClick={previewFile}
                >
                  {tr("Preview file")}
                </button>
                <a className="text-button" href={apiRoot + "/imports/template"}>
                  {tr("Download generic template")}
                </a>
                {preview && (
                  <>
                    <div className="divider" />
                    <h3>{tr("File preview")}</h3>
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            {preview.columns.map((c) => (
                              <th key={c}>{c}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {preview.rows.map((row, n) => (
                            <tr key={n}>
                              {preview.columns.map((c) => (
                                <td key={c}>{String(row[c] ?? "")}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <h3>{tr("Map columns")}</h3>
                    <p className="muted">
                      {preview.row_count}{" "}
                      {tr(
                        "rows · select a source column for each field. Required fields are marked *.",
                      )}
                    </p>
                    <div className="mapping">
                      {fields.map((f) => (
                        <label key={f}>
                          {tr(f)}
                          {[
                            "order_id",
                            "order_date",
                            "order_item_id",
                            "sku",
                            "quantity",
                            "unit_price",
                          ].includes(f)
                            ? " *"
                            : ""}
                          <select
                            value={mapping[f] || ""}
                            onChange={(e) => {
                              setMapping({ ...mapping, [f]: e.target.value });
                              setPreview({
                                ...preview,
                                valid_rows: undefined,
                                errors: undefined,
                              });
                            }}
                          >
                            <option value="">{tr("— skip —")}</option>
                            {preview.columns.map((c) => (
                              <option key={c}>{c}</option>
                            ))}
                          </select>
                        </label>
                      ))}
                    </div>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={updateExisting}
                        onChange={(e) => setUpdateExisting(e.target.checked)}
                      />{" "}
                      {tr("Update changed marketplace data in existing orders")}
                    </label>
                    <div className="button-group">
                      <button disabled={busy} onClick={validateFile}>
                        {tr("Validate mapping")}
                      </button>
                      <button
                        className="primary"
                        disabled={busy || !preview.valid_rows}
                        onClick={confirm}
                      >
                        {tr("Confirm import")}
                      </button>
                    </div>
                    {preview.valid_rows !== undefined && (
                      <div className="result">
                        <strong>
                          {preview.valid_rows} {tr("valid rows ·")}{" "}
                          {preview.errors?.length || 0} {tr("errors")}
                        </strong>
                        {preview.order_counts && (
                          <p>
                            {preview.order_counts.new} {tr("new ·")}{" "}
                            {preview.order_counts.changed} {tr("changed ·")}{" "}
                            {preview.order_counts.duplicate} {tr("unchanged")}
                          </p>
                        )}
                        {!!preview.proposed_updates?.length && (
                          <details>
                            <summary>{tr("Proposed updates")}</summary>
                            {preview.proposed_updates.map((p) => (
                              <p key={p.order_id}>
                                {p.order_id}: {p.fields.map(tr).join(", ")}
                              </p>
                            ))}
                          </details>
                        )}
                        {!!preview.errors?.length && (
                          <button
                            onClick={() => downloadErrors(preview.errors!)}
                          >
                            {tr("Download error report")}
                          </button>
                        )}
                        {preview.errors?.map((e, i) => (
                          <p key={i}>
                            {tr("Row")} {e.row}: {e.reasons.map(tr).join(", ")}
                          </p>
                        ))}
                      </div>
                    )}
                  </>
                )}
                {result && (
                  <div className="result">
                    <strong>{tr("Import complete")}</strong>
                    <p>
                      {result.new_orders} {tr("new ·")} {result.updated_orders}{" "}
                      {tr("updated ·")} {result.duplicate_orders}{" "}
                      {tr("duplicate ·")} {result.rejected_rows}{" "}
                      {tr("rejected")}
                      {result.skipped_orders > 0 && (
                        <>
                          {" "}
                          · {result.skipped_orders} {tr("skipped")}
                        </>
                      )}
                    </p>
                    {result.errors.length > 0 && (
                      <>
                        <h4>{tr("Rejected rows")}</h4>
                        {result.errors.map((e, i) => (
                          <p key={i}>
                            {tr("Row")} {e.row}: {e.reasons.map(tr).join(", ")}
                          </p>
                        ))}
                        <button onClick={() => downloadErrors(result.errors)}>
                          {tr("Download error report")}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </section>
              <section className="panel">
                <h2>{tr("Import history")}</h2>
                {imports.map((i) => (
                  <div className="history" key={i.id}>
                    <strong>{i.filename}</strong>
                    <span>
                      {tr(i.marketplace)} · {i.store}
                    </span>
                    <small>
                      {new Date(i.created_at).toLocaleString(locale)}
                    </small>
                    <span>
                      {i.new_orders} {tr("new ·")} {i.updated_orders}{" "}
                      {tr("updated ·")} {i.duplicate_orders} {tr("duplicate ·")}{" "}
                      {i.rejected_rows} {tr("rejected")}
                      {i.skipped_orders > 0 && (
                        <>
                          {" "}
                          · {i.skipped_orders} {tr("skipped")}
                        </>
                      )}
                    </span>
                  </div>
                ))}
                {!imports.length && <Empty text={tr("No imports yet.")} />}
                <div className="divider" />
                <h2>{tr("Export")}</h2>
                <p className="muted">
                  {tr("Customer details are excluded by default.")}
                </p>
                <div className="button-group">
                  <button onClick={() => exportOrders("csv")}>
                    <Download size={15} /> {tr("Orders CSV")}
                  </button>
                  <button onClick={() => exportOrders("xlsx")}>
                    <Download size={15} /> {tr("Orders XLSX")}
                  </button>
                </div>
              </section>
            </div>
          )}
          {page === "Settings" && (
            <section className="panel narrow">
              <h2>{tr("Preferences")}</h2>
              <h3>{tr("Practice workspace")}</h3>
              <p>
                {tr(
                  "Close practice to hide its shortcut on this browser. Your exercises are saved.",
                )}
              </p>
              {practiceClosed ? (
                <a
                  href="?workspace=practice"
                  onClick={() => localStorage.removeItem(practiceClosedKey)}
                >
                  {tr("Reopen practice workspace")}
                </a>
              ) : (
                <button onClick={closePractice}>
                  {tr("Close practice workspace")}
                </button>
              )}
              <div className="divider" />
              <p>
                {tr(
                  "OrderLens stores your data in the local SQLite database. Marketplace updates are never sent externally.",
                )}
              </p>
              <label>
                {tr("Display language")}
                <select
                  value={lang}
                  onChange={(e) => {
                    setLang(e.target.value as "en" | "tr");
                    localStorage.setItem("orderlens-lang", e.target.value);
                  }}
                >
                  <option value="en">English</option>
                  <option value="tr">Türkçe</option>
                </select>
              </label>
              <div className="divider" />
              <p className="muted">
                {tr(
                  "Back up the database file in backend/data. Stop the server before copying it.",
                )}
              </p>
            </section>
          )}
          {page === "About" && (
            <section className="panel narrow">
              <h2>OrderLens</h2>
              <p>{tr("Every order. Every marketplace. One dashboard.")}</p>
              <p className="muted">
                {tr(
                  "A local operations tool for small sellers. Imports are file based, tracking is manual, and inventory accuracy depends on complete data.",
                )}
              </p>
            </section>
          )}
        </main>
        {selected && (
          <div className="overlay" onMouseDown={() => setSelected(null)}>
            <aside className="drawer" onMouseDown={(e) => e.stopPropagation()}>
              <div className="drawer-head">
                <div>
                  <small>{tr("ORDER DETAIL")}</small>
                  <h2>{selected.external_id}</h2>
                </div>
                <button
                  aria-label={tr("Close detail")}
                  onClick={() => setSelected(null)}
                >
                  ×
                </button>
              </div>
              <span className="badge market">{tr(selected.marketplace)}</span>{" "}
              <span className="badge neutral">{tr(selected.status)}</span>
              {practice && activeScenario && (
                <PracticeHint
                  scenario={activeScenario}
                  dismiss={() => setActiveScenario(null)}
                />
              )}
              <dl>
                <dt>{tr("Store")}</dt>
                <dd>{selected.store}</dd>
                <dt>{tr("Ordered")}</dt>
                <dd>{date(selected.ordered_at)}</dd>
                <dt>{tr("Source status")}</dt>
                <dd>{selected.source_status || tr("Unknown")}</dd>
                <dt>{tr("Fulfillment")}</dt>
                <dd>{tr(selected.fulfillment)}</dd>
                <dt>{tr("Total")}</dt>
                <dd>{currency(selected.total_minor, selected.currency)}</dd>
              </dl>
              <h3>{tr("Items")}</h3>
              <small>
                {tr("Order ID")}: {selected.id}
              </small>
              {selected.items.map((i) => (
                <div className="detail-item" key={i.id}>
                  <strong>{i.product_name || i.sku}</strong>
                  <small>
                    #{i.id} · {i.sku} {tr("· Qty")} {i.quantity} ·{" "}
                    {currency(i.unit_price_minor, selected.currency)}
                  </small>
                </div>
              ))}
              {error && (
                <p role="alert" className="error">
                  {tr(error)}
                </p>
              )}
              <OrderActions
                key={selected.id}
                order={selected}
                busy={busy}
                perform={(action) =>
                  run(async () => {
                    const id = selected.id;
                    await action();
                    const order = await api<Order>("/orders/" + id);
                    setSelected((current) =>
                      current?.id === id ? order : current,
                    );
                  })
                }
              />
              <h3>{tr("Shipping")}</h3>
              {(
                [
                  "shipping_deadline",
                  "shipping_provider",
                  "tracking_number",
                  "notes",
                ] as const
              ).map((field, index) => (
                <OrderField
                  key={selected.id + field}
                  label={tr(
                    [
                      "Deadline",
                      "Provider",
                      "Tracking number",
                      "Internal notes",
                    ][index],
                  )}
                  field={field}
                  value={selected[field] || ""}
                  save={(value) =>
                    run(() => patch(selected.id, { [field]: value }))
                  }
                />
              ))}
              <p className="muted">
                {tr("Changes save when you leave a field.")}
              </p>
            </aside>
          </div>
        )}
      </div>
    </LanguageContext.Provider>
  );
}
function OrderField({
  field,
  label,
  value,
  save,
}: {
  field: string;
  label: string;
  value: string;
  save: (value: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const props = {
    value: draft ?? value,
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => setDraft(event.target.value),
    onBlur: async () => {
      if (draft === null) return;
      if (draft !== value && !(await save(draft))) return;
      setDraft((current) => (current === draft ? null : current));
    },
  };
  return (
    <label>
      {label}
      {field === "notes" ? (
        <textarea rows={5} {...props} />
      ) : (
        <input
          type={field === "shipping_deadline" ? "date" : "text"}
          {...props}
        />
      )}
    </label>
  );
}
function Metric({
  label,
  value,
  detail,
  danger = false,
}: {
  label: string;
  value: number;
  detail?: string;
  danger?: boolean;
}) {
  const { tr } = useLocale();
  return (
    <div className="metric">
      <span>{label}</span>
      <strong className={danger ? "danger" : ""}>{value}</strong>
      <small>{detail || tr("Current records")}</small>
    </div>
  );
}
function Empty({ text }: { text: string }) {
  return <div className="empty">{text}</div>;
}
function OrderTable({
  orders,
  onOpen,
  filtered = false,
}: {
  orders: Order[];
  onOpen: (o: Order) => void;
  filtered?: boolean;
}) {
  const { tr, currency, date } = useLocale();
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{tr("Order")}</th>
            <th>{tr("Marketplace")}</th>
            <th>{tr("Ordered")}</th>
            <th>{tr("Items")}</th>
            <th>{tr("Status")}</th>
            <th>{tr("Fulfillment")}</th>
            <th>{tr("Total")}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id} onClick={() => onOpen(o)}>
              <td className="strong">
                <button
                  className="text-button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpen(o);
                  }}
                >
                  {o.external_id}
                </button>
                <small>{o.store}</small>
              </td>
              <td>
                <span className="badge market">{tr(o.marketplace)}</span>
              </td>
              <td>{date(o.ordered_at)}</td>
              <td>{o.items.reduce((n, i) => n + i.quantity, 0)}</td>
              <td>
                <span
                  className={
                    "badge " +
                    (o.status === "CANCELLED"
                      ? "critical"
                      : o.status === "DELIVERED"
                        ? "good"
                        : "neutral")
                  }
                >
                  {tr(o.status)}
                </span>
              </td>
              <td>{tr(o.fulfillment).replaceAll("_", " ")}</td>
              <td className="strong">{currency(o.total_minor, o.currency)}</td>
              <td>
                <ChevronRight size={16} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!orders.length && (
        <Empty
          text={tr(
            filtered
              ? "No orders match these filters."
              : "No orders yet. Import a spreadsheet to get started.",
          )}
        />
      )}
    </div>
  );
}
