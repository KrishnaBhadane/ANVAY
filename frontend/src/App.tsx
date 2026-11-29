import { useCallback, useEffect, useState } from 'react';
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import type { TripPlan } from './types/navigation';
import { useMobilityEngine } from './engine/useMobilityEngine';
import { PRESET_TRIPS, computeTripRoutes } from './services/routingService';
import type { SourceMode } from './shared/api/v1Client';
import { TripSetupScreen } from './components/TripSetupScreen';
import { Sidebar } from './components/Sidebar';
import { HeaderBar } from './components/HeaderBar';
import { LiveRoadView } from './components/LiveRoadView';
import { NavigationCard } from './components/NavigationCard';
import { DriverMonitoringCard } from './components/DriverMonitoringCard';
import { SystemStatusCard } from './components/SystemStatusCard';
import { LiveStatsCard } from './components/LiveStatsCard';
import { AlertsView } from './components/AlertsView';
import { AnalyticsView } from './components/AnalyticsView';
import { SettingsView } from './components/SettingsView';
import { OverviewSensorsPage } from './features/arise/OverviewSensorsPage';
import { DriveSensePage } from './features/drivesense/DriveSensePage';
import { RoadMemoryPage } from './features/roadmemory/RoadMemoryPage';
import { VaciePage } from './features/vacie/VaciePage';
import { ConnectPage } from './features/connect/ConnectPage';
import { PassiveAdvisoryPage } from './features/connect/PassiveAdvisoryPage';
import { ScenarioLabPage } from './features/scenarios/ScenarioLabPage';
import { BenchmarksPage } from './features/benchmarks/BenchmarksPage';

const PAGE_TITLES: Array<[string, string]> = [
  ['/app/overview', 'System Overview (ARISE)'],
  ['/app/drive', 'Drive — ANVAY Safety Cockpit'],
  ['/app/drivesense', 'DriveSense — Motion Intelligence'],
  ['/app/roadmemory', 'RoadMemory — Risk Passports'],
  ['/app/mobility-map', 'Mobility Map — Segment Layer'],
  ['/app/intersection', 'VACIE — Intersection Conflict'],
  ['/app/connect', 'Connect — Cooperative Exchange'],
  ['/app/alerts', 'Alerts & Evidence Ledger'],
  ['/app/events', 'Event Evidence Inspector'],
  ['/app/analytics', 'Analytics & Safety Reports'],
  ['/app/reports', 'Reports & Ledger Export'],
  ['/app/scenario-lab', 'Scenario Lab — Deterministic Runs'],
  ['/app/benchmarks', 'Benchmarks & Ablation Metrics'],
  ['/app/sensors', 'Sensors, Calibration & Faults'],
  ['/app/settings', 'System Settings & Consents'],
];

function EventDetailAlertsWrapper(props: {
  alerts: ReturnType<typeof useMobilityEngine>['engine']['alerts'];
  onAcknowledge: (id: string) => void;
  onAcknowledgeAll: () => void;
}) {
  const { id } = useParams();
  return (
    <AlertsView
      alerts={props.alerts}
      onAcknowledge={props.onAcknowledge}
      onAcknowledgeAll={props.onAcknowledgeAll}
      selectedEventId={id}
    />
  );
}

export function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [tripPlan, setTripPlan] = useState<TripPlan | null>(null);
  const [editingTrip, setEditingTrip] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const {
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
  } = useMobilityEngine();

  // Initialize a non-blocking default trip route from Preset[0]
  useEffect(() => {
    let active = true;
    const p = PRESET_TRIPS[0];
    computeTripRoutes(p.origin, p.destination)
      .then((plan) => {
        if (active) setTripPlan(plan);
      })
      .catch(() => {
        if (!active) return;
        setTripPlan({
          origin: p.origin,
          destination: p.destination,
          primaryRoute: {
            id: 'primary-route',
            name: p.label,
            coordinates: [
              [p.origin.lat, p.origin.lon],
              [p.destination.lat, p.destination.lon],
            ],
            distanceKm: 16.4,
            etaMinutes: 32,
          },
          alternateRoute: {
            id: 'alternate-route',
            name: 'Alternate Bypass',
            coordinates: [
              [p.origin.lat, p.origin.lon],
              [(p.origin.lat + p.destination.lat) / 2 + 0.015, (p.origin.lon + p.destination.lon) / 2 - 0.015],
              [p.destination.lat, p.destination.lon],
            ],
            distanceKm: 18.2,
            etaMinutes: 35,
          },
          hazardPoint: [(p.origin.lat + p.destination.lat) / 2, (p.origin.lon + p.destination.lon) / 2],
        });
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAutoReroute = useCallback(
    (rerouted: boolean, routeName: string) => {
      if (rerouted) {
        appendAlert(
          'Traffic',
          'warning',
          'Traffic Congestion — Auto-Rerouted',
          `High congestion detected; navigation automatically switched to ${routeName}.`,
          'Live CV'
        );
      } else {
        appendAlert(
          'Traffic',
          'info',
          'Primary Corridor Cleared',
          `Traffic normalized; restored ${routeName}.`,
          'Live CV'
        );
      }
    },
    [appendAlert]
  );

  // Passive external receiver route uses its own distraction-free shell
  if (location.pathname.startsWith('/advisory')) {
    return (
      <Routes>
        <Route path="/advisory/:recipientId" element={<PassiveAdvisoryPage />} />
        <Route path="*" element={<PassiveAdvisoryPage />} />
      </Routes>
    );
  }

  const unacknowledgedCount = engine.alerts.filter(
    (a) => !a.acknowledged
  ).length;

  const activeV2VHazard =
    engine.riskLevel === 'High' || engine.connectivityStatus === 'V2V Alert';
  const hazardText =
    engine.collisionBanner.detail ||
    'Forward hazard detected via V2V/Safety Intelligence.';

  const deriveSourceMode = (): SourceMode => {
    const path = location.pathname;
    if (path.startsWith('/app/scenario-lab') || path.startsWith('/app/benchmarks') || path.startsWith('/app/intersection')) {
      return 'SIMULATION';
    }
    if (sources.roadMode === 'live-camera') return 'CONTROLLED_LIVE';
    if (sources.roadMode === 'uploaded-video') return 'REPLAY';
    return 'SIMULATION';
  };

  const pageTitle =
    PAGE_TITLES.find(([prefix]) => location.pathname.startsWith(prefix))?.[1] ??
    'ANVAY — Cooperative Safety Console';

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#F4F6FA] text-[#111827]">
      {/* Left Navigation Sidebar */}
      <Sidebar
        unacknowledgedCount={unacknowledgedCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Right Main Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <HeaderBar
          pageTitle={pageTitle}
          sourceMode={deriveSourceMode()}
          runId={null}
          lastUpdateMs={lastUpdateMs}
          connected={engine.connected}
          sirenMuted={sirenMuted}
          onToggleSirenMute={toggleSirenMute}
          onOpenSettings={() => navigate('/app/settings')}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="flex-1 overflow-y-auto px-4 md:px-6 pt-2 pb-6">
          {cameraError && location.pathname.startsWith('/app/drive') && (
            <div className="mx-auto mb-3 max-w-[1380px] rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-800">
              Camera notice: {cameraError}
            </div>
          )}

          <div className="mx-auto max-w-[1380px]">
            <Routes>
              <Route path="/" element={<Navigate to="/app/drive" replace />} />
              <Route path="/drive" element={<Navigate to="/app/drive" replace />} />

              <Route
                path="/app/overview"
                element={<OverviewSensorsPage mode="overview" />}
              />

              <Route
                path="/app/drive"
                element={
                  <div className="flex flex-col gap-4">
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                      <div className="lg:col-span-8">
                        <LiveRoadView
                          mode={sources.roadMode}
                          videoUrl={sources.roadVideoUrl}
                          videoName={sources.roadVideoName}
                          liveStream={roadStream}
                          roadOverlay={roadOverlay}
                          scenario={engine.scenario}
                          riskLevel={engine.riskLevel}
                          visibilityScore={engine.visibilityScore}
                          collisionBanner={engine.collisionBanner}
                          onUploadVideo={uploadRoadVideo}
                          onRemoveSource={removeRoadSource}
                          onConnectCamera={(deviceId) => {
                            void connectCamera('road', deviceId).catch(() => {});
                          }}
                          onAnalyzeFrame={analyzeRoadFrameBackend}
                        />
                      </div>

                      <div className="lg:col-span-4">
                        {tripPlan ? (
                          <NavigationCard
                            tripPlan={tripPlan}
                            trafficDensity={engine.trafficDensity}
                            trafficStatus={engine.trafficStatus}
                            hasV2VHazard={activeV2VHazard}
                            hazardMessage={hazardText}
                            v2vMessages={engine.v2vMessages}
                            onChangeTrip={() => setEditingTrip(true)}
                            onAutoReroute={handleAutoReroute}
                          />
                        ) : (
                          <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-6 text-xs text-slate-500">
                            Loading navigation route...
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                      <div className="lg:col-span-4">
                        <DriverMonitoringCard
                          mode={sources.driverMode}
                          videoUrl={sources.driverVideoUrl}
                          videoName={sources.driverVideoName}
                          liveStream={driverStream}
                          faceBoxNorm={driverFaceBox}
                          alertness={engine.driverAlertness}
                          message={engine.driverMessage}
                          cameraConsentGranted={cameraConsentGranted}
                          onGrantCameraConsent={grantCameraConsent}
                          onUploadVideo={uploadDriverVideo}
                          onRemoveSource={removeDriverSource}
                          onUseSelfieCamera={() => {
                            void connectCamera('driver').catch(() => {});
                          }}
                          onAnalyzeFrame={analyzeDriverFrameBackend}
                        />
                      </div>

                      <div className="lg:col-span-4">
                        <SystemStatusCard
                          trafficStatus={engine.trafficStatus}
                          laneStatus={engine.laneStatus}
                          connected={engine.connected}
                          connectivityStatus={engine.connectivityStatus}
                          advisoryState={advisoryState}
                        />
                      </div>

                      <div className="lg:col-span-4">
                        <LiveStatsCard
                          roadMode={sources.roadMode}
                          trackedCount={trackedCount}
                          trafficDensity={engine.trafficDensity}
                          avgSpeed={engine.avgSpeed}
                          incidentsToday={engine.incidentsToday}
                        />
                      </div>
                    </div>
                  </div>
                }
              />

              <Route path="/app/drivesense" element={<DriveSensePage />} />
              <Route path="/app/roadmemory" element={<RoadMemoryPage />} />
              <Route path="/app/mobility-map" element={<RoadMemoryPage />} />
              <Route path="/app/intersection" element={<VaciePage />} />
              <Route path="/app/connect" element={<ConnectPage />} />
              <Route
                path="/app/alerts"
                element={
                  <AlertsView
                    alerts={engine.alerts}
                    onAcknowledge={acknowledgeAlert}
                    onAcknowledgeAll={acknowledgeAll}
                  />
                }
              />
              <Route
                path="/app/events/:id"
                element={
                  <EventDetailAlertsWrapper
                    alerts={engine.alerts}
                    onAcknowledge={acknowledgeAlert}
                    onAcknowledgeAll={acknowledgeAll}
                  />
                }
              />
              <Route path="/app/analytics" element={<AnalyticsView engine={engine} />} />
              <Route path="/app/reports" element={<AnalyticsView engine={engine} />} />
              <Route path="/app/scenario-lab" element={<ScenarioLabPage />} />
              <Route path="/app/benchmarks" element={<BenchmarksPage />} />
              <Route path="/app/sensors" element={<OverviewSensorsPage mode="sensors" />} />
              <Route
                path="/app/settings"
                element={
                  <SettingsView
                    scenario={engine.scenario}
                    sources={sources}
                    sirenEnabled={sirenEnabled}
                    sirenMuted={sirenMuted}
                    sirenVolume={sirenVolume}
                    onSelectScenario={(s) => {
                      applyScenario(s);
                      navigate('/app/drive');
                    }}
                    onUploadRoadVideo={uploadRoadVideo}
                    onUploadDriverVideo={uploadDriverVideo}
                    onResetRoadSimulation={removeRoadSource}
                    onResetDriverSimulation={removeDriverSource}
                    onConnectCamera={connectCamera}
                    onToggleSirenEnabled={setSirenEnabled}
                    onToggleSirenMute={toggleSirenMute}
                    onChangeVolume={setSirenVolume}
                    onTestSiren={testSiren}
                    onGoToDrive={() => navigate('/app/drive')}
                  />
                }
              />
              <Route path="*" element={<Navigate to="/app/drive" replace />} />
            </Routes>
          </div>
        </main>
      </div>

      {/* Trip Setup Modal Overlay when user clicks Change Trip */}
      {editingTrip && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs overflow-y-auto">
          <div className="relative">
            <button
              type="button"
              onClick={() => setEditingTrip(false)}
              className="fixed top-4 right-4 z-50 rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow border border-slate-200 hover:bg-slate-50"
            >
              Close
            </button>
            <TripSetupScreen
              initialOrigin={tripPlan?.origin ?? null}
              initialDestination={tripPlan?.destination ?? null}
              onStartDrive={(plan) => {
                setTripPlan(plan);
                setEditingTrip(false);
                navigate('/app/drive');
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
