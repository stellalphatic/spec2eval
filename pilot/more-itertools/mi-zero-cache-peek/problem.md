# zero cache peek

Peeking or checking the truth value of a seekable iterator with maxlen=0 must not discard its next element. Repeated peeks should return the same element; preserve normal bounded-cache behavior.

Edit the Python package in more_itertools/.
