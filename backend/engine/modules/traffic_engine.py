from typing import List

from engine.schemas import TrackedVehicle, TrafficMetrics


class TrafficEngine:
    """
    Module 01: Traffic Management.
    Computes traffic density, average speed, congestion level, and signal timing advice
    from tracked road users.
    """

    def analyze(
        self,
        tracked_vehicles: List[TrackedVehicle],
        fallback_density: int = 48,
        fallback_speed: int = 50,
    ) -> TrafficMetrics:
        if not tracked_vehicles:
            density = fallback_density
            avg_speed = fallback_speed
            count = 0
        else:
            count = len(tracked_vehicles)
            avg_speed = int(
                round(sum(v.speed_kmh for v in tracked_vehicles) / max(1, count))
            )
            density = int(min(96, max(18, count * 14)))

        if density >= 75:
            congestion = "Congested"
            signal = "Prioritize arterial green wave (+12s) and suggest alternate route"
        elif density >= 55:
            congestion = "Moderate"
            signal = "Extend green phase +8s on primary corridor"
        else:
            congestion = "Normal"
            signal = "Maintain standard 45s signal cycle"

        return TrafficMetrics(
            vehicle_count=count,
            density_pct=density,
            avg_speed_kmh=avg_speed,
            congestion_level=congestion,  # type: ignore[arg-type]
            recommended_signal=signal,
        )
