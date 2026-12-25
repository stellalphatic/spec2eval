# Concurrent cache misses invoke the loader twice

When two callers request an uncached key concurrently, the loader executes twice. Coalesce concurrent requests for the same key, preserve cached values, and allow a later retry after a failed load. Avoid timing-dependent sleeps.
