# Voice recording denoiser

Cleans voice artist submissions with [DeepFilterNet 3](https://github.com/Rikorose/DeepFilterNet) (MIT).
It runs on your own machine, not on the server. The cleaned copy is stored next to the original
(`voice_audio_submissions.cleaned_audio`); the original is never changed. Reviewers pick which one
goes into the lesson.

## One-time setup (Windows, from `BE/`)

```sh
python -m venv --system-site-packages tools/denoise/.venv
tools/denoise/.venv/Scripts/python -m pip install -r tools/denoise/requirements.txt
```

`--system-site-packages` reuses an existing PyTorch install. Without one, pip installs it
(CPU-only is enough: `pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu`).
The model (about 8 MB) downloads on first run.

## Running

```sh
npm run audio:clean -- --dry-run            # list what would be cleaned
npm run audio:clean -- --limit 5            # clean the 5 oldest uncleaned clips
npm run audio:clean                         # clean every pending and accepted clip not yet cleaned
npm run audio:clean -- --ids <id>,<id>      # specific submissions (re-cleans them)
```

Each clip takes well under a second on the CPU. Rejected submissions are skipped. Run it again
whenever new recordings come in; already-cleaned clips are skipped unless named with `--ids`.
Copies of every original and cleaned file are also kept in `scratch/cleaned-audio/` so you can
listen without the review page.

Set `DENOISE_PYTHON` to use a Python other than `tools/denoise/.venv`.
