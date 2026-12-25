export function createCache() {
  const values = new Map();
  return async (key, load) => {
    if (values.has(key)) return values.get(key);
    const value = await load();
    values.set(key, value);
    return value;
  };
}
