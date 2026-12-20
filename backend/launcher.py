import os
import threading
import time
import webbrowser

import uvicorn

from app.main import app

HOST = "127.0.0.1"
PORT = 8765
STARTUP_TIMEOUT_SECONDS = 20


def main() -> None:
    server = uvicorn.Server(
        uvicorn.Config(
            app,
            host=HOST,
            port=PORT,
            access_log=False,
            limit_concurrency=4,
            log_level="info",
        )
    )
    server_thread = threading.Thread(target=server.run, daemon=True)
    server_thread.start()

    deadline = time.monotonic() + STARTUP_TIMEOUT_SECONDS
    while not server.started and server_thread.is_alive() and time.monotonic() < deadline:
        time.sleep(0.1)

    if not server.started:
        raise RuntimeError(
            f"PBG kon niet starten op http://localhost:{PORT}. "
            "Controleer of deze poort al door een andere toepassing wordt gebruikt."
        )

    url = f"http://localhost:{PORT}"
    print(f"PBG is gestart: {url}")
    if os.environ.get("PBG_NO_BROWSER") != "1":
        webbrowser.open(url)

    try:
        server_thread.join()
    except KeyboardInterrupt:
        server.should_exit = True
        server_thread.join()


if __name__ == "__main__":
    main()
