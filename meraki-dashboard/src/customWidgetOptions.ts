import type { CustomFilterKey, CustomMetric, CustomSort, CustomVisualization, CustomWidgetSource } from "./types";

export type CustomSourceDefinition = {
  id: CustomWidgetSource;
  label: string;
  description: string;
  visualizations: CustomVisualization[];
  metrics: CustomMetric[];
  defaultMetric: CustomMetric;
  sorts: CustomSort[];
  filters: CustomFilterKey[];
};

export const CUSTOM_WIDGET_SOURCES: CustomSourceDefinition[] = [
  { id: "devicesByModel", label: "Devices by model", description: "Inventory grouped by hardware model", visualizations: ["bar", "pie", "table", "kpi"], metrics: ["count"], defaultMetric: "count", sorts: ["valueDesc", "valueAsc", "nameAsc"], filters: ["productType", "status"] },
  { id: "clientsByConnection", label: "Clients by connection", description: "Wireless versus wired mix", visualizations: ["bar", "pie", "table", "kpi"], metrics: ["count", "usage"], defaultMetric: "count", sorts: ["valueDesc", "valueAsc", "nameAsc"], filters: ["ssid", "ap", "vlan"] },
  { id: "clientsBySsid", label: "Clients by SSID", description: "Client count by SSID", visualizations: ["bar", "pie", "table", "kpi"], metrics: ["count", "usage"], defaultMetric: "count", sorts: ["valueDesc", "valueAsc", "nameAsc"], filters: ["connection", "ap", "vlan"] },
  { id: "clientsByAp", label: "Clients by access point", description: "Wireless load by AP", visualizations: ["bar", "pie", "table", "kpi"], metrics: ["count", "usage"], defaultMetric: "count", sorts: ["valueDesc", "valueAsc", "nameAsc"], filters: ["connection", "ssid", "vlan"] },
  { id: "clientsByOs", label: "Clients by OS", description: "Operating system distribution", visualizations: ["bar", "pie", "table", "kpi"], metrics: ["count", "usage"], defaultMetric: "count", sorts: ["valueDesc", "valueAsc", "nameAsc"], filters: ["connection", "ssid", "ap"] },
  { id: "clientsByManufacturer", label: "Clients by manufacturer", description: "Manufacturer breakdown", visualizations: ["bar", "pie", "table", "kpi"], metrics: ["count", "usage"], defaultMetric: "count", sorts: ["valueDesc", "valueAsc", "nameAsc"], filters: ["connection", "ssid", "ap"] },
  { id: "clientsByVlan", label: "Clients by VLAN", description: "Client count by VLAN", visualizations: ["bar", "pie", "table", "kpi"], metrics: ["count", "usage"], defaultMetric: "count", sorts: ["valueDesc", "valueAsc", "nameAsc"], filters: ["connection", "ssid", "ap"] },
  { id: "trafficApplications", label: "Traffic by application", description: "Application usage by bytes", visualizations: ["bar", "pie", "table", "kpi"], metrics: ["usage", "recv", "sent", "flows", "clients"], defaultMetric: "usage", sorts: ["valueDesc", "valueAsc", "nameAsc"], filters: [] },
  { id: "trafficDestinations", label: "Traffic by destination", description: "Destination usage by bytes", visualizations: ["bar", "pie", "table", "kpi"], metrics: ["usage", "recv", "sent", "flows", "clients"], defaultMetric: "usage", sorts: ["valueDesc", "valueAsc", "nameAsc"], filters: [] },
  { id: "eventCategories", label: "Event categories", description: "Event counts by category", visualizations: ["bar", "pie", "table", "kpi"], metrics: ["count"], defaultMetric: "count", sorts: ["valueDesc", "valueAsc", "nameAsc"], filters: ["eventType", "eventDevice", "ssid", "ap"] },
  { id: "eventTimeline", label: "Event timeline", description: "Time series for wireless events", visualizations: ["line", "table"], metrics: ["count"], defaultMetric: "count", sorts: ["latest"], filters: ["eventType", "eventDevice", "ssid", "ap"] },
  { id: "wanLatency", label: "WAN latency", description: "Latency over time", visualizations: ["line", "table", "kpi"], metrics: ["latencyMs"], defaultMetric: "latencyMs", sorts: ["latest"], filters: [] },
  { id: "wanQuality", label: "WAN quality", description: "Loss and jitter over time", visualizations: ["line", "table", "kpi"], metrics: ["lossPercent", "jitter", "latencyMs"], defaultMetric: "lossPercent", sorts: ["latest"], filters: [] },
  { id: "topClients", label: "Top clients", description: "Clients ranked by total usage", visualizations: ["table", "bar"], metrics: ["usage"], defaultMetric: "usage", sorts: ["valueDesc", "valueAsc", "nameAsc"], filters: ["connection", "ssid", "ap", "vlan"] },
  { id: "recentEvents", label: "Recent events", description: "Latest network event feed", visualizations: ["table"], metrics: ["count"], defaultMetric: "count", sorts: ["latest"], filters: ["eventType", "eventDevice", "ssid", "ap"] },
  { id: "cameraAttachments", label: "Camera attachments", description: "Camera to AP mapping", visualizations: ["table"], metrics: ["count"], defaultMetric: "count", sorts: ["nameAsc"], filters: ["ssid", "ap", "status"] },
  { id: "devicesLastSeen", label: "Devices last seen", description: "Recent device reporting", visualizations: ["table"], metrics: ["count"], defaultMetric: "count", sorts: ["latest", "nameAsc"], filters: ["productType", "status"] },
];

export function getSourceDefinition(source: CustomWidgetSource) {
  return CUSTOM_WIDGET_SOURCES.find((item) => item.id === source)!;
}
