# Transient 429 responses exhaust retries early

maxRetries counts retries after the first request. Transient HTTP 429 responses currently stop one attempt too early. Honor the retry budget and exponential delays starting at 100 ms. Successful responses and a zero retry budget must not sleep.
