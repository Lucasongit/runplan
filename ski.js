// Les résumés Garmin expriment les distances en mètres et les durées en secondes.
function garminDescent(activity) {
  const meters = (row) => [row?.descent, row?.elevationLoss, row?.totalDescent]
    .find((v) => (typeof v === 'number' || (typeof v === 'string' && v.trim())) &&
      Number.isFinite(Number(v)) && Number(v) >= 0);
  const total = meters(activity) ?? meters(activity?.summaryDTO);
  if (total != null) return Math.round(Number(total));
  const runs = Array.isArray(activity?.splitSummaries)
    ? activity.splitSummaries.filter((row) => ['SKI_RUN_SPLIT', 29].includes(row?.splitType)) : [];
  const summaries = runs.filter((row) => row.noOfSplits > 1);
  const selected = summaries.length ? summaries : runs;
  if (!selected.length || summaries.length > 1 || selected.some((row) => meters(row) == null)) return '';
  return Math.round(selected.reduce((sum, row) => sum + Number(meters(row)), 0));
}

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
