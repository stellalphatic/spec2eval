# Security policy

Spec2Eval executes task-provided commands and agent code. The current 0.5.x line receives fixes on `main`; no commercial support SLA is provided.

## Report a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/stellalphatic/spec2eval/security/advisories/new) if the repository has enabled it. If unavailable, open an issue requesting a private contact without disclosing exploit details or credentials. Maintainers should enable private reporting before broader launch.

## Supported boundaries

Local mode is for trusted tasks and cooperative agents. It is **not an OS sandbox**. Same-user processes can escape their working directory, read the source task pack, reconfigure permissions, interfere with the controller or restore modified files before a hash check. Pre/post hashes detect persistent changes; chmod is defense in depth only.

Docker mode bind-mounts the controller-created candidate workspace read-write into `/workspace` and confines access to the remaining host filesystem through the runtime boundary. It uses separate agent/verifier containers, withholds hidden tests until grading, drops capabilities, disables networking, limits CPU/memory/PIDs and mounts verification read-only. It does not mount the Docker socket or the original task pack. Docker administration itself is privileged; never grant an agent control of the Docker daemon. Use a dedicated host or stronger VM/gVisor sandbox for hostile agents. Container image provenance and kernel security remain the deployer's responsibility.

Test results are not an unforgeable behavioral oracle. Candidate code may run in the same interpreter or process context as trusted tests, and a malicious candidate could exploit that relationship. The opt-in source `--external-oracle` moves Node starter assertions/report writing into the controller, but candidate-controlled observations can still be spoofed. It is not a general hostile-grading solution; see [scope](docs/oracle.md). Do not market local or container execution as universally un-gameable.

Manifest hashes detect changes relative to a trusted manifest; they are not signatures. Re-sealing accepts changes. Secret redaction recognizes common patterns, not arbitrary credentials. Git imports reject secret-like diff/baseline content instead of silently changing executable code. Tape output is redacted before storage, but should still be reviewed. Subprocess environments omit host tokens by default; do not embed credentials in command strings, fixtures, reports or task files.

Public benchmarks can become contaminated. Private new tasks reduce memorization risk but do not establish zero contamination. Leakage scanning detects selected literal overlap only, with possible false positives and false negatives. Task authors remain responsible for valid, independent tests.

## Agent profiles and saved experiments

Profiles are trusted executable configuration. `doctor --smoke`, `discover-tests`, and experiments execute code; `check` does not. Explicitly named environment values reach only the local agent process, not setup/grading, and are redacted from persisted result strings. The agent can still exfiltrate credentials or read local files because local mode is not an OS boundary. Use dedicated accounts/workers and provider-side spending limits for real evaluations. Do not put provider secrets in profiles, wrapper inputs, or task packs. Budget flags delegate enforcement to the agent; reported usage is not independent billing evidence.

Saved runs omit credential values but include task locations, configured commands, model metadata and test identities. Treat run directories and CI artifacts as private unless reviewed. Run manifests and JSONL logs are trusted local records, not authenticated audit logs. Resume prevents accidental changes and duplicate completed attempts; it cannot prevent a same-user adversary from modifying both records and their inputs. An interrupted paid attempt may be retried and charged again.

## v0.3 additions

Profile experiments support offline Docker with declared agent inputs mounted read-only and controller metadata only. Credentials are rejected in this mode. `--sandbox-runtime runsc` selects an already installed gVisor runtime; there is no silent fallback. The optional zero-cost remote-pilot workflow provisions a checksum-pinned gVisor release on ephemeral GitHub-hosted VMs and runs isolation probes; the ordinary CI Docker job uses runc. Successful remote run evidence is separate from workflow installation. Docker contexts pointing to a remote daemon are not supported by the bind-mount driver; run the controller on the worker host.

Exact baseline-overlap exceptions require a path, snippet SHA-256 and review reason in sealed provenance. They address inherited source text matching a short reference-fix line; they cannot exempt TASK.md. They are author declarations, not evidence of benchmark integrity. Review them with source provenance.

`--max-run-cost-usd` is a controller-owned scheduling reservation limit, not independent provider billing enforcement. Reservations are durable before launch and never refunded based on agent reports. Interrupted retries reserve again. Missing/torn ledgers fail closed. Agents/providers must enforce each configured per-attempt cap; a malicious agent with credentials can exceed it.

## v0.4 review and zero-dollar execution

See [the detailed review](docs/reviews/v0.4.md) for corrected integrity, input containment, saved-evidence and test-editing defects. A zero-dollar budget requires offline Docker without credentials. The bundled local-model pilot uses downloaded weights and no paid endpoint; model text is applied only inside the candidate sandbox. This does not upgrade positive scheduling caps into independent provider billing enforcement. The remote pilot's ephemeral worker queue is a bounded GitHub Actions batch workflow, not a general multitenant service.

## Controller measurements and traces (0.5.0)

[Controller measurements](docs/measurements.md) describe execution, not candidate trustworthiness. Local observations are from trusted processes and do not establish isolation. Docker/gVisor state is inspected before named-container removal; inspection failures or nonterminal states leave OOM/exit evidence null. Existing network, non-root, capability, read-only filesystem and separate agent/grader restrictions remain unchanged. Opt-in trusted Linux RSS measurements use GNU Time and explicitly do not claim aggregate container peak memory.

Bounded traces contain metadata only, with known secret patterns redacted; raw command output, hidden bodies, gold patches and private tape contents are excluded. Paths, provenance references and test names can still be sensitive: review artifacts before sharing. Trace files and result measurements are trusted local records, not signatures or authenticated audit logs. A same-user attacker can alter them, and runtime measurements do not prevent malicious candidates from gaming tests. No performance metric overrides the grading verdict. New runtimes, secret brokers, egress/eBPF enforcement and general adversarial assertion protocols are separate work.

## Offline-only and performance policies

`--offline-only` requires Docker, preloaded images (`--pull never`), local fixtures and no credential forwarding. Zero-dollar experiments enforce the same checks on resume. This prevents contained model/API egress, subject to the existing runtime threat model; it does not cap infrastructure costs or secure a compromised host. Local commands remain unsandboxed. Performance assessment reads saved evidence, fails closed on unknown configured metrics and cannot override a functional failure. The offline HTML dashboard has escaped data, a fixed hash-authorized script and no network access. See [scope and migration](docs/performance.md).

Ordinary `--docker` permits daemon-side image pulls even though containers use `--network none`. Only `--offline-only` forbids image pulls. Source `imagePullAllowed` records the selected policy, not whether a pull actually happened.
