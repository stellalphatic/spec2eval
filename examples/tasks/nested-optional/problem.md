# Null is accepted as an optional nested object

The profile schema permits an omitted address, but an explicitly supplied address must be a non-null object with a string city. Explicit null is incorrectly accepted. Preserve acceptance of absent optional properties and valid nested values.
