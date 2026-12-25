import importlib.util
import pathlib
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('adapter', pathlib.Path(__file__).with_name('apply-candidate.py'))
adapter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(adapter)


class AdapterTests(unittest.TestCase):
    def test_invalid_python_is_rejected_before_grading(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            file = root / 'subject.py'
            file.write_text('x = 1\n')
            with self.assertRaises(SyntaxError):
                adapter.apply({'edits': [{'path': 'subject.py', 'before': 'x = 1', 'after': 'if:'}]}, root)
            self.assertEqual(file.read_text(), 'x = 1\n')

    def test_exact_replacements(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            (root / 'subject.py').write_text('value = 1\n')
            adapter.apply({'edits': [{'path': 'subject.py', 'before': 'value = 1', 'after': 'value = 2'}]}, root)
            self.assertEqual((root / 'subject.py').read_text(), 'value = 2\n')

    def test_rejects_traversal_tests_symlinks_and_ambiguous_edits(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            (root / 'subject.py').write_text('x = 1\nx = 1\n')
            (root / 'link.py').symlink_to(root / 'subject.py')
            for name in ['../subject.py', '/subject.py', 'tests/subject.py', 'test_file.py', 'link.py', 'subject.py']:
                with self.subTest(path=name), self.assertRaises(ValueError):
                    adapter.apply({'edits': [{'path': name, 'before': 'x = 1', 'after': 'x = 2'}]}, root)

    def test_validation_is_atomic_and_generated_code_is_not_executed(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            file = root / 'subject.py'
            file.write_text('x = 1\n')
            first = {'path': 'subject.py', 'before': 'x = 1', 'after': 'raise RuntimeError("not executed")'}
            with self.assertRaises(ValueError):
                adapter.apply({'edits': [first, {'path': 'missing.py', 'before': 'x', 'after': 'y'}]}, root)
            self.assertEqual(file.read_text(), 'x = 1\n')
            adapter.apply({'edits': [first]}, root)
            self.assertIn('not executed', file.read_text())


if __name__ == '__main__':
    unittest.main()
