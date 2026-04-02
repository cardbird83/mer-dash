import { useEffect, useState, type ReactNode } from "react";
import { Responsive, type Layout, type LayoutItem, type ResponsiveLayouts } from "react-grid-layout";
import { Activity, BarChart3, Grid2x2Plus, LayoutDashboard, RefreshCw, Router, ShieldCheck, Wifi, X } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CUSTOM_WIDGET_SOURCES, getSourceDefinition } from "./customWidgetOptions";
import { DEFAULT_WIDGET_TYPES, TIME_RANGES, WIDGET_DEFINITIONS, getWidgetDefinition } from "./dashboard";
import type {
  CustomFilterKey,
  CustomSort,
  CustomVisualization,
  DashboardData,
  NetworkOption,
  WidgetInstance,
  WidgetType,
  CustomWidgetConfig,
  NamedValue,
} from "./types";

const Grid = Responsive;
const BREAKPOINT_COLS = { lg: 12, md: 10, sm: 6, xs: 4, xxs: 2 };
const CHART_COLORS = ["#69d2e7", "#58a6ff", "#34d399", "#f59e0b", "#f472b6", "#a78bfa", "#fb7185", "#f97316"];

type AppView = "dashboard" | "topology";

type TopologyResponse = {
  network: NetworkOption;
  generatedFrom: string;
  html: string;
  summary: string;
  topology?: {
    visualTopology?: {
      nodes?: unknown[];
      links?: unknown[];
    };
  } | null;
  message?: string;
};

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US").format(value);
}

function formatBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = value;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(size >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function formatDate(value: string) {
  return new Date(value).toLocaleString();
}

function summaryToLines(summary: string) {
  return summary
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
}

async function readJsonResponse<T>(response: Response): Promise<T> {
  const raw = await response.text();
  try {
    return JSON.parse(raw) as T;
  } catch {
    const snippet = raw.slice(0, 120).replace(/\s+/g, " ").trim();
    throw new Error(
      response.ok
        ? `Expected JSON but received ${snippet || "an empty response"}`
        : `Request failed before JSON parsing: ${snippet || response.statusText}`,
    );
  }
}

function compactNamedValues(values: NamedValue[], limit = 6) {
  if (values.length <= limit) {
    return values;
  }
  const visible = values.slice(0, limit - 1);
  const otherValue = values.slice(limit - 1).reduce((sum, item) => sum + item.value, 0);
  return [...visible, { name: "Other", value: otherValue }];
}

function buildDefaultWidgets() {
  return DEFAULT_WIDGET_TYPES.map((type) => ({ id: `${type}-default`, type }));
}

function getWidgetDefaultSize(widget: WidgetInstance) {
  return widget.type === "custom" && widget.customConfig
    ? getCustomDefaultSize(widget.customConfig)
    : getWidgetDefinition(widget.type).defaultSize;
}

function packLayoutItems(items: readonly LayoutItem[], widgets: WidgetInstance[], columns: number): LayoutItem[] {
  const itemMap = new Map(items.map((item) => [item.i, item]));
  const packed: LayoutItem[] = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;

  for (const widget of widgets) {
    const source = itemMap.get(widget.id);
    const defaultSize = getWidgetDefaultSize(widget);
    const w = Math.max(1, Math.min(source?.w ?? defaultSize.w, columns));
    const h = Math.max(source?.h ?? defaultSize.h, defaultSize.h);
    const minW = Math.min(defaultSize.w, 3, columns);

    if (x + w > columns) {
      x = 0;
      y += rowHeight;
      rowHeight = 0;
    }

    packed.push({
      i: widget.id,
      x,
      y,
      w,
      h,
      minW,
      minH: defaultSize.h,
    });

    x += w;
    rowHeight = Math.max(rowHeight, h);
  }

  return packed;
}

function buildLayouts(widgets: WidgetInstance[]): ResponsiveLayouts {
  return {
    lg: packLayoutItems([], widgets, BREAKPOINT_COLS.lg),
    md: packLayoutItems([], widgets, BREAKPOINT_COLS.md),
    sm: packLayoutItems([], widgets, BREAKPOINT_COLS.sm),
    xs: packLayoutItems([], widgets, BREAKPOINT_COLS.xs),
    xxs: packLayoutItems([], widgets, BREAKPOINT_COLS.xxs),
  };
}

function normalizeLayouts(layouts: ResponsiveLayouts, widgets: WidgetInstance[]): ResponsiveLayouts {
  const widgetMap = new Map(widgets.map((widget) => [widget.id, widget]));
  return Object.fromEntries(
    Object.entries(layouts).map(([breakpoint, layout]) => [
      breakpoint,
      (layout ?? []).map((item) => {
        const widget = widgetMap.get(item.i);
        if (!widget) {
          return item;
        }
        const defaultSize = getWidgetDefaultSize(widget);
        return {
          ...item,
          h: Math.max(item.h, defaultSize.h),
          minW: Math.min(defaultSize.w, 3),
          minH: defaultSize.h,
        };
      }),
    ]),
  ) as ResponsiveLayouts;
}

function sanitizeLayouts(layouts: ResponsiveLayouts, widgets: WidgetInstance[]): ResponsiveLayouts {
  const normalized = normalizeLayouts(layouts, widgets);
  return {
    lg: packLayoutItems(normalized.lg ?? [], widgets, BREAKPOINT_COLS.lg),
    md: packLayoutItems(normalized.md ?? [], widgets, BREAKPOINT_COLS.md),
    sm: packLayoutItems(normalized.sm ?? [], widgets, BREAKPOINT_COLS.sm),
    xs: packLayoutItems(normalized.xs ?? [], widgets, BREAKPOINT_COLS.xs),
    xxs: packLayoutItems(normalized.xxs ?? [], widgets, BREAKPOINT_COLS.xxs),
  };
}

function readDashboardState(networkId: string | null) {
  if (!networkId) return null;
  const raw = localStorage.getItem(`meraki-dashboard:${networkId}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as { widgets: WidgetInstance[]; layouts: ResponsiveLayouts };
  } catch {
    return null;
  }
}

function WidgetShell(props: { title: string; description: string; children: ReactNode; onRemove: () => void }) {
  return (
    <section className="widget-card">
      <div className="widget-header">
        <div>
          <h3>{props.title}</h3>
          <p>{props.description}</p>
        </div>
        <button className="ghost-button" onClick={props.onRemove} aria-label={`Remove ${props.title}`}>
          <X size={16} />
        </button>
      </div>
      <div className="widget-body">{props.children}</div>
    </section>
  );
}

function KpiCard(props: { label: string; value: string; accent: string; sublabel?: string }) {
  return (
    <div className="kpi-card" style={{ ["--accent" as string]: props.accent }}>
      <div className="kpi-label">{props.label}</div>
      <div className="kpi-value">{props.value}</div>
      {props.sublabel ? <div className="kpi-sublabel">{props.sublabel}</div> : null}
    </div>
  );
}

function EmptyState({ label }: { label: string }) {
  return <div className="empty-state">{label}</div>;
}

function buildCustomDraft(): CustomWidgetConfig {
  return {
    title: "Custom Widget",
    source: "clientsBySsid",
    visualization: "bar",
    metric: "count",
    sort: "valueDesc",
    limit: 8,
    filters: {},
  };
}

function getCustomWidgetDescription(config: CustomWidgetConfig) {
  return `${getSourceDefinition(config.source).label} by ${config.metric} as ${config.visualization}`;
}

function getCustomDefaultSize(config: CustomWidgetConfig) {
  if (config.visualization === "kpi") {
    return { w: 3, h: 5 };
  }
  if (config.visualization === "table") {
    return { w: 6, h: 6 };
  }
  return { w: 6, h: 5 };
}

function limitNamedValues(values: NamedValue[], limit: number) {
  return values.slice(0, limit);
}

function sortNamedValues(values: NamedValue[], sort: CustomSort) {
  const sorted = [...values];
  if (sort === "nameAsc") {
    sorted.sort((left, right) => left.name.localeCompare(right.name));
  } else if (sort === "valueAsc") {
    sorted.sort((left, right) => left.value - right.value);
  } else {
    sorted.sort((left, right) => right.value - left.value);
  }
  return sorted;
}

function metricValue(item: Record<string, unknown>, metric: CustomWidgetConfig["metric"]) {
  switch (metric) {
    case "usage":
      return Number((item.usage as { total?: number } | undefined)?.total ?? 0);
    case "recv":
      return Number(item.recv ?? 0);
    case "sent":
      return Number(item.sent ?? 0);
    case "flows":
      return Number(item.flows ?? 0);
    case "clients":
      return Number(item.numClients ?? 0);
    case "latencyMs":
      return Number(item.latencyMs ?? 0);
    case "lossPercent":
      return Number(item.lossPercent ?? 0);
    case "jitter":
      return Number(item.jitter ?? 0);
    case "count":
    default:
      return 1;
  }
}

function applyClientFilters(items: Array<Record<string, unknown>>, filters: CustomWidgetConfig["filters"]) {
  return items.filter((item) => {
    if (filters.connection && String(item.recentDeviceConnection ?? "Unknown") !== filters.connection) return false;
    if (filters.ssid && String(item.ssid ?? "Unknown") !== filters.ssid) return false;
    if (filters.ap && String(item.recentDeviceName ?? "Unknown") !== filters.ap) return false;
    if (filters.vlan && String(item.vlan || item.namedVlan || "Unassigned") !== filters.vlan) return false;
    return true;
  });
}

function applyDeviceFilters(items: Array<Record<string, unknown>>, filters: CustomWidgetConfig["filters"]) {
  return items.filter((item) => {
    if (filters.productType && String(item.productType ?? "Unknown") !== filters.productType) return false;
    if (filters.status && String(item.status ?? "Unknown") !== filters.status) return false;
    return true;
  });
}

function applyEventFilters(items: Array<Record<string, unknown>>, filters: CustomWidgetConfig["filters"]) {
  return items.filter((item) => {
    if (filters.eventType && String(item.type ?? item.category ?? "Unknown") !== filters.eventType) return false;
    if (filters.eventDevice && String(item.deviceName ?? "Unknown") !== filters.eventDevice) return false;
    if (filters.ssid && String(item.ssidName ?? "Unknown") !== filters.ssid) return false;
    if (filters.ap && String(item.deviceName ?? "Unknown") !== filters.ap) return false;
    return true;
  });
}

function applyCameraFilters(items: DashboardData["topology"]["cameraAttachments"], filters: CustomWidgetConfig["filters"]) {
  return items.filter((item) => {
    if (filters.ap && item.accessPoint !== filters.ap) return false;
    if (filters.ssid && item.ssid !== filters.ssid) return false;
    if (filters.status && item.clientStatus !== filters.status) return false;
    return true;
  });
}

function aggregateNamedValues(
  items: Array<Record<string, unknown>>,
  keySelector: (item: Record<string, unknown>) => string,
  metric: CustomWidgetConfig["metric"],
  sort: CustomWidgetConfig["sort"],
  limit: number,
) {
  const bucket = new Map<string, number>();
  for (const item of items) {
    const key = keySelector(item) || "Unknown";
    bucket.set(key, (bucket.get(key) || 0) + metricValue(item, metric));
  }
  return limitNamedValues(sortNamedValues([...bucket.entries()].map(([name, value]) => ({ name, value })), sort), limit);
}

function getFilterOptions(dashboard: DashboardData, filter: CustomFilterKey) {
  switch (filter) {
    case "productType":
      return [...new Set(dashboard.devices.statuses.map((item) => item.productType))].sort();
    case "status":
      return [...new Set([...dashboard.devices.statuses.map((item) => item.status), ...dashboard.topology.cameraAttachments.map((item) => item.clientStatus)])].sort();
    case "connection":
      return [...new Set(dashboard.clients.items.map((item) => String(item.recentDeviceConnection ?? "Unknown")))].sort();
    case "ssid":
      return [...new Set([...dashboard.clients.items.map((item) => String(item.ssid ?? "Unknown")), ...dashboard.events.recent.map((item) => item.ssidName), ...dashboard.topology.cameraAttachments.map((item) => item.ssid)])].filter(Boolean).sort();
    case "ap":
      return [...new Set([...dashboard.clients.items.map((item) => String(item.recentDeviceName ?? "Unknown")), ...dashboard.events.recent.map((item) => item.deviceName), ...dashboard.topology.cameraAttachments.map((item) => item.accessPoint)])].filter(Boolean).sort();
    case "vlan":
      return [...new Set(dashboard.clients.items.map((item) => String(item.vlan || item.namedVlan || "Unassigned")))].sort();
    case "eventType":
      return [...new Set(dashboard.events.items.map((item) => String(item.type ?? item.category ?? "Unknown")))].sort();
    case "eventDevice":
      return [...new Set(dashboard.events.items.map((item) => String(item.deviceName ?? "Unknown")))].sort();
  }
}

function getCustomWidgetPayload(dashboard: DashboardData, config: CustomWidgetConfig) {
  const clients = applyClientFilters(dashboard.clients.items, config.filters);
  const devices = applyDeviceFilters(dashboard.devices.statuses as unknown as Array<Record<string, unknown>>, config.filters);
  const events = applyEventFilters(dashboard.events.items, config.filters);
  switch (config.source) {
    case "devicesByModel":
      return { mode: "namedValue" as const, data: aggregateNamedValues(devices, (item) => String(item.model ?? "Unknown"), config.metric, config.sort, config.limit) };
    case "clientsByConnection":
      return { mode: "namedValue" as const, data: aggregateNamedValues(clients, (item) => String(item.recentDeviceConnection ?? "Unknown"), config.metric, config.sort, config.limit) };
    case "clientsBySsid":
      return { mode: "namedValue" as const, data: aggregateNamedValues(clients, (item) => String(item.ssid ?? "Unknown"), config.metric, config.sort, config.limit) };
    case "clientsByAp":
      return { mode: "namedValue" as const, data: aggregateNamedValues(clients, (item) => String(item.recentDeviceName ?? "Unknown"), config.metric, config.sort, config.limit) };
    case "clientsByOs":
      return { mode: "namedValue" as const, data: aggregateNamedValues(clients, (item) => String(item.os || item.model || "Unknown"), config.metric, config.sort, config.limit) };
    case "clientsByManufacturer":
      return { mode: "namedValue" as const, data: aggregateNamedValues(clients, (item) => String(item.manufacturer ?? "Unknown"), config.metric, config.sort, config.limit) };
    case "clientsByVlan":
      return { mode: "namedValue" as const, data: aggregateNamedValues(clients, (item) => String(item.vlan || item.namedVlan || "Unassigned"), config.metric, config.sort, config.limit) };
    case "trafficApplications":
      return { mode: "namedValue" as const, data: aggregateNamedValues(dashboard.traffic.items, (item) => String(item.application ?? "Unknown"), config.metric, config.sort, config.limit) };
    case "trafficDestinations":
      return { mode: "namedValue" as const, data: aggregateNamedValues(dashboard.traffic.items, (item) => String(item.destination ?? "Unknown"), config.metric, config.sort, config.limit) };
    case "eventCategories":
      return { mode: "namedValue" as const, data: aggregateNamedValues(events, (item) => String(item.category || item.type || "Unknown"), config.metric, config.sort, config.limit) };
    case "eventTimeline":
      return { mode: "line" as const, data: dashboard.events.timeline.slice(-Math.max(config.limit, 6)) };
    case "wanLatency":
      return {
        mode: config.visualization === "kpi" ? ("line" as const) : ("line" as const),
        data: dashboard.wan.latencyHistory.slice(-Math.max(config.limit, 12)),
      };
    case "wanQuality":
      return {
        mode: "line" as const,
        data: dashboard.wan.qualityHistory
          .slice(-Math.max(config.limit, 12))
          .map((item) => ({ time: item.time, [config.metric]: item[config.metric as "latencyMs" | "lossPercent" | "jitter"] })),
      };
    case "topClients":
      return {
        mode: config.visualization === "bar" ? ("namedValue" as const) : ("table" as const),
        data:
          config.visualization === "bar"
            ? aggregateNamedValues(clients, (item) => String(item.description || item.mac || "Unknown"), "usage", config.sort, config.limit)
            : [...dashboard.clients.topUsage]
                .filter((item) => {
                  if (config.filters.connection && item.connection !== config.filters.connection) return false;
                  if (config.filters.ap && item.recentDeviceName !== config.filters.ap) return false;
                  return true;
                })
                .sort((left, right) =>
                  config.sort === "nameAsc"
                    ? left.name.localeCompare(right.name)
                    : config.sort === "valueAsc"
                      ? left.usage - right.usage
                      : right.usage - left.usage,
                )
                .slice(0, config.limit),
      };
    case "recentEvents":
      return {
        mode: "table" as const,
        data: [...dashboard.events.recent]
          .filter((item) => {
            if (config.filters.eventType && item.type !== config.filters.eventType) return false;
            if (config.filters.eventDevice && item.deviceName !== config.filters.eventDevice) return false;
            if (config.filters.ssid && item.ssidName !== config.filters.ssid) return false;
            return true;
          })
          .slice(0, config.limit),
      };
    case "cameraAttachments":
      return { mode: "table" as const, data: applyCameraFilters(dashboard.topology.cameraAttachments, config.filters).slice(0, config.limit) };
    case "devicesLastSeen":
      return {
        mode: "table" as const,
        data: [...dashboard.devices.lastSeen]
          .filter((item) => {
            if (config.filters.productType && item.productType !== config.filters.productType) return false;
            if (config.filters.status && item.status !== config.filters.status) return false;
            return true;
          })
          .sort((left, right) =>
            config.sort === "nameAsc" ? left.name.localeCompare(right.name) : right.lastReportedAt.localeCompare(left.lastReportedAt),
          )
          .slice(0, config.limit),
      };
  }
}

function App() {
  const [networks, setNetworks] = useState<NetworkOption[]>([]);
  const [selectedNetwork, setSelectedNetwork] = useState("");
  const [timespan, setTimespan] = useState(86400);
  const [activeView, setActiveView] = useState<AppView>("dashboard");
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [topologyDoc, setTopologyDoc] = useState("");
  const [topologySummary, setTopologySummary] = useState<string[]>([]);
  const [topologyMeta, setTopologyMeta] = useState<{ generatedFrom: string; nodes: number; links: number } | null>(null);
  const [widgets, setWidgets] = useState<WidgetInstance[]>(buildDefaultWidgets());
  const [layouts, setLayouts] = useState<ResponsiveLayouts>(buildLayouts(buildDefaultWidgets()));
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState<CustomWidgetConfig>(buildCustomDraft());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [viewportWidth, setViewportWidth] = useState(() => Math.max(window.innerWidth - 340, 320));

  useEffect(() => {
    async function loadNetworks() {
      setLoading(true);
      try {
        const response = await fetch("/api/networks");
        const payload = await readJsonResponse<{ networks: NetworkOption[]; message?: string }>(response);
        if (!response.ok) throw new Error(payload.message || "Failed to load networks");
        setNetworks(payload.networks);
        if (payload.networks.length && !selectedNetwork) setSelectedNetwork(payload.networks[0].id);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Unknown network load failure");
      } finally {
        setLoading(false);
      }
    }
    void loadNetworks();
  }, [selectedNetwork]);

  useEffect(() => {
    if (!selectedNetwork) return;
    const stored = readDashboardState(selectedNetwork);
    if (stored) {
      setWidgets(stored.widgets);
      setLayouts(sanitizeLayouts(stored.layouts, stored.widgets));
      return;
    }
    const defaults = buildDefaultWidgets();
    setWidgets(defaults);
    setLayouts(buildLayouts(defaults));
  }, [selectedNetwork]);

  useEffect(() => {
    if (!selectedNetwork) return;
    localStorage.setItem(
      `meraki-dashboard:${selectedNetwork}`,
      JSON.stringify({ widgets, layouts: normalizeLayouts(layouts, widgets) }),
    );
  }, [layouts, selectedNetwork, widgets]);

  useEffect(() => {
    function handleResize() {
      const sidebarWidth = navCollapsed ? 126 : 286;
      setViewportWidth(Math.max(window.innerWidth - sidebarWidth - 56, 320));
    }
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [navCollapsed]);

  async function refreshDashboard() {
    if (!selectedNetwork) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/dashboard?networkId=${selectedNetwork}&timespan=${timespan}`);
      const payload = await readJsonResponse<DashboardData & { message?: string }>(response);
      if (!response.ok) throw new Error(payload.message || "Failed to load dashboard");
      setDashboard(payload);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unknown dashboard load failure");
    } finally {
      setLoading(false);
    }
  }

  async function refreshTopology() {
    if (!selectedNetwork) return;
    try {
      const response = await fetch(`/api/topology?networkId=${selectedNetwork}`);
      const payload = await readJsonResponse<TopologyResponse>(response);
      if (!response.ok) throw new Error(payload.message || "Failed to load topology");
      setTopologyDoc(payload.html);
      setTopologySummary(summaryToLines(payload.summary));
      setTopologyMeta({
        generatedFrom: payload.generatedFrom,
        nodes: payload.topology?.visualTopology?.nodes?.length ?? 0,
        links: payload.topology?.visualTopology?.links?.length ?? 0,
      });
    } catch (loadError) {
      setTopologyDoc("");
      setTopologySummary([]);
      setTopologyMeta(null);
      setError(loadError instanceof Error ? loadError.message : "Unknown topology load failure");
    }
  }

  useEffect(() => {
    void refreshDashboard();
  }, [selectedNetwork, timespan]);

  useEffect(() => {
    void refreshTopology();
  }, [selectedNetwork]);

  function addWidget(type: WidgetType) {
    const instance = { id: `${type}-${crypto.randomUUID()}`, type };
    const nextWidgets = [...widgets, instance];
    setWidgets(nextWidgets);
    setLayouts(buildLayouts(nextWidgets));
    setCatalogOpen(false);
  }

  function addCustomWidget() {
    const config = {
      ...customDraft,
      title: customDraft.title.trim() || getSourceDefinition(customDraft.source).label,
    };
    const instance: WidgetInstance = {
      id: `custom-${crypto.randomUUID()}`,
      type: "custom",
      title: config.title,
      description: getCustomWidgetDescription(config),
      customConfig: config,
    };
    const nextWidgets = [...widgets, instance];
    setWidgets(nextWidgets);
    setLayouts(buildLayouts(nextWidgets));
    setBuilderOpen(false);
    setCatalogOpen(false);
  }

  const customSourceDefinition = getSourceDefinition(customDraft.source);
  const availableFilterOptions = dashboard
    ? Object.fromEntries(customSourceDefinition.filters.map((filter) => [filter, getFilterOptions(dashboard, filter)]))
    : {};

  function removeWidget(id: string) {
    const nextWidgets = widgets.filter((widget) => widget.id !== id);
    setWidgets(nextWidgets);
    const layoutEntries = Object.entries(layouts) as Array<[string, Layout]>;
    const nextLayouts = Object.fromEntries(layoutEntries.map(([key, value]) => [key, value.filter((item) => item.i !== id)])) as ResponsiveLayouts;
    setLayouts(normalizeLayouts(nextLayouts, nextWidgets));
  }

  function resetDashboard() {
    const defaults = buildDefaultWidgets();
    setWidgets(defaults);
    setLayouts(buildLayouts(defaults));
  }

  function renderWidget(widget: WidgetInstance) {
    const definition =
      widget.type === "custom"
        ? {
            type: "custom" as const,
            title: widget.title || "Custom Widget",
            description: widget.description || "User-defined widget",
            kind: "chart" as const,
            defaultSize: widget.customConfig ? getCustomDefaultSize(widget.customConfig) : { w: 6, h: 5 },
          }
        : getWidgetDefinition(widget.type);
    if (!dashboard) {
      return (
        <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={() => removeWidget(widget.id)}>
          <EmptyState label="Loading live Meraki data..." />
        </WidgetShell>
      );
    }
    const remove = () => removeWidget(widget.id);
    switch (widget.type) {
      case "custom": {
        if (!widget.customConfig) {
          return (
            <WidgetShell key={widget.id} title={widget.title || "Custom Widget"} description="Missing configuration" onRemove={remove}>
              <EmptyState label="Custom widget config is missing." />
            </WidgetShell>
          );
        }
        const payload = getCustomWidgetPayload(dashboard, widget.customConfig);
        const title = widget.title || widget.customConfig.title;
        const description = widget.description || getCustomWidgetDescription(widget.customConfig);
        if (widget.customConfig.visualization === "kpi" && payload.mode === "namedValue") {
          const namedPayload = payload as { mode: "namedValue"; data: NamedValue[] };
          const top = namedPayload.data[0];
          return (
            <WidgetShell key={widget.id} title={title} description={description} onRemove={remove}>
              <KpiCard label={top?.name || "No data"} value={top ? formatNumber(top.value) : "--"} accent="#7dd3fc" sublabel={`Top ${getSourceDefinition(widget.customConfig.source).label.toLowerCase()}`} />
            </WidgetShell>
          );
        }
        if (widget.customConfig.visualization === "kpi" && payload.mode === "line") {
          const latest = payload.data[payload.data.length - 1] as Record<string, unknown> | undefined;
          const keys = Object.keys(latest || {}).filter((key) => key !== "time");
          const metricKey = keys[0];
          const value = typeof latest?.[metricKey] === "number" ? Number(latest?.[metricKey]) : 0;
          return (
            <WidgetShell key={widget.id} title={title} description={description} onRemove={remove}>
              <KpiCard label={metricKey || "Metric"} value={formatNumber(value)} accent="#7dd3fc" sublabel={`Latest sample at ${latest?.time ? formatDate(String(latest.time)) : "unknown"}`} />
            </WidgetShell>
          );
        }
        if ((widget.customConfig.visualization === "bar" || widget.customConfig.visualization === "pie") && payload.mode === "namedValue") {
          const namedPayload = payload as { mode: "namedValue"; data: NamedValue[] };
          return (
            <WidgetShell key={widget.id} title={title} description={description} onRemove={remove}>
              <ResponsiveContainer width="100%" height="100%">
                {widget.customConfig.visualization === "bar" ? (
                  <BarChart data={namedPayload.data} layout="vertical" margin={{ left: 22 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#17304e" />
                    <XAxis type="number" stroke="#86a4c5" />
                    <YAxis type="category" dataKey="name" width={120} stroke="#86a4c5" />
                    <Tooltip />
                    <Bar dataKey="value" fill="#7dd3fc" radius={[0, 8, 8, 0]} />
                  </BarChart>
                ) : (
                  <PieChart>
                    <Pie data={namedPayload.data} dataKey="value" nameKey="name" innerRadius={65} outerRadius={100} paddingAngle={2}>
                      {namedPayload.data.map((entry, index) => <Cell key={`${entry.name}-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />)}
                    </Pie>
                    <Tooltip />
                    <Legend />
                  </PieChart>
                )}
              </ResponsiveContainer>
            </WidgetShell>
          );
        }
        if (widget.customConfig.visualization === "line" && payload.mode === "line") {
          const lineData = payload.data as Array<Record<string, unknown>>;
          const lineKeys = Object.keys(lineData[0] || {}).filter((key) => key !== "time");
          return (
            <WidgetShell key={widget.id} title={title} description={description} onRemove={remove}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={lineData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#17304e" />
                  <XAxis dataKey="time" tickFormatter={(value) => new Date(value).toLocaleTimeString()} stroke="#86a4c5" />
                  <YAxis stroke="#86a4c5" />
                  <Tooltip labelFormatter={(value) => formatDate(String(value))} />
                  <Legend />
                  {lineKeys.map((key, index) => <Line key={key} type="monotone" dataKey={key} stroke={CHART_COLORS[index % CHART_COLORS.length]} dot={false} strokeWidth={2.4} />)}
                </LineChart>
              </ResponsiveContainer>
            </WidgetShell>
          );
        }
        if (widget.customConfig.visualization === "table") {
          const rows = payload.data as Array<Record<string, unknown>>;
          const columns = Object.keys(rows[0] || {}).slice(0, 4);
          return (
            <WidgetShell key={widget.id} title={title} description={description} onRemove={remove}>
              <div className="table-shell">
                <table>
                  <thead>
                    <tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <tr key={`${widget.id}-${index}`}>
                        {columns.map((column) => <td key={column}>{String(row[column] ?? "")}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </WidgetShell>
          );
        }
        return (
          <WidgetShell key={widget.id} title={title} description={description} onRemove={remove}>
            <EmptyState label="This visualization is not available for the selected source." />
          </WidgetShell>
        );
      }
      case "healthScore":
        return (
          <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={remove}>
            <KpiCard label="Composite Score" value={`${dashboard.summary.healthScore}`} accent="#69d2e7" sublabel={`Top application: ${dashboard.summary.topApplication}`} />
          </WidgetShell>
        );
      case "onlineDevices":
        return (
          <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={remove}>
            <KpiCard label="Devices Online" value={formatNumber(dashboard.summary.onlineDevices)} accent="#34d399" sublabel={`${dashboard.summary.offlineDevices} offline`} />
          </WidgetShell>
        );
      case "activeClients":
        return (
          <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={remove}>
            <KpiCard label="Active Clients" value={formatNumber(dashboard.summary.totalClients)} accent="#58a6ff" sublabel={`${dashboard.clients.items.length} client records loaded`} />
          </WidgetShell>
        );
      case "heavyUsageClients":
        return (
          <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={remove}>
            <KpiCard label="Heavy Usage" value={formatNumber(dashboard.summary.heavyUsageClients)} accent="#f59e0b" sublabel={`Avg latency ${dashboard.summary.avgLatencyMs} ms`} />
          </WidgetShell>
        );
      case "deviceStatusByType":
        return (
          <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={remove}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dashboard.devices.byProductType}>
                <CartesianGrid strokeDasharray="3 3" stroke="#17304e" />
                <XAxis dataKey="name" stroke="#86a4c5" />
                <YAxis stroke="#86a4c5" />
                <Tooltip />
                <Legend />
                <Bar dataKey="online" stackId="status" fill="#34d399" radius={[8, 8, 0, 0]} />
                <Bar dataKey="offline" stackId="status" fill="#fb7185" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </WidgetShell>
        );
      case "clientsByConnection":
      case "ssidDistribution":
      case "clientOsMix":
      case "vlanDistribution":
      case "eventCategories": {
        const rawData =
          widget.type === "clientsByConnection"
            ? dashboard.clients.byConnection
            : widget.type === "ssidDistribution"
              ? dashboard.clients.bySsid
              : widget.type === "clientOsMix"
                ? dashboard.clients.byOs
                : widget.type === "vlanDistribution"
                  ? dashboard.clients.byVlan
                  : dashboard.events.categories;
        const data = widget.type === "clientOsMix" ? compactNamedValues(rawData, 6) : rawData;
        if (!data.length) {
          return (
            <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={remove}>
              <EmptyState label="No data available for this time range." />
            </WidgetShell>
          );
        }
        return (
          <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={remove}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={data} dataKey="value" nameKey="name" innerRadius={65} outerRadius={100} paddingAngle={2}>
                  {data.map((entry, index) => <Cell key={`${entry.name}-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />)}
                </Pie>
                <Tooltip />
                <Legend verticalAlign="bottom" align="center" wrapperStyle={{ paddingTop: 10 }} />
              </PieChart>
            </ResponsiveContainer>
          </WidgetShell>
        );
      }
      case "apClientLoad":
      case "topApplications":
      case "topDestinations":
      case "clientManufacturerMix": {
        const data =
          widget.type === "apClientLoad"
            ? dashboard.clients.byAp
            : widget.type === "topApplications"
              ? dashboard.traffic.topApplications
              : widget.type === "topDestinations"
                ? dashboard.traffic.topDestinations
                : dashboard.clients.byManufacturer;
        return (
          <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={remove}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} layout="vertical" margin={{ left: 22 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#17304e" />
                <XAxis type="number" stroke="#86a4c5" />
                <YAxis type="category" dataKey="name" width={120} stroke="#86a4c5" />
                <Tooltip />
                <Bar dataKey="value" fill="#69d2e7" radius={[0, 8, 8, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </WidgetShell>
        );
      }
      case "cameraAttachments":
        return (
          <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={remove}>
            <div className="table-shell"><table><thead><tr><th>Camera</th><th>Access Point</th><th>SSID</th><th>Status</th></tr></thead><tbody>{dashboard.topology.cameraAttachments.map((item) => <tr key={item.cameraName}><td><strong>{item.cameraName}</strong><span>{item.cameraModel}</span></td><td><strong>{item.accessPoint}</strong><span>{item.apModel}</span></td><td>{item.ssid}</td><td>{item.clientStatus}</td></tr>)}</tbody></table></div>
          </WidgetShell>
        );
      case "topClientsByUsage":
        return (
          <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={remove}>
            <div className="table-shell"><table><thead><tr><th>Client</th><th>Connection</th><th>Anchor</th><th>Usage</th></tr></thead><tbody>{dashboard.clients.topUsage.map((item) => <tr key={`${item.name}-${item.ip}`}><td><strong>{item.name}</strong><span>{item.ip}</span></td><td>{item.connection}</td><td>{item.recentDeviceName}</td><td>{formatBytes(item.usage)}</td></tr>)}</tbody></table></div>
          </WidgetShell>
        );
      case "eventTimeline":
        return (
          <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={remove}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dashboard.events.timeline}>
                <CartesianGrid strokeDasharray="3 3" stroke="#17304e" />
                <XAxis dataKey="time" tickFormatter={(value) => new Date(value).toLocaleTimeString()} stroke="#86a4c5" />
                <YAxis stroke="#86a4c5" />
                <Tooltip labelFormatter={(value) => formatDate(String(value))} />
                <Area type="monotone" dataKey="total" stroke="#69d2e7" fill="#69d2e730" />
                <Area type="monotone" dataKey="association" stroke="#34d399" fill="#34d39928" />
              </AreaChart>
            </ResponsiveContainer>
          </WidgetShell>
        );
      case "recentEvents":
        return (
          <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={remove}>
            <div className="table-shell"><table><thead><tr><th>Time</th><th>Event</th><th>Device</th><th>SSID</th></tr></thead><tbody>{dashboard.events.recent.map((item) => <tr key={`${item.occurredAt}-${item.type}-${item.clientDescription}`}><td>{new Date(item.occurredAt).toLocaleTimeString()}</td><td><strong>{item.description}</strong><span>{item.clientDescription}</span></td><td>{item.deviceName}</td><td>{item.ssidName}</td></tr>)}</tbody></table></div>
          </WidgetShell>
        );
      case "wanLatency":
        return (
          <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={remove}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dashboard.wan.latencyHistory}>
                <CartesianGrid strokeDasharray="3 3" stroke="#17304e" />
                <XAxis dataKey="time" tickFormatter={(value) => new Date(value).toLocaleTimeString()} stroke="#86a4c5" />
                <YAxis stroke="#86a4c5" />
                <Tooltip labelFormatter={(value) => formatDate(String(value))} />
                <Line type="monotone" dataKey="latencyMs" stroke="#58a6ff" dot={false} strokeWidth={2.5} />
              </LineChart>
            </ResponsiveContainer>
          </WidgetShell>
        );
      case "wanQuality":
        return (
          <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={remove}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dashboard.wan.qualityHistory}>
                <CartesianGrid strokeDasharray="3 3" stroke="#17304e" />
                <XAxis dataKey="time" tickFormatter={(value) => new Date(value).toLocaleTimeString()} stroke="#86a4c5" />
                <YAxis stroke="#86a4c5" />
                <Tooltip labelFormatter={(value) => formatDate(String(value))} />
                <Legend />
                <Line type="monotone" dataKey="lossPercent" stroke="#fb7185" dot={false} strokeWidth={2} />
                <Line type="monotone" dataKey="jitter" stroke="#f59e0b" dot={false} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </WidgetShell>
        );
    }

    return (
      <WidgetShell key={widget.id} title={definition.title} description={definition.description} onRemove={remove}>
        <EmptyState label="Widget type not supported." />
      </WidgetShell>
    );
  }

  const availableWidgets = WIDGET_DEFINITIONS;

  return (
    <div className="workspace-shell">
      <aside className={`side-nav ${navCollapsed ? "collapsed" : ""}`}>
        <button className="nav-toggle" onClick={() => setNavCollapsed((current) => !current)} aria-label="Toggle navigation">
          {navCollapsed ? ">" : "<"}
        </button>
        <div className="side-nav-brand">
          <div className="brand-mark"><LayoutDashboard size={18} /></div>
          {!navCollapsed ? <div><div className="eyebrow">Meraki Admin Console</div><h1>Adaptive Network Dashboard</h1></div> : null}
        </div>
        <nav className="nav-links">
          <button className={`nav-link ${activeView === "dashboard" ? "active" : ""}`} onClick={() => setActiveView("dashboard")}>
            <LayoutDashboard size={18} />
            {!navCollapsed ? <span>Dashboard</span> : null}
          </button>
          <button className={`nav-link ${activeView === "topology" ? "active" : ""}`} onClick={() => setActiveView("topology")}>
            <Router size={18} />
            {!navCollapsed ? <span>Topology</span> : null}
          </button>
        </nav>
      </aside>

      <main className="app-shell">
        <header className="topbar">
          <div className="brand">
            <div className="brand-mark">{activeView === "dashboard" ? <LayoutDashboard size={18} /> : <Router size={18} />}</div>
            <div>
              <div className="eyebrow">{activeView === "dashboard" ? "Meraki Admin Console" : "Meraki Topology Explorer"}</div>
              <h1>{activeView === "dashboard" ? "Adaptive Network Dashboard" : "Network Topology"}</h1>
            </div>
          </div>
          <div className="toolbar">
            <label className="control"><span>Network</span><select value={selectedNetwork} onChange={(event) => setSelectedNetwork(event.target.value)}>{networks.map((network) => <option key={network.id} value={network.id}>{network.organizationName} / {network.name}</option>)}</select></label>
            <label className="control"><span>Time Range</span><select value={timespan} onChange={(event) => setTimespan(Number(event.target.value))}>{TIME_RANGES.map((range) => <option key={range.value} value={range.value}>{range.label}</option>)}</select></label>
            <button className="action-button secondary" onClick={() => void refreshDashboard()}><RefreshCw size={16} />Refresh</button>
            {activeView === "dashboard" ? (
              <>
                <button className="action-button secondary" onClick={() => setBuilderOpen(true)}>
                  <BarChart3 size={16} />
                  Build Custom
                </button>
                <button className="action-button" onClick={() => setCatalogOpen(true)}><Grid2x2Plus size={16} />Add Widget</button>
              </>
            ) : null}
          </div>
        </header>

        <section className="hero-panel">
          <div className="hero-copy">
            <div className="hero-badge"><ShieldCheck size={14} />{activeView === "dashboard" ? "Built for network admins" : "Generated from the Meraki API"}</div>
            <h2>{dashboard?.network.name || "Loading network"} {activeView === "dashboard" ? "overview" : "topology"}</h2>
            <p>
              {activeView === "dashboard"
                ? "Sleek, live, and customizable. This dashboard starts with 20 admin-focused data views and lets you expand the surface with more charts, tables, and cards as your workflow evolves."
                : "Switch from analytics to physical context with the same network shell. Pull up the generated topology diagram, inspect the latest node and link counts, and keep it one click away from your live metrics."}
            </p>
          </div>
          <div className="hero-metrics">
            <div className="hero-metric"><Activity size={18} /><div><span>Health</span><strong>{dashboard ? dashboard.summary.healthScore : "--"}</strong></div></div>
            <div className="hero-metric"><Wifi size={18} /><div><span>Clients</span><strong>{dashboard ? formatNumber(dashboard.summary.totalClients) : "--"}</strong></div></div>
            <div className="hero-metric"><Router size={18} /><div><span>Topology</span><strong>{activeView === "topology" ? `${topologyMeta?.nodes ?? dashboard?.topology.nodes ?? 0} nodes` : dashboard ? `${dashboard.topology.nodes} nodes` : "--"}</strong></div></div>
            <div className="hero-metric"><BarChart3 size={18} /><div><span>{activeView === "topology" ? "Links" : "Updated"}</span><strong>{activeView === "topology" ? `${topologyMeta?.links ?? dashboard?.topology.links ?? 0}` : dashboard ? new Date(dashboard.fetchedAt).toLocaleTimeString() : "--"}</strong></div></div>
          </div>
        </section>

        {error ? <div className="error-banner">{error}</div> : null}
        {activeView === "dashboard" ? (
          <>
            <div className="layout-actions">
              <button className="text-button" onClick={resetDashboard}>Reset to default layout</button>
            </div>
            {loading && !dashboard ? <div className="loading-panel">Loading live Meraki data...</div> : null}

            <Grid className="layout" width={viewportWidth} rowHeight={44} layouts={normalizeLayouts(layouts, widgets)} onLayoutChange={(_currentLayout: Layout, nextLayouts: ResponsiveLayouts) => setLayouts(normalizeLayouts(nextLayouts, widgets))} breakpoints={{ lg: 1200, md: 996, sm: 768, xs: 480, xxs: 0 }} cols={BREAKPOINT_COLS} dragConfig={{ handle: ".widget-header" }} margin={[16, 16]}>
              {widgets.map((widget) => <div key={widget.id}>{renderWidget(widget)}</div>)}
            </Grid>
          </>
        ) : (
          <section className="topology-panel">
            <div className="topology-meta">
              <div className="topology-summary-card">
                <div className="eyebrow">Linked Artifact</div>
                <h3>Generated topology diagram</h3>
                <p>This view is the same topology output generated from the API-only builder, embedded into the admin console for quick switching.</p>
                <div className="topology-chips">
                  <span className="chip">Nodes {topologyMeta?.nodes ?? 0}</span>
                  <span className="chip">Links {topologyMeta?.links ?? 0}</span>
                </div>
                {topologyMeta?.generatedFrom ? <div className="topology-source">{topologyMeta.generatedFrom}</div> : null}
              </div>
              <div className="topology-summary-list">
                <div className="eyebrow">Summary</div>
                <ul>
                  {topologySummary.slice(0, 10).map((line) => <li key={line}>{line.replace(/^- /, "")}</li>)}
                </ul>
              </div>
            </div>
            <div className="topology-embed-shell">
              {topologyDoc ? (
                <iframe title="Network topology diagram" className="topology-frame" srcDoc={topologyDoc} />
              ) : (
                <div className="loading-panel">No topology artifact available for this network yet.</div>
              )}
            </div>
          </section>
        )}

        {catalogOpen ? (
        <div className="catalog-overlay" onClick={() => setCatalogOpen(false)}>
          <aside className="catalog-panel" onClick={(event) => event.stopPropagation()}>
            <div className="catalog-header"><div><div className="eyebrow">Widget Catalog</div><h3>Add to dashboard</h3></div><button className="ghost-button" onClick={() => setCatalogOpen(false)}><X size={18} /></button></div>
            <div className="catalog-builder-callout">
              <div>
                <strong>Want your own slice of the data?</strong>
                <span>Create a custom widget from available Meraki datasets.</span>
              </div>
              <button className="action-button secondary" onClick={() => { setCatalogOpen(false); setBuilderOpen(true); }}>
                <BarChart3 size={16} />
                Open Builder
              </button>
            </div>
            <div className="catalog-grid">
              {availableWidgets.map((widget) => {
                const currentCount = widgets.filter((item) => item.type === widget.type).length;
                return (
                  <button key={widget.type} className="catalog-card" onClick={() => addWidget(widget.type)}>
                    <div className="catalog-card-top">
                      <div className={`pill pill-${widget.kind}`}>{widget.kind}</div>
                      <div className="catalog-count">{currentCount} on dashboard</div>
                    </div>
                    <strong>{widget.title}</strong>
                    <span>{widget.description}</span>
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      ) : null}

        {builderOpen ? (
        <div className="catalog-overlay" onClick={() => setBuilderOpen(false)}>
          <aside className="catalog-panel builder-panel" onClick={(event) => event.stopPropagation()}>
            <div className="catalog-header">
              <div><div className="eyebrow">Custom Builder</div><h3>Create custom widget</h3></div>
              <button className="ghost-button" onClick={() => setBuilderOpen(false)}><X size={18} /></button>
            </div>
            <div className="builder-grid">
              <label className="control">
                <span>Widget Title</span>
                <input value={customDraft.title} onChange={(event) => setCustomDraft({ ...customDraft, title: event.target.value })} className="builder-input" />
              </label>
              <label className="control">
                <span>Data Source</span>
                <select value={customDraft.source} onChange={(event) => {
                  const nextSource = event.target.value as CustomWidgetConfig["source"];
                  const sourceDef = getSourceDefinition(nextSource);
                  const nextViz = sourceDef.visualizations.includes(customDraft.visualization) ? customDraft.visualization : sourceDef.visualizations[0];
                  setCustomDraft({
                    ...customDraft,
                    source: nextSource,
                    visualization: nextViz,
                    metric: sourceDef.metrics.includes(customDraft.metric) ? customDraft.metric : sourceDef.defaultMetric,
                    sort: sourceDef.sorts.includes(customDraft.sort) ? customDraft.sort : sourceDef.sorts[0],
                    filters: {},
                  });
                }}>
                  {CUSTOM_WIDGET_SOURCES.map((source) => <option key={source.id} value={source.id}>{source.label}</option>)}
                </select>
              </label>
              <label className="control">
                <span>Visualization</span>
                <select value={customDraft.visualization} onChange={(event) => setCustomDraft({ ...customDraft, visualization: event.target.value as CustomVisualization })}>
                  {customSourceDefinition.visualizations.map((visualization) => <option key={visualization} value={visualization}>{visualization}</option>)}
                </select>
              </label>
              <label className="control">
                <span>Metric</span>
                <select value={customDraft.metric} onChange={(event) => setCustomDraft({ ...customDraft, metric: event.target.value as CustomWidgetConfig["metric"] })}>
                  {customSourceDefinition.metrics.map((metric) => <option key={metric} value={metric}>{metric}</option>)}
                </select>
              </label>
              <label className="control">
                <span>Sort</span>
                <select value={customDraft.sort} onChange={(event) => setCustomDraft({ ...customDraft, sort: event.target.value as CustomSort })}>
                  {customSourceDefinition.sorts.map((sort) => <option key={sort} value={sort}>{sort}</option>)}
                </select>
              </label>
              <label className="control">
                <span>Row / Point Limit</span>
                <input type="number" min={3} max={24} value={customDraft.limit} onChange={(event) => setCustomDraft({ ...customDraft, limit: Number(event.target.value) || 8 })} className="builder-input" />
              </label>
            </div>
            {customSourceDefinition.filters.length ? (
              <div className="builder-filters">
                <div className="eyebrow">Filters</div>
                <div className="builder-grid">
                  {customSourceDefinition.filters.map((filter) => (
                    <label className="control" key={filter}>
                      <span>{filter}</span>
                      <select
                        value={customDraft.filters[filter] || ""}
                        onChange={(event) =>
                          setCustomDraft({
                            ...customDraft,
                            filters: {
                              ...customDraft.filters,
                              [filter]: event.target.value || undefined,
                            },
                          })
                        }
                      >
                        <option value="">All</option>
                        {((availableFilterOptions[filter] as string[] | undefined) || []).map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="builder-preview">
              <div className="eyebrow">Preview</div>
              <strong>{customDraft.title || getSourceDefinition(customDraft.source).label}</strong>
              <p>{getCustomWidgetDescription(customDraft)}</p>
            </div>
            <div className="builder-actions">
              <button className="action-button secondary" onClick={() => setBuilderOpen(false)}>Cancel</button>
              <button className="action-button" onClick={addCustomWidget}>Add Custom Widget</button>
            </div>
          </aside>
        </div>
      ) : null}
      </main>
    </div>
  );
}

export default App;
