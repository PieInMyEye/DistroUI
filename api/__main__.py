"""CLI entry point: python -m api."""

from __future__ import annotations

import uvicorn

from config import CONFIG


def main() -> None:
    uvicorn.run("api.app:app", host=CONFIG.api_host, port=CONFIG.api_port, reload=False)


if __name__ == "__main__":
    main()
