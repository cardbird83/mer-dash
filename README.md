# Meraki Dash

Meraki topology and admin dashboard toolkit built directly on top of the Cisco Meraki Dashboard API.

## Included

- `build_topology.py`
  Builds API-only topology artifacts including JSON, Mermaid, HTML, and summary output.
- `meraki-dashboard/`
  React + Express dashboard with live charts, a custom widget builder, and an embedded topology view.

## Setup

1. Copy `.env.example` to `.env`
2. Add your Meraki API key

Supported env names:

- `MERAKI_API_KEY`
- `meraki-api`
- `MERAKI_DASHBOARD_API_KEY`

## Topology Builder

Run all accessible networks:

```powershell
python .\build_topology.py
```

Filter to one organization:

```powershell
python .\build_topology.py --org-id 1709453
```

Filter to one network:

```powershell
python .\build_topology.py --network-id L_618681998810028248
```

Artifacts are written to:

```text
output/<organization-name>/<network-name>/
```

## Dashboard

```powershell
cd .\meraki-dashboard
npm install
npm run dev
```

Frontend:

- `http://localhost:5173`

API:

- `http://localhost:8787/api/networks`

## Notes

- Do not commit your real `.env`
- The generated `output/` folder is ignored by default
- The dashboard reads the API key from the root `.env`
