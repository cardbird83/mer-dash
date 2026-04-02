import type { WidgetDefinition, WidgetType } from "./types";

export const TIME_RANGES = [
  { label: "2 Hours", value: 7200 },
  { label: "24 Hours", value: 86400 },
  { label: "7 Days", value: 604800 },
  { label: "30 Days", value: 2592000 },
];

export const WIDGET_DEFINITIONS: WidgetDefinition[] = [
  { type: "healthScore", title: "Network Health", description: "Composite health score", kind: "kpi", defaultSize: { w: 3, h: 5 } },
  { type: "onlineDevices", title: "Online Devices", description: "Current device availability", kind: "kpi", defaultSize: { w: 3, h: 5 } },
  { type: "activeClients", title: "Active Clients", description: "Total active clients in the range", kind: "kpi", defaultSize: { w: 3, h: 5 } },
  { type: "heavyUsageClients", title: "Heavy Usage Clients", description: "Clients flagged with heavy usage", kind: "kpi", defaultSize: { w: 3, h: 5 } },
  { type: "deviceStatusByType", title: "Device Status by Type", description: "Online versus offline hardware", kind: "chart", defaultSize: { w: 6, h: 6 } },
  { type: "clientsByConnection", title: "Clients by Connection", description: "Wireless versus wired client mix", kind: "chart", defaultSize: { w: 4, h: 6 } },
  { type: "ssidDistribution", title: "SSID Distribution", description: "Client counts by SSID", kind: "chart", defaultSize: { w: 4, h: 6 } },
  { type: "apClientLoad", title: "AP Client Load", description: "Wireless load by access point", kind: "chart", defaultSize: { w: 6, h: 6 } },
  { type: "cameraAttachments", title: "Camera Attachments", description: "Camera to access point mapping", kind: "table", defaultSize: { w: 6, h: 5 } },
  { type: "topApplications", title: "Top Applications", description: "Most active applications by bytes", kind: "chart", defaultSize: { w: 6, h: 6 } },
  { type: "topDestinations", title: "Top Destinations", description: "Most active destinations by bytes", kind: "chart", defaultSize: { w: 6, h: 6 } },
  { type: "topClientsByUsage", title: "Top Clients by Usage", description: "Heaviest talkers", kind: "table", defaultSize: { w: 6, h: 5 } },
  { type: "clientOsMix", title: "Client OS Mix", description: "Operating system distribution", kind: "chart", defaultSize: { w: 4, h: 6 } },
  { type: "clientManufacturerMix", title: "Manufacturer Mix", description: "Client manufacturers in the range", kind: "chart", defaultSize: { w: 6, h: 6 } },
  { type: "vlanDistribution", title: "VLAN Distribution", description: "Clients by VLAN", kind: "chart", defaultSize: { w: 4, h: 6 } },
  { type: "eventTimeline", title: "Event Timeline", description: "Associations, auth, and disassociations", kind: "chart", defaultSize: { w: 8, h: 6 } },
  { type: "eventCategories", title: "Event Categories", description: "Recent event mix", kind: "chart", defaultSize: { w: 4, h: 6 } },
  { type: "recentEvents", title: "Recent Events", description: "Latest network activity feed", kind: "table", defaultSize: { w: 8, h: 6 } },
  { type: "wanLatency", title: "WAN Latency", description: "MX latency history", kind: "chart", defaultSize: { w: 6, h: 6 } },
  { type: "wanQuality", title: "WAN Quality", description: "Loss and jitter history", kind: "chart", defaultSize: { w: 6, h: 6 } },
];

export const DEFAULT_WIDGET_TYPES: WidgetType[] = WIDGET_DEFINITIONS.map((widget) => widget.type);

export function getWidgetDefinition(type: WidgetType) {
  return WIDGET_DEFINITIONS.find((widget) => widget.type === type)!;
}
