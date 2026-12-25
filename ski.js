// Les résumés Garmin expriment les distances en mètres et les durées en secondes.
function alpineRunTotals(rows) {
  if (!Array.isArray(rows)) return null;
  const runs = rows.filter((row) => ['SKI_RUN_SPLIT', 29].includes(row?.splitType));
  if (!runs.length) return null;
  const summaries = runs.filter((row) => row.noOfSplits > 1);
  const selected = summaries.length === 1 ? summaries : runs;
  if (summaries.length > 1 || selected.some((row) =>
    !Number.isFinite(row.distance) || row.distance < 0 ||
    !Number.isFinite(row.duration) || row.duration <= 0)) return null;
  const meters = selected.reduce((sum, row) => sum + row.distance, 0);
  const seconds = selected.reduce((sum, row) => sum + row.duration, 0);
  if (!meters) return null;
  return { km: Number((meters / 1000).toFixed(3)), minutes: Number((seconds / 60).toFixed(6)) };
}
