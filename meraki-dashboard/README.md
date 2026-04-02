# Meraki Admin Dashboard

Local React + Express dashboard for Cisco Meraki networks.

## What it does

- Reads the Meraki API key from `../.env`
- Loads available organizations and networks
- Builds a live dashboard payload from Meraki status, client, traffic, wireless event, topology, and WAN quality endpoints
- Ships with 20 starter widgets for a network admin
- Lets admins add or remove widgets and persists layout changes locally

## Run

```powershell
npm install
npm run dev
```

Frontend:

- [http://localhost:5173](http://localhost:5173)

API:

- [http://localhost:8787/api/networks](http://localhost:8787/api/networks)

## Starter widgets

1. Network Health
2. Online Devices
3. Active Clients
4. Heavy Usage Clients
5. Device Status by Type
6. Clients by Connection
7. SSID Distribution
8. AP Client Load
9. Camera Attachments
10. Top Applications
11. Top Destinations
12. Top Clients by Usage
13. Client OS Mix
14. Client Manufacturer Mix
15. VLAN Distribution
16. Event Timeline
17. Event Categories
18. Recent Events
19. WAN Latency
20. WAN Quality
