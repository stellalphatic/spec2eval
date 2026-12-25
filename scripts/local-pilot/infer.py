"""One independent, non-adaptive model turn per task, using agent-view data only."""
import ast
import hashlib
import json
import os
import pathlib
import re
import subprocess
import sys
import time
from download import digest, verify_runtime


def context(record, limit):
    words = set(re.findall(r'[a-z_]{3,}', record['problem'].lower())) - {
        'the', 'and', 'for', 'with', 'should', 'must', 'when', 'its', 'from',
        'preserve', 'behavior', 'python', 'package', 'edit', 'more_itertools'}
    ranked = []
    for path, source in sorted(record['files'].items()):
        if not path.endswith('.py') or path.startswith(('test', 'verify', 'solution')):
            continue
        try:
            tree = ast.parse(source)
        except SyntaxError:
            continue
        lines = source.splitlines(keepends=True)
        for node in tree.body:
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                continue
            start = min([node.lineno] + [d.lineno for d in node.decorator_list]) - 1
            snippet = ''.join(lines[start:node.end_lineno])
            terms = set(re.findall(r'[a-z_]{3,}', snippet.lower()))
            score = 100 * (node.name.lower() in words) + len(terms & words)
            ranked.append((score, path, node.lineno, snippet))
    ranked.sort(key=lambda item: (-item[0], item[1], item[2]))
    chunks, used = [], 0
    for _, path, _, source in ranked:
        chunk = '\nFILE: ' + path + '\n' + source
        if used + len(chunk) <= limit:
            chunks.append(chunk)
            used += len(chunk)
        if len(chunks) == 5:
            break
    if not chunks:
        raise ValueError('No source context fits the configured limit')
    return '\n'.join(chunks)


def main():
    dataset, assets, name, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), sys.argv[3], pathlib.Path(sys.argv[4])
    config = json.loads(pathlib.Path(__file__).with_name('assets.json').read_text())
    model, sampling = config['models'][name], config['sampling']
    if digest(assets / (name + '.gguf')) != model['sha256']:
        raise ValueError('Model checksum mismatch')
    if digest(assets / 'llama.tar.gz') != config['runtime']['sha256']:
        raise ValueError('Runtime archive checksum mismatch; rerun download.py')
    verify_runtime(assets)
    runtime = assets / 'runtime' / config['runtime']['directory'] / 'llama-completion'
    out.mkdir(parents=True, exist_ok=False)
    candidates, timings = {}, []
    for line in dataset.read_text().splitlines():
        record = json.loads(line)
        if record['view'] != 'agent':
            raise ValueError('Only withheld-free agent-view datasets are accepted')
        prompt = ('Fix the Python bug described below. Return ONLY a JSON object of this form: '
                  '{"edits":[{"path":"package/file.py","before":"exact existing source text",'
                  '"after":"replacement source text"}]}. '
                  'Use minimal exact replacements. Each before string must occur exactly once. '
                  'Do not edit tests. Do not include markdown, explanations, or commands.\n\n'
                  + record['problem'] + '\nSOURCE CONTEXT:\n' + context(record, sampling['maxContextCharacters']))
        # Explicit Qwen chat template; no remote server, tool calls, history or hidden files.
        framed = '<|im_start|>system\nYou are a precise Python bugfix assistant.<|im_end|>\n<|im_start|>user\n' + prompt + '<|im_end|>\n<|im_start|>assistant\n'
        prompt_path = out / (record['taskId'] + '.prompt.txt')
        prompt_path.write_text(framed)
        command = [str(runtime), '-m', str(assets / (name + '.gguf')), '-f', str(prompt_path),
                   '-n', str(sampling['maxOutputTokens']), '-c', str(sampling['contextTokens']),
                   '--temp', str(sampling['temperature']), '--seed', str(sampling['seed']),
                   '-t', str(min(4, os.cpu_count() or 1)), '--no-conversation', '--no-display-prompt',
                   '--simple-io']
        started = time.monotonic()
        completed = subprocess.run(command, capture_output=True, text=True, timeout=sampling['timeoutSeconds'],
                                   env={'PATH': os.environ.get('PATH', '/usr/bin:/bin'), 'HOME': str(out), 'LANG': 'C.UTF-8'})
        elapsed = round((time.monotonic() - started) * 1000)
        if completed.returncode != 0:
            raise RuntimeError('Inference infrastructure failed (exit ' + str(completed.returncode) + '): ' + completed.stderr[-2000:])
        response = completed.stdout.replace('<|im_end|>', '').strip()
        # llama-completion writes a transport end marker after the generation.
        if response.endswith('[end of text]'):
            response = response[:-len('[end of text]')].rstrip()
        (out / (record['taskId'] + '.runtime.log')).write_text(completed.stderr)
        key = hashlib.sha256(record['problem'].encode()).hexdigest()
        if key in candidates:
            raise ValueError('Duplicate problem hashes require separate runs')
        candidates[key] = {'response': response, 'taskId': record['taskId'], 'taskVersion': record['taskVersion']}
        (out / (record['taskId'] + '.response.txt')).write_text(response)
        timings.append({'taskId': record['taskId'], 'generationDurationMs': elapsed, 'responseCharacters': len(response)})
        print(name, record['taskId'], elapsed, 'ms', flush=True)
    (out / 'candidates.json').write_text(json.dumps(candidates, indent=2) + '\n')
    (out / 'inference.json').write_text(json.dumps({'model': model, 'runtime': config['runtime'], 'sampling': sampling,
        'providerSpendUsd': 0, 'kind': 'real-local-model-inference', 'timings': timings,
        'limitations': ['One greedy sample per task; no IID inference or pass@k claims.',
                        'Fixed generic source retrieval and JSON replacement adapter, not a full coding agent.',
                        'Inference time is recorded here separately from offline replay/grading time.',
                        'Public single-project tasks may be present in model training data.']}, indent=2) + '\n')


if __name__ == '__main__':
    main()
