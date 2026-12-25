"""Denoise every .wav in a folder with DeepFilterNet 3.

Usage:  python -I denoise.py <in_dir> <out_dir>

Inputs must be 48 kHz mono WAV (the Node driver, src/scripts/cleanSubmissionAudio.ts,
decodes them that way). Each input is written to <out_dir> under the same name, and one
JSON line per file is printed: {"file": ..., "ok": true} or {"file": ..., "ok": false, "error": ...}.

Runs on the CPU: for clips of a few seconds it is faster there than on a GPU, and the
output is the same. Setup is in tools/denoise/README.md.
"""

import json
import os
import sys
import types


def shim_torchaudio_backend() -> None:
    # DeepFilterNet 0.5.6 imports torchaudio.backend.common.AudioMetaData, which newer
    # torchaudio removed. It is only used as a type there, so an empty stand-in is enough.
    if "torchaudio.backend.common" in sys.modules:
        return
    backend = types.ModuleType("torchaudio.backend")
    common = types.ModuleType("torchaudio.backend.common")

    class AudioMetaData:  # noqa: D401 - placeholder type
        pass

    common.AudioMetaData = AudioMetaData
    backend.common = common
    sys.modules["torchaudio.backend"] = backend
    sys.modules["torchaudio.backend.common"] = common


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    in_dir, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)

    shim_torchaudio_backend()
    import soundfile as sf
    import torch

    torch.cuda.is_available = lambda: False  # keep it on the CPU (see docstring)
    torch.set_num_threads(1)
    from df.enhance import enhance, init_df

    model, state, _ = init_df(log_level="ERROR")
    expected_sr = state.sr()

    for name in sorted(os.listdir(in_dir)):
        if not name.lower().endswith(".wav"):
            continue
        try:
            samples, sr = sf.read(os.path.join(in_dir, name), dtype="float32")
            if sr != expected_sr:
                raise ValueError(f"expected {expected_sr} Hz, got {sr} Hz")
            if samples.ndim > 1:
                samples = samples.mean(axis=1)
            cleaned = enhance(model, state, torch.from_numpy(samples).unsqueeze(0))
            sf.write(os.path.join(out_dir, name), cleaned.squeeze(0).numpy(), expected_sr)
            print(json.dumps({"file": name, "ok": True}), flush=True)
        except Exception as error:  # one bad clip must not stop the batch
            print(json.dumps({"file": name, "ok": False, "error": str(error)}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
