# V29 Android voice integration
Phase 1: foreground ChatRoom microphone capture with explicit runtime permission, local or authenticated HTTPS STT/TTS gateway, AudioTrack playback, cancellation on lifecycle stop. Never expose the existing loopback HTTP service directly to the network. Android app integration is not implemented yet.
Phase 2: test on physical devices, permission denial/revocation, Bluetooth, audio focus, background restrictions, network loss and Japanese recognition.
LINE/X third-party call audio capture and microphone injection are not assumed available to ordinary Android apps. Do not bypass OS restrictions. Use supported platform APIs only; otherwise keep external calls Windows-only.
Memory checkbox defaults ON in ChatRoom; disclose AI participation and obtain external partner consent before transcription or retention.
