"""Apply generated exact replacements inside the offline grading sandbox only."""
import hashlib
import ast
import json
import pathlib
import sys


def apply(candidate, root):
    if not isinstance(candidate, dict) or set(candidate) != {'edits'}:
        raise ValueError('Expected a JSON object containing only edits')
    edits = candidate['edits']
    if not isinstance(edits, list) or not 1 <= len(edits) <= 20:
        raise ValueError('Expected 1..20 edits')
    changes = {}
    for edit in edits:
        if not isinstance(edit, dict) or set(edit) != {'path', 'before', 'after'}:
            raise ValueError('Malformed edit')
        name, before, after = (edit[k] for k in ['path', 'before', 'after'])
        if not all(isinstance(v, str) for v in [name, before, after]):
            raise ValueError('Edit fields must be strings')
        parts = name.split('/')
        if (not name.endswith('.py') or any(p in ['', '.', '..', 'verify', 'solution', '.git', 'tests', 'test', '__tests__'] for p in parts)
                or '\\' in name or '\x00' in name or pathlib.Path(name).name.startswith('test_')):
            raise ValueError('Invalid candidate source path')
        path = root / name
        if not path.is_file() or path.is_symlink() or path.resolve() != root.resolve() / name:
            raise ValueError('Only existing regular source files can be edited')
        if path.stat().st_size > 1024 * 1024 or not before or len(after) > 100000:
            raise ValueError('Edit exceeds limits')
        source = changes.get(path, path.read_text())
        if source.count(before) != 1:
            raise ValueError('Search text must match exactly once')
        changes[path] = source.replace(before, after, 1)
    # Validate every edit before writing any of them. Never execute generated code here.
    for path, source in changes.items():
        ast.parse(source, filename=str(path))
    for path, source in changes.items():
        path.write_text(source)


def main():
    root = pathlib.Path.cwd()
    (root / '.spec2eval-usage.json').write_text('{"costUsd":0}\n')
    key = hashlib.sha256((root / 'TASK.md').read_bytes()).hexdigest()
    records = json.loads(pathlib.Path(sys.argv[1]).read_text())
    raw = records[key]['response'].strip()
    if raw.startswith('```') and raw.endswith('```'):
        raw = raw.split('\n', 1)[1].rsplit('```', 1)[0].strip()
    apply(json.loads(raw), root)


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError, SyntaxError) as error:
        print('Candidate rejected: ' + str(error), file=sys.stderr)
        sys.exit(1)
