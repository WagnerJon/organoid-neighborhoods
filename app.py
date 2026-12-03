"""Start the Organoid Neighborhoods explorer from the project root."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / "organoid"))
from server import main

if __name__ == "__main__":
    main()
