# V16 Windows LINE call integration — manual trial
Requires two independent virtual audio cables installed by the user, Windows LINE, local ChatRoom, voice engine with Whisper, and Style-Bert-VITS2.
- LINE speaker: cable A playback endpoint.
- DNMS_CAPTURE_ENDPOINT: cable A recording endpoint ID from dnms_voice --list-audio.
- ChatRoom 音声出力先設定: cable B playback endpoint (browser setSinkId support required).
- LINE microphone: cable B recording endpoint.
- Never route A back into A or B back into B. Verify both paths separately before calling.
- Start a call manually with a consenting test partner; disclose AI voice and obtain consent before recording/transcription or storing chat history.
- Start ChatRoom trial call, press 5-second recording, review transcript, send. End both sessions manually.
- No automatic answer, dial, continuous recording or call-state detection implemented.
- If endpoint selection fails, stop the trial; do not fall back to the physical microphone or speaker for an external call.
- Acceptance: Japanese speech recognized, reply heard remotely, no self-loop, disconnect stops further sends, no unexpected recording.
- Status: configuration instructions only; no LINE real-device validation.
