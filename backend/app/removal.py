from rembg import new_session, remove

_session = None


def remove_background(image: bytes) -> bytes:
    global _session
    if _session is None:
        _session = new_session("u2net")
    result = remove(image, session=_session, force_return_bytes=True)
    if not isinstance(result, bytes):
        raise RuntimeError("Het model heeft geen PNG-afbeelding teruggegeven.")
    return result
