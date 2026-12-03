"""Local static server and optional persistent Relate query API."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
DATA = json.loads((WEB / "data.js").read_text().removeprefix("window.EMBRYO_DATA = ").rstrip().removesuffix(";"))
QUERY = (ROOT / "data/first_contact.cypher").read_text().strip()
RELATE = shutil.which(os.environ.get("RELATE_BIN", "relate")) or shutil.which(str(Path.home() / ".local/bin/relate"))
STORE = ROOT / "embryo.rl"


def relate(statement, *, parameters=None, readonly=True):
    args = [RELATE, "query", "--database", str(STORE), "--jsonl"]
    if readonly:
        args.append("--read-only")
    for key, value in (parameters or {}).items():
        args.extend(("--param", f"{key}={json.dumps(value)}"))
    result = subprocess.run(
        [*args, statement], capture_output=True, text=True, timeout=30,
        env={**os.environ, "RELATE_TELEMETRY": "off"},
    )
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or f"Relate exited with status {result.returncode}")
    return [row for line in result.stdout.splitlines() if (row := json.loads(line)) and "daughter" in row]


def seed():
    cells, divisions, observations, contacts = [], [], [], []
    for embryo in DATA["embryos"]:
        sample = embryo["id"]
        names = {cell["id"] for frame in embryo["frames"] for cell in frame["cells"]}
        cells.extend({"embryo": sample, "name": name} for name in sorted(names))
        divisions.extend(
            {"embryo": sample, "parent": parent, "child": child}
            for child, parent in DATA["parents"].items() if child in names and parent in names
        )
        for frame in embryo["frames"]:
            properties = {"embryo": sample, "frame": frame["index"]}
            observations.extend(
                {**properties, "name": cell["id"], "minutes": frame["minutes"]}
                for cell in frame["cells"]
            )
            contacts.extend({**properties, **edge} for edge in frame["contacts"])
    relate("""
UNWIND $cells AS row
MERGE (:Cell {embryo: row.embryo, name: row.name})
WITH count(*) AS seededCells
UNWIND $divisions AS row
MATCH (parent:Cell {embryo: row.embryo, name: row.parent}), (child:Cell {embryo: row.embryo, name: row.child})
MERGE (parent)-[:DIVIDES_INTO]->(child)
WITH count(*) AS seededDivisions
UNWIND $observations AS row
MATCH (cell:Cell {embryo: row.embryo, name: row.name})
MERGE (observation:Observation {embryo: row.embryo, name: row.name, frame: row.frame})
SET observation.minutes = row.minutes
MERGE (cell)-[:OBSERVED_AS]->(observation)
WITH count(*) AS seededObservations
UNWIND $contacts AS row
MATCH (a:Observation {embryo: row.embryo, name: row.a, frame: row.frame}),
      (b:Observation {embryo: row.embryo, name: row.b, frame: row.frame})
MERGE (a)-[edge:CONTACTS]->(b)
SET edge.area = row.area
""", parameters={"cells": cells, "divisions": divisions, "observations": observations, "contacts": contacts}, readonly=False)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, backend, **kwargs):
        self.backend = backend
        super().__init__(*args, directory=WEB, **kwargs)

    def send_json(self, result, status=200):
        content = json.dumps(result).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == "/api/status":
            return self.send_json({"backend": self.backend, "query": QUERY})
        if url.path != "/api/contacts":
            return super().do_GET()
        if self.backend != "relate":
            return self.send_json({"error": "Relate is unavailable. Use browser demo mode."}, 503)
        try:
            values = parse_qs(url.query)
            params = {key: values[key][0] for key in ("embryo", "parent", "target")}
            params["minimum"] = float(values.get("minimum", ["0"])[0])
            if not math.isfinite(params["minimum"]) or params["minimum"] < 0:
                raise ValueError("Minimum contact area must be finite and nonnegative.")
        except (KeyError, ValueError) as error:
            return self.send_json({"error": f"Invalid request: {error}"}, 400)
        try:
            return self.send_json({"hits": relate(QUERY, parameters=params)})
        except (RuntimeError, ValueError, OSError, subprocess.TimeoutExpired) as error:
            print(f"Relate query failed: {error}", flush=True)
            return self.send_json({"error": "Relate query failed. See the server terminal."}, 502)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--require-relate", action="store_true", help="Exit if the Relate store cannot be initialized.")
    args = parser.parse_args()
    backend = "demo"
    if RELATE:
        try:
            seed()
            hits = relate(QUERY, parameters={"embryo": "Embryo 01", "parent": "AB", "target": "P2", "minimum": 0})
            if not hits or (hits[0]["daughter"], hits[0]["neighbor"], hits[0]["frame"]) != ("ABp", "P2", 2):
                raise RuntimeError("The seeded store did not return the expected ABp–P2 contact.")
            backend = "relate"
        except (RuntimeError, OSError, ValueError, subprocess.TimeoutExpired) as error:
            print(f"Relate initialization failed: {error}", flush=True)
    if args.require_relate and backend != "relate":
        parser.exit(1, "A working Relate CLI is required. See README.md for setup.\n")
    with ThreadingHTTPServer(("127.0.0.1", args.port), partial(Handler, backend=backend)) as server:
        print(f"Embryo Trace · http://127.0.0.1:{args.port} · {backend} mode", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
