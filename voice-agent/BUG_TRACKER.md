# Phase 3 voice audit

| ID | Finding | Status |
|---|---|---|
| B01 | Playback completion can hang | Fix committed; CI and device test pending |
| B02 | Completion promise can reject before play resolves | Fix committed; CI pending |
| B03 | Browser abort does not cancel server capture subprocess | Explicit cancellation committed; device tests pending |
| B04 | External output selection not verified against active devices | Fix committed; CI and device test pending |
| B05 | Whisper model reload per request | Persistent worker integrated; enabled build and real recognition pending |
| B06 | Synchronous bridge blocks other requests | Threaded HTTP with exclusive operation lock committed; CI pending |
| B07 | Default package lacks enabled Whisper/ONNX | Open |

Initial audit only; not a complete repository review. Do not mark fixes verified without tests.
