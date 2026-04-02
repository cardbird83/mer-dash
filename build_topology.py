from __future__ import annotations

import argparse
import html
import json
import os
import re
import sys
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib import error, parse, request


API_BASE = "https://api.meraki.com/api/v1"
API_KEY_CANDIDATES = (
    "MERAKI_API_KEY",
    "meraki-api",
    "MERAKI_DASHBOARD_API_KEY",
)


@dataclass
class MerakiClient:
    api_key: str

    def get(self, path: str, params: dict[str, Any] | None = None) -> Any:
        query = f"?{parse.urlencode(params)}" if params else ""
        url = f"{API_BASE}{path}{query}"
        req = request.Request(
            url,
            headers={
                "Accept": "application/json",
                "X-Cisco-Meraki-API-Key": self.api_key,
            },
        )
        try:
            with request.urlopen(req, timeout=30) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"Meraki API error {exc.code} for {url}: {body}") from exc
        except error.URLError as exc:
            raise RuntimeError(f"Failed to reach Meraki API at {url}: {exc}") from exc

    def organizations(self) -> list[dict[str, Any]]:
        return self.get("/organizations")

    def networks(self, organization_id: str) -> list[dict[str, Any]]:
        return self.get(f"/organizations/{organization_id}/networks")

    def topology(self, network_id: str) -> dict[str, Any]:
        return self.get(f"/networks/{network_id}/topology/linkLayer")

    def network_clients(self, network_id: str, timespan: int = 86400, per_page: int = 1000) -> list[dict[str, Any]]:
        return self.get(
            f"/networks/{network_id}/clients",
            params={"timespan": timespan, "perPage": per_page},
        )


def parse_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values

    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip().strip("'").strip('"')
    return values


def resolve_api_key(env_file: Path) -> str:
    env_values = parse_env_file(env_file)
    for key in API_KEY_CANDIDATES:
        if os.getenv(key):
            return os.environ[key]
        if env_values.get(key):
            return env_values[key]
    keys = ", ".join(API_KEY_CANDIDATES)
    raise RuntimeError(f"No Meraki API key found. Expected one of: {keys}")


def slugify(value: str) -> str:
    value = value.strip().lower()
    value = re.sub(r"[^a-z0-9]+", "-", value)
    return value.strip("-") or "unnamed"


def format_timestamp(value: str | None) -> str:
    if not value:
        return "unknown"
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    except ValueError:
        return value


def first_title_line(value: str) -> str:
    return value.split("\\n")[0]


def inline_title(value: str) -> str:
    return value.replace("\\n", " | ")


def node_title(node: dict[str, Any]) -> str:
    node_type = node.get("type", "unknown")
    if node_type == "device":
        device = node.get("device", {})
        name = device.get("name") or device.get("serial") or node.get("mac") or node["derivedId"]
        model = device.get("model")
        product_type = device.get("productType")
        clients = device.get("clients", {}).get("counts", {}).get("total")
        parts = [name]
        if model:
            parts.append(model)
        if product_type:
            parts.append(product_type)
        if clients is not None:
            parts.append(f"clients={clients}")
        return "\\n".join(parts)
    if node_type == "stack":
        stack = node.get("stack", {})
        return "\\n".join(filter(None, [stack.get("name", "stack"), f"id={stack.get('id')}"]))
    if node_type == "discovered":
        discovered = node.get("discovered", {})
        lldp = discovered.get("lldp", {})
        cdp = discovered.get("cdp", {})
        name = lldp.get("systemName") or cdp.get("deviceId") or node["derivedId"]
        detail = lldp.get("managementAddress") or cdp.get("managementAddress") or node.get("mac")
        return "\\n".join(filter(None, [name, detail]))
    return node["derivedId"]


def node_shape(node: dict[str, Any]) -> tuple[str, str]:
    node_type = node.get("type", "unknown")
    if node_type == "device":
        product_type = node.get("device", {}).get("productType", "")
        if product_type == "appliance":
            return "([", "])"
        if product_type == "wireless":
            return "{{", "}}"
        if product_type == "camera":
            return "[/", "/]"
        return "[", "]"
    if node_type == "stack":
        return "[[", "]]"
    if node_type == "discovered":
        return "(", ")"
    return "(", ")"


def mermaid_node(node: dict[str, Any]) -> str:
    node_id = f"n_{slugify(node['derivedId'])}"
    left, right = node_shape(node)
    return f'{node_id}{left}"{node_title(node).replace(chr(34), chr(39))}"{right}'


def link_label(link: dict[str, Any]) -> str:
    labels: list[str] = []
    for end in link.get("ends", []):
        device_name = end.get("device", {}).get("name")
        discovered = end.get("discovered") or {}
        lldp = discovered.get("lldp") or {}
        cdp = discovered.get("cdp") or {}
        port = lldp.get("portDescription") or lldp.get("portId") or cdp.get("portId")
        vlan = cdp.get("nativeVlan")
        pieces = []
        if device_name:
            pieces.append(device_name)
        if port:
            pieces.append(port)
        if vlan is not None:
            pieces.append(f"vlan {vlan}")
        if pieces:
            labels.append(" / ".join(pieces))
    return " <> ".join(labels)


def normalize_mac(value: str | None) -> str:
    if not value:
        return ""
    return re.sub(r"[^0-9a-f]", "", value.lower())


def describe_wireless_attachment(camera: dict[str, Any], clients: list[dict[str, Any]]) -> dict[str, str] | None:
    device = camera.get("device", {})
    camera_name = (device.get("name") or "").strip().lower()
    serial = device.get("serial")
    mac = normalize_mac(camera.get("mac"))

    for client in clients:
        if client.get("recentDeviceConnection") != "Wireless":
            continue
        description = (client.get("description") or "").strip().lower()
        client_mac = normalize_mac(client.get("mac"))
        recent_device_serial = client.get("recentDeviceSerial")
        recent_device_name = client.get("recentDeviceName")
        ssid = client.get("ssid")

        if camera_name and camera_name.replace(" ", "-") in description:
            return {
                "apSerial": recent_device_serial,
                "apName": recent_device_name,
                "ssid": ssid or "",
            }
        if mac and (mac in description or (client_mac and abs(int(client_mac, 16) - int(mac, 16)) <= 1)):
            return {
                "apSerial": recent_device_serial,
                "apName": recent_device_name,
                "ssid": ssid or "",
            }
        if serial and description and serial.lower() in description:
            return {
                "apSerial": recent_device_serial,
                "apName": recent_device_name,
                "ssid": ssid or "",
            }
    return None


def simplify_topology(topology: dict[str, Any], clients: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    nodes = topology.get("nodes", [])
    links = topology.get("links", [])
    clients = clients or []
    node_map = {node["derivedId"]: node for node in nodes}
    links_by_node: dict[str, list[dict[str, Any]]] = {}
    for link in links:
        for end in link.get("ends", []):
            node_id = end.get("node", {}).get("derivedId")
            if node_id:
                links_by_node.setdefault(node_id, []).append(link)

    suppressed_nodes: set[str] = set()
    replacement_links: list[dict[str, Any]] = []

    for node in nodes:
        node_id = node["derivedId"]
        if node.get("type") != "unknown":
            continue

        attached_links = links_by_node.get(node_id, [])
        if len(attached_links) != 2:
            continue

        neighbor_ids: list[str] = []
        for link in attached_links:
            ends = link.get("ends", [])
            other = next((end for end in ends if end.get("node", {}).get("derivedId") != node_id), None)
            if other:
                neighbor_ids.append(other["node"]["derivedId"])

        if len(neighbor_ids) != 2:
            continue

        left = node_map.get(neighbor_ids[0])
        right = node_map.get(neighbor_ids[1])
        if not left or not right:
            continue

        pair = [left, right]
        camera = next(
            (
                item
                for item in pair
                if item.get("type") == "device" and item.get("device", {}).get("productType") == "camera"
            ),
            None,
        )
        root = next((item for item in pair if item.get("root")), None)
        if not camera or not root:
            continue

        wireless_attachment = describe_wireless_attachment(camera, clients)
        ap_node = None
        if wireless_attachment:
            ap_node = next(
                (
                    item
                    for item in nodes
                    if item.get("type") == "device"
                    and item.get("device", {}).get("serial") == wireless_attachment.get("apSerial")
                ),
                None,
            )

        camera_link = next(
            (
                link
                for link in attached_links
                if any(end.get("node", {}).get("derivedId") == camera["derivedId"] for end in link.get("ends", []))
            ),
            None,
        )
        root_link = next(
            (
                link
                for link in attached_links
                if any(end.get("node", {}).get("derivedId") == root["derivedId"] for end in link.get("ends", []))
            ),
            None,
        )
        if not camera_link or not root_link:
            continue

        replacement_links.append(
            {
                "ends": [
                    {
                        "node": {
                            "derivedId": (ap_node or root)["derivedId"],
                            "type": (ap_node or root).get("type", "device"),
                        },
                        "device": {
                            "serial": (ap_node or root).get("device", {}).get("serial"),
                            "name": (ap_node or root).get("device", {}).get("name"),
                        },
                        "discovered": {
                            "lldp": {
                                "portDescription": (
                                    f"ssid {wireless_attachment['ssid']}"
                                    if wireless_attachment and wireless_attachment.get("ssid")
                                    else "wireless uplink"
                                )
                            },
                            "cdp": None,
                        },
                    },
                    {
                        "node": {"derivedId": camera["derivedId"], "type": camera.get("type", "device")},
                        "device": {
                            "serial": camera.get("device", {}).get("serial"),
                            "name": camera.get("device", {}).get("name"),
                        },
                        "discovered": {
                            "lldp": {"portDescription": "wifi"},
                            "cdp": None,
                        },
                    },
                ],
                "lastReportedAt": camera_link.get("lastReportedAt") or root_link.get("lastReportedAt"),
                "synthetic": {
                    "reason": "collapsed unknown intermediary for wireless camera uplink",
                    "sourceNode": node_id,
                    "attachedTo": (ap_node or root).get("device", {}).get("name"),
                },
            }
        )
        suppressed_nodes.add(node_id)

    simplified_links: list[dict[str, Any]] = []
    for link in links:
        ends = link.get("ends", [])
        end_ids = {end.get("node", {}).get("derivedId") for end in ends}
        if end_ids & suppressed_nodes:
            continue
        simplified_links.append(link)

    simplified_nodes = [node for node in nodes if node["derivedId"] not in suppressed_nodes]
    simplified_links.extend(replacement_links)

    return {
        "nodes": simplified_nodes,
        "links": simplified_links,
        "errors": topology.get("errors", []),
        "transformations": {
            "suppressedUnknownNodes": sorted(suppressed_nodes),
            "syntheticLinks": len(replacement_links),
        },
    }


def build_mermaid(topology: dict[str, Any], network_name: str) -> str:
    lines = [
        "---",
        f"title: {network_name} topology",
        "---",
        "graph TD",
    ]
    nodes = topology.get("nodes", [])
    links = topology.get("links", [])
    for node in nodes:
        lines.append(f"    {mermaid_node(node)}")
    for link in links:
        ends = link.get("ends", [])
        if len(ends) != 2:
            continue
        left = f"n_{slugify(ends[0]['node']['derivedId'])}"
        right = f"n_{slugify(ends[1]['node']['derivedId'])}"
        label = link_label(link).replace('"', "'")
        if label:
            lines.append(f'    {left} <-->|"{label}"| {right}')
        else:
            lines.append(f"    {left} --- {right}")
    return "\n".join(lines) + "\n"


def build_summary(organization: dict[str, Any], network: dict[str, Any], topology: dict[str, Any]) -> str:
    nodes = topology.get("nodes", [])
    links = topology.get("links", [])
    errors = topology.get("errors", [])
    root_nodes = [node for node in nodes if node.get("root")]
    root_titles = [first_title_line(node_title(node)) for node in root_nodes]
    lines = [
        f"# {network['name']} topology summary",
        "",
        f"- Organization: {organization['name']} ({organization['id']})",
        f"- Network: {network['name']} ({network['id']})",
        f"- Captured: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')}",
        f"- Nodes: {len(nodes)}",
        f"- Links: {len(links)}",
        f"- Root nodes: {', '.join(root_titles) or 'none'}",
        "",
        "## Devices",
        "",
    ]
    for node in nodes:
        if node.get("type") != "device":
            continue
        device = node.get("device", {})
        status = device.get("status", "unknown")
        clients = device.get("clients", {}).get("counts", {}).get("total", "unknown")
        lines.append(
            f"- {device.get('name', node['derivedId'])}: {device.get('model', 'unknown model')}, "
            f"{device.get('productType', 'unknown type')}, status={status}, clients={clients}, "
            f"lastReported={format_timestamp(device.get('lastReportedAt'))}"
        )
    if any(node.get("type") != "device" for node in nodes):
        lines.extend(["", "## Non-device nodes", ""])
        for node in nodes:
            if node.get("type") == "device":
                continue
            lines.append(f"- {node.get('type', 'unknown')}: {inline_title(node_title(node))}")
    lines.extend(["", "## Links", ""])
    for link in links:
        ends = link.get("ends", [])
        if len(ends) != 2:
            lines.append("- Skipped malformed link with unexpected endpoint count")
            continue
        left_node = next((n for n in nodes if n["derivedId"] == ends[0]["node"]["derivedId"]), None)
        right_node = next((n for n in nodes if n["derivedId"] == ends[1]["node"]["derivedId"]), None)
        left_name = first_title_line(node_title(left_node or {"derivedId": ends[0]["node"]["derivedId"]}))
        right_name = first_title_line(node_title(right_node or {"derivedId": ends[1]["node"]["derivedId"]}))
        details = link_label(link)
        last_reported = format_timestamp(link.get("lastReportedAt"))
        suffix = f" ({details})" if details else ""
        lines.append(f"- {left_name} <-> {right_name}{suffix}; lastReported={last_reported}")
    if errors:
        lines.extend(["", "## API errors", ""])
        lines.extend(f"- {item}" for item in errors)
    return "\n".join(lines) + "\n"


def node_kind(node: dict[str, Any]) -> str:
    if node.get("type") != "device":
        return node.get("type", "unknown")
    return node.get("device", {}).get("productType", "device")


def node_display_name(node: dict[str, Any]) -> str:
    return first_title_line(node_title(node))


def node_meta_lines(node: dict[str, Any]) -> list[str]:
    if node.get("type") == "device":
        device = node.get("device", {})
        lines = []
        if device.get("model"):
            lines.append(device["model"])
        if device.get("status"):
            lines.append(device["status"])
        clients = device.get("clients", {}).get("counts", {}).get("total")
        if clients is not None:
            lines.append(f"{clients} clients")
        return lines
    return inline_title(node_title(node)).split(" | ")[1:]


def product_accent(kind: str) -> tuple[str, str]:
    accents = {
        "appliance": ("#ff7a59", "#ffd2c7"),
        "wireless": ("#2dc4b2", "#bbf7f0"),
        "camera": ("#5ea0ff", "#dbeafe"),
        "switch": ("#a78bfa", "#ede9fe"),
        "stack": ("#f59e0b", "#fde68a"),
        "discovered": ("#94a3b8", "#e2e8f0"),
        "unknown": ("#64748b", "#cbd5e1"),
    }
    return accents.get(kind, ("#64748b", "#e2e8f0"))


def layout_topology(topology: dict[str, Any]) -> tuple[dict[str, tuple[int, int]], list[list[str]]]:
    nodes = topology.get("nodes", [])
    links = topology.get("links", [])
    adjacency: dict[str, set[str]] = {node["derivedId"]: set() for node in nodes}
    for link in links:
        ends = link.get("ends", [])
        if len(ends) != 2:
            continue
        left = ends[0]["node"]["derivedId"]
        right = ends[1]["node"]["derivedId"]
        adjacency.setdefault(left, set()).add(right)
        adjacency.setdefault(right, set()).add(left)

    roots = [node["derivedId"] for node in nodes if node.get("root")]
    if not roots and nodes:
        roots = [nodes[0]["derivedId"]]

    levels: list[list[str]] = []
    seen: set[str] = set()
    frontier = roots[:]
    while frontier:
        level: list[str] = []
        next_frontier: list[str] = []
        for node_id in frontier:
            if node_id in seen:
                continue
            seen.add(node_id)
            level.append(node_id)
            neighbors = sorted(adjacency.get(node_id, set()))
            for neighbor in neighbors:
                if neighbor not in seen:
                    next_frontier.append(neighbor)
        if level:
            levels.append(level)
        frontier = next_frontier

    remaining = [node["derivedId"] for node in nodes if node["derivedId"] not in seen]
    if remaining:
        levels.append(remaining)

    positions: dict[str, tuple[int, int]] = {}
    card_width = 260
    card_height = 120
    gap_x = 80
    gap_y = 140

    max_nodes = max((len(level) for level in levels), default=1)
    total_width = max_nodes * card_width + max(max_nodes - 1, 0) * gap_x
    start_x = 120
    start_y = 160

    for row_index, level in enumerate(levels):
        level_width = len(level) * card_width + max(len(level) - 1, 0) * gap_x
        offset_x = start_x + max((total_width - level_width) // 2, 0)
        for col_index, node_id in enumerate(level):
            x = offset_x + col_index * (card_width + gap_x)
            y = start_y + row_index * (card_height + gap_y)
            positions[node_id] = (x, y)
    return positions, levels


def build_topology_html(organization: dict[str, Any], network: dict[str, Any], topology: dict[str, Any]) -> str:
    nodes = topology.get("nodes", [])
    links = topology.get("links", [])
    node_map = {node["derivedId"]: node for node in nodes}
    positions, levels = layout_topology(topology)

    card_width = 260
    card_height = 120
    canvas_width = max((x for x, _ in positions.values()), default=120) + card_width + 120
    canvas_height = max((y for _, y in positions.values()), default=160) + card_height + 220

    edge_markup: list[str] = []
    card_markup: list[str] = []

    for link in links:
        ends = link.get("ends", [])
        if len(ends) != 2:
            continue
        left_id = ends[0]["node"]["derivedId"]
        right_id = ends[1]["node"]["derivedId"]
        if left_id not in positions or right_id not in positions:
            continue

        left_x, left_y = positions[left_id]
        right_x, right_y = positions[right_id]
        x1 = left_x + card_width / 2
        y1 = left_y + card_height
        x2 = right_x + card_width / 2
        y2 = right_y
        mid_y = y1 + (y2 - y1) / 2
        path = f"M {x1:.1f} {y1:.1f} C {x1:.1f} {mid_y:.1f}, {x2:.1f} {mid_y:.1f}, {x2:.1f} {y2:.1f}"
        label = html.escape(link_label(link) or "linked")
        label_x = (x1 + x2) / 2
        label_y = mid_y - 8
        edge_markup.append(
            f'<path d="{path}" class="edge-path" />'
            f'<text x="{label_x:.1f}" y="{label_y:.1f}" class="edge-label">{label}</text>'
        )

    for node_id, (x, y) in positions.items():
        node = node_map[node_id]
        kind = node_kind(node)
        accent, tint = product_accent(kind)
        name = html.escape(node_display_name(node))
        metas = "".join(f"<li>{html.escape(line)}</li>" for line in node_meta_lines(node)[:3])
        badge = html.escape(kind.title())
        serial = html.escape(node.get("device", {}).get("serial", node.get("mac") or node_id))
        root_chip = '<span class="chip chip-root">Root</span>' if node.get("root") else ""
        card_markup.append(
            f"""
            <foreignObject x="{x}" y="{y}" width="{card_width}" height="{card_height}">
              <div xmlns="http://www.w3.org/1999/xhtml" class="node-card" style="--accent:{accent}; --accent-soft:{tint};">
                <div class="node-top">
                  <span class="chip">{badge}</span>
                  {root_chip}
                </div>
                <div class="node-name">{name}</div>
                <div class="node-id">{serial}</div>
                <ul class="node-meta">{metas}</ul>
              </div>
            </foreignObject>
            """
        )

    stats = {
        "nodes": len(nodes),
        "links": len([link for link in links if len(link.get("ends", [])) == 2]),
        "layers": len(levels),
        "errors": len(topology.get("errors", [])),
    }

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{html.escape(network["name"])} topology</title>
  <style>
    :root {{
      --bg: #07111f;
      --panel: rgba(9, 20, 37, 0.76);
      --panel-border: rgba(148, 163, 184, 0.18);
      --text: #e5eefb;
      --muted: #8fa5c2;
      --line: rgba(125, 211, 252, 0.34);
      --line-label: #d6e6fb;
      --shadow: 0 20px 60px rgba(0, 0, 0, 0.32);
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif;
      color: var(--text);
      background:
        radial-gradient(circle at top left, rgba(45, 196, 178, 0.16), transparent 28%),
        radial-gradient(circle at top right, rgba(94, 160, 255, 0.18), transparent 30%),
        linear-gradient(180deg, #09101c 0%, #050b14 100%);
      min-height: 100vh;
    }}
    body::before {{
      content: "";
      position: fixed;
      inset: 0;
      background-image:
        linear-gradient(rgba(148, 163, 184, 0.06) 1px, transparent 1px),
        linear-gradient(90deg, rgba(148, 163, 184, 0.06) 1px, transparent 1px);
      background-size: 36px 36px;
      mask-image: linear-gradient(180deg, rgba(0,0,0,0.55), transparent 90%);
      pointer-events: none;
    }}
    .shell {{
      padding: 32px;
    }}
    .hero {{
      max-width: 1200px;
      margin: 0 auto 24px;
      padding: 24px 28px;
      border: 1px solid var(--panel-border);
      border-radius: 28px;
      background: var(--panel);
      backdrop-filter: blur(22px);
      box-shadow: var(--shadow);
    }}
    .eyebrow {{
      color: #7dd3fc;
      text-transform: uppercase;
      letter-spacing: 0.16em;
      font-size: 12px;
      font-weight: 700;
    }}
    h1 {{
      margin: 10px 0 8px;
      font-size: clamp(32px, 4vw, 52px);
      line-height: 0.96;
      letter-spacing: -0.04em;
    }}
    .sub {{
      margin: 0;
      max-width: 760px;
      color: var(--muted);
      font-size: 16px;
      line-height: 1.6;
    }}
    .stats {{
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      margin-top: 22px;
    }}
    .stat {{
      min-width: 120px;
      padding: 14px 16px;
      border-radius: 18px;
      background: rgba(15, 23, 42, 0.66);
      border: 1px solid rgba(148, 163, 184, 0.14);
    }}
    .stat-label {{
      color: var(--muted);
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }}
    .stat-value {{
      margin-top: 6px;
      font-size: 26px;
      font-weight: 700;
      letter-spacing: -0.04em;
    }}
    .diagram-frame {{
      max-width: 1200px;
      margin: 0 auto;
      padding: 18px;
      border-radius: 32px;
      border: 1px solid var(--panel-border);
      background: linear-gradient(180deg, rgba(8, 15, 29, 0.9), rgba(6, 12, 23, 0.84));
      box-shadow: var(--shadow);
      overflow: auto;
    }}
    svg {{
      width: {canvas_width}px;
      height: {canvas_height}px;
      display: block;
    }}
    .edge-path {{
      fill: none;
      stroke: var(--line);
      stroke-width: 2.5;
      stroke-linecap: round;
      stroke-dasharray: 6 8;
      opacity: 0.95;
    }}
    .edge-label {{
      fill: var(--line-label);
      font-size: 12px;
      text-anchor: middle;
      paint-order: stroke;
      stroke: rgba(5, 11, 20, 0.85);
      stroke-width: 4px;
      stroke-linejoin: round;
    }}
    .node-card {{
      height: 100%;
      border-radius: 24px;
      padding: 16px 18px;
      background:
        linear-gradient(180deg, rgba(8, 15, 29, 0.94), rgba(10, 19, 33, 0.82)),
        linear-gradient(135deg, var(--accent-soft), transparent 50%);
      border: 1px solid rgba(148, 163, 184, 0.16);
      box-shadow:
        inset 0 1px 0 rgba(255,255,255,0.04),
        0 12px 34px rgba(0,0,0,0.24);
      position: relative;
      overflow: hidden;
    }}
    .node-card::after {{
      content: "";
      position: absolute;
      inset: 0;
      background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 22%, transparent), transparent 48%);
      pointer-events: none;
    }}
    .node-top {{
      position: relative;
      z-index: 1;
      display: flex;
      gap: 8px;
      margin-bottom: 12px;
    }}
    .chip {{
      display: inline-flex;
      align-items: center;
      height: 26px;
      padding: 0 10px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--accent) 18%, rgba(15,23,42,0.88));
      border: 1px solid color-mix(in srgb, var(--accent) 36%, transparent);
      color: #f8fbff;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }}
    .chip-root {{
      --accent: #f59e0b;
    }}
    .node-name {{
      position: relative;
      z-index: 1;
      font-size: 24px;
      font-weight: 700;
      letter-spacing: -0.04em;
      line-height: 1;
      margin-bottom: 8px;
    }}
    .node-id {{
      position: relative;
      z-index: 1;
      color: var(--muted);
      font-size: 12px;
      margin-bottom: 14px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }}
    .node-meta {{
      position: relative;
      z-index: 1;
      margin: 0;
      padding: 0;
      list-style: none;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }}
    .node-meta li {{
      padding: 6px 10px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.72);
      border: 1px solid rgba(148, 163, 184, 0.14);
      color: #d7e5f7;
      font-size: 12px;
    }}
    @media (max-width: 900px) {{
      .shell {{ padding: 18px; }}
      .hero {{ padding: 20px; border-radius: 24px; }}
      .diagram-frame {{ padding: 12px; border-radius: 24px; }}
    }}
  </style>
</head>
<body>
  <div class="shell">
    <section class="hero">
      <div class="eyebrow">Meraki Network Topology</div>
      <h1>{html.escape(network["name"])}</h1>
      <p class="sub">
        Generated directly from the Cisco Meraki Dashboard API for {html.escape(organization["name"])}.
        This view is built from link-layer topology data only, preserving the unknown intermediary nodes returned by the API.
      </p>
      <div class="stats">
        <div class="stat"><div class="stat-label">Nodes</div><div class="stat-value">{stats["nodes"]}</div></div>
        <div class="stat"><div class="stat-label">Links</div><div class="stat-value">{stats["links"]}</div></div>
        <div class="stat"><div class="stat-label">Layers</div><div class="stat-value">{stats["layers"]}</div></div>
        <div class="stat"><div class="stat-label">API Errors</div><div class="stat-value">{stats["errors"]}</div></div>
      </div>
    </section>
    <section class="diagram-frame">
      <svg viewBox="0 0 {canvas_width} {canvas_height}" role="img" aria-label="{html.escape(network["name"])} topology diagram">
        <defs>
          <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="8" result="blur" />
            <feColorMatrix in="blur" type="matrix"
              values="1 0 0 0 0
                      0 1 0 0 0
                      0 0 1 0 0
                      0 0 0 0.18 0" result="glow" />
            <feMerge>
              <feMergeNode in="glow" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g filter="url(#glow)">
          {''.join(edge_markup)}
        </g>
        {''.join(card_markup)}
      </svg>
    </section>
  </div>
</body>
</html>
"""


def write_outputs(output_dir: Path, organization: dict[str, Any], network: dict[str, Any], topology: dict[str, Any]) -> None:
    org_dir = output_dir / slugify(organization["name"])
    network_dir = org_dir / slugify(network["name"])
    network_dir.mkdir(parents=True, exist_ok=True)
    payload_clients = network.get("_derivedClients", [])
    clients = payload_clients
    simplified_topology = simplify_topology(topology, clients)

    payload = {
        "organization": {
            "id": organization["id"],
            "name": organization["name"],
            "url": organization.get("url"),
        },
        "network": {
            "id": network["id"],
            "name": network["name"],
            "productTypes": network.get("productTypes", []),
            "timeZone": network.get("timeZone"),
            "url": network.get("url"),
        },
        "topology": topology,
        "clients": payload_clients,
        "visualTopology": simplified_topology,
    }

    (network_dir / "topology.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    (network_dir / "topology.mmd").write_text(build_mermaid(simplified_topology, network["name"]), encoding="utf-8")
    (network_dir / "topology.html").write_text(
        build_topology_html(organization, network, simplified_topology),
        encoding="utf-8",
    )
    (network_dir / "summary.md").write_text(
        build_summary(organization, network, simplified_topology),
        encoding="utf-8",
    )


def select_networks(
    client: MerakiClient,
    org_id: str | None,
    network_id: str | None,
) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    organizations = client.organizations()
    if org_id:
        organizations = [org for org in organizations if org["id"] == org_id]
    if not organizations:
        raise RuntimeError("No organizations matched the requested filters.")

    selected: list[tuple[dict[str, Any], dict[str, Any]]] = []
    for org in organizations:
        for network in client.networks(org["id"]):
            if network_id and network["id"] != network_id:
                continue
            selected.append((org, network))

    if network_id and not selected:
        raise RuntimeError(f"Network {network_id} was not found in the accessible organizations.")
    return selected


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Build Meraki network topology artifacts directly from the Dashboard API."
    )
    parser.add_argument("--env-file", default=".env", help="Path to the env file that holds the API key.")
    parser.add_argument("--output-dir", default="output", help="Directory to write topology artifacts into.")
    parser.add_argument("--org-id", help="Optional organization filter.")
    parser.add_argument("--network-id", help="Optional network filter.")
    args = parser.parse_args()

    env_file = Path(args.env_file)
    output_dir = Path(args.output_dir)

    try:
        api_key = resolve_api_key(env_file)
        client = MerakiClient(api_key=api_key)
        selected = select_networks(client, args.org_id, args.network_id)
        if not selected:
            raise RuntimeError("No networks were found to process.")

        for organization, network in selected:
            topology = client.topology(network["id"])
            network["_derivedClients"] = client.network_clients(network["id"])
            write_outputs(output_dir, organization, network, topology)
            print(
                f"Wrote topology for org={organization['name']} network={network['name']} "
                f"to {output_dir / slugify(organization['name']) / slugify(network['name'])}"
            )
        return 0
    except Exception as exc:  # noqa: BLE001
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
