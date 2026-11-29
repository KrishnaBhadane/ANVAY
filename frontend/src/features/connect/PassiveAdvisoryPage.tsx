import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Radio, ShieldAlert, WifiOff } from 'lucide-react';
import { v1Api, type PrimaryAdvisoryData } from '../../shared/api/v1Client';

/**
 * Passive second-client view (/advisory/:recipientId) with zero complex controls.
 */
export function PassiveAdvisoryPage() {
  const { recipientId = 'recipient-B' } = useParams();
  const [advisory, setAdvisory] = useState<PrimaryAdvisoryData | null>(null);
  const [cacheState, setCacheState] = useState<string>('FRESH');
  const [connected, setConnected] = useState(true);

  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const res = await v1Api.getAdvisories(recipientId);
        if (!active) return;
        setAdvisory(res.primary_advisory);
        setCacheState(res.cache_state);
        setConnected(res.network_connected);
      } catch {
        if (active) setConnected(false);
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [recipientId]);

  const state = advisory?.state ?? 'MONITORING';
  const isUrgent = state === 'URGENT_CONFLICT';
  const isCaution = state === 'CAUTION';
  const isLost = state === 'CONNECTION_LOST' || !connected;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F3F5F9] p-6 text-[#15232C]">
      <div className="w-full max-w-md rounded-[20px] border border-[#DCE3EA] bg-white p-6 shadow-md">
        <div className="flex items-center justify-between border-b border-[#EAEFF6] pb-3">
          <div className="flex items-center gap-2">
            <img
              src="/anvay-favicon.jpg"
              alt="ANVAY"
              className="h-7 w-7 rounded-md object-contain"
            />
            <div>
              <p className="text-sm font-bold">ANVAY Passive Advisory</p>
              <p className="font-mono text-[11px] text-[#62727E]">
                Recipient: {recipientId}
              </p>
            </div>
          </div>

          <span className="rounded-full border border-[#DCE3EA] bg-[#F8FAFC] px-2.5 py-1 font-mono text-[11px] font-semibold">
            {cacheState}
          </span>
        </div>

        <div
          className={`mt-5 rounded-2xl border p-6 text-center ${
            isUrgent
              ? 'border-red-300 bg-red-50'
              : isCaution
                ? 'border-amber-200 bg-amber-50'
                : isLost
                  ? 'border-red-200 bg-red-50/60'
                  : 'border-[#B6DFE2] bg-[#E6F4F5]/60'
          }`}
        >
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-xs">
            {isLost ? (
              <WifiOff className="h-6 w-6 text-[#C94343]" />
            ) : isCaution || isUrgent ? (
              <ShieldAlert
                className={`h-6 w-6 ${
                  isUrgent ? 'text-[#C94343]' : 'text-[#A8650B]'
                }`}
              />
            ) : (
              <Radio className="h-6 w-6 text-[#176B73]" />
            )}
          </div>

          <p className="font-mono text-xs font-bold tracking-wider uppercase">
            {state}
          </p>
          <h1 className="mt-2 text-lg font-bold text-[#15232C]">
            {advisory?.message ?? 'Monitoring active sources...'}
          </h1>
          {advisory && (
            <p className="mt-3 font-mono text-[11px] text-[#62727E]">
              {advisory.source_mode} • {advisory.policy_version}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
