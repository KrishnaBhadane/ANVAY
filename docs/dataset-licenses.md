# Datasets, Fixtures & Open-Source Dependencies

## Deterministic Simulation Fixtures (`fixtures/catalog.json`)

All five Scenario Lab fixtures (`no-camera-braking`, `mixed-urban-junction`, `safe-crossing`, `rural-hazard`, `fault-injection`) and benchmark evaluation seeds in [benchmarks.py](file:///Users/krishnabhadane/Documents/ANVAY/backend/app/evaluation/benchmarks.py) are original synthetic scenarios generated deterministically by Python's standard `random.Random(seed)` from parametric kinematic trajectories. No proprietary or third-party recorded driving datasets are redistributed.

## Road & Place Data Providers

- **Map Tiles & Geocoding:** Optional MapTiler vector/raster tile and geocoding proxy (`/api/map/*`), with fallback geocoding via OpenStreetMap Nominatim (`ODbL 1.0`, attribute `© OpenStreetMap contributors`) and OSRM public demo routing (`BSD-2-Clause`).

## Key Software Dependencies

- **Backend:** FastAPI, Uvicorn, Pydantic v2, SQLAlchemy, OpenCV (`opencv-python-headless`), MediaPipe, Ultralytics, PyTorch, NumPy (`requirements.txt`).
- **Frontend:** React 19, Vite, React Router DOM, Tailwind CSS, Recharts, Leaflet, Lucide React (`frontend/package.json`).
