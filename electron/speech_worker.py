import base64
import ctypes
import glob
import io
import json
import os
import sys
import threading
import time
import wave
from pathlib import Path

import numpy as np

# Ensure stdout is strictly UTF-8 line-delimited JSON; keep C/ggml noise off stdout.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

VOICE_CATALOG_META = {
    "af_heart": {"label": "Heart", "gender": "Female", "accent": "American"},
    "af_bella": {"label": "Bella", "gender": "Female", "accent": "American"},
    "af_nicole": {"label": "Nicole", "gender": "Female", "accent": "American"},
    "af_nova": {"label": "Nova", "gender": "Female", "accent": "American"},
    "af_sarah": {"label": "Sarah", "gender": "Female", "accent": "American"},
    "af_sky": {"label": "Sky", "gender": "Female", "accent": "American"},
    "af_alloy": {"label": "Alloy", "gender": "Female", "accent": "American"},
    "af_aoede": {"label": "Aoede", "gender": "Female", "accent": "American"},
    "af_jessica": {"label": "Jessica", "gender": "Female", "accent": "American"},
    "af_kore": {"label": "Kore", "gender": "Female", "accent": "American"},
    "af_river": {"label": "River", "gender": "Female", "accent": "American"},
    "am_michael": {"label": "Michael", "gender": "Male", "accent": "American"},
    "am_adam": {"label": "Adam", "gender": "Male", "accent": "American"},
    "am_fenrir": {"label": "Fenrir", "gender": "Male", "accent": "American"},
    "am_liam": {"label": "Liam", "gender": "Male", "accent": "American"},
    "am_onyx": {"label": "Onyx", "gender": "Male", "accent": "American"},
    "am_echo": {"label": "Echo", "gender": "Male", "accent": "American"},
    "am_eric": {"label": "Eric", "gender": "Male", "accent": "American"},
    "am_puck": {"label": "Puck", "gender": "Male", "accent": "American"},
    "am_santa": {"label": "Santa", "gender": "Male", "accent": "American"},
    "bf_emma": {"label": "Emma", "gender": "Female", "accent": "British"},
    "bf_isabella": {"label": "Isabella", "gender": "Female", "accent": "British"},
    "bf_alice": {"label": "Alice", "gender": "Female", "accent": "British"},
    "bf_lily": {"label": "Lily", "gender": "Female", "accent": "British"},
    "bm_george": {"label": "George", "gender": "Male", "accent": "British"},
    "bm_lewis": {"label": "Lewis", "gender": "Male", "accent": "British"},
    "bm_daniel": {"label": "Daniel", "gender": "Male", "accent": "British"},
    "bm_fable": {"label": "Fable", "gender": "Male", "accent": "British"},
    "hf_alpha": {"label": "Alpha", "gender": "Female", "accent": "Hindi"},
    "hf_beta": {"label": "Beta", "gender": "Female", "accent": "Hindi"},
    "hm_omega": {"label": "Omega", "gender": "Male", "accent": "Hindi"},
    "hm_psi": {"label": "Psi", "gender": "Male", "accent": "Hindi"},
}

LANG_PREFIX_MAP = {
    "a": "en-us",
    "b": "en-gb",
    "e": "es",
    "f": "fr-fr",
    "h": "hi",
    "i": "it",
    "j": "ja",
    "p": "pt-br",
    "z": "cmn",
}


def find_handy_dir() -> str | None:
    candidates = [
        os.environ.get("HANDY_APP_DIR", ""),
        os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs", "Handy"),
        os.path.join(os.environ.get("ProgramFiles", ""), "Handy"),
    ]
    for c in candidates:
        if c and os.path.isfile(os.path.join(c, "transcribe.dll")):
            return c
    return None


def find_handy_whisper_model() -> str | None:
    appdata = os.environ.get("APPDATA", "")
    userprofile = os.environ.get("USERPROFILE", str(Path.home()))
    handy_appdata = os.path.join(appdata, "com.pais.handy")
    settings_path = os.path.join(handy_appdata, "settings_store.json")

    selected = None
    if os.path.isfile(settings_path):
        try:
            with open(settings_path, "r", encoding="utf-8") as f:
                selected = json.load(f).get("settings", {}).get("selected_model")
        except Exception:
            selected = None

    # 1. Check Handy's own models folder
    if selected:
        direct = os.path.join(handy_appdata, "models", selected.replace("/", os.sep))
        if os.path.isfile(direct):
            return direct
        basename = os.path.basename(selected)
        # 2. Check HuggingFace hub cache matching the selected repo or filename
        hf_hub = os.path.join(userprofile, ".cache", "huggingface", "hub")
        if os.path.isdir(hf_hub):
            parts = selected.split("/")
            if len(parts) >= 2:
                repo_dir = os.path.join(hf_hub, f"models--{parts[0]}--{parts[1]}", "snapshots")
                hits = sorted(glob.glob(os.path.join(repo_dir, "*", basename)), key=os.path.getmtime, reverse=True)
                if hits:
                    return hits[0]
            hits = sorted(glob.glob(os.path.join(hf_hub, "models--handy-computer--*", "snapshots", "*", "*.gguf")), key=os.path.getmtime, reverse=True)
            if hits:
                return hits[0]

    # 3. Fallback search across Handy models and HF cache
    for pattern in [
        os.path.join(handy_appdata, "models", "**", "*.gguf"),
        os.path.join(userprofile, ".cache", "huggingface", "hub", "models--handy-computer--*whisper*", "snapshots", "*", "*.gguf"),
        os.path.join(userprofile, ".cache", "huggingface", "hub", "models--*whisper*", "snapshots", "*", "*.gguf"),
    ]:
        hits = sorted(glob.glob(pattern, recursive=True), key=os.path.getmtime, reverse=True)
        if hits:
            return hits[0]

    return None


def find_kokoro_files() -> tuple[str | None, str | None]:
    speech_models_dir = os.environ.get("OPENGPT_SPEECH_MODELS_DIR", "")
    if not speech_models_dir:
        speech_models_dir = os.path.join(os.environ.get("APPDATA", ""), "himal-ai", "speech", "models")

    model_candidates = [
        os.path.join(speech_models_dir, "kokoro-v1.0.int8.onnx"),
        os.path.join(speech_models_dir, "kokoro-v1.0.fp16.onnx"),
        os.path.join(speech_models_dir, "kokoro-v1.0.onnx"),
    ]
    voices_path = os.path.join(speech_models_dir, "voices-v1.0.bin")
    model_path = next((p for p in model_candidates if os.path.isfile(p)), None)
    if model_path and os.path.isfile(voices_path):
        return model_path, voices_path
    return None, None


class WhisperEngine:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._dll = None
        self._session = None
        self._handy_dir = find_handy_dir()
        self._model_path = find_handy_whisper_model()
        self._init_error: str | None = None

    def info(self) -> dict:
        return {
            "available": bool(self._handy_dir and self._model_path),
            "handyDir": self._handy_dir,
            "modelPath": self._model_path,
            "modelName": os.path.basename(self._model_path) if self._model_path else None,
            "loaded": self._session is not None,
            "error": self._init_error,
        }

    def _ensure_loaded(self) -> None:
        if self._session is not None:
            return
        if not self._handy_dir:
            raise RuntimeError("Handy installation with transcribe.dll was not found.")
        if not self._model_path:
            raise RuntimeError("Handy Whisper GGUF model was not found.")

        os.add_dll_directory(self._handy_dir)
        prev_cwd = os.getcwd()
        try:
            os.chdir(self._handy_dir)
            dll = ctypes.CDLL(os.path.join(self._handy_dir, "transcribe.dll"))
            dll.transcribe_init_backends_default.restype = ctypes.c_int
            dll.transcribe_open.argtypes = [
                ctypes.c_char_p,
                ctypes.c_void_p,
                ctypes.c_void_p,
                ctypes.POINTER(ctypes.c_void_p),
            ]
            dll.transcribe_open.restype = ctypes.c_int
            dll.transcribe_run.argtypes = [
                ctypes.c_void_p,
                ctypes.POINTER(ctypes.c_float),
                ctypes.c_int,
                ctypes.c_void_p,
            ]
            dll.transcribe_run.restype = ctypes.c_int
            dll.transcribe_full_text.argtypes = [ctypes.c_void_p]
            dll.transcribe_full_text.restype = ctypes.c_char_p
            dll.transcribe_session_free.argtypes = [ctypes.c_void_p]
            dll.transcribe_status_string.argtypes = [ctypes.c_int]
            dll.transcribe_status_string.restype = ctypes.c_char_p

            st = dll.transcribe_init_backends_default()
            if st != 0:
                msg = dll.transcribe_status_string(st)
                raise RuntimeError(f"transcribe_init_backends_default failed: {msg.decode('utf-8', 'replace') if msg else st}")

            sess = ctypes.c_void_p()
            st = dll.transcribe_open(self._model_path.encode("utf-8"), None, None, ctypes.byref(sess))
            if st != 0 or not sess.value:
                msg = dll.transcribe_status_string(st)
                raise RuntimeError(f"Failed to load Whisper model: {msg.decode('utf-8', 'replace') if msg else st}")

            self._dll = dll
            self._session = sess
            self._init_error = None
        except Exception as exc:
            self._init_error = str(exc)
            raise
        finally:
            try:
                os.chdir(prev_cwd)
            except Exception:
                pass

    def transcribe_pcm(self, pcm: np.ndarray) -> dict:
        if pcm.size == 0:
            return {"text": "", "durationMs": 0}
        pcm = np.ascontiguousarray(pcm, dtype=np.float32)
        with self._lock:
            self._ensure_loaded()
            t0 = time.time()
            ptr = pcm.ctypes.data_as(ctypes.POINTER(ctypes.c_float))
            st = self._dll.transcribe_run(self._session, ptr, int(pcm.size), None)
            if st != 0:
                msg = self._dll.transcribe_status_string(st)
                raise RuntimeError(f"Transcription failed: {msg.decode('utf-8', 'replace') if msg else st}")
            raw_text = self._dll.transcribe_full_text(self._session)
            text = raw_text.decode("utf-8", errors="replace").strip() if raw_text else ""
            return {
                "text": text,
                "durationMs": int((time.time() - t0) * 1000),
            }

    def close(self) -> None:
        with self._lock:
            if self._dll is not None and self._session is not None:
                try:
                    self._dll.transcribe_session_free(self._session)
                except Exception:
                    pass
                self._session = None


class KokoroEngine:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._kokoro = None
        self._model_path, self._voices_path = find_kokoro_files()
        self._init_error: str | None = None

    def info(self) -> dict:
        return {
            "available": bool(self._model_path and self._voices_path),
            "modelPath": self._model_path,
            "voicesPath": self._voices_path,
            "loaded": self._kokoro is not None,
            "error": self._init_error,
        }

    def _ensure_loaded(self) -> None:
        if self._kokoro is not None:
            return
        if not self._model_path or not self._voices_path:
            raise RuntimeError("Kokoro TTS model files not found.")
        try:
            from kokoro_onnx import Kokoro
            self._kokoro = Kokoro(self._model_path, self._voices_path)
            self._init_error = None
        except Exception as exc:
            self._init_error = str(exc)
            raise

    def list_voices(self) -> list[dict]:
        with self._lock:
            if not (self._model_path and self._voices_path):
                return []
            self._ensure_loaded()
            raw_voices = sorted(self._kokoro.get_voices())
            items = []
            # Curated voices first in nice order, then any extra voices
            preferred_order = list(VOICE_CATALOG_META.keys())
            ordered = [v for v in preferred_order if v in raw_voices] + [
                v for v in raw_voices if v not in VOICE_CATALOG_META
            ]
            for vid in ordered:
                meta = VOICE_CATALOG_META.get(vid)
                if meta:
                    items.append({
                        "id": vid,
                        "label": f"{meta['label']} ({meta['accent']} {meta['gender']})",
                        "gender": meta["gender"],
                        "accent": meta["accent"],
                    })
                else:
                    prefix = vid[:2] if len(vid) >= 2 else "en"
                    gender = "Female" if prefix[1:2] == "f" else "Male" if prefix[1:2] == "m" else "Voice"
                    short = vid.split("_", 1)[-1].capitalize()
                    items.append({
                        "id": vid,
                        "label": f"{short} ({vid})",
                        "gender": gender,
                        "accent": "Other",
                    })
            return items

    def synthesize(self, text: str, voice: str = "af_heart", speed: float = 1.0) -> dict:
        clean = text.strip()
        if not clean:
            return {"wavBase64": "", "sampleRate": 24000, "durationSec": 0.0, "voice": voice}

        with self._lock:
            self._ensure_loaded()
            available_voices = set(self._kokoro.get_voices())
            chosen_voice = voice if voice in available_voices else (
                "af_heart" if "af_heart" in available_voices else next(iter(available_voices))
            )
            lang = LANG_PREFIX_MAP.get(chosen_voice[:1], "en-us")
            samples, sample_rate = self._kokoro.create(
                clean,
                voice=chosen_voice,
                speed=float(max(0.5, min(2.0, speed))),
                lang=lang,
            )
            pcm16 = np.clip(samples, -1.0, 1.0)
            pcm16 = (pcm16 * 32767.0).astype(np.int16)
            buf = io.BytesIO()
            with wave.open(buf, "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(int(sample_rate))
                wf.writeframes(pcm16.tobytes())
            wav_b64 = base64.b64encode(buf.getvalue()).decode("ascii")
            return {
                "wavBase64": wav_b64,
                "sampleRate": int(sample_rate),
                "durationSec": round(len(samples) / float(sample_rate), 3),
                "voice": chosen_voice,
            }


def decode_wav_to_16k_float32(wav_bytes: bytes) -> np.ndarray:
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        framerate = wf.getframerate()
        raw = wf.readframes(wf.getnframes())
    if sampwidth == 2:
        data = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    elif sampwidth == 4:
        data = np.frombuffer(raw, dtype=np.int32).astype(np.float32) / 2147483648.0
    else:
        raise ValueError(f"Unsupported WAV sample width: {sampwidth}")
    if channels > 1:
        data = data.reshape(-1, channels).mean(axis=1)
    if framerate != 16000 and data.size > 0:
        new_len = int(round(data.size * 16000.0 / float(framerate)))
        old_x = np.linspace(0.0, 1.0, num=data.size, endpoint=False)
        new_x = np.linspace(0.0, 1.0, num=max(1, new_len), endpoint=False)
        data = np.interp(new_x, old_x, data).astype(np.float32)
    return data


def main() -> None:
    whisper = WhisperEngine()
    kokoro = KokoroEngine()

    while True:
        line = sys.stdin.readline()
        if not line:
            break
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            op = req.get("op")

            if op == "status":
                voices = kokoro.list_voices() if kokoro.info()["available"] else []
                result = {
                    "whisper": whisper.info(),
                    "tts": kokoro.info(),
                    "voices": voices,
                }
            elif op == "transcribe":
                if req.get("pcmFloat32Base64"):
                    raw = base64.b64decode(req["pcmFloat32Base64"])
                    pcm = np.frombuffer(raw, dtype=np.float32)
                elif req.get("wavBase64"):
                    raw = base64.b64decode(req["wavBase64"])
                    pcm = decode_wav_to_16k_float32(raw)
                else:
                    raise ValueError("Missing audio payload")
                result = whisper.transcribe_pcm(pcm)
            elif op == "tts":
                result = kokoro.synthesize(
                    text=str(req.get("text", "")),
                    voice=str(req.get("voice") or "af_heart"),
                    speed=float(req.get("speed") or 1.0),
                )
            elif op == "prewarm":
                if whisper.info()["available"]:
                    whisper._ensure_loaded()
                if kokoro.info()["available"]:
                    kokoro._ensure_loaded()
                result = {"ok": True}
            else:
                raise ValueError(f"Unknown op: {op}")

            sys.stdout.write(json.dumps({"id": req_id, "ok": True, "result": result}) + "\n")
            sys.stdout.flush()
        except Exception as exc:
            sys.stdout.write(json.dumps({"id": req_id, "ok": False, "error": str(exc)}) + "\n")
            sys.stdout.flush()

    whisper.close()


if __name__ == "__main__":
    main()
