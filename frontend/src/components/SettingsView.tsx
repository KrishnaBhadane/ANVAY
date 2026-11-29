import { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  PlayCircle,
  RotateCcw,
  Shield,
  Sliders,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import type { ScenarioId, VideoSourceState } from '../types/mobility';
import { v1Api, type ConsentItem } from '../shared/api/v1Client';

interface SettingsViewProps {
  scenario: ScenarioId;
  sources: VideoSourceState;
  sirenEnabled: boolean;
  sirenMuted: boolean;
  sirenVolume: number;
  onSelectScenario: (scenario: ScenarioId) => void;
  onUploadRoadVideo: (file: File) => void;
  onUploadDriverVideo: (file: File) => void;
  onResetRoadSimulation: () => void;
  onResetDriverSimulation: () => void;
  onConnectCamera: (target: 'road' | 'driver', deviceId?: string) => Promise<void>;
  onToggleSirenEnabled: (enabled: boolean) => void;
  onToggleSirenMute: () => void;
  onChangeVolume: (vol: number) => void;
  onTestSiren: () => void;
  onGoToDrive: () => void;
}

const SCENARIO_OPTIONS: {
  id: ScenarioId;
  name: string;
  desc: string;
}[] = [
  {
    id: 'collision-demo',
    name: 'Collision Risk Demo (Reference View)',
    desc: 'Motorcycle blind-spot collision warning + normal driver alertness.',
  },
  {
    id: 'normal-cruise',
    name: 'Clear Highway Cruise',
    desc: 'Low traffic density, clear lanes, and safe distance.',
  },
  {
    id: 'low-visibility-fog',
    name: 'Low-Visibility Fog Conflict',
    desc: 'Dense fog (34% visibility) + V2V hazard broadcast + collision warning.',
  },
  {
    id: 'driver-drowsy',
    name: 'Driver Drowsiness Cascade',
    desc: 'Prolonged eye closure triggers cabin warning & safety escalation.',
  },
  {
    id: 'lane-departure',
    name: 'Unsafe Lane Departure',
    desc: 'Lane boundary drift + driver distraction alert.',
  },
];

export function SettingsView({
  scenario,
  sources,
  sirenEnabled,
  sirenMuted,
  sirenVolume,
  onSelectScenario,
  onUploadRoadVideo,
  onUploadDriverVideo,
  onResetRoadSimulation,
  onResetDriverSimulation,
  onConnectCamera,
  onToggleSirenEnabled,
  onToggleSirenMute,
  onChangeVolume,
  onTestSiren,
  onGoToDrive,
}: SettingsViewProps) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [cameraError, setCameraError] = useState<string | null>(null);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((list) => setDevices(list.filter((d) => d.kind === 'videoinput')))
      .catch(() => {});
  }, []);

  const handleCameraConnect = async (
    target: 'road' | 'driver',
    deviceId?: string
  ) => {
    setCameraError(null);
    try {
      await onConnectCamera(target, deviceId);
      const updated = await navigator.mediaDevices.enumerateDevices();
      setDevices(updated.filter((d) => d.kind === 'videoinput'));
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? err.message
          : 'Could not access camera. Please allow camera permission in Chrome.'
      );
    }
  };

  const [consents, setConsents] = useState<ConsentItem[]>([]);
  const [policySnapshot, setPolicySnapshot] = useState<Record<string, unknown> | null>(null);
  const [calMessage, setCalMessage] = useState<string | null>(null);
  const [purgeMessage, setPurgeMessage] = useState<string | null>(null);

  useEffect(() => {
    v1Api.getConsents().then(setConsents).catch(() => {});
    v1Api.getPolicy().then(setPolicySnapshot).catch(() => {});
  }, []);

  const toggleConsent = async (item: ConsentItem) => {
    const updated = await v1Api.updateConsent({
      scope: item.scope,
      granted: !item.granted,
      retention_hours: item.retention_hours,
    });
    setConsents((prev) => prev.map((c) => (c.scope === item.scope ? updated : c)));
  };

  const runHomographyCheck = async () => {
    const res = await v1Api.setupCalibration({
      source_id: 'vision-cam-01',
      source_kind: 'CAMERA',
      image_points: [
        [100, 100],
        [400, 100],
        [420, 320],
        [80, 320],
      ],
      site_points: [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      holdout_image_points: [[250, 210]],
      holdout_site_points: [[5.0, 5.0]],
    });
    setCalMessage(`Calibration valid=${String(res.valid)} (holdout error: ${String(res.holdout_error_m ?? '—')}m)`);
  };

  const handlePurge = async () => {
    await v1Api.purgeDemoData();
    setPurgeMessage('Persisted simulation observations, events, and passports purged.');
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-[#EAEFF6] bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
        <div>
          <h1 className="text-[20px] font-bold text-[#111827]">
            Inputs, Cameras, Consents & Policy Settings
          </h1>
          <p className="mt-0.5 text-[13px] text-[#6B7280]">
            Upload demo videos, connect live webcams, manage explicit consents, validate homography calibration, or purge demo runs.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToDrive}
          className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#1668FF] px-4 py-2 text-[13px] font-semibold text-white shadow-sm hover:bg-[#1255D6]"
        >
          <PlayCircle className="h-4 w-4" />
          Back to Live Drive
        </button>
      </div>

      {/* Consent, Calibration & Policy Controls */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#1668FF]" />
            <h2 className="text-[15.5px] font-semibold text-[#111827]">
              Explicit Sensor Consent & Purge Controls
            </h2>
          </div>
          <div className="space-y-2">
            {consents.map((item) => (
              <div
                key={item.scope}
                className="flex items-center justify-between rounded-xl border border-[#EAEFF6] px-3 py-2"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-800 uppercase">{item.scope}</div>
                  <div className="text-[11px] text-slate-500">Retention: {item.retention_hours}h</div>
                </div>
                <button
                  type="button"
                  onClick={() => void toggleConsent(item)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                    item.granted
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {item.granted ? 'Granted' : 'Revoked'}
                </button>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => void runHomographyCheck()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE6FA] bg-[#F4F8FF] px-3 py-1.5 text-xs font-semibold text-[#1668FF] hover:bg-[#E7F0FF]"
            >
              Validate Planar Homography
            </button>
            <button
              type="button"
              onClick={() => void handlePurge()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Purge Demo Data
            </button>
          </div>
          {calMessage && <p className="text-xs text-emerald-700 font-medium">{calMessage}</p>}
          {purgeMessage && <p className="text-xs text-slate-600">{purgeMessage}</p>}
        </div>

        <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-5 space-y-2">
          <h2 className="text-[15.5px] font-semibold text-[#111827]">
            Versioned Policy & Experimental Thresholds
          </h2>
          <pre className="text-[11px] font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3 max-h-56 overflow-y-auto">
            {policySnapshot ? JSON.stringify(policySnapshot, null, 2) : 'Loading policy...'}
          </pre>
        </div>
      </div>

      {/* Dual Video Upload & Auto-Play */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Road Video Slot */}
        <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[15.5px] font-semibold text-[#111827]">
              1. Front Road Video / Camera
            </h2>
            <span className="rounded-full bg-[#EDF4FF] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#1668FF]">
              {sources.roadMode === 'uploaded-video'
                ? 'Uploaded Video Active'
                : sources.roadMode === 'live-camera'
                  ? 'Live Camera Active'
                  : 'Simulation Active'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#6B7280]">
            Drives Traffic Management, Lane Monitoring & Collision Safety
            automatically as it plays.
          </p>

          <label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-5 text-center transition-colors hover:border-[#1668FF] hover:bg-[#F3F7FF]">
            <Upload className="h-6 w-6 text-[#1668FF]" />
            <span className="mt-2 text-sm font-semibold text-[#111827]">
              {sources.roadVideoName
                ? `Loaded: ${sources.roadVideoName}`
                : 'Upload Road / Dashcam Video (.mp4, .mov, .webm)'}
            </span>
            <span className="mt-0.5 text-xs text-[#6B7280]">
              Plays and loops automatically on the Drive screen
            </span>
            <input
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadRoadVideo(file);
              }}
            />
          </label>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCameraConnect('road', devices[1]?.deviceId || devices[0]?.deviceId)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#DCE6FA] bg-[#F4F8FF] px-3 py-1.5 text-xs font-semibold text-[#1668FF] hover:bg-[#E7F0FF]"
            >
              <Camera className="h-3.5 w-3.5" />
              Connect Road Camera
            </button>

            {sources.roadMode !== 'simulation' && (
              <button
                type="button"
                onClick={onResetRoadSimulation}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#E5ECF6] bg-white px-3 py-1.5 text-xs font-medium text-[#4B5563] hover:bg-[#F9FAFB]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Use Simulated Road
              </button>
            )}
          </div>
        </div>

        {/* Driver Video Slot */}
        <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[15.5px] font-semibold text-[#111827]">
              2. Driver Face Video / Front Camera
            </h2>
            <span className="rounded-full bg-[#EDF4FF] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#1668FF]">
              {sources.driverMode === 'uploaded-video'
                ? 'Uploaded Video Active'
                : sources.driverMode === 'live-camera'
                  ? 'Live Camera Active'
                  : 'Simulation Active'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#6B7280]">
            Drives Driver Monitoring (eye closure, drowsiness & distraction
            alerts).
          </p>

          <label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-5 text-center transition-colors hover:border-[#1668FF] hover:bg-[#F3F7FF]">
            <Upload className="h-6 w-6 text-[#1668FF]" />
            <span className="mt-2 text-sm font-semibold text-[#111827]">
              {sources.driverVideoName
                ? `Loaded: ${sources.driverVideoName}`
                : 'Upload Driver-Facing Video (.mp4, .mov, .webm)'}
            </span>
            <span className="mt-0.5 text-xs text-[#6B7280]">
              Plays and loops automatically in Driver Monitoring
            </span>
            <input
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadDriverVideo(file);
              }}
            />
          </label>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCameraConnect('driver', devices[0]?.deviceId)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#DCE6FA] bg-[#F4F8FF] px-3 py-1.5 text-xs font-semibold text-[#1668FF] hover:bg-[#E7F0FF]"
            >
              <Camera className="h-3.5 w-3.5" />
              Connect Front Webcam
            </button>

            {sources.driverMode !== 'simulation' && (
              <button
                type="button"
                onClick={onResetDriverSimulation}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#E5ECF6] bg-white px-3 py-1.5 text-xs font-medium text-[#4B5563] hover:bg-[#F9FAFB]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Use Simulated Driver
              </button>
            )}
          </div>
        </div>
      </div>

      {cameraError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
          {cameraError}
        </div>
      )}

      {/* Siren & Audio Controls + Scenario Selector */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Siren Audio */}
        <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-5">
          <div className="flex items-center gap-2">
            <Volume2 className="h-4 w-4 text-[#1668FF]" />
            <h2 className="text-[15.5px] font-semibold text-[#111827]">
              Warning Siren & Cabin Audio
            </h2>
          </div>

          <div className="mt-4 space-y-4 text-sm">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium text-[#111827]">
                  Auto-Siren on High Risk
                </p>
                <p className="text-xs text-[#6B7280]">
                  Plays audible alarm when collision or drowsiness risk triggers
                </p>
              </div>
              <button
                type="button"
                onClick={() => onToggleSirenEnabled(!sirenEnabled)}
                className={`cursor-pointer rounded-full px-3.5 py-1 text-xs font-semibold ${
                  sirenEnabled
                    ? 'bg-[#1668FF] text-white'
                    : 'bg-[#E5E7EB] text-[#4B5563]'
                }`}
              >
                {sirenEnabled ? 'Enabled' : 'Disabled'}
              </button>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium text-[#111827]">Audio Output State</p>
                <p className="text-xs text-[#6B7280]">
                  Click Unmute to enable live alarm sound in browser
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleSirenMute}
                className={`cursor-pointer rounded-full px-3.5 py-1 text-xs font-semibold ${
                  !sirenMuted
                    ? 'bg-emerald-600 text-white'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {sirenMuted ? 'Muted (Click to Unmute)' : 'Live Sound On'}
              </button>
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium text-[#4B5563]">
                <span>Siren Volume</span>
                <span>{Math.round(sirenVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.45}
                step={0.05}
                value={sirenVolume}
                onChange={(e) => onChangeVolume(parseFloat(e.target.value))}
                className="mt-1.5 w-full accent-[#1668FF]"
              />
            </div>

            <button
              type="button"
              onClick={onTestSiren}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#DCE6FA] bg-[#F4F8FF] px-4 py-2 text-xs font-semibold text-[#1668FF] hover:bg-[#E7F0FF]"
            >
              <Volume2 className="h-4 w-4" />
              Test Warning Siren Pulse
            </button>
          </div>
        </div>

        {/* Scenario Switcher */}
        <div className="rounded-[20px] border border-[#EAEFF6] bg-white p-5">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[#1668FF]" />
            <h2 className="text-[15.5px] font-semibold text-[#111827]">
              Central Mobility Engine Scenarios
            </h2>
          </div>

          <div className="mt-3 space-y-2">
            {SCENARIO_OPTIONS.map((opt) => {
              const active = scenario === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSelectScenario(opt.id)}
                  className={`flex w-full cursor-pointer items-start justify-between rounded-xl border p-3 text-left transition-colors ${
                    active
                      ? 'border-[#1668FF] bg-[#F3F7FF]'
                      : 'border-[#EAEFF6] bg-white hover:bg-[#F9FAFB]'
                  }`}
                >
                  <div>
                    <p className="text-[13px] font-semibold text-[#111827]">
                      {opt.name}
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-[#6B7280]">
                      {opt.desc}
                    </p>
                  </div>
                  {active && (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1668FF]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
