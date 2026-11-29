import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  ChevronDown,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import type {
  CollisionBannerState,
  InputMode,
  RiskLevel,
  RoadAnalysisOverlay,
  ScenarioId,
} from '../types/mobility';

interface LiveRoadViewProps {
  mode: InputMode;
  videoUrl: string | null;
  videoName: string | null;
  liveStream: MediaStream | null;
  roadOverlay: RoadAnalysisOverlay | null;
  scenario: ScenarioId;
  riskLevel: RiskLevel;
  visibilityScore: number;
  collisionBanner: CollisionBannerState;
  onUploadVideo: (file: File) => void;
  onRemoveSource: () => void;
  onConnectCamera: (deviceId?: string) => void;
  onAnalyzeFrame: (imageBase64: string, dtSec: number) => Promise<void>;
}

export function LiveRoadView({
  mode,
  videoUrl,
  videoName,
  liveStream,
  roadOverlay,
  scenario,
  riskLevel,
  visibilityScore,
  collisionBanner,
  onUploadVideo,
  onRemoveSource,
  onConnectCamera,
  onAnalyzeFrame,
}: LiveRoadViewProps) {
  const simCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const inFlightRef = useRef(false);
  const analyzeRef = useRef(onAnalyzeFrame);
  const overlayDataRef = useRef(roadOverlay);
  const [camMenuOpen, setCamMenuOpen] = useState(false);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [videoTimeSec, setVideoTimeSec] = useState(0);
  const [videoDurSec, setVideoDurSec] = useState(0);

  const fmtTime = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${String(rem).padStart(2, '0')}`;
  };

  const handleOpenCamMenu = async () => {
    if (camMenuOpen) {
      setCamMenuOpen(false);
      return;
    }
    try {
      if (navigator.mediaDevices?.enumerateDevices) {
        const list = await navigator.mediaDevices.enumerateDevices();
        const vids = list.filter((d) => d.kind === 'videoinput');
        // Prioritize external / Continuity / mobile cameras over built-in FaceTime cam
        vids.sort((a, b) => {
          const aBuiltIn = /facetime|built-in/i.test(a.label) ? 1 : 0;
          const bBuiltIn = /facetime|built-in/i.test(b.label) ? 1 : 0;
          return aBuiltIn - bBuiltIn;
        });
        setCameras(vids);
      }
    } catch {
      setCameras([]);
    }
    setCamMenuOpen(true);
  };

  useEffect(() => {
    analyzeRef.current = onAnalyzeFrame;
  }, [onAnalyzeFrame]);

  useEffect(() => {
    overlayDataRef.current = roadOverlay;
  }, [roadOverlay]);

  // Attach live camera stream if in live-camera mode
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (mode === 'live-camera' && liveStream) {
      vid.srcObject = liveStream;
      void vid.play().catch(() => {});
    } else if (mode !== 'live-camera' && vid.srcObject) {
      vid.srcObject = null;
    }
  }, [mode, liveStream]);

  // Stream frames from uploaded video / live road camera to Python YOLOX + ByteTrack + Lane API
  useEffect(() => {
    if (mode === 'simulation') return;
    const vid = videoRef.current;
    const overlay = overlayCanvasRef.current;
    if (!vid || !overlay) return;

    const captureCanvas = document.createElement('canvas');
    captureCanvas.width = 480;
    captureCanvas.height = 270;
    const captureCtx = captureCanvas.getContext('2d');

    let rafId = 0;
    let lastSentAt = 0;

    const tick = (now: number) => {
      const ctx = overlay.getContext('2d');
      if (ctx && vid.readyState >= 2) {
        const w = overlay.width;
        const h = overlay.height;
        ctx.clearRect(0, 0, w, h);

        // Send frame every ~280ms if previous request completed
        if (captureCtx && !inFlightRef.current && now - lastSentAt > 280) {
          const dtSec = lastSentAt > 0 ? (now - lastSentAt) / 1000 : 0.28;
          lastSentAt = now;
          captureCtx.drawImage(vid, 0, 0, 480, 270);
          const dataUrl = captureCanvas.toDataURL('image/jpeg', 0.72);
          inFlightRef.current = true;
          void analyzeRef.current(dataUrl, dtSec).finally(() => {
            inFlightRef.current = false;
          });
        }

        // Draw live YOLOX tracked bounding boxes & OpenCV lane lines from backend
        const data = overlayDataRef.current;
        if (data) {
          const sx = w / Math.max(1, data.frameWidth);
          const sy = h / Math.max(1, data.frameHeight);

          ctx.save();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
          ctx.lineWidth = 2.5;
          for (const [x1, y1, x2, y2] of data.laneLines) {
            ctx.beginPath();
            ctx.moveTo(x1 * sx, y1 * sy);
            ctx.lineTo(x2 * sx, y2 * sy);
            ctx.stroke();
          }

          for (const v of data.vehicles) {
            const bx = v.bbox.x1 * sx;
            const by = v.bbox.y1 * sy;
            const bw = (v.bbox.x2 - v.bbox.x1) * sx;
            const bh = (v.bbox.y2 - v.bbox.y1) * sy;

            const isRisk = riskLevel === 'High' && bw * bh > 12000;
            ctx.strokeStyle = isRisk
              ? 'rgba(239, 68, 68, 0.95)'
              : 'rgba(255, 255, 255, 0.92)';
            ctx.lineWidth = isRisk ? 2.6 : 2;
            ctx.strokeRect(bx, by, bw, bh);

            const tag = `${v.vehicle_type} • ${Math.round(v.speed_kmh)} km/h`;
            ctx.font = '600 12px Inter, system-ui, sans-serif';
            const textW = ctx.measureText(tag).width + 10;
            ctx.fillStyle = isRisk
              ? 'rgba(220, 38, 38, 0.88)'
              : 'rgba(15, 23, 42, 0.78)';
            ctx.fillRect(bx, Math.max(0, by - 20), textW, 18);
            ctx.fillStyle = '#FFFFFF';
            ctx.fillText(tag, bx + 5, Math.max(13, by - 7));
          }
          ctx.restore();
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      inFlightRef.current = false;
    };
  }, [mode, riskLevel]);

  // Animated urban highway canvas when in default simulation mode
  useEffect(() => {
    if (mode !== 'simulation') return;
    const canvas = simCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let offset = 0;
    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      offset = (offset + dt * 220) % 100;

      const w = canvas.width;
      const h = canvas.height;
      const horizonY = h * 0.44;

      const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
      if (scenario === 'low-visibility-fog') {
        sky.addColorStop(0, '#CBD5E1');
        sky.addColorStop(1, '#E2E8F0');
      } else {
        sky.addColorStop(0, '#9EC5EA');
        sky.addColorStop(1, '#DCE8F5');
      }
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, horizonY);

      ctx.fillStyle = '#3B6E3C';
      for (let i = 0; i < 6; i++) {
        const cx = 45 + i * 68;
        const r = 52 + (i % 2) * 14;
        ctx.beginPath();
        ctx.arc(cx, horizonY - 26, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#4B8249';
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.arc(28 + i * 74, horizonY - 12, 34, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = '#B8BFC7';
      ctx.beginPath();
      ctx.moveTo(w * 0.62, horizonY - 40);
      ctx.lineTo(w, horizonY - 150);
      ctx.lineTo(w, horizonY - 110);
      ctx.lineTo(w * 0.62, horizonY - 20);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#9AA3AE';
      for (let p = 0; p < 4; p++) {
        const px = w * 0.68 + p * 82;
        const topY = horizonY - 48 - p * 22;
        ctx.fillRect(px, topY, 16, horizonY - topY + 28);
      }

      const roadGrad = ctx.createLinearGradient(0, horizonY, 0, h);
      roadGrad.addColorStop(0, '#626872');
      roadGrad.addColorStop(1, '#3D424B');
      ctx.fillStyle = roadGrad;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      ctx.fillStyle = '#474C55';
      ctx.beginPath();
      ctx.moveTo(w * 0.72, horizonY);
      ctx.lineTo(w, h * 0.67);
      ctx.lineTo(w, h);
      ctx.lineTo(w * 0.88, h);
      ctx.closePath();
      ctx.fill();

      const vx = w * 0.49;
      const laneBottomXs = [w * 0.14, w * 0.37, w * 0.63, w * 0.86];
      ctx.strokeStyle = 'rgba(255,255,255,0.78)';
      ctx.lineWidth = 3;
      for (let l = 0; l < laneBottomXs.length; l++) {
        const bx = laneBottomXs[l];
        for (let seg = -1; seg < 7; seg++) {
          const t1 = Math.max(0, (seg * 100 + offset) / 700);
          const t2 = Math.min(1, (seg * 100 + offset + 52) / 700);
          if (t2 <= 0 || t1 >= 1) continue;
          const p1 = t1 * t1;
          const p2 = t2 * t2;
          ctx.beginPath();
          ctx.moveTo(vx + (bx - vx) * p1, horizonY + (h - horizonY) * p1);
          ctx.lineTo(vx + (bx - vx) * p2, horizonY + (h - horizonY) * p2);
          ctx.stroke();
        }
      }

      const drift = Math.sin(now * 0.0018);

      ctx.fillStyle = '#D97706';
      ctx.fillRect(w * 0.33, horizonY + 12, 26, 18);
      ctx.fillStyle = '#E5E7EB';
      ctx.fillRect(w * 0.38, horizonY + 14, 24, 16);

      // Blue city bus in left outer lane
      const busX = w * 0.14 + drift * 4;
      const busY = horizonY + 8;
      const busW = 114;
      const busH = 128;
      ctx.fillStyle = '#1E3A6D';
      ctx.beginPath();
      ctx.roundRect(busX, busY, busW, busH, 8);
      ctx.fill();
      ctx.fillStyle = '#60A5FA';
      ctx.fillRect(busX + 10, busY + 14, busW - 20, 42);
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(busX + 8, busY + 74, 18, 10);
      ctx.fillRect(busX + busW - 26, busY + 74, 18, 10);
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 2;
      ctx.strokeRect(busX - 10, busY - 8, busW + 20, busH + 18);

      const carW = 104;
      const carH = 82;
      const carX = w * 0.42 + drift * 5;
      const carY = horizonY + 46;
      ctx.fillStyle = '#F3F4F6';
      ctx.beginPath();
      ctx.roundRect(carX, carY + 24, carW, carH - 24, 10);
      ctx.fill();
      ctx.fillStyle = '#E5E7EB';
      ctx.beginPath();
      ctx.roundRect(carX + 14, carY + 2, carW - 28, 32, 8);
      ctx.fill();
      ctx.fillStyle = '#334155';
      ctx.fillRect(carX + 20, carY + 8, carW - 40, 18);
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(carX + 8, carY + 34, 20, 10);
      ctx.fillRect(carX + carW - 28, carY + 34, 20, 10);
      ctx.fillStyle = '#1F2937';
      ctx.fillRect(carX + 8, carY + carH - 4, 18, 10);
      ctx.fillRect(carX + carW - 26, carY + carH - 4, 18, 10);
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 2;
      ctx.strokeRect(carX - 12, carY - 10, carW + 24, carH + 22);

      // Motorcycle approaching on RIGHT lane (matches warning geometry)
      const motoShift =
        scenario === 'collision-demo' ? -Math.abs(Math.sin(now * 0.0028)) * 18 : drift * 6;
      const motoX = w * 0.72 + motoShift;
      const motoY = horizonY + 36;
      const motoW = 64;
      const motoH = 128;
      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.arc(motoX + 32, motoY + 18, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.roundRect(motoX + 12, motoY + 32, 40, 46, 10);
      ctx.fill();
      ctx.fillStyle = '#991B1B';
      ctx.fillRect(motoX + 22, motoY + 78, 20, 30);
      ctx.fillStyle = '#111827';
      ctx.fillRect(motoX + 26, motoY + 102, 12, 26);
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(motoX + 25, motoY + 84, 14, 7);

      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 2;
      ctx.strokeRect(motoX - 18, motoY - 10, motoW + 36, motoH + 22);

      if (scenario === 'low-visibility-fog' || visibilityScore < 55) {
        const fogAlpha = Math.max(
          0.18,
          Math.min(0.62, (100 - visibilityScore) / 115)
        );
        ctx.fillStyle = `rgba(226, 232, 240, ${fogAlpha})`;
        ctx.fillRect(0, 0, w, h);
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [mode, riskLevel, scenario, visibilityScore]);

  const badgeText =
    mode === 'uploaded-video'
      ? `REPLAY • ${videoName ? videoName.slice(0, 18) : 'Video'} (${fmtTime(videoTimeSec)}/${fmtTime(videoDurSec)})`
      : mode === 'live-camera'
        ? 'CONTROLLED LIVE'
        : 'SIMULATION';

  const riskDotClass =
    riskLevel === 'High'
      ? 'bg-[#EF4444]'
      : riskLevel === 'Moderate'
        ? 'bg-amber-400'
        : 'bg-[#10B981]';

  return (
    <section className="flex h-full flex-col rounded-[20px] border border-[#EAEFF6] bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
      {/* Card Header */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2.5">
          <Video className="h-[19px] w-[19px] fill-[#111827] text-[#111827]" />
          <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-[#111827]">
            Live Road View
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'uploaded-video' ? (
            <button
              type="button"
              onClick={onRemoveSource}
              title={videoName ? `Remove ${videoName}` : 'Remove uploaded video'}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-[12px] font-medium text-red-700 transition-colors hover:bg-red-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Remove Video</span>
            </button>
          ) : mode === 'live-camera' ? (
            <button
              type="button"
              onClick={onRemoveSource}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-[12px] font-medium text-red-700 transition-colors hover:bg-red-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Stop Camera</span>
            </button>
          ) : (
            <>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#DCE6FA] bg-[#F4F8FF] px-3 py-1 text-[12px] font-medium text-[#1668FF] transition-colors hover:bg-[#E7F0FF]">
                <Upload className="h-3.5 w-3.5" />
                <span>Upload Video</span>
                <input
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onUploadVideo(file);
                    e.target.value = '';
                  }}
                />
              </label>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => void handleOpenCamMenu()}
                  title="Connect mobile / external road camera"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#E5ECF6] bg-[#F8FAFC] px-2.5 py-1 text-[12px] font-medium text-[#374151] transition-colors hover:bg-[#EEF2F7]"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>Cam</span>
                  <ChevronDown className="h-3 w-3" />
                </button>

                {camMenuOpen && (
                  <div className="absolute right-0 z-30 mt-1.5 w-60 rounded-xl border border-[#E5ECF6] bg-white p-1.5 shadow-lg">
                    <p className="px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[#6B7280] uppercase">
                      Select Road Camera
                    </p>
                    {cameras.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setCamMenuOpen(false);
                          onConnectCamera();
                        }}
                        className="w-full cursor-pointer rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#111827] hover:bg-[#F3F6FB]"
                      >
                        Default / External Camera
                      </button>
                    ) : (
                      cameras.map((cam, idx) => (
                        <button
                          key={cam.deviceId || idx}
                          type="button"
                          onClick={() => {
                            setCamMenuOpen(false);
                            onConnectCamera(cam.deviceId || undefined);
                          }}
                          className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#111827] hover:bg-[#F3F6FB]"
                        >
                          <span className="truncate">
                            {cam.label || `Camera ${idx + 1}`}
                          </span>
                          {/facetime|built-in/i.test(cam.label) ? (
                            <span className="ml-2 shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                              Built-in
                            </span>
                          ) : (
                            cam.label && (
                              <span className="ml-2 shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#1668FF]">
                                Mobile/Ext
                              </span>
                            )
                          )}
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#E5ECF6] bg-[#F8FAFC] px-3 py-1 text-[12px] font-medium text-[#374151]">
            <span className="h-2 w-2 rounded-full bg-[#10B981]" />
            <span>{badgeText}</span>
          </div>
        </div>
      </div>

      {/* Video / Simulation Frame */}
      <div className="relative aspect-[16/9.2] w-full overflow-hidden rounded-[14px] bg-[#0F172A]">
        {mode === 'simulation' ? (
          <canvas
            ref={simCanvasRef}
            width={880}
            height={506}
            className="h-full w-full object-cover"
          />
        ) : (
          <>
            <video
              ref={videoRef}
              src={mode === 'uploaded-video' ? (videoUrl ?? undefined) : undefined}
              autoPlay
              loop
              muted
              playsInline
              onTimeUpdate={(e) => setVideoTimeSec(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => setVideoDurSec(e.currentTarget.duration || 0)}
              className="h-full w-full object-cover"
            />
            <canvas
              ref={overlayCanvasRef}
              width={880}
              height={506}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
            />
          </>
        )}

        {/* Top-Center Collision Warning Banner matching reference */}
        {collisionBanner.active && (
          <div className="absolute top-3.5 left-1/2 z-10 w-[86%] max-w-[440px] -translate-x-1/2">
            <div className="relative rounded-[14px] border border-red-200/90 bg-white/94 px-5 py-3 shadow-[0_12px_30px_rgba(15,23,42,0.22)] backdrop-blur-md">
              <span className="pointer-events-none absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-tr-[4px] border-t-2 border-r-2 border-red-500" />
              <span className="pointer-events-none absolute bottom-1.5 left-1.5 h-2.5 w-2.5 rounded-bl-[4px] border-b-2 border-l-2 border-red-500" />

              <div className="flex items-center justify-center gap-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-50 text-[#DC2626]">
                  <AlertTriangle className="h-7 w-7 fill-[#DC2626] text-white" />
                </div>
                <div className="text-center">
                  <p className="text-[13px] font-bold tracking-wide text-[#DC2626] uppercase">
                    {collisionBanner.title}
                  </p>
                  <p className="mt-0.5 text-[24px] leading-tight font-extrabold tracking-tight text-[#111827]">
                    {collisionBanner.headline}
                  </p>
                  <p className="mt-0.5 text-[12.5px] font-medium text-[#374151]">
                    {collisionBanner.detail}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Bottom-Left Risk Level Pill */}
        <div className="absolute bottom-3 left-3 z-10 inline-flex items-center gap-2 rounded-full bg-black/72 px-3.5 py-1.5 text-[12.5px] font-medium text-white backdrop-blur-sm">
          <span className={`h-2.5 w-2.5 rounded-full ${riskDotClass}`} />
          <span>Risk Level: {riskLevel}</span>
        </div>
      </div>
    </section>
  );
}
