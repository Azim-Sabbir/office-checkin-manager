// Pure client-side pagination: slice `items` into a page and report nav state.
// Page indices are 0-based and clamped into range, so callers can pass a stale
// or out-of-bounds page (e.g. after the dataset shrinks) without guarding.
export function paginate(items, page, pageSize) {
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const clamped = Math.min(Math.max(0, page | 0), pageCount - 1);
  const start = clamped * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    page: clamped,
    pageCount,
    total,
    hasPrev: clamped > 0,
    hasNext: clamped < pageCount - 1,
  };
}
