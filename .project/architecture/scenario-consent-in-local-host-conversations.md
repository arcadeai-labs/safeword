# Scenario consent in local host conversations

**Status:** Implemented for local Codex CLI and Claude Code.

A builder can approve the reviewed scenarios by answering Safeword’s question in the chat that displayed it. The host identifies the session and delivers the final assistant message and the next user prompt. Safeword compares the complete displayed question with the one it prepared. An intervening question or a conditional answer consumes the opportunity to approve with a short reply.

Before granting approval, the coordinator checks the independent review and current revision again. It records the decision with the existing authenticated writer, under the existing ticket lock. The planning gate checks that decision and the matching ticket work-log entry. An outstanding request from an older installation can still be answered with the original full phrase.

Pending questions are per session. The first verified approval under the ticket lock establishes one shared decision. Both reader versions authenticate the stored body before parsing it, so extra fields do not change signature verification. After rollback the earlier reader requires the original full phrase for a presented request.

The [earlier proposal](https://github.com/arcadeai-labs/safeword/blob/51ff8c8f8/.project/architecture/scenario-consent-in-local-host-conversations.md) also covered transferring, replacing and withdrawing a decision across chats. [#9439](https://github.com/arcadeai-labs/safeword/issues/9439) tracks those cases and any migration they require.
