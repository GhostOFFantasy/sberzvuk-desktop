"""Старое имя команды для сборки значков Zvuk Nova."""
from pathlib import Path
import subprocess
import sys

if __name__ == "__main__":
    script = Path(__file__).with_suffix(".mjs")
    subprocess.run(["node", str(script), *sys.argv[1:]], check=True)
