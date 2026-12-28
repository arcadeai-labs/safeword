# Dimensions

| Dimension        | Boundaries                                                                 |
| ---------------- | -------------------------------------------------------------------------- |
| Requirement      | on; off or absent; config unreadable                                       |
| Plugin state     | running this session; not installed; ran only in an earlier session; installed mid-session |
| Check health     | works; crashes; input has no session ID                                    |
| Action           | edit tool; read; shell command                                             |
| Session type     | main agent; subagent                                                       |
| Agent            | Claude Code; Codex; Antigravity; Grok Build using Claude's hook file       |
| Machine          | Bun present; Bun missing                                                   |
| Trust            | granted; not granted (the check never runs, a stated limit)                |
