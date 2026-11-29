<div align="center">
  <img src="docs/assets/anvay-hero.png" alt="ANVAY concept artwork: cooperative intelligence for Indian mixed traffic" width="100%" />
  <h1>ANVAY</h1>
  <h3>Adaptive Cooperative Mobility Intelligence</h3>
  <p><b>Sense risk. Share awareness. Warn with evidence.</b></p>
  <p>
    <a href="https://anvay-zeta.vercel.app/app/drive"><img src="https://img.shields.io/badge/Explore-Web%20Prototype-006B70?style=for-the-badge" alt="Explore the web prototype" /></a>
    <img src="https://img.shields.io/badge/Status-Controlled%20Prototype-DA971B?style=for-the-badge" alt="Controlled prototype" />
    <img src="https://img.shields.io/badge/Team-RedShift-17253B?style=for-the-badge" alt="Team RedShift" />
  </p>
  <p><b>Maruti Suzuki Innovation Challenge · E-Cell IIT Bombay</b></p>
  <p>
    <a href="#the-problem">Problem</a> · <a href="#the-intelligence-layer">Solution</a> · <a href="#architecture">Architecture</a> · <a href="#prototype-gallery">Screenshots</a> · <a href="#technology-stack">Tech Stack</a> · <a href="#try-the-demo">Demo</a> · <a href="#research-foundations">Research</a>
  </p>
</div>

> **Project status:** A controlled, simulation/replay-based research prototype. The dashboard is publicly hosted; end-to-end hosted integration and field validation remain pending. The system issues advisories only and is not a certified driving-safety product.

## The problem

Indian roads bring together cars, two-wheelers, auto-rickshaws and pedestrians in environments with uneven infrastructure and limited visibility. An unexpected braking event or an obstructed junction can create risks that are not immediately visible to another driver. Roadside cameras and advanced vehicle sensors are not universally available.

**ANVAY proposes a flexible safety layer that uses the evidence available on each road, rather than assuming every road is a smart road.**

## The intelligence layer

| Module | What it does | Why it matters |
| :--- | :--- | :--- |
| **DriveSense** | Interprets GPS and inertial motion traces to identify sustained braking, acceleration and cornering events. | Camera-independent motion awareness. |
| **RoadMemory** | Turns observations into direction-aware **Risk Passports** with evidence, confidence and expiry. | Relevant road-hazard awareness rather than indiscriminate broadcasts. |
| **VACIE** | Estimates trajectories, overlapping occupancy and visibility limitations from suitable calibrated observations. | Potential conflict warnings beyond simple object detection. |
| **ARISE** | Selects supported capabilities and arbitrates advisories based on source availability and quality. | Graceful degradation when sensors or connectivity fail. |
| **Connect** | Exchanges relevant hazard observations and advisories between participating clients. | Cooperative awareness, including a no-camera demonstration path. |

### A road-safety scenario

<img src="docs/assets/indian-traffic-concept.png" alt="Concept illustration of Indian mixed traffic, predicted paths, road users and a potential junction conflict" width="100%" />

*Concept illustration: an obstructed intersection can hide an approaching two-wheeler. With suitable fresh, calibrated observations, VACIE can estimate whether the road users may occupy a conflict zone at the same time. Without such observations, ANVAY must not infer an unseen vehicle from phone motion alone.*

## Architecture

```mermaid
flowchart TB
    subgraph Inputs[Available observations]
        A[Phone GPS and IMU]
        B[Camera or calibrated tracks]
        C[Peer hazard reports]
        D[Recorded traces and simulation]
    end
    A --> G
    B --> G
    C --> G
    D --> G
    G[ARISE: source quality and capability gate]
    G --> DS[DriveSense: motion events]
    G --> RM[RoadMemory: hazard memory]
    G --> V[VACIE: spatial conflict]
    DS -->|Candidate observation| RM
    RM --> CO[Connect: directional exchange]
    DS --> P
    RM --> P
    V --> P
    CO --> P
    P[ARISE: advisory arbitration]
    P --> UI[Safety cockpit and recipient advisory]
    P --> E[Evidence ledger and analytics]
    E --> T[Scenario Lab and Benchmarks]
    classDef core fill:#006b70,color:#fff,stroke:#004d51
    classDef mod fill:#dcefea,color:#15323a,stroke:#006b70
    class G,P core
    class DS,RM,V,CO mod
```

### One event, shared awareness — without roadside cameras

```mermaid
sequenceDiagram
    participant A as Device A / Motion trace
    participant D as DriveSense
    participant R as RoadMemory
    participant C as Connect + ARISE
    participant B as Device B
    A->>D: Timestamped motion observation
    D->>D: Filter and check sustained event
    D->>R: Candidate braking-zone evidence
    R->>R: Deduplicate, assign direction and expiry
    R->>C: Risk Passport
    C->>C: Check freshness, route relevance and quality
    alt Eligible recipient and valid evidence
        C-->>B: Relevant cautionary advisory
    else Stale, duplicate or irrelevant
        C-->>C: Suppress and record reason
    end
```

A braking event is evidence of deceleration, **not proof of a pothole or collision**. A Risk Passport is an evidence record, not a guarantee of danger.

### Adaptive operating capabilities

| Input family | Required observations | Supported intelligence |
| :--- | :--- | :--- |
| **Lite** | Valid phone motion / location | Motion events and relevant cached hazards where supported |
| **Vision** | Suitable camera observations | Visible road-user perception; metric predictions only with valid calibration and tracking |
| **Connect** | Fresh, authorized peer reports and usable location | Cooperative hazard exchange |
| **Edge** | Optional calibrated roadside or equivalent metric observations | Spatial conflict estimation where prerequisites are met |

The input families can coexist. Loss of a source removes unsupported capabilities rather than forcing the entire system offline.

## Prototype gallery

The following images are original dashboard captures of the controlled prototype. They show its interface and the states visible at capture time, not independent proof of successful real-world deployment or completed validation. Click any screenshot to open it at full resolution.

<a href="docs/assets/drive.png"><img src="docs/assets/drive.png" alt="Drive safety cockpit showing simulated road view, potential collision warning and navigation" width="100%" /></a>

<div align="center"><b>Drive — Unified safety cockpit</b><br/>Simulation-labelled road view, driver advisory and navigation.</div>

<br/>

<table>
<tr>
<td width="50%" valign="top"><a href="docs/assets/drivesense.png"><img src="docs/assets/drivesense.png" alt="DriveSense acceleration graph and candidate braking event" width="100%" /></a><br/><b>DriveSense</b><br/>Motion trace, sustained-event thresholds and an explainable candidate event.</td>
<td width="50%" valign="top"><a href="docs/assets/roadmemory.png"><img src="docs/assets/roadmemory.png" alt="RoadMemory directed map and expired Risk Passport record" width="100%" /></a><br/><b>RoadMemory</b><br/>Directed hazard map, evidence inspector and passport lifecycle. This capture shows expiry.</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/assets/vacie.png"><img src="docs/assets/vacie.png" alt="VACIE bus occlusion simulation and conflict inspector" width="100%" /></a><br/><b>VACIE</b><br/>Intersection simulation with trajectory, overlap and visibility analysis.</td>
<td width="50%" valign="top"><a href="docs/assets/connect.png"><img src="docs/assets/connect.png" alt="Connect sender, backend and recipient controls before demonstration execution" width="100%" /></a><br/><b>Connect</b><br/>Two-client exchange controls, relevance and expiry testing.</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/assets/arise.png"><img src="docs/assets/arise.png" alt="ARISE sensor health and capability registry showing unavailable sources" width="100%" /></a><br/><b>ARISE / Sensors</b><br/>Source health, unavailable capabilities and recovery controls.</td>
<td width="50%" valign="top"><a href="docs/assets/analytics.png"><img src="docs/assets/analytics.png" alt="Analytics dashboard with simulated mobility metrics" width="100%" /></a><br/><b>Analytics</b><br/>Mobility insights and evidence reporting in simulation mode.</td>
</tr>
</table>

<details>
<summary><b>Explore additional prototype screens</b></summary>
<br/>

| Alerts and evidence | Scenario Lab | Benchmarks |
| :---: | :---: | :---: |
| [![Alerts interface](docs/assets/alerts.png)](docs/assets/alerts.png) | [![Scenario Lab interface](docs/assets/scenario-lab.png)](docs/assets/scenario-lab.png) | [![Benchmark interface](docs/assets/benchmarks.png)](docs/assets/benchmarks.png) |
| Event history and evidence | Fixture selection and fault testing (catalog pending) | Evaluation controls (results not yet run in this capture) |

</details>

## Technology stack

The stack below describes the implementation specification and compatible engineering choices. The repository manifests and deployed execution paths must be checked before treating every listed dependency as implemented.

| Layer | Technologies / design |
| :--- | :--- |
| Web application | React · TypeScript · Vite · existing CSS / Tailwind-compatible UI |
| API and integration | Python · FastAPI · Pydantic · REST · WebSocket or polling |
| Motion and geometry | NumPy · SciPy · Shapely |
| Computer vision *(planned/optional)* | OpenCV · YOLOX · ByteTrack · ONNX Runtime |
| Data and maps | SQLite WAL (prototype design) · optional PostgreSQL/PostGIS · GeoJSON · optional MapLibre / OSM |
| Visualisation | SVG / Canvas · charting components such as Recharts |
| Mobile sensing *(planned/optional)* | Kotlin · Android SensorManager · Jetpack Compose · Room |
| Validation and deployment | Deterministic fixtures · Pytest · Vitest · Playwright · Vercel frontend · compatible hosted backend |

<details>
<summary><b>Technical deep dive — algorithms and evidence</b></summary>

### DriveSense

Timestamp alignment, device-to-vehicle orientation validation, gravity compensation where applicable, signal smoothing, sustained-window event detection and cooldown. Example experimental braking rule: longitudinal acceleration ≤ −3 m/s² for ≥ 0.4 s. Short spikes, invalid mounts and stale signals should be rejected. Thresholds are configurable research defaults, not certified limits.

### RoadMemory

Spatial clustering, heading tolerance, independent-source deduplication, evidence-quality weighting, time decay and category-specific expiry. A confidence rank indicates evidence strength, not a calibrated collision probability.

```mermaid
stateDiagram-v2
    [*] --> Candidate: New observation
    Candidate --> Corroborated: Independent evidence and threshold
    Candidate --> Disputed: Contradictory evidence
    Corroborated --> Disputed: Contradictory evidence
    Candidate --> Expired: Validity ends
    Corroborated --> Expired: Validity ends
    Disputed --> Expired: Validity ends
    Expired --> [*]
```

### VACIE and ARISE

Use a consistent metric coordinate frame, fresh tracks, validated calibration, predicted occupancy and visibility reasoning. Suppress unsupported predictions when evidence is insufficient; keep supported motion or cached-hazard functions available when appropriate. Every issued or suppressed advisory should retain traceable evidence and policy information.

</details>

## Try the demo

**[Open the ANVAY web prototype →](https://anvay-zeta.vercel.app/app/drive)**

Use a stationary device or desktop browser. These are the intended controlled demo flows; the hosted backend may not yet support all steps.

| Demo | Steps | Expected behaviour to verify |
| :--- | :--- | :--- |
| No-camera intelligence | DriveSense → Sustained Harsh Braking → Feed RoadMemory → Run Trace | Candidate event and linked Risk Passport |
| Cooperative exchange | Connect → same-direction recipient → Run No-Camera Braking Trace | Relevant recipient advisory; opposite-direction or expired reports suppressed |
| Intersection risk | VACIE → Bus Occlusion → Play / Step | Explainable advisory only if the simulated conflict qualifies |
| Adaptive fallback | ARISE / Sensors → restore fresh supported inputs → remove camera | Visual capabilities disabled while valid independent functions remain |
| Validation | Scenario Lab / Benchmarks → select available fixture → run | Actual recorded outcome; no fabricated metrics |

<details>
<summary><b>Local development and deployment notes</b></summary>

1. Clone this repository using its GitHub **Code** menu and open the project directory.
2. Inspect the actual frontend and backend manifests, dependency lockfiles and environment configuration.
3. Install dependencies using the repository's package manager and Python environment instructions. Configure only the environment variable names required by the source code; keep credentials out of Git.
4. Start the backend and frontend using their actual entry points and verify the health endpoint and API requests.
5. For hosted use, configure the frontend's production API URL, HTTPS, CORS, fixture assets and durable data storage where required. Do not point a public site at `localhost`.
6. Verify public access in an independent browser session.

Exact installation commands, supported runtime versions, ports and API endpoints depend on the repository snapshot. They should be added here after the actual source tree and startup scripts are verified.

</details>

## Validation and responsible deployment

| Evaluation | Evidence to collect |
| :--- | :--- |
| Motion detection | Sustained events vs transient spikes; precision and recall |
| Hazard lifecycle | Duplicate suppression, heading relevance, expiry and corroboration |
| Conflict prediction | Qualifying vs harmless scenarios; advisory lead time and false alarms |
| Adaptive operation | Sensor loss, stale data, poor GPS and network recovery |
| Performance | Reproducible fixtures, P50/P95 latency and baseline comparisons |

Benchmark results and field validation are pending; no accuracy, latency or collision-reduction achievement is claimed. Planned privacy controls include explicit sensor consent, minimal data collection, pseudonymous identifiers, limited retention and secure access. ANVAY does not autonomously control vehicles, certify a route as safe or replace driver judgement.

## Research foundations

| Resource | Relevance |
| :--- | :--- |
| [MoRTH — Road Accidents in India](https://morth.gov.in/backend/documents/uploaded/Road%20Accidents%20in%20India%20-%202024.pdf) | Indian road-safety context |
| [India Driving Dataset](https://indiadrivingdata.org/) | Indian mixed-traffic perception research |
| [DAIR-V2X-Seq](https://github.com/AIR-THU/DAIR-V2X-Seq) | Cooperative perception and trajectory forecasting |
| [YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) · [ByteTrack](https://github.com/FoundationVision/ByteTrack) | Detection and multi-object tracking candidates |
| [Android Sensors](https://developer.android.com/develop/sensors-and-location/sensors/sensors_overview) | Phone motion-sensing foundation |
| [SUMO](https://sumo.dlr.de/docs/) | Optional traffic simulation |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | Geospatial data and attribution |

Research references are design and validation resources, not claims that datasets have already been integrated or models trained. SkyEye is an additional proposed mixed-traffic validation source; dataset access remains to be confirmed. Respect upstream licences and attribution requirements.

## Roadmap

- [x] Core architecture and module interface design
- [x] Simulation-labelled web dashboard and hosted frontend
- [ ] Verify hosted event-to-recipient integration and persistence
- [ ] Complete fixture loading and reproducible benchmark runs
- [ ] Validate adaptive recovery and mobile sensing under controlled conditions
- [ ] Conduct authorized campus/fleet pilots before considering wider deployment

## Team RedShift

**R. C. Patel Institute of Technology, Shirpur, Maharashtra, India**

Daksh Rajput · Krushna Bhadane · Mrunali Rajput · Samruddhi Pawar

Developed for the **Maruti Suzuki Innovation Challenge — E-Cell, IIT Bombay**.

---

<div align="center">
  <b>ANVAY — Road safety intelligence should adapt to the road.</b><br/>
  <a href="https://anvay-zeta.vercel.app/app/drive">Explore the prototype</a> · <a href="#anvay">Back to top</a>
</div>
