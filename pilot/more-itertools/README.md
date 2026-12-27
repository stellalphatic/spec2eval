# Real bugfix pilot corpus

Ten MIT-licensed more-itertools bugfixes pinned to their source commits. Tasks include upstream tests, source-only reference patches, license copies and provenance. Three tasks now include explicit `provenance/test-authoring.patch` files; the generator applies these to upstream tests reproducibly.

`validation.json` is historical pre-audit evidence using incorrect unittest error mapping. Correcting the harness yielded 7 PASS / 3 ERROR, preserved in [audit evidence](../../docs/verification/post-v05-audit.json). Explicit test authoring subsequently yielded 10 PASS locally and in Docker; see [current evidence](../../docs/verification/corpus-authored.json) and [review packet](../../docs/reviews/corpus-test-authoring.md). The harness still treats unexpected exceptions as errors.

This is one public Python library, not a representative benchmark. Independent maintainer review remains pending. No new model performance is claimed; the historical 0/10 pilot score is unchanged.
