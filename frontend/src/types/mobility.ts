export type NavTab = 'drive' | 'alerts' | 'analytics' | 'settings';

export type EngineModule =
  | 'Traffic'
  | 'Lane'
  | 'Driver'
  | 'Connected'
  | 'Safety';

export type RiskLevel = 'Low' | 'Moderate' | 'High';

export type ScenarioId =
  | 'collision-demo'
  | 'normal-cruise'
  | 'low-visibility-fog'
  | 'driver-drowsy'
  | 'lane-departure';

export type InputMode = 'simulation' | 'uploaded-video' | 'live-camera';

export interface VideoSourceState {
  roadMode: InputMode;
  driverMode: InputMode;
  roadVideoUrl: string | null;
  roadVideoName: string | null;
  driverVideoUrl: string | null;
  driverVideoName: string | null;
  roadDeviceId: string | null;
  driverDeviceId: string | null;
}

export interface CollisionBannerState {
  active: boolean;
  title: string;
  headline: string;
  detail: string;
}

export interface MobilityAlert {
  id: string;
  timestamp: string;
  module: EngineModule;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  description: string;
  source: 'Live CV' | 'Uploaded Video' | 'V2V Network' | 'Simulation';
  acknowledged: boolean;
}

export interface TelemetryPoint {
  time: string;
  density: number;
  speed: number;
  riskScore: number;
  visibility: number;
}

export interface TrackedVehicle {
  track_id: number;
  vehicle_code: string;
  vehicle_type: 'car' | 'motorcycle' | 'bus' | 'truck' | 'person';
  confidence: number;
  bbox: {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  };
  lane_id: string;
  speed_kmh: number;
}

export interface V2VMessage {
  sender_id: string;
  hazard_type: string;
  distance_m: number;
  message: string;
  timestamp: string;
}

export interface RoadAnalysisOverlay {
  frameWidth: number;
  frameHeight: number;
  vehicles: TrackedVehicle[];
  laneLines: [number, number, number, number][];
}

export interface MobilityEngineState {
  scenario: ScenarioId;
  connected: boolean;
  trafficStatus: 'Normal' | 'Moderate' | 'Congested';
  laneStatus: 'Clear' | 'Departure' | 'Unsafe Change';
  connectivityStatus: 'Connected' | 'V2V Alert';
  safetyStatus: 'Safe' | 'Caution' | 'At Risk';
  riskLevel: RiskLevel;
  visibilityScore: number;
  driverAlertness: 'Normal' | 'Drowsy' | 'Distracted';
  driverMessage: string;
  trafficDensity: number;
  avgSpeed: number;
  incidentsToday: number;
  distanceKm: number;
  etaMinutes: number;
  routeLabel: string;
  collisionBanner: CollisionBannerState;
  densityHistory: number[];
  speedHistory: number[];
  incidentsHistory: number[];
  telemetrySeries: TelemetryPoint[];
  alerts: MobilityAlert[];
  v2vMessages?: V2VMessage[];
}
