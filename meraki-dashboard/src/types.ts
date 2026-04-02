export type NamedValue = {
  name: string;
  value: number;
};

export type ProductStatus = {
  name: string;
  online: number;
  offline: number;
};

export type DeviceStatus = {
  name: string;
  model: string;
  productType: string;
  status: string;
  lastReportedAt: string;
};

export type ClientUsage = {
  name: string;
  ip: string;
  connection: string;
  usage: number;
  recentDeviceName: string;
};

export type CameraAttachment = {
  cameraName: string;
  cameraModel: string;
  accessPoint: string;
  apModel: string;
  ssid: string;
  connection: string;
  clientStatus: string;
  lastReportedAt: string;
};

export type EventPoint = {
  time: string;
  total: number;
  association: number;
  authentication: number;
  disassociation: number;
};

export type RecentEvent = {
  occurredAt: string;
  description: string;
  deviceName: string;
  ssidName: string;
  type: string;
  clientDescription: string;
};

export type QualityPoint = {
  time: string;
  latencyMs: number;
  lossPercent: number;
  jitter: number;
};

export type DashboardData = {
  fetchedAt: string;
  organization: {
    id: string;
    name: string;
  };
  network: {
    id: string;
    name: string;
    organizationId: string;
    organizationName: string;
    productTypes: string[];
  };
  timespan: number;
  summary: {
    healthScore: number;
    onlineDevices: number;
    offlineDevices: number;
    totalClients: number;
    heavyUsageClients: number;
    topApplication: string;
    avgLatencyMs: number;
    avgLossPercent: number;
    avgJitterMs: number;
  };
  devices: {
    statuses: DeviceStatus[];
    byProductType: ProductStatus[];
    byModel: NamedValue[];
    lastSeen: DeviceStatus[];
    uplinks: Array<{
      interface: string;
      status: string;
      ip?: string | null;
      publicIp?: string | null;
      gateway?: string | null;
      provider?: string | null;
    }>;
  };
  topology: {
    nodes: number;
    links: number;
    cameraAttachments: CameraAttachment[];
  };
  clients: {
    items: Array<Record<string, unknown>>;
    byConnection: NamedValue[];
    bySsid: NamedValue[];
    byAp: NamedValue[];
    byOs: NamedValue[];
    byManufacturer: NamedValue[];
    byVlan: NamedValue[];
    topUsage: ClientUsage[];
  };
  traffic: {
    items: Array<Record<string, unknown>>;
    topApplications: NamedValue[];
    topDestinations: NamedValue[];
  };
  events: {
    items: Array<Record<string, unknown>>;
    recent: RecentEvent[];
    timeline: EventPoint[];
    categories: NamedValue[];
  };
  wan: {
    latencyHistory: Array<{ time: string; latencyMs: number }>;
    qualityHistory: QualityPoint[];
  };
};

export type NetworkOption = {
  id: string;
  name: string;
  organizationId: string;
  organizationName: string;
  productTypes: string[];
};

export type WidgetType =
  | "custom"
  | "healthScore"
  | "onlineDevices"
  | "activeClients"
  | "heavyUsageClients"
  | "deviceStatusByType"
  | "clientsByConnection"
  | "ssidDistribution"
  | "apClientLoad"
  | "cameraAttachments"
  | "topApplications"
  | "topDestinations"
  | "topClientsByUsage"
  | "clientOsMix"
  | "clientManufacturerMix"
  | "vlanDistribution"
  | "eventTimeline"
  | "eventCategories"
  | "recentEvents"
  | "wanLatency"
  | "wanQuality";

export type CustomWidgetSource =
  | "devicesByModel"
  | "clientsByConnection"
  | "clientsBySsid"
  | "clientsByAp"
  | "clientsByOs"
  | "clientsByManufacturer"
  | "clientsByVlan"
  | "trafficApplications"
  | "trafficDestinations"
  | "eventCategories"
  | "eventTimeline"
  | "wanLatency"
  | "wanQuality"
  | "topClients"
  | "recentEvents"
  | "cameraAttachments"
  | "devicesLastSeen";

export type CustomVisualization = "bar" | "pie" | "line" | "table" | "kpi";

export type CustomMetric =
  | "count"
  | "usage"
  | "recv"
  | "sent"
  | "flows"
  | "clients"
  | "latencyMs"
  | "lossPercent"
  | "jitter";

export type CustomSort =
  | "valueDesc"
  | "valueAsc"
  | "nameAsc"
  | "latest";

export type CustomFilterKey =
  | "productType"
  | "status"
  | "connection"
  | "ssid"
  | "ap"
  | "vlan"
  | "eventType"
  | "eventDevice";

export type CustomWidgetConfig = {
  title: string;
  source: CustomWidgetSource;
  visualization: CustomVisualization;
  metric: CustomMetric;
  sort: CustomSort;
  limit: number;
  filters: Partial<Record<CustomFilterKey, string>>;
};

export type WidgetDefinition = {
  type: WidgetType;
  title: string;
  description: string;
  kind: "kpi" | "chart" | "table";
  defaultSize: { w: number; h: number };
};

export type WidgetInstance = {
  id: string;
  type: WidgetType;
  title?: string;
  description?: string;
  customConfig?: CustomWidgetConfig;
};
