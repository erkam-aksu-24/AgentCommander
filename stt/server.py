"""Local speech-to-text worker for the dashboard microphone (faster-whisper).

Started once by the dashboard (src/stt.ts) and kept running so the model stays loaded.
Protocol: one JSON object per line on stdin -> one JSON object per line on stdout.
  request : {"id": 1, "path": "C:/.../clip.webm", "prompt": "commit, push, ...", "fast": false}
            fast=true is used for the live preview while the user is still speaking (greedy decoding, quicker).
  response: {"id": 1, "text": "..."}   or   {"id": 1, "error": "..."}
On start it prints {"ready": true, "device": "cuda"|"cpu", "model": "..."} (or {"ready": false, "error": "..."}).
The process ends when stdin closes (the dashboard exited).
"""
import json
import os
import sys
import sysconfig

MODEL = os.environ.get("STT_MODEL", "large-v3-turbo")
LANG = os.environ.get("STT_LANG", "tr")


def out(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def add_cuda_dlls():
    """cuBLAS / cuDNN come from the nvidia-* pip wheels; make their DLLs findable on Windows."""
    base = os.path.join(sysconfig.get_paths()["purelib"], "nvidia")
    if not os.path.isdir(base):
        return
    for sub in os.listdir(base):
        b = os.path.join(base, sub, "bin")
        if os.path.isdir(b):
            os.environ["PATH"] = b + os.pathsep + os.environ.get("PATH", "")
            if hasattr(os, "add_dll_directory"):
                os.add_dll_directory(b)


def load():
    add_cuda_dlls()
    from faster_whisper import WhisperModel

    if os.environ.get("STT_DEVICE", "auto") != "cpu":
        try:
            return WhisperModel(MODEL, device="cuda", compute_type="float16"), "cuda"
        except Exception as e:  # no GPU / missing CUDA libs -> CPU
            sys.stderr.write(f"cuda unavailable, using cpu: {e}\n")
    return WhisperModel(MODEL, device="cpu", compute_type="int8"), "cpu"


def main():
    try:
        model, device = load()
    except Exception as e:
        out({"ready": False, "error": str(e)})
        return
    out({"ready": True, "device": device, "model": MODEL})

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        rid = None
        try:
            req = json.loads(line)
            rid = req.get("id")
            segments, _info = model.transcribe(
                req["path"],
                language=LANG,
                beam_size=1 if req.get("fast") else 5,
                vad_filter=True,
                condition_on_previous_text=False,
                initial_prompt=req.get("prompt") or None,
            )
            # Drop segments Whisper itself thinks are not speech (avoids "Altyazı M.K."-style hallucinations on noise).
            text = " ".join(s.text.strip() for s in segments if s.no_speech_prob < 0.6).strip()
            out({"id": rid, "text": text})
        except Exception as e:
            out({"id": rid, "error": str(e)})


if __name__ == "__main__":
    main()
