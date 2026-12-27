import json, os, sys, unittest
sys.path.insert(0, os.getcwd())
import test_more
class Results(unittest.TestResult):
    def __init__(self):
        super().__init__()
        self.outcomes = {}
    def startTest(self, test):
        super().startTest(test)
        self.outcomes[test.id()] = 'pass'
    def addFailure(self, test, err):
        super().addFailure(test, err)
        if self.outcomes.get(test.id()) != 'error': self.outcomes[test.id()] = 'fail'
    def addError(self, test, err):
        super().addError(test, err)
        self.outcomes[test.id()] = 'error'
    def addSkip(self, test, reason):
        super().addSkip(test, reason)
        parent = getattr(test, 'test_case', test)
        if self.outcomes.get(parent.id()) not in ('error', 'fail'): self.outcomes[parent.id()] = 'skip'
    def addSubTest(self, test, subtest, err):
        super().addSubTest(test, subtest, err)
        if err is not None:
            status = 'fail' if issubclass(err[0], test.failureException) else 'error'
            if self.outcomes.get(test.id()) != 'error': self.outcomes[test.id()] = status
suite = unittest.TestSuite(unittest.defaultTestLoader.loadTestsFromTestCase(getattr(test_more, name)) for name in ["SplitBeforeTest","SplitAfterTest","SplitWhenTests"])
r = Results()
suite.run(r)
with open('results.json', 'w') as f:
    json.dump({'tests': [{'id': k, 'status': v} for k, v in sorted(r.outcomes.items())]}, f)
sys.exit(0 if r.wasSuccessful() else 1)
