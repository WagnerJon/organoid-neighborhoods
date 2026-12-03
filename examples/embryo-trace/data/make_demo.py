"""Generate a small, illustrative early C. elegans lineage dataset."""
import json
from pathlib import Path

parents = {
    "ABa": "AB", "ABp": "AB", "EMS": "P1", "P2": "P1",
    "ABal": "ABa", "ABar": "ABa", "ABpl": "ABp", "ABpr": "ABp",
}
first = {"AB": (-.73, .10, 0, 1.03), "P1": (.83, -.12, 0, .87)}
daughters = {"ABa": (-.86, .56, -.15, .74), "ABp": (-.38, -.60, .22, .73)}
posterior = {"EMS": (.53, .58, -.12, .69), "P2": (.82, -.58, .13, .60)}
later = {
    "ABal": (-1.11, .73, .16, .51), "ABar": (-.75, .36, -.44, .51),
    "ABpl": (-.61, -.45, .53, .51), "ABpr": (-.30, -.77, -.32, .51),
}
layouts = [
    first,
    daughters | {"P1": first["P1"]},
    daughters | posterior,
    daughters | {"EMS": posterior["EMS"], "P2": (.75, -.56, .11, .60)},
    later | posterior,
]
# Areas are illustrative, in arbitrary units. Each edge lists a pair visible in the frame.
contacts = [
    [("AB", "P1", 1.32)],
    [("ABa", "ABp", .82), ("ABa", "P1", .43), ("ABp", "P1", .95)],
    [("ABa", "ABp", .73), ("ABa", "EMS", .61), ("ABp", "P2", .48), ("ABp", "EMS", .24), ("EMS", "P2", .59)],
    [("ABa", "ABp", .75), ("ABa", "EMS", .58), ("ABp", "P2", .63), ("ABp", "EMS", .29), ("EMS", "P2", .54)],
    [("ABal", "ABar", .39), ("ABpl", "ABpr", .35), ("ABar", "EMS", .21), ("ABpl", "P2", .32), ("ABpr", "P2", .22), ("EMS", "P2", .44)],
]


def embryo(sample, offset):
    frames = []
    for index, layout in enumerate(layouts):
        cells = [
            {"id": name, "position": [round(x + offset * y, 3), y, round(z + offset * x, 3)], "radius": radius}
            for name, (x, y, z, radius) in layout.items()
        ]
        edges = [
            {"a": a, "b": b, "area": round(area * (1 - offset), 2)}
            for a, b, area in contacts[index]
        ]
        frames.append({"index": index, "minutes": 2 * index, "cells": cells, "contacts": edges})
    return {"id": sample, "frames": frames}


if __name__ == "__main__":
    data = {
        "label": "Synthetic demo data",
        "areaUnit": "a.u.",
        "initialParent": "AB",
        "initialTarget": "P2",
        "parents": parents,
        "embryos": [embryo("Embryo 01", 0), embryo("Embryo 02", .11)],
    }
    data["cypher"] = Path(__file__).with_name("first_contact.cypher").read_text().strip()
    content = "window.EMBRYO_DATA = " + json.dumps(data, separators=(",", ":")) + ";\n"
    Path(__file__).resolve().parents[1].joinpath("web/data.js").write_text(content)
