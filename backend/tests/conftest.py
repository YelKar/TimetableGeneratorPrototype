import os
import sys
import tempfile
from pathlib import Path

os.environ["SCHEDULER_DATA_DIR"] = tempfile.mkdtemp()
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
