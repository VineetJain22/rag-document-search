"""
Loads .env.local the same way Next.js does for the TypeScript side, so one
env file configures both halves of the pipeline. Stdlib only — no
python-dotenv dependency, matching this repo's "clone and run, nothing to
pip install" stance for the offline path.
"""

import os
import re

_LINE_RE = re.compile(r"^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$")


def load_env_local(repo_root: str) -> None:
    path = os.path.join(repo_root, ".env.local")
    if not os.path.isfile(path):
        return
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            m = _LINE_RE.match(line)
            if not m:
                continue
            key, value = m.group(1), m.group(2)
            if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
                value = value[1:-1]
            os.environ.setdefault(key, value)
