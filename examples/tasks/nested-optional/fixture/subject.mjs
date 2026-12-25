export function validProfile(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (value.address == null) return true;
  return typeof value.address === 'object' && !Array.isArray(value.address)
    && typeof value.address.city === 'string';
}
