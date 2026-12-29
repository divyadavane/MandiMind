Replace these placeholder WAV files with your recorded Marathi audio for each mock scenario:

- `marathi-happy-path.wav`      -> Normal check (Tomato) summary
- `marathi-low-confidence.wav`  -> Low confidence (<80%) Onion KVK escalation summary
- `marathi-price-fallback.wav`  -> Live mandi price timeout (7-day rolling median) summary
- `marathi-blurry-photo.wav`    -> Blurry photo retake prompt

If a scenario's audio file is missing (deleted or unavailable) and the device has no Marathi
system voice, ListenButton automatically hides audio playback and displays the text only.
