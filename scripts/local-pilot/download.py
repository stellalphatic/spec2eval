"""Download pinned free model assets. No provider API or credentials are used."""
import hashlib
import json
import os
import pathlib
import platform
import sys
import tarfile
import tempfile
import shutil
import urllib.request


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def obtain(url, sha256, target):
    if target.exists() and digest(target) == sha256:
        return
    temporary = target.with_suffix('.partial')
    with urllib.request.urlopen(url, timeout=60) as response, temporary.open('wb') as out:
        while block := response.read(1024 * 1024):
            out.write(block)
    if digest(temporary) != sha256:
        raise RuntimeError('Asset checksum mismatch: ' + target.name)
    os.replace(temporary, target)


def verify_runtime(root):
    with tarfile.open(root / 'llama.tar.gz') as archive:
        for member in archive.getmembers():
            target = root / 'runtime' / member.name
            if member.isfile():
                with archive.extractfile(member) as stream:
                    expected = hashlib.file_digest(stream, 'sha256').hexdigest()
                if target.is_symlink() or digest(target) != expected:
                    raise ValueError('Extracted runtime integrity mismatch: ' + member.name)
            elif member.issym() and (not target.is_symlink() or os.readlink(target) != member.linkname):
                raise ValueError('Runtime link mismatch')


def main():
    if platform.system() != 'Linux' or platform.machine() != 'x86_64':
        raise RuntimeError('Pinned runtime requires Linux x86_64')
    root = pathlib.Path(sys.argv[1]).resolve()
    root.mkdir(parents=True, exist_ok=True)
    config = json.loads(pathlib.Path(__file__).with_name('assets.json').read_text())
    models = sys.argv[2:] or list(config['models'])
    for name in models:
        if name not in config['models']:
            raise ValueError('Unknown pinned model')
    obtain(config['runtime']['url'], config['runtime']['sha256'], root / 'llama.tar.gz')
    if not (root / 'runtime').exists():
        staging = pathlib.Path(tempfile.mkdtemp(prefix='extract-', dir=root))
        try:
            with tarfile.open(root / 'llama.tar.gz') as archive:
                archive.extractall(staging, filter='data')
            os.rename(staging, root / 'runtime')
        finally:
            if staging.exists():
                shutil.rmtree(staging)
    verify_runtime(root)
    for name in models:
        model = config['models'][name]
        obtain(model['url'], model['sha256'], root / (name + '.gguf'))
        print('Verified ' + name, flush=True)


if __name__ == '__main__':
    main()
