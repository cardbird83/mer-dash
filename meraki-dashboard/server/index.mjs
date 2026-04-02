import cors from "cors";
import express from "express";
import fs from "node:fs";
import path from "node:path";

const PORT = Number(process.env.PORT || 8787);
const API_BASE = "https://api.meraki.com/api/v1";

const app = express();
app.use(cors());

function parseEnvFile() {
  const envPath = path.resolve(process.cwd(), "..", ".env");
  if (!fs.existsSync(envPath)) {
    return {};
  }

  return Object.fromEntries(
    fs
      .readFileSync(envPath, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#") && line.includes("="))
      .map((line) => {
        const [key, ...rest] = line.split("=");
        return [key.trim(), rest.join("=").trim().replace(/^['"]|['"]$/g, "")];
      }),
  );
}

function getApiKey() {
  const envValues = parseEnvFile();
  return (
    process.env.MERAKI_API_KEY ||
    process.env["meraki-api"] ||
    process.env.MERAKI_DASHBOARD_API_KEY ||
    envValues.MERAKI_API_KEY ||
    envValues["meraki-api"] ||
    envValues.MERAKI_DASHBOARD_API_KEY
  );
}

async function merakiFetch(resource, params = {}) {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error("Missing Meraki API key. Expected it in ../.env or process env.");
  }

  const url = new URL(`${API_BASE}${resource}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "X-Cisco-Meraki-API-Key": apiKey,
    },
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Meraki API ${response.status} ${url}: ${body}`);
  }

  return response.json();
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

function average(values) {
  if (!values.length) {
    return 0;
  }
  return sum(values) / values.length;
}

function slugify(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "unnamed";
}

function resolveTopologyPaths(network) {
  const baseDir = path.resolve(process.cwd(), "..", "output");
  const orgDir = slugify(network.organizationName);
  const networkDir = slugify(network.name);
  const artifactDir = path.join(baseDir, orgDir, networkDir);
  return {
    artifactDir,
    html: path.join(artifactDir, "topology.html"),
    summary: path.join(artifactDir, "summary.md"),
    json: path.join(artifactDir, "topology.json"),
  };
}

function groupAndSort(items, keySelector, valueSelector = () => 1, limit = 10) {
  const bucket = new Map();
  for (const item of items) {
    const key = keySelector(item) || "Unknown";
    bucket.set(key, (bucket.get(key) || 0) + valueSelector(item));
  }
  return [...bucket.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((left, right) => right.value - left.value)
    .slice(0, limit);
}

function normalizeMac(value) {
  return (value || "").toLowerCase().replace(/[^0-9a-f]/g, "");
}

function buildCameraAttachments(statuses, clients) {
  const apsBySerial = new Map(
    statuses
      .filter((device) => device.productType === "wireless")
      .map((device) => [device.serial, device]),
  );

  return statuses
    .filter((device) => device.productType === "camera")
    .map((camera) => {
      const nameToken = (camera.name || "").trim().toLowerCase().replace(/\s+/g, "-");
      const cameraMac = normalizeMac(camera.mac);
      const matchingClient = clients.find((client) => {
        if (client.recentDeviceConnection !== "Wireless") {
          return false;
        }
        const description = (client.description || "").toLowerCase();
        const clientMac = normalizeMac(client.mac);
        return (
          (nameToken && description.includes(nameToken)) ||
          (cameraMac && description.includes(cameraMac)) ||
          (cameraMac &&
            clientMac &&
            Math.abs(Number.parseInt(cameraMac, 16) - Number.parseInt(clientMac, 16)) <= 1)
        );
      });

      const accessPoint = matchingClient ? apsBySerial.get(matchingClient.recentDeviceSerial) : null;

      return {
        cameraName: camera.name,
        cameraModel: camera.model,
        accessPoint: accessPoint?.name || matchingClient?.recentDeviceName || "Unknown AP",
        apModel: accessPoint?.model || "Unknown model",
        ssid: matchingClient?.ssid || "Unknown SSID",
        connection: matchingClient?.recentDeviceConnection || "Unknown",
        clientStatus: matchingClient?.status || "Unknown",
        lastReportedAt: camera.lastReportedAt,
      };
    });
}

function buildEventTimeline(events, timespan) {
  if (!events.length) {
    return [];
  }

  const bucketSizeMs = timespan <= 7200 ? 15 * 60 * 1000 : timespan <= 86400 ? 60 * 60 * 1000 : 6 * 60 * 60 * 1000;
  const buckets = new Map();

  for (const event of events) {
    const ts = new Date(event.occurredAt).getTime();
    const bucketTs = Math.floor(ts / bucketSizeMs) * bucketSizeMs;
    const current = buckets.get(bucketTs) || {
      time: new Date(bucketTs).toISOString(),
      total: 0,
      association: 0,
      authentication: 0,
      disassociation: 0,
    };
    current.total += 1;
    if (event.type.includes("association")) {
      current.association += 1;
    } else if (event.type.includes("auth")) {
      current.authentication += 1;
    } else if (event.type.includes("deauth") || event.type.includes("disassociation")) {
      current.disassociation += 1;
    }
    buckets.set(bucketTs, current);
  }

  return [...buckets.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([, value]) => value);
}

function buildQualityHistory(samples) {
  return samples
    .filter((sample) => sample.latencyMs !== null || sample.lossPercent !== null || sample.jitter !== null)
    .map((sample) => ({
      time: sample.endTs,
      latencyMs: sample.latencyMs ?? 0,
      lossPercent: sample.lossPercent ?? 0,
      jitter: sample.jitter ?? 0,
    }));
}

function healthScore({ statuses, overview, lossSamples }) {
  const onlineDevices = statuses.filter((device) => device.status === "online").length;
  const deviceScore = statuses.length ? (onlineDevices / statuses.length) * 50 : 50;
  const clientScore = overview.counts.total > 0 ? Math.max(0, 30 - overview.counts.withHeavyUsage * 5) : 30;
  const lossAvg = average(lossSamples.map((sample) => sample.lossPercent ?? 0));
  const latencyAvg = average(lossSamples.map((sample) => sample.latencyMs ?? 0));
  const wanScore = Math.max(0, 20 - lossAvg * 4 - Math.max(0, latencyAvg - 20) * 0.2);
  return Math.round(Math.min(100, deviceScore + clientScore + wanScore));
}

async function loadNetworks() {
  const organizations = await merakiFetch("/organizations");
  const allNetworks = [];
  for (const organization of organizations) {
    const networks = await merakiFetch(`/organizations/${organization.id}/networks`);
    for (const network of networks) {
      allNetworks.push({
        id: network.id,
        name: network.name,
        organizationId: organization.id,
        organizationName: organization.name,
        productTypes: network.productTypes || [],
      });
    }
  }
  return allNetworks;
}

app.get("/api/networks", async (_req, res) => {
  try {
    const networks = await loadNetworks();
    res.json({ networks });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.get("/api/dashboard", async (req, res) => {
  try {
    const networkId = String(req.query.networkId || "");
    const timespan = Number(req.query.timespan || 86400);
    if (!networkId) {
      res.status(400).json({ message: "networkId is required" });
      return;
    }

    const networks = await loadNetworks();
    const network = networks.find((item) => item.id === networkId);
    if (!network) {
      res.status(404).json({ message: `Network ${networkId} not found` });
      return;
    }

    const [statuses, topology, clients, overview, traffic, eventsResponse, uplinksResponse] = await Promise.all([
      merakiFetch(`/organizations/${network.organizationId}/devices/statuses`),
      merakiFetch(`/networks/${networkId}/topology/linkLayer`),
      merakiFetch(`/networks/${networkId}/clients`, { timespan, perPage: 1000 }),
      merakiFetch(`/networks/${networkId}/clients/overview`, { timespan }),
      merakiFetch(`/networks/${networkId}/traffic`, { timespan }),
      merakiFetch(`/networks/${networkId}/events`, { perPage: 1000, productType: "wireless" }),
      merakiFetch(`/organizations/${network.organizationId}/appliance/uplink/statuses`),
    ]);

    const networkStatuses = statuses.filter((device) => device.networkId === networkId);
    const rootAppliance = networkStatuses.find((device) => device.productType === "appliance");
    const uplinkStatus = uplinksResponse.find((entry) => entry.networkId === networkId) || null;
    const lossSamples = rootAppliance
      ? await merakiFetch(`/devices/${rootAppliance.serial}/lossAndLatencyHistory`, {
          timespan,
          ip: "8.8.8.8",
        })
      : [];

    const cameraAttachments = buildCameraAttachments(networkStatuses, clients);
    const qualityHistory = buildQualityHistory(lossSamples);

    const payload = {
      fetchedAt: new Date().toISOString(),
      organization: {
        id: network.organizationId,
        name: network.organizationName,
      },
      network,
      timespan,
      summary: {
        healthScore: healthScore({ statuses: networkStatuses, overview, lossSamples }),
        onlineDevices: networkStatuses.filter((device) => device.status === "online").length,
        offlineDevices: networkStatuses.filter((device) => device.status !== "online").length,
        totalClients: overview.counts.total,
        heavyUsageClients: overview.counts.withHeavyUsage,
        topApplication: groupAndSort(traffic, (item) => item.application, (item) => item.recv + item.sent, 1)[0]?.name || "No traffic",
        avgLatencyMs: Number(average(qualityHistory.map((item) => item.latencyMs)).toFixed(2)),
        avgLossPercent: Number(average(qualityHistory.map((item) => item.lossPercent)).toFixed(2)),
        avgJitterMs: Number(average(qualityHistory.map((item) => item.jitter)).toFixed(2)),
      },
      devices: {
        statuses: networkStatuses,
        byProductType: [...new Set(networkStatuses.map((device) => device.productType))].map((productType) => {
          const matching = networkStatuses.filter((device) => device.productType === productType);
          return {
            name: productType,
            online: matching.filter((device) => device.status === "online").length,
            offline: matching.filter((device) => device.status !== "online").length,
          };
        }),
        byModel: groupAndSort(networkStatuses, (device) => device.model, () => 1, 8),
        lastSeen: networkStatuses
          .map((device) => ({
            name: device.name,
            model: device.model,
            productType: device.productType,
            status: device.status,
            lastReportedAt: device.lastReportedAt,
          }))
          .sort((left, right) => right.lastReportedAt.localeCompare(left.lastReportedAt)),
        uplinks: uplinkStatus?.uplinks || [],
      },
      topology: {
        nodes: topology.nodes?.length || 0,
        links: topology.links?.length || 0,
        cameraAttachments,
      },
      clients: {
        items: clients,
        byConnection: groupAndSort(clients, (client) => client.recentDeviceConnection || "Unknown", () => 1, 8),
        bySsid: groupAndSort(clients.filter((client) => client.ssid), (client) => client.ssid, () => 1, 8),
        byAp: groupAndSort(
          clients.filter((client) => client.recentDeviceConnection === "Wireless"),
          (client) => client.recentDeviceName || "Unknown AP",
          () => 1,
          8,
        ),
        byOs: groupAndSort(clients, (client) => client.os || client.model || "Unknown", () => 1, 8),
        byManufacturer: groupAndSort(clients, (client) => client.manufacturer || "Unknown", () => 1, 8),
        byVlan: groupAndSort(clients, (client) => client.vlan || client.namedVlan || "Unassigned", () => 1, 8),
        topUsage: [...clients]
          .sort((left, right) => (right.usage?.total || 0) - (left.usage?.total || 0))
          .slice(0, 10)
          .map((client) => ({
            name: client.description || client.mac,
            ip: client.ip,
            connection: client.recentDeviceConnection,
            usage: client.usage?.total || 0,
            recentDeviceName: client.recentDeviceName || "Unknown",
          })),
      },
      traffic: {
        items: traffic,
        topApplications: groupAndSort(traffic, (item) => item.application || "Unknown", (item) => item.recv + item.sent, 10),
        topDestinations: groupAndSort(traffic, (item) => item.destination || "Unknown", (item) => item.recv + item.sent, 10),
      },
      events: {
        items: eventsResponse.events || [],
        recent: (eventsResponse.events || []).slice(0, 15).map((event) => ({
          occurredAt: event.occurredAt,
          description: event.description,
          deviceName: event.deviceName || "Unknown device",
          ssidName: event.ssidName || "N/A",
          type: event.type,
          clientDescription: event.clientDescription || event.clientMac || "Unknown client",
        })),
        timeline: buildEventTimeline(eventsResponse.events || [], timespan),
        categories: groupAndSort(eventsResponse.events || [], (event) => event.category || event.type, () => 1, 8),
      },
      wan: {
        latencyHistory: qualityHistory.map((item) => ({ time: item.time, latencyMs: item.latencyMs })),
        qualityHistory,
      },
    };

    res.json(payload);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.get("/api/topology", async (req, res) => {
  try {
    const networkId = String(req.query.networkId || "");
    if (!networkId) {
      res.status(400).json({ message: "networkId is required" });
      return;
    }

    const networks = await loadNetworks();
    const network = networks.find((item) => item.id === networkId);
    if (!network) {
      res.status(404).json({ message: `Network ${networkId} not found` });
      return;
    }

    const topologyPaths = resolveTopologyPaths(network);
    if (!fs.existsSync(topologyPaths.html)) {
      res.status(404).json({
        message: `No generated topology artifact found for ${network.organizationName} / ${network.name}. Run build_topology.py first.`,
      });
      return;
    }

    const html = fs.readFileSync(topologyPaths.html, "utf8");
    const summary = fs.existsSync(topologyPaths.summary) ? fs.readFileSync(topologyPaths.summary, "utf8") : "";
    const topologyJson = fs.existsSync(topologyPaths.json)
      ? JSON.parse(fs.readFileSync(topologyPaths.json, "utf8"))
      : null;

    res.json({
      network,
      generatedFrom: topologyPaths.artifactDir,
      html,
      summary,
      topology: topologyJson,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`Meraki dashboard API listening on http://localhost:${PORT}`);
});
