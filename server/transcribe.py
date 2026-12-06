"""Fast local speech-to-text for AI Koorpu (faster-whisper / CTranslate2). No network: the model must already be on disk.

Reads one JSON job from stdin:
  {"model": "small" | path, "device": "cpu" | "cuda" | "auto", "compute_type": "int8", "language": "auto" | "te" | ...,
   "workers": 3, "threads": 2, "items": [{"id": "...", "wav": "...16k mono wav"}]}
Writes JSON lines to stdout:
  {"event": "ready", "device": ..., "model": ...}
  {"event": "progress", "id": ..., "at": <seconds of audio done>, "duration": <seconds>}
  {"event": "done", "id": ..., "language": ..., "words": [{"s":..,"e":..,"w":..}], "seconds": <wall time>}
  {"event": "error", "id": ..., "message": ...}
  {"event": "heartbeat"} every 10 s while working
"""
import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

os.environ.setdefault("HF_HUB_OFFLINE", "1")  # never download at edit time
os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")

def add_nvidia_dlls():
    """On Windows, NVIDIA's pip wheels (nvidia-cublas-cu12, nvidia-cudnn-cu12) keep their DLLs in site-packages/nvidia/*/bin,
    which is not on the DLL search path. Add them so CTranslate2 can use the GPU."""
    if os.name != "nt":
        return
    import glob
    import site
    for sp in site.getsitepackages() + [site.getusersitepackages()]:
        for d in glob.glob(os.path.join(sp, "nvidia", "*", "bin")):
            os.add_dll_directory(d)
            os.environ["PATH"] = d + os.pathsep + os.environ.get("PATH", "")


add_nvidia_dlls()
lock = threading.Lock()
sys.stdout.reconfigure(encoding="utf-8")  # Telugu text must survive Windows' default console code page


def emit(obj):
    with lock:
        sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
        sys.stdout.flush()


def read_wav(path):
    """16 kHz mono PCM WAV → float32 array (avoids PyAV, whose newer versions break faster-whisper's decoder)."""
    import wave
    import numpy as np
    with wave.open(path, "rb") as w:
        data = w.readframes(w.getnframes())
    return np.frombuffer(data, dtype=np.int16).astype(np.float32) / 32768.0


def model_on_disk(name):
    from faster_whisper.utils import download_model
    try:
        download_model(name, local_files_only=True)
        return True
    except Exception:
        return False


def gpu_ready():
    """A CUDA GPU plus loadable cuBLAS/cuDNN (CTranslate2 needs both; it only finds out when it first runs)."""
    try:
        import ctranslate2
        if ctranslate2.get_cuda_device_count() < 1:
            return False
        if os.name == "nt":
            import ctypes
            ctypes.WinDLL("cublas64_12.dll")
            ctypes.WinDLL("cudnn64_9.dll")
        return True
    except Exception:
        return False


def probe(cfg):
    """Chooses the setup: GPU + large model when possible (accurate Telugu, fast), else CPU int8 + small model."""
    pref = cfg.get("device", "auto")
    if pref in ("auto", "cuda") and gpu_ready() and model_on_disk(cfg["gpu_model"]):
        return {"device": "cuda", "compute_type": "float16", "model": cfg["gpu_model"]}
    if model_on_disk(cfg["cpu_model"]):
        return {"device": "cpu", "compute_type": cfg.get("cpu_compute", "int8"), "model": cfg["cpu_model"]}
    return {"device": None, "model": None}


def main():
    job = json.loads(sys.stdin.read())
    if job.get("probe"):
        emit({"event": "probe", **probe(job)})
        return
    from faster_whisper import WhisperModel

    workers = max(1, int(job.get("workers", 1)))
    threads = max(1, int(job.get("threads", 2)))
    device = job.get("device", "cpu")
    compute = job.get("compute_type", "int8")
    model_name = job.get("model", "small")
    model = WhisperModel(model_name, device=device, compute_type=compute, cpu_threads=threads, num_workers=workers,
                         local_files_only=True)
    emit({"event": "ready", "device": device, "compute_type": compute, "model": model_name, "workers": workers})

    stop = threading.Event()

    def heartbeat():
        while not stop.wait(10):
            emit({"event": "heartbeat"})

    threading.Thread(target=heartbeat, daemon=True).start()
    lang = job.get("language") or "auto"
    # Beam search, no temperature fallback (that re-decodes hard windows and was 5x slower). Repetition loops and lost
    # sentences are caught afterwards by quality() and fixed by one English-mode pass (see run()).
    base = dict(word_timestamps=True, vad_filter=True, vad_parameters={"min_silence_duration_ms": 500}, beam_size=5,
                condition_on_previous_text=False, temperature=0.0, compression_ratio_threshold=2.0)
    if device != "cuda":
        base.update(beam_size=2, repetition_penalty=1.1, hallucination_silence_threshold=2.0)

    def decode(audio, language):
        segments, info = model.transcribe(audio, language=language, **base)
        words, spans = [], []
        for seg in segments:  # lazy generator: decoding happens here
            spans.append((seg.start, seg.end))
            for w in seg.words or []:
                text = w.word.strip()
                if text:
                    words.append({"s": round(w.start, 2), "e": round(w.end, 2), "w": text})
        return words, spans, info

    def voiced_seconds(audio):
        try:
            from faster_whisper.vad import get_speech_timestamps, VadOptions
            ts = get_speech_timestamps(audio, VadOptions(min_silence_duration_ms=500))
            return sum(t["end"] - t["start"] for t in ts) / 16000.0
        except Exception:
            return None

    def quality(words, spans, voiced):
        """0..1: how much of the speech is covered by text, minus repetition loops."""
        if not words:
            return 0.0
        covered = sum(max(0.0, e - s) for s, e in spans)
        cov = 1.0 if not voiced else min(1.0, covered / max(voiced, 0.1))
        toks = [w["w"].lower().strip(".,!?") for w in words]
        top = max(toks.count(t) for t in set(toks)) / len(toks) if len(toks) >= 8 else 0.0
        run = best = 1
        for a, b in zip(toks, toks[1:]):
            run = run + 1 if a == b else 1
            best = max(best, run)
        loop = top > 0.25 or best >= 4
        return round(cov * (0.3 if loop else 1.0), 3)

    def run(item):
        t0 = time.time()
        try:
            audio = read_wav(item["wav"])
            duration = len(audio) / 16000.0
            voiced = voiced_seconds(audio)
            words, spans, info = decode(audio, None if lang == "auto" else lang)
            q = quality(words, spans, voiced)
            detected, fallback = info.language, None
            # Mixed Telugu-English (Tenglish) speech often comes out as loops or loses whole sentences in Telugu mode;
            # English mode then still gives every sentence with good timings (in Latin script). Keep the better one.
            if q < 0.7 and detected != "en" and (voiced or duration) > 3:
                emit({"event": "warning", "message": f"{item['id']}: speech text looks incomplete ({int(q * 100)}%), trying again in English mode"})
                w2, s2, _ = decode(audio, "en")
                q2 = quality(w2, s2, voiced)
                if q2 > q + 0.1:
                    words, q, fallback = w2, q2, "en"
            emit({"event": "progress", "id": item["id"], "at": round(duration, 1), "duration": round(duration, 1)})
            emit({"event": "done", "id": item["id"], "language": "en" if fallback else detected, "spokenLanguage": detected,
                  "fallback": fallback, "quality": q, "words": words, "seconds": round(time.time() - t0, 2)})
        except Exception as err:
            emit({"event": "error", "id": item["id"], "message": str(err)[:300]})

    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(run, job.get("items", [])))
    stop.set()
    emit({"event": "finished"})


if __name__ == "__main__":
    try:
        main()
    except Exception as err:
        emit({"event": "fatal", "message": str(err)[:500]})
        sys.exit(1)
