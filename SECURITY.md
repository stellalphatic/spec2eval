# Security policy

Spec2Eval executes task-provided commands and agent code. The initial 0.1.x line receives fixes on `main`; no commercial support SLA is provided.

## Report a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/stellalphatic/spec2eval/security/advisories/new) if the repository has enabled it. If unavailable, open an issue requesting a private contact without disclosing exploit details or credentials. Maintainers should enable private reporting before broader launch.

## Supported boundaries

Local mode is for trusted tasks and cooperative agents. It is **not an OS sandbox**. Same-user processes can escape their working directory, read the source task pack, reconfigure permissions, interfere with the controller or restore modified files before a hash check. Pre/post hashes detect persistent changes; chmod is defense in depth only.

Docker mode isolates the host filesystem, uses separate agent/verifier containers, withholds hidden tests until grading, drops capabilities, disables networking, limits CPU/memory/PIDs and mounts verification read-only. It does not mount the Docker socket or the original task pack. Docker administration itself is privileged; never grant an agent control of the Docker daemon. Use a dedicated host or stronger VM/gVisor sandbox for hostile agents. Container image provenance and kernel security remain the deployer's responsibility.

Test results are not an unforgeable behavioral oracle. Candidate code may run in the same interpreter or process context as trusted tests, and a malicious candidate could exploit that relationship. Independent external assertion protocols and VM boundaries are future work. Do not market local or container execution as universally un-gameable.

Manifest hashes detect changes relative to a trusted manifest; they are not signatures. Re-sealing accepts changes. Secret redaction recognizes common patterns, not arbitrary credentials. Git imports reject secret-like diff/baseline content instead of silently changing executable code. Tape output is redacted before storage, but should still be reviewed. Subprocess environments omit host tokens by default; do not embed credentials in command strings, fixtures, reports or task files.

Public benchmarks can become contaminated. Private new tasks reduce memorization risk but do not establish zero contamination. Leakage scanning detects selected literal overlap only, with possible false positives and false negatives. Task authors remain responsible for valid, independent tests.
