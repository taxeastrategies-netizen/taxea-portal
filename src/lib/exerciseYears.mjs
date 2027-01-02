export function exerciseYears(currentYear, { minYear = 2000, includeNext = false } = {}) {
  const end = Number(currentYear) + Number(includeNext);
  if (!Number.isInteger(end) || !Number.isInteger(minYear) || end < minYear) return [];
  return Array.from({ length: end - minYear + 1 }, (_, index) => end - index);
}
