export function StateBadge({ state }) {
  const key = String(state || '')
    .toLowerCase()
    .replace(/\s+/g, '-');
  return <span className={`badge badge-${key}`}>{state}</span>;
}
