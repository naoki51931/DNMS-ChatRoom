# Phase 3 voice audit

| ID | Finding | Status |
|---|---|---|
| B01 | Playback completion can hang | Fix committed; CI and device test pending |
| B02 | Completion promise can reject before play resolves | Fix committed; CI pending |
| B03 | Browser abort does not cancel server capture subprocess | Open |
| B04 | External output selection not verified against active devices | Open |
| B05 | Whisper model reload per request | Open |
| B06 | Synchronous bridge blocks other requests | Open |
| B07 | Default package lacks enabled Whisper/ONNX | Open |

Initial audit only; not a complete repository review. Do not mark fixes verified without tests.
