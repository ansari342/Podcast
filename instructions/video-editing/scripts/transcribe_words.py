"""Word-level transcription of a finished audio file (used for Short captions).
Run with the Whisper environment:  tools/whisper-env/bin/python edit/transcribe_words.py in.wav out.json
The initial prompt (names + game words Whisper should spell right) comes from episode.json "whisper_prompt"."""
import json, os, sys
import mlx_whisper

HERE = os.path.dirname(os.path.abspath(__file__))
PROMPT = "The Broken Clocks podcast with Ahsan, Ahmad and Omar Ilyas. Thermostat, Fast Money, imposter, blind ranking."
if os.path.exists(os.path.join(HERE, "episode.json")):
    PROMPT = json.load(open(os.path.join(HERE, "episode.json"))).get("whisper_prompt", PROMPT)
r = mlx_whisper.transcribe(sys.argv[1], path_or_hf_repo="mlx-community/whisper-large-v3-turbo", language="en",
                           word_timestamps=True, condition_on_previous_text=False, initial_prompt=PROMPT)
words = [{"start": float(w["start"]), "end": float(w["end"]), "text": w["word"].strip()}
         for s in r["segments"] for w in s.get("words", [])]
json.dump(words, open(sys.argv[2], "w"))
