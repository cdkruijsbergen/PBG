import os

import onnxruntime as ort
from rembg import new_session, remove

_session = None


def _inference_thread_count() -> int:
    logical_cpus = os.cpu_count() or 4
    return max(2, min(6, logical_cpus // 2))


def _create_session():
    options = ort.SessionOptions()
    options.intra_op_num_threads = _inference_thread_count()
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    return new_session("u2net", sess_opts=options)


def remove_background(image: bytes) -> bytes:
    global _session
    if _session is None:
        model_directory = os.environ.get("LOCALAPPDATA", os.path.expanduser("~"))
        os.environ.setdefault("U2NET_HOME", os.path.join(model_directory, "PBG", "models"))
        _session = _create_session()
    result = remove(image, session=_session, force_return_bytes=True)
    if not isinstance(result, bytes):
        raise RuntimeError("Het model heeft geen PNG-afbeelding teruggegeven.")
    return result
