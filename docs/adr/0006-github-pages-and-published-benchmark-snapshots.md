# GitHub Pages And Published Benchmark Snapshots

Benchmark timing is published as a committed Published Benchmark Snapshot at
`site/data/benchmarks.json`. The snapshot is derived from local `hyperfine`
output and can include generated and optional real-video Benchmark Cases, but
the Pages workflow does not run benchmarks. Timing is machine-sensitive, and
real-video media is local and uncommitted.

`agent:check` remains a correctness gate. Benchmarks stay report-only evidence
that maintainers refresh deliberately when they want to publish new performance
numbers.
