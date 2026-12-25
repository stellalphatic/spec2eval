# falsey validator

bucket must honor a supplied callable validator even if the validator has a false truth value. Rejected keys should not expose values through lookup, membership or iteration.

Edit the Python package in more_itertools/.
