# falsey exception

one and only must raise a supplied custom exception even if its instance has a false truth value. When a custom exception is supplied, failing repr methods on input items must not replace that exception. Preserve default exceptions and successful singleton behavior.

Edit the Python package in more_itertools/.
