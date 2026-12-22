# Hook fixtures must consume stdin

Covers: Codex acceptance fixtures, fake Bun executables, Node child processes, EPIPE, hook input transport.

When a test replaces a packaged hook with a fake executable, preserve the real
hook's stdin contract. An immediate successful exit can close the input pipe
before the Node CLI writes its JSON, yielding `spawnSync bun EPIPE` even when
the child exits 0. This is timing-dependent and has appeared in different
Codex continuity scenarios.

Drain the input before simulating success. A POSIX shell loop such as
`while IFS= read -r line; do :; done` also works in fixtures that restrict
`PATH` to the fake executable. Keep the production hook's fail-closed behavior
and the existing acceptance assertions intact.

When the parent closes stdin without input, the loop reaches EOF immediately.
The same fixture can therefore handle both input-bearing hook invocations and
direct subprocess calls without input.
