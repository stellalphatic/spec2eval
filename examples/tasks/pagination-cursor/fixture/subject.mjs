export function page(items, cursor, size) {
  const start = cursor === null ? 0 : cursor + 2;
  const values = items.slice(start, start + size);
  return {values, cursor: start + size < items.length ? start + size - 1 : null};
}
