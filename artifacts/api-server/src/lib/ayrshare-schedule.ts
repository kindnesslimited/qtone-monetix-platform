const minimumScheduleLeadMs = 2 * 60_000;
const maximumScheduleLeadMs = 365 * 24 * 60 * 60_000;

export function validAyrshareScheduleAt(value: Date | null | undefined, nowMs = Date.now()): boolean {
  if (!value) return true;
  const time = value.getTime();
  return Number.isFinite(time) &&
    time >= nowMs + minimumScheduleLeadMs &&
    time <= nowMs + maximumScheduleLeadMs;
}
