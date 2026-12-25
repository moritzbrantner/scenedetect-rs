// A time as a person writes it: 0:05.00, 12:30.50 or 1:02:03.00.
export function formatClock(seconds) {
  const total = Math.max(0, Number.isFinite(seconds) ? Math.round(seconds * 100) : 0);
  const hours = Math.floor(total / 360_000);
  const minutes = Math.floor((total % 360_000) / 6000);
  const rest = ((total % 6000) / 100).toFixed(2).padStart(5, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}
