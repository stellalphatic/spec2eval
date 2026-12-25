# large range

Equality and hashing of numeric_range should work when its length exceeds sys.maxsize, consistently with built-in range. Equal ranges must work as interchangeable dictionary keys. Calling len may still raise OverflowError.

Edit the Python package in more_itertools/.
