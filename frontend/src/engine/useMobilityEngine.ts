import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CollisionBannerState,
  EngineModule,
  MobilityAlert,
  MobilityEngineState,
  RoadAnalysisOverlay,
  ScenarioId,
  TrackedVehicle,
  V2VMessage,
  VideoSourceState,
} from '../types/mobility';
import { sirenAudio } from '../utils/sirenAudio';

const FALLBACK_INITIAL_STATE: MobilityEngineState = {
  scenario: 'collision-demo',
  connected: false,
  trafficStatus: 'Normal',
  laneStatus: 'Clear',
  connectivityStatus: 'Connected',
  safetyStatus: 'Safe',
  riskLevel: 'High',
  visibilityScore: 86,
  driverAlertness: 'Normal',
  driverMessage: 'No signs of drowsiness or distraction.',
  trafficDensity: 62,
  avgSpeed: 48,
  incidentsToday: 0,
  distanceKm: 2.8,
  etaMinutes: 8,
  routeLabel: 'Optimal Route',
  collisionBanner: {
    active: true,
    title: 'POTENTIAL COLLISION AHEAD',
    headline: 'SLOW DOWN',
    detail: 'Motorcycle approaching from your right',
  },
  densityHistory: [42, 48, 55, 51, 59, 62],
  speedHistory: [46, 51, 54, 49, 47, 48],
  incidentsHistory: [0, 0, 1, 0, 0, 0],
  telemetrySeries: [
    { time: '14:20', density: 44, speed: 54, riskScore: 22, visibility: 92 },
    { time: '14:22', density: 49, speed: 51, riskScore: 28, visibility: 90 },
    { time: '14:24', density: 56, speed: 47, riskScore: 36, visibility: 88 },
    { time: '14:26', density: 58, speed: 49, riskScore: 41, visibility: 87 },
    { time: '14:28', density: 60, speed: 46, riskScore: 64, visibility: 85 },
    { time: '14:30', density: 62, speed: 48, riskScore: 78, visibility: 86 },
  ],
  alerts: [],
};

interface BackendRoadResponse {
  model_ready: boolean;
  frame_size: { width: number; height: number };
  tracked_vehicles: TrackedVehicle[];
  lane_lines: [number, number, number, number][];
  traffic: {
    density_pct: number;
    avg_speed_kmh: number;
    congestion_level: 'Normal' | 'Moderate' | 'Congested';
  };
  lane: {
    status: 'Clear' | 'Departure' | 'Unsafe Change';
  };
  connectivity?: V2VMessage[];
  safety: {
    safety_status: 'Safe' | 'Caution' | 'At Risk';
    risk_level: 'Low' | 'Moderate' | 'High';
    visibility_score: number;
    collision_banner: CollisionBannerState;
  };
}

export function useMobilityEngine() {
  const [engine, setEngine] = useState<MobilityEngineState>(
    FALLBACK_INITIAL_STATE
  );

  const [sources, setSources] = useState<VideoSourceState>({
    roadMode: 'simulation',
    driverMode: 'simulation',
    roadVideoUrl: null,
    roadVideoName: null,
    driverVideoUrl: null,
    driverVideoName: null,
    roadDeviceId: null,
    driverDeviceId: null,
  });

  const [roadStream, setRoadStream] = useState<MediaStream | null>(null);
  const [driverStream, setDriverStream] = useState<MediaStream | null>(null);
  const [roadOverlay, setRoadOverlay] = useState<RoadAnalysisOverlay | null>(
    null
  );
  const [driverFaceBox, setDriverFaceBox] = useState<
    [number, number, number, number] | null
  >(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [sirenEnabled, setSirenEnabled] = useState(true);
  const [sirenMuted, setSirenMuted] = useState(true);
  const [sirenVolume, setSirenVolume] = useState(0.25);
  const [lastUpdateMs, setLastUpdateMs] = useState<number | null>(null);
  const [cameraConsentGranted, setCameraConsentGranted] = useState<boolean>(false);

  const lastVideoAlertAtRef = useRef<number>(0);
  const lastChartPointAtRef = useRef<number>(0);
  const roadModeRef = useRef(sources.roadMode);

  useEffect(() => {
    roadModeRef.current = sources.roadMode;
  }, [sources.roadMode]);

  // Sync siren audio loop with active high-risk state
  useEffect(() => {
    const highRiskActive =
      engine.collisionBanner.active || engine.driverAlertness !== 'Normal';
    if (sirenEnabled && !sirenMuted && highRiskActive) {
      sirenAudio.startLoop(sirenVolume);
    } else {
      sirenAudio.stopLoop();
    }
    return () => {
      sirenAudio.stopLoop();
    };
  }, [
    engine.collisionBanner.active,
    engine.driverAlertness,
    sirenEnabled,
    sirenMuted,
    sirenVolume,
  ]);

  // WebSocket live push + /api/health & /api/mobility/state fallback polling
  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;
    const isLocalHost =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';

    if (isLocalHost || import.meta.env.VITE_ENABLE_WS === 'true') {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      try {
        ws = new WebSocket(`${proto}//${window.location.host}/ws/mobility`);
        ws.onmessage = (evt) => {
          if (!active || roadModeRef.current !== 'simulation') return;
          try {
            const pushed = JSON.parse(evt.data as string) as MobilityEngineState;
            setEngine({ ...pushed, connected: true });
            setLastUpdateMs(Date.now());
          } catch {
            // Ignore malformed WS frames
          }
        };
      } catch {
        ws = null;
      }
    }

    const pullState = async () => {
      try {
        const healthRes = await fetch('/api/health');
        if (!active) return;
        if (!healthRes.ok) {
          setEngine((prev) => ({ ...prev, connected: false }));
          return;
        }
        const healthData = (await healthRes.json()) as { status?: string };
        const isHealthy = healthData.status === 'ok';
        if (!active) return;

        if (sources.roadMode !== 'simulation') {
          setEngine((prev) => ({ ...prev, connected: isHealthy }));
          return;
        }

        const stateRes = await fetch('/api/mobility/state');
        if (!active) return;
        if (!stateRes.ok) {
          setEngine((prev) => ({ ...prev, connected: isHealthy }));
          return;
        }
        const remoteState = (await stateRes.json()) as MobilityEngineState;
        if (!active || !remoteState?.collisionBanner) return;
        setEngine({
          ...remoteState,
          connected: isHealthy,
        });
        setLastUpdateMs(Date.now());
      } catch {
        if (active) {
          setEngine((prev) => ({ ...prev, connected: false }));
        }
      }
    };

    const initialTimer = window.setTimeout(() => {
      void pullState();
    }, 0);
    const intervalTimer = window.setInterval(() => {
      void pullState();
    }, 3000);

    return () => {
      active = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalTimer);
      if (ws && ws.readyState < WebSocket.CLOSING) {
        ws.close();
      }
    };
  }, [sources.roadMode]);

  const appendAlert = useCallback(
    (
      module: EngineModule,
      severity: MobilityAlert['severity'],
      title: string,
      description: string,
      source: MobilityAlert['source']
    ) => {
      const optimisticAlert: MobilityAlert = {
        id: `al-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        module,
        severity,
        title,
        description,
        source,
        acknowledged: false,
      };
      setEngine((prev) => ({
        ...prev,
        incidentsToday:
          severity === 'critical'
            ? prev.incidentsToday + 1
            : prev.incidentsToday,
        incidentsHistory: [
          ...prev.incidentsHistory.slice(-5),
          severity === 'critical' ? 1 : 0,
        ],
        alerts: [optimisticAlert, ...prev.alerts].slice(0, 40),
      }));

      void fetch('/api/mobility/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ module, severity, title, description, source }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((saved: MobilityAlert | null) => {
          if (!saved) return;
          setEngine((prev) => ({
            ...prev,
            alerts: prev.alerts.map((a) =>
              a.id === optimisticAlert.id ? saved : a
            ),
          }));
        })
        .catch(() => {});
    },
    []
  );

  const applyScenario = useCallback((scenario: ScenarioId) => {
    sirenAudio.unlock();
    void fetch('/api/mobility/scenario', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenario }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((remoteState: MobilityEngineState | null) => {
        if (!remoteState) return;
        setEngine({ ...remoteState, connected: true });
      })
      .catch(() => {
        setEngine((prev) => ({ ...prev, scenario, connected: false }));
      });
  }, []);

  const uploadRoadVideo = useCallback(
    (file: File) => {
      sirenAudio.unlock();
      setCameraError(null);
      if (roadStream) {
        roadStream.getTracks().forEach((t) => t.stop());
        setRoadStream(null);
      }
      setRoadOverlay(null);
      setSources((prev) => {
        if (prev.roadVideoUrl) URL.revokeObjectURL(prev.roadVideoUrl);
        return {
          ...prev,
          roadMode: 'uploaded-video',
          roadVideoUrl: URL.createObjectURL(file),
          roadVideoName: file.name,
        };
      });
      appendAlert(
        'Safety',
        'info',
        'Road Demo Video Loaded & Auto-Playing',
        `Streaming "${file.name}" through YOLOX, ByteTrack, OpenCV Lane & Safety engines.`,
        'Uploaded Video'
      );
    },
    [appendAlert, roadStream]
  );

  const uploadDriverVideo = useCallback(
    (file: File) => {
      sirenAudio.unlock();
      setCameraError(null);
      if (driverStream) {
        driverStream.getTracks().forEach((t) => t.stop());
        setDriverStream(null);
      }
      setSources((prev) => {
        if (prev.driverVideoUrl) URL.revokeObjectURL(prev.driverVideoUrl);
        return {
          ...prev,
          driverMode: 'uploaded-video',
          driverVideoUrl: URL.createObjectURL(file),
          driverVideoName: file.name,
        };
      });
      appendAlert(
        'Driver',
        'info',
        'Driver Demo Video Loaded & Auto-Playing',
        `Streaming "${file.name}" through Driver Monitoring engine.`,
        'Uploaded Video'
      );
    },
    [appendAlert, driverStream]
  );

  const removeRoadSource = useCallback(() => {
    if (roadStream) {
      roadStream.getTracks().forEach((t) => t.stop());
      setRoadStream(null);
    }
    setRoadOverlay(null);
    void fetch('/api/road/reset', { method: 'POST' }).catch(() => {});
    setSources((prev) => {
      if (prev.roadVideoUrl) URL.revokeObjectURL(prev.roadVideoUrl);
      return {
        ...prev,
        roadMode: 'simulation',
        roadVideoUrl: null,
        roadVideoName: null,
      };
    });
  }, [roadStream]);

  const removeDriverSource = useCallback(() => {
    if (driverStream) {
      driverStream.getTracks().forEach((t) => t.stop());
      setDriverStream(null);
    }
    setDriverFaceBox(null);
    void fetch('/api/driver/reset', { method: 'POST' }).catch(() => {});
    setSources((prev) => {
      if (prev.driverVideoUrl) URL.revokeObjectURL(prev.driverVideoUrl);
      return {
        ...prev,
        driverMode: 'simulation',
        driverVideoUrl: null,
        driverVideoName: null,
      };
    });
  }, [driverStream]);

  const connectCamera = useCallback(
    async (target: 'road' | 'driver', deviceId?: string) => {
      sirenAudio.unlock();
      setCameraError(null);
      try {
        const videoConstraint: MediaTrackConstraints | boolean = deviceId
          ? { deviceId: { exact: deviceId } }
          : target === 'driver'
            ? { facingMode: 'user' }
            : { facingMode: 'environment' };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: false,
        });

        if (target === 'road') {
          roadStream?.getTracks().forEach((t) => t.stop());
          setRoadStream(stream);
          setRoadOverlay(null);
          setSources((prev) => ({
            ...prev,
            roadMode: 'live-camera',
            roadDeviceId: deviceId ?? null,
          }));
        } else {
          driverStream?.getTracks().forEach((t) => t.stop());
          setDriverStream(stream);
          setSources((prev) => ({
            ...prev,
            driverMode: 'live-camera',
            driverDeviceId: deviceId ?? null,
          }));
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Camera permission denied or device unavailable.';
        setCameraError(msg);
        throw err;
      }
    },
    [driverStream, roadStream]
  );

  // Send captured frame from uploaded road video / road camera to Python YOLOX + ByteTrack + Lane API
  const analyzeRoadFrameBackend = useCallback(
    async (imageBase64: string, dtSec = 0.25) => {
      try {
        const res = await fetch('/api/analyze/road-frame', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            image_base64: imageBase64,
            dt_sec: dtSec,
            source_type:
              sources.roadMode === 'live-camera'
                ? 'live-camera'
                : 'uploaded-video',
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as BackendRoadResponse;

        setRoadOverlay({
          frameWidth: data.frame_size.width,
          frameHeight: data.frame_size.height,
          vehicles: data.tracked_vehicles,
          laneLines: data.lane_lines,
        });

        const chartNow = Date.now();
        const shouldAppendSeries = chartNow - lastChartPointAtRef.current >= 2000;
        if (shouldAppendSeries) {
          lastChartPointAtRef.current = chartNow;
        }

        setEngine((prev) => ({
          ...prev,
          trafficDensity: data.traffic.density_pct,
          avgSpeed: data.traffic.avg_speed_kmh,
          trafficStatus: data.traffic.congestion_level,
          laneStatus: data.lane.status,
          safetyStatus: data.safety.safety_status,
          riskLevel: data.safety.risk_level,
          visibilityScore: data.safety.visibility_score,
          collisionBanner: data.safety.collision_banner,
          v2vMessages: data.connectivity ?? prev.v2vMessages,
          connectivityStatus:
            data.safety.risk_level === 'High' ? 'V2V Alert' : 'Connected',
          densityHistory: [
            ...prev.densityHistory.slice(-5),
            data.traffic.density_pct,
          ],
          speedHistory: [
            ...prev.speedHistory.slice(-5),
            data.traffic.avg_speed_kmh,
          ],
          telemetrySeries: shouldAppendSeries
            ? [
                ...prev.telemetrySeries.slice(-7),
                {
                  time: new Date().toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  }),
                  density: data.traffic.density_pct,
                  speed: data.traffic.avg_speed_kmh,
                  riskScore:
                    data.safety.risk_level === 'High'
                      ? 85
                      : data.safety.risk_level === 'Moderate'
                        ? 55
                        : 20,
                  visibility: data.safety.visibility_score,
                },
              ]
            : prev.telemetrySeries,
        }));

        const now = Date.now();
        if (
          data.safety.collision_banner.active &&
          now - lastVideoAlertAtRef.current > 8000
        ) {
          lastVideoAlertAtRef.current = now;
          appendAlert(
            'Safety',
            data.safety.risk_level === 'High' ? 'critical' : 'warning',
            data.safety.collision_banner.title || 'Road Risk Detected',
            data.safety.collision_banner.detail ||
              'Detected by live YOLOX + Lane CV pipeline.',
            sources.roadMode === 'uploaded-video' ? 'Uploaded Video' : 'Live CV'
          );
        }
      } catch {
        // Ignore transient network drops during frame streaming
      }
    },
    [appendAlert, sources.roadMode]
  );

  const analyzeDriverFrameBackend = useCallback(
    async (imageBase64: string, dtSec = 0.3) => {
      try {
        const res = await fetch('/api/analyze/driver-frame', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            image_base64: imageBase64,
            dt_sec: dtSec,
            source_type:
              sources.driverMode === 'live-camera'
                ? 'live-camera'
                : 'uploaded-video',
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          face_detected: boolean;
          face_bbox_norm: [number, number, number, number];
          driver: {
            alertness: 'Normal' | 'Drowsy' | 'Distracted';
            message: string;
          };
          safety: {
            safety_status: 'Safe' | 'Caution' | 'At Risk';
            risk_level: 'Low' | 'Moderate' | 'High';
            collision_banner: CollisionBannerState;
          };
        };

        setDriverFaceBox(data.face_detected ? data.face_bbox_norm : null);

        setEngine((prev) => {
          const driverRisk = data.driver.alertness !== 'Normal';
          const prevWasDriverBanner =
            prev.collisionBanner.title.includes('DRIVER');
          return {
            ...prev,
            driverAlertness: data.driver.alertness,
            driverMessage: data.driver.message,
            safetyStatus: driverRisk
              ? data.safety.safety_status
              : prevWasDriverBanner
                ? data.safety.safety_status
                : prev.safetyStatus,
            riskLevel: driverRisk
              ? data.safety.risk_level
              : prevWasDriverBanner
                ? data.safety.risk_level
                : prev.riskLevel,
            collisionBanner: driverRisk
              ? data.safety.collision_banner
              : prevWasDriverBanner
                ? data.safety.collision_banner
                : prev.collisionBanner,
          };
        });

        const now = Date.now();
        if (
          data.driver.alertness !== 'Normal' &&
          now - lastVideoAlertAtRef.current > 8000
        ) {
          lastVideoAlertAtRef.current = now;
          appendAlert(
            'Driver',
            'critical',
            `Driver ${data.driver.alertness} Detected`,
            data.driver.message,
            sources.driverMode === 'uploaded-video'
              ? 'Uploaded Video'
              : 'Live CV'
          );
        }
      } catch {
        // Ignore transient network drops during frame streaming
      }
    },
    [appendAlert, sources.driverMode]
  );

  const acknowledgeAlert = useCallback((id: string) => {
    setEngine((prev) => ({
      ...prev,
      alerts: prev.alerts.map((a) =>
        a.id === id ? { ...a, acknowledged: true } : a
      ),
    }));
    void fetch(`/api/mobility/alerts/${encodeURIComponent(id)}/ack`, {
      method: 'POST',
    }).catch(() => {});
  }, []);

  const acknowledgeAll = useCallback(() => {
    setEngine((prev) => ({
      ...prev,
      alerts: prev.alerts.map((a) => ({ ...a, acknowledged: true })),
    }));
    void fetch('/api/mobility/alerts/ack-all', { method: 'POST' }).catch(
      () => {}
    );
  }, []);

  const toggleSirenMute = useCallback(() => {
    sirenAudio.unlock();
    setSirenMuted((prev) => !prev);
  }, []);

  const testSiren = useCallback(() => {
    sirenAudio.unlock();
    sirenAudio.playPulse(sirenVolume, true);
  }, [sirenVolume]);

  const grantCameraConsent = useCallback(() => {
    setCameraConsentGranted(true);
    void fetch('/api/v1/consents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'camera', granted: true, retention_hours: 24 }),
    }).catch(() => {});
  }, []);

  const advisoryState = (() => {
    if (!engine.connected && sources.roadMode === 'simulation') {
      return 'MONITORING' as const;
    }
    if (engine.collisionBanner.active || engine.safetyStatus === 'At Risk' || engine.riskLevel === 'High') {
      return 'URGENT_CONFLICT' as const;
    }
    if (engine.safetyStatus === 'Caution' || engine.driverAlertness !== 'Normal') {
      return 'CAUTION' as const;
    }
    return 'MONITORING' as const;
  })();

  const trackedCount =
    sources.roadMode === 'simulation'
      ? null
      : roadOverlay
      ? roadOverlay.vehicles.length
      : null;

  return {
    engine,
    sources,
    roadStream,
    driverStream,
    roadOverlay,
    driverFaceBox,
    cameraError,
    sirenEnabled,
    sirenMuted,
    sirenVolume,
    lastUpdateMs,
    cameraConsentGranted,
    grantCameraConsent,
    advisoryState,
    trackedCount,
    setSirenEnabled,
    setSirenVolume,
    toggleSirenMute,
    testSiren,
    applyScenario,
    uploadRoadVideo,
    uploadDriverVideo,
    removeRoadSource,
    removeDriverSource,
    connectCamera,
    analyzeRoadFrameBackend,
    analyzeDriverFrameBackend,
    acknowledgeAlert,
    acknowledgeAll,
    appendAlert,
  };
}
