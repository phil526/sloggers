# Sloggers audio (0.6.0, 11 Dec 2026)

All recorded audio was made with ElevenLabs (Philip's account, Creator plan) through the ElevenLabs connector,
flow "Sloggers sounds and music" (id SFMUKQEjlCfog3FX3MUN; every prompt and take is on that canvas).
Sound effects: model eleven_text_to_sound_v3. Music: eleven_music_v2_5, instrumental. About 6,000 credits in all.

Raw takes are downloaded to a folder named by take (bat_1.mp3, menu_2.mp3 ...), then:

- `python3 proc.py <raw dir> assets/audio/sfx`  picks one take per sound (PICK table), trims the onset,
  sets the peak to match the old synth level, fades the tail; mono 64k mp3.
- `python3 amb.py <raw dir> assets/audio/amb`   ground beds (village, seaside, stadium): 19.3 s, 0.6 s crossfade loop, -20 dBFS.
- `python3 mloop.py <raw dir> assets/audio/music`  menu/match/boss: finds a beat-matched loop point by onset-envelope
  correlation, 0.25 s crossfade, -16 dBFS.
- `an.py` (levels), `spec.py` (spectrogram sheet) are for checking takes.

In the game (src/audio/audio.ts) every file under assets/audio/*/ is inlined by import.meta.glob and decoded after
the first tap; until then, or if a file fails, the old synth sound plays. Still synth: edge (every take was too quiet),
tick/chime (PALAX menu sounds), beep, coin, heart.
