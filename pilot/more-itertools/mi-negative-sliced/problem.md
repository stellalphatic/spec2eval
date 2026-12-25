# negative sliced

sliced must reject negative chunk sizes with ValueError in both ordinary and strict modes. Zero and positive sizes must retain their existing behavior.

Edit the Python package in more_itertools/.
