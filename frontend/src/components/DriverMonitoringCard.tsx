import { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import type { InputMode } from '../types/mobility';

interface DriverMonitoringCardProps {
  mode: InputMode;
  videoUrl: string | null;
  videoName: string | null;
  liveStream: MediaStream | null;
  faceBoxNorm: [number, number, number, number] | null;
  alertness: 'Normal' | 'Drowsy' | 'Distracted';
  message: string;
  cameraConsentGranted?: boolean;
  onGrantCameraConsent?: () => void;
  onUploadVideo: (file: File) => void;
  onRemoveSource: () => void;
  onUseSelfieCamera: () => void;
  onAnalyzeFrame: (imageBase64: string, dtSec: number) => Promise<void>;
}

export function DriverMonitoringCard({
  mode,
  videoUrl,
  videoName,
  liveStream,
  faceBoxNorm,
  alertness,
  message,
  cameraConsentGranted = false,
  onGrantCameraConsent,
  onUploadVideo,
  onRemoveSource,
  onUseSelfieCamera,
  onAnalyzeFrame,
}: DriverMonitoringCardProps) {
  const simCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const inFlightRef = useRef(false);
  const analyzeRef = useRef(onAnalyzeFrame);

  useEffect(() => {
    analyzeRef.current = onAnalyzeFrame;
  }, [onAnalyzeFrame]);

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

  // Stream frames from Selfie Cam or Uploaded Driver Video to MediaPipe Driver Engine
  useEffect(() => {
    if (mode === 'simulation') return;
    const vid = videoRef.current;
    if (!vid) return;

    const captureCanvas = document.createElement('canvas');
    captureCanvas.width = 240;
    captureCanvas.height = 180;
    const captureCtx = captureCanvas.getContext('2d');

    let rafId = 0;
    let lastSentAt = 0;

    const tick = (now: number) => {
      if (vid.readyState >= 2 && captureCtx && !inFlightRef.current && now - lastSentAt > 320) {
        const dtSec = lastSentAt > 0 ? (now - lastSentAt) / 1000 : 0.32;
        lastSentAt = now;
        captureCtx.drawImage(vid, 0, 0, 240, 180);
        const dataUrl = captureCanvas.toDataURL('image/jpeg', 0.72);
        inFlightRef.current = true;
        void analyzeRef.current(dataUrl, dtSec).finally(() => {
          inFlightRef.current = false;
        });
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      inFlightRef.current = false;
    };
  }, [mode]);

  // Animated grayscale driver face preview in default simulation mode
  useEffect(() => {
    if (mode !== 'simulation') return;
    const canvas = simCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;

    const draw = (now: number) => {
      const w = canvas.width;
      const h = canvas.height;

      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#1E242B');
      bg.addColorStop(1, '#313842');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = '#15191E';
      ctx.fillRect(w * 0.78, 0, w * 0.22, h);

      const headTilt =
        alertness === 'Distracted'
          ? 14
          : alertness === 'Drowsy'
            ? Math.sin(now * 0.002) * 3
            : Math.sin(now * 0.0014) * 1.5;
      const headNod = alertness === 'Drowsy' ? 7 : Math.sin(now * 0.0011) * 1.2;

      const cx = w * 0.48 + headTilt;
      const cy = h * 0.5 + headNod;

      ctx.fillStyle = '#252B33';
      ctx.beginPath();
      ctx.ellipse(cx, h + 12, 56, 44, 0, Math.PI, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#6B7280';
      ctx.fillRect(cx - 12, cy + 26, 24, 24);

      ctx.fillStyle = '#9CA3AF';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 27, 34, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#1F2937';
      ctx.beginPath();
      ctx.ellipse(cx, cy - 22, 28, 16, 0, Math.PI, Math.PI * 2);
      ctx.fill();

      const blinkCycle = (now % 4200) / 4200;
      const isBlinking = blinkCycle > 0.94 || alertness === 'Drowsy';
      ctx.fillStyle = '#1F2937';
      if (isBlinking) {
        ctx.fillRect(cx - 15, cy - 4, 9, 2);
        ctx.fillRect(cx + 6, cy - 4, 9, 2);
      } else {
        ctx.beginPath();
        ctx.ellipse(cx - 10, cy - 4, 4.5, 2.8, 0, 0, Math.PI * 2);
        ctx.ellipse(cx + 10, cy - 4, 4.5, 2.8, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = '#4B5563';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 1);
      ctx.lineTo(cx - 2, cy + 9);
      ctx.lineTo(cx + 2, cy + 9);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx - 7, cy + 17);
      ctx.quadraticCurveTo(cx, cy + 19, cx + 7, cy + 17);
      ctx.stroke();

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [alertness, mode]);

  const isNormal = alertness === 'Normal';
  const bracketColor = isNormal ? 'border-white/90' : 'border-red-400';

  const boxStyle = faceBoxNorm
    ? {
        left: `${(mode === 'live-camera' ? 1 - faceBoxNorm[2] : faceBoxNorm[0]) * 100}%`,
        top: `${faceBoxNorm[1] * 100}%`,
        width: `${Math.max(18, (faceBoxNorm[2] - faceBoxNorm[0]) * 100)}%`,
        height: `${Math.max(24, (faceBoxNorm[3] - faceBoxNorm[1]) * 100)}%`,
      }
    : null;

  return (
    <section className="flex h-full flex-col justify-between rounded-[20px] border border-[#EAEFF6] bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
      {/* Header + Quick Selfie / Upload / Remove Controls */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2">
          <User className="h-[18px] w-[18px] fill-[#111827] text-[#111827]" />
          <div>
            <h2 className="text-[15.5px] font-semibold tracking-[-0.01em] text-[#111827]">
              Driver Monitoring
            </h2>
            <p className="text-[10px] font-medium text-[#62727E]">
              Optional P2 • {mode === 'simulation' ? 'DEMO' : mode === 'uploaded-video' ? 'REPLAY' : 'LIVE (CONSENTED)'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {mode === 'uploaded-video' ? (
            <button
              type="button"
              onClick={onRemoveSource}
              title={videoName ? `Remove ${videoName}` : 'Remove driver video'}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-100"
            >
              <Trash2 className="h-3 w-3" />
              <span>Remove</span>
            </button>
          ) : mode === 'live-camera' ? (
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Live CV
              </span>
              <button
                type="button"
                onClick={onRemoveSource}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-100"
              >
                <Trash2 className="h-3 w-3" />
                <span>Stop Cam</span>
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  if (!cameraConsentGranted && onGrantCameraConsent) {
                    onGrantCameraConsent();
                  }
                  onUseSelfieCamera();
                }}
                title={
                  cameraConsentGranted
                    ? 'Use MacBook front selfie camera'
                    : 'Grant camera consent & start selfie camera'
                }
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#DCE6FA] bg-[#F4F8FF] px-2.5 py-0.5 text-[11px] font-medium text-[#1668FF] hover:bg-[#E7F0FF]"
              >
                <Camera className="h-3 w-3" />
                <span>{cameraConsentGranted ? 'Selfie' : 'Consent + Selfie'}</span>
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#E5ECF6] bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-medium text-[#374151] hover:bg-[#EEF2F7]">
                <Upload className="h-3 w-3" />
                <span>Upload</span>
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
            </>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="flex flex-1 items-center gap-4">
        <div className="relative h-[94px] w-[138px] shrink-0 overflow-hidden rounded-[12px] bg-[#1E242B]">
          {mode === 'simulation' ? (
            <canvas
              ref={simCanvasRef}
              width={276}
              height={188}
              className="h-full w-full object-cover"
            />
          ) : (
            <video
              ref={videoRef}
              src={mode === 'uploaded-video' ? (videoUrl ?? undefined) : undefined}
              autoPlay
              loop
              muted
              playsInline
              className={`h-full w-full object-cover ${
                mode === 'live-camera' ? 'scale-x-[-1]' : ''
              }`}
            />
          )}

          {/* Dynamic MediaPipe Face Tracking Corner Brackets */}
          {boxStyle ? (
            <div
              className="pointer-events-none absolute transition-all duration-150"
              style={boxStyle}
            >
              <span
                className={`absolute top-0 left-0 h-3 w-3 border-t-[1.8px] border-l-[1.8px] ${bracketColor}`}
              />
              <span
                className={`absolute top-0 right-0 h-3 w-3 border-t-[1.8px] border-r-[1.8px] ${bracketColor}`}
              />
              <span
                className={`absolute bottom-0 left-0 h-3 w-3 border-b-[1.8px] border-l-[1.8px] ${bracketColor}`}
              />
              <span
                className={`absolute right-0 bottom-0 h-3 w-3 border-r-[1.8px] border-b-[1.8px] ${bracketColor}`}
              />
            </div>
          ) : (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="relative h-[68px] w-[72px]">
                <span
                  className={`absolute top-0 left-0 h-3.5 w-3.5 border-t-[1.8px] border-l-[1.8px] ${bracketColor}`}
                />
                <span
                  className={`absolute top-0 right-0 h-3.5 w-3.5 border-t-[1.8px] border-r-[1.8px] ${bracketColor}`}
                />
                <span
                  className={`absolute bottom-0 left-0 h-3.5 w-3.5 border-b-[1.8px] border-l-[1.8px] ${bracketColor}`}
                />
                <span
                  className={`absolute right-0 bottom-0 h-3.5 w-3.5 border-r-[1.8px] border-b-[1.8px] ${bracketColor}`}
                />
              </div>
            </div>
          )}
        </div>

        {/* Status Text */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {isNormal ? (
              <CheckCircle2 className="h-[19px] w-[19px] shrink-0 fill-[#10B981] text-white" />
            ) : (
              <AlertTriangle className="h-[19px] w-[19px] shrink-0 fill-[#EF4444] text-white" />
            )}
            <span
              className={`text-[15px] font-bold ${
                isNormal ? 'text-[#111827]' : 'text-[#DC2626]'
              }`}
            >
              {isNormal
                ? 'Alertness Normal'
                : alertness === 'Drowsy'
                  ? 'Drowsiness Alert'
                  : 'Distraction Alert'}
            </span>
          </div>

          <p className="mt-1.5 text-[13px] leading-snug text-[#4B5563]">
            {message}
          </p>
        </div>
      </div>
    </section>
  );
}
