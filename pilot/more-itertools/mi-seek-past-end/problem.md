# seek past end

Relative seeking after seeking beyond the end should stay relative to the requested position, including when the iterable was already exhausted. Preserve normal seeking, peeking and bounded-cache behavior.

Edit the Python package in more_itertools/.
