import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Clock,
  ExternalLink,
  Play,
  Radio,
  RotateCcw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { v1Api } from '../../shared/api/v1Client';

export function ConnectPage() {
  const [senderOutbox, setSenderOutbox] = useState<{
    lastUuid: string | null;
    accepted: number;
    duplicate: number;
    rejected: number;
    events: string[];
  }>({ lastUuid: null, accepted: 0, duplicate: 0, rejected: 0, events: [] });

  const [recipientId, setRecipientId] = useState<'recipient-B' | 'recipient-C'>(
    'recipient-B'
  );
  const [headingDeg, setHeadingDeg] = useState<number>(0);
  const [lat, setLat] = useState<number>(18.5214);
  const [accuracyM, setAccuracyM] = useState<number>(6.0);
  const [networkOnline, setNetworkOnline] = useState<boolean>(true);
  const [clockOffsetS, setClockOffsetS] = useState<number>(0);
  const [advisoryData, setAdvisoryData] = useState<Awaited<
    ReturnType<typeof v1Api.getAdvisories>
  > | null>(null);
  const [timeline, setTimeline] = useState<string[]>([]);

  const refreshRecipient = useCallback(async () => {
    const nowMs = Date.now() + clockOffsetS * 1000;
    const seg = headingDeg === 180 ? 'SEG-SB-01' : 'SEG-NB-01';
    const lon = headingDeg === 180 ? 73.8563 : 73.856;

    if (networkOnline) {
      await v1Api.updateRecipientPosition(recipientId, {
        recipient_id: recipientId,
        lat,
        lon,
        heading_deg: headingDeg,
        accuracy_m: accuracyM,
        segment_id: seg,
        observed_at_utc_ms: nowMs,
      });
    }
    const adv = await v1Api.getAdvisories(recipientId, nowMs);
    setAdvisoryData(adv);
  }, [accuracyM, clockOffsetS, headingDeg, lat, networkOnline, recipientId]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      const nowMs = Date.now() + clockOffsetS * 1000;
      const seg = headingDeg === 180 ? 'SEG-SB-01' : 'SEG-NB-01';
      const lon = headingDeg === 180 ? 73.8563 : 73.856;
      if (networkOnline) {
        await v1Api.updateRecipientPosition(recipientId, {
          recipient_id: recipientId,
          lat,
          lon,
          heading_deg: headingDeg,
          accuracy_m: accuracyM,
          segment_id: seg,
          observed_at_utc_ms: nowMs,
        });
      }
      const adv = await v1Api.getAdvisories(recipientId, nowMs);
      if (active) setAdvisoryData(adv);
    };
    void run().catch(() => {});
    return () => {
      active = false;
    };
  }, [accuracyM, clockOffsetS, headingDeg, lat, networkOnline, recipientId]);

  const runNoCameraTrace = async () => {
    const baseMs = Date.now() + clockOffsetS * 1000;
    const samples = Array.from({ length: 24 }, (_, i) => ({
      timestamp_ms: baseMs - (23 - i) * 100,
      ax_mps2: i >= 6 && i <= 14 ? -4.3 : 0.05,
      ay_mps2: 0.0,
      az_mps2: 9.81,
      speed_kmh: i >= 6 ? 32 : 48,
      lat: 18.5225,
      lon: 73.856,
      heading_deg: 0,
      accuracy_m: 6.0,
      mount_valid: true,
    }));

    const res = await v1Api.processDriveSense({
      source_id: 'device-A-phone',
      source_group: 'device-A',
      source_mode: 'REPLAY',
      calibrated: true,
      samples,
      feed_roadmemory: true,
    });

    const evId = res.events[0]?.event_id ?? `obs-${baseMs}`;
    setSenderOutbox((prev) => ({
      ...prev,
      lastUuid: evId,
      accepted: prev.accepted + res.event_count,
      events: [
        `${new Date().toLocaleTimeString()} • Client A emitted ${evId} -> ${
          res.passports[0]?.passport_id ?? 'no passport'
        }`,
        ...prev.events,
      ].slice(0, 8),
    }));
    setTimeline((t) =>
      [
        `Client A ran no-camera braking trace (${res.event_count} event) -> RoadMemory Passport ${
          res.passports[0]?.passport_id ?? '—'
        }`,
        ...t,
      ].slice(0, 12)
    );
    await refreshRecipient();
  };

  const replayDuplicateObservation = async () => {
    const obsId = senderOutbox.lastUuid ?? `dup-obs-${Date.now()}`;
    const nowMs = Date.now() + clockOffsetS * 1000;
    const batchRes = await v1Api.ingestObservationBatch([
      {
        schema_version: '2.0',
        observation_id: obsId,
        source_id: 'device-A-phone',
        source_mode: 'REPLAY',
        source_kind: 'IMU',
        observed_at_utc_ms: nowMs,
        received_at_utc_ms: nowMs,
        sequence: 2,
        coordinate_frame: 'VEHICLE',
        quality: { freshness_ms: 15, accuracy_m: 6.0, mount_valid: true },
        payload: {
          category: 'POSSIBLE_SUDDEN_BRAKING_ZONE',
          lat: 18.5225,
          lon: 73.856,
          heading_deg: 0,
          segment_id: 'SEG-NB-01',
        },
        provenance: { origin: 'device-A', source_group: 'device-A', version: '1.0' },
      },
    ]);
    setSenderOutbox((prev) => ({
      ...prev,
      lastUuid: obsId,
      accepted: prev.accepted + batchRes.accepted_ids.length,
      duplicate: prev.duplicate + batchRes.duplicate_ids.length,
      rejected: prev.rejected + batchRes.rejected.length,
    }));
    setTimeline((t) =>
      [
        `Idempotent check (${obsId}): accepted=${batchRes.accepted_ids.length}, duplicate=${batchRes.duplicate_ids.length}`,
        ...t,
      ].slice(0, 12)
    );
    await refreshRecipient();
  };

  const toggleNetwork = async () => {
    const next = !networkOnline;
    setNetworkOnline(next);
    await v1Api.faultSource({ source_key: 'network', present: next });
    setTimeline((t) =>
      [
        next
          ? 'Network restored -> fresh cooperative sharing resumed'
          : 'Simulated network loss -> fresh sharing stopped; valid cache rules apply',
        ...t,
      ].slice(0, 12)
    );
    await refreshRecipient();
  };

  const primary = advisoryData?.primary_advisory;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[#DCE3EA] bg-white p-5">
        <div>
          <div className="flex items-center gap-2">
            <Radio className="h-5 w-5 text-[#176B73]" />
            <h2 className="text-[18px] font-bold text-[#15232C]">
              Connect — Cooperative Two-Client Exchange (No-Camera Slice)
            </h2>
          </div>
          <p className="mt-1 text-[13px] text-[#62727E]">
            Authenticated LAN/backend observation → RoadMemory Risk Passport →
            directional relevance → passive recipient advisory.
          </p>
        </div>

        <Link
          to={`/advisory/${recipientId}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#C9DDFD] bg-[#EDF4FF] px-3.5 py-2 text-xs font-semibold text-[#1768EE] hover:bg-[#dfeaff]"
        >
          Open Passive Client ({recipientId})
          <ExternalLink className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Split Panel: Device A (4) | Shared Backend Controls (4) | Device B/C (4) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Device A — Sender */}
        <section className="rounded-[16px] border border-[#DCE3EA] bg-white p-5 lg:col-span-4">
          <span className="rounded bg-[#E6F4F5] px-2 py-0.5 text-[10.5px] font-bold text-[#176B73]">
            DEVICE A — SENDER
          </span>
          <h3 className="mt-2 text-[15.5px] font-bold text-[#15232C]">
            Phone / IMU Trace Producer
          </h3>
          <p className="mt-1 text-xs text-[#62727E]">
            Runs a real DriveSense braking trace at SEG-NB-01 (18.5225, 0°).
          </p>

          <div className="mt-4 space-y-2">
            <button
              type="button"
              onClick={() => void runNoCameraTrace()}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#1768EE] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1255D6]"
            >
              <Play className="h-3.5 w-3.5" />
              Run No-Camera Braking Trace
            </button>
            <button
              type="button"
              onClick={() => void replayDuplicateObservation()}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#DCE3EA] bg-[#F8FAFC] px-4 py-2 text-xs font-semibold text-[#15232C] hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Replay Same UUID (Idempotency Check)
            </button>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-lg bg-[#F8FAFC] p-2">
              <p className="text-[#62727E]">Accepted</p>
              <p className="font-mono text-base font-bold text-[#176B73]">
                {senderOutbox.accepted}
              </p>
            </div>
            <div className="rounded-lg bg-[#F8FAFC] p-2">
              <p className="text-[#62727E]">Duplicate</p>
              <p className="font-mono text-base font-bold text-[#A8650B]">
                {senderOutbox.duplicate}
              </p>
            </div>
            <div className="rounded-lg bg-[#F8FAFC] p-2">
              <p className="text-[#62727E]">Rejected</p>
              <p className="font-mono text-base font-bold text-[#C94343]">
                {senderOutbox.rejected}
              </p>
            </div>
          </div>
        </section>

        {/* Central Shared Backend Strip */}
        <section className="rounded-[16px] border border-[#DCE3EA] bg-white p-5 lg:col-span-4">
          <span className="rounded bg-slate-100 px-2 py-0.5 text-[10.5px] font-bold text-[#15232C]">
            SHARED BACKEND & CLOCK
          </span>
          <h3 className="mt-2 text-[15.5px] font-bold text-[#15232C]">
            Transport & Expiry Controls
          </h3>

          <div className="mt-4 space-y-2.5">
            <button
              type="button"
              onClick={() => void toggleNetwork()}
              className={`flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-4 py-2.5 text-xs font-semibold ${
                networkOnline
                  ? 'border-amber-200 bg-amber-50 text-[#A8650B]'
                  : 'border-[#B6DFE2] bg-[#E6F4F5] text-[#176B73]'
              }`}
            >
              {networkOnline ? (
                <>
                  <WifiOff className="h-3.5 w-3.5" />
                  Simulate Network Loss
                </>
              ) : (
                <>
                  <Wifi className="h-3.5 w-3.5" />
                  Reconnect Network
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setClockOffsetS((s) => s + 65)}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#DCE3EA] bg-white px-4 py-2 text-xs font-semibold text-[#15232C] hover:bg-[#F3F5F9]"
            >
              <Clock className="h-3.5 w-3.5" />
              Advance Clock +65s (Expire TTL)
            </button>

            <button
              type="button"
              onClick={() => {
                setClockOffsetS(0);
                void v1Api.purgeDemoData().then(() => refreshRecipient());
              }}
              className="w-full cursor-pointer rounded-xl border border-red-200 bg-red-50/70 px-4 py-2 text-xs font-semibold text-[#C94343] hover:bg-red-100"
            >
              Reset Connect Session & Purge Demo
            </button>
          </div>

          <div className="mt-4 rounded-xl bg-[#F8FAFC] p-3 font-mono text-[11px] text-[#62727E]">
            <p>Link: {networkOnline ? 'CONNECTED' : 'NETWORK_LOST'}</p>
            <p>Clock Offset: +{clockOffsetS}s</p>
            <p>Cache State: {advisoryData?.cache_state ?? '—'}</p>
          </div>
        </section>

        {/* Device B / C — Recipient */}
        <section className="rounded-[16px] border border-[#DCE3EA] bg-white p-5 lg:col-span-4">
          <span className="rounded bg-[#EDF4FF] px-2 py-0.5 text-[10.5px] font-bold text-[#1768EE]">
            DEVICE B / C — RECIPIENT
          </span>
          <h3 className="mt-2 text-[15.5px] font-bold text-[#15232C]">
            Directional Relevance & Outcome
          </h3>

          <div className="mt-3 space-y-2.5 text-xs">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setRecipientId('recipient-B');
                  setHeadingDeg(0);
                  setLat(18.5214);
                }}
                className={`flex-1 cursor-pointer rounded-lg border py-1.5 font-semibold ${
                  headingDeg === 0
                    ? 'border-[#1768EE] bg-[#EDF4FF] text-[#1768EE]'
                    : 'border-[#DCE3EA] bg-white text-[#62727E]'
                }`}
              >
                B: Upstream 0° (Same)
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecipientId('recipient-C');
                  setHeadingDeg(180);
                  setLat(18.5214);
                }}
                className={`flex-1 cursor-pointer rounded-lg border py-1.5 font-semibold ${
                  headingDeg === 180
                    ? 'border-[#1768EE] bg-[#EDF4FF] text-[#1768EE]'
                    : 'border-[#DCE3EA] bg-white text-[#62727E]'
                }`}
              >
                C: Opposite 180°
              </button>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[#62727E]">GPS Accuracy</span>
              <select
                value={accuracyM}
                onChange={(e) => setAccuracyM(Number(e.target.value))}
                className="rounded-lg border border-[#DCE3EA] bg-white px-2 py-1 text-xs"
              >
                <option value={6}>±6m (Valid)</option>
                <option value={45}>±45m (Poor GPS)</option>
              </select>
            </div>

            <div
              className={`rounded-xl border p-3.5 ${
                primary?.state === 'CAUTION'
                  ? 'border-amber-200 bg-amber-50'
                  : primary?.state === 'CONNECTION_LOST'
                    ? 'border-red-200 bg-red-50'
                    : 'border-[#DCE3EA] bg-[#F8FAFC]'
              }`}
            >
              <p className="font-mono text-[11px] font-bold uppercase">
                State: {primary?.state ?? 'MONITORING'}
              </p>
              <p className="mt-1 font-medium text-[#15232C]">
                {primary?.message ?? 'No active advisory'}
              </p>
            </div>

            {advisoryData && advisoryData.suppressed.length > 0 && (
              <div className="rounded-xl border border-[#DCE3EA] bg-[#F8FAFC] p-2.5 font-mono text-[11px]">
                <p className="font-semibold text-[#62727E]">
                  Suppressed ({advisoryData.suppressed.length}):
                </p>
                {advisoryData.suppressed.slice(0, 2).map((s, idx) => (
                  <p key={idx} className="mt-0.5 text-[#15232C]">
                    {String(s.passport_id)} →{' '}
                    {(s.reason_codes as string[]).join(', ')}
                  </p>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Bottom Event Timeline */}
      <div className="rounded-[16px] border border-[#DCE3EA] bg-white p-5">
        <h3 className="mb-2 text-[14.5px] font-bold text-[#15232C]">
          Exchange Timeline
        </h3>
        {timeline.length === 0 ? (
          <p className="text-xs text-[#62727E]">
            Run the no-camera trace above to observe live event → passport →
            recipient delivery.
          </p>
        ) : (
          <ul className="space-y-1 font-mono text-xs text-[#15232C]">
            {timeline.map((line, i) => (
              <li key={i}>• {line}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
