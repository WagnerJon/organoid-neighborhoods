# Embryo Trace

Explore the early *C. elegans* cell lineage and trace which daughter cells come into contact with a selected target lineage.

## Open the demo

Open `web/index.html` in a modern browser. No install, account, or connection is needed. The default query jumps to ABp–P2. Drag the embryo to orbit, scroll to zoom, or select cells below the viewer. Try a minimum contact area of **0.45 a.u.** to see the two synthetic embryos reach the threshold in different frames. Open **View Cypher query** to inspect the graph traversal.

The geometry, frame times, and contact areas are illustrative. The demo uses known early cell names and lineage relationships, with two synthetic embryos and five frames each. Values in arbitrary units do not represent microscopy measurements. Contact markers indicate the approximate position of the relevant graph edge in the schematic.

## Run with Relate

1. Install [Relate](https://relatedb.ai/docs/get-started/install/) and make its CLI available on your PATH. The integration targets the documented Relate 1.0.1 CLI interface. Set `RELATE_BIN` to an absolute executable path if needed.
2. From this directory, run `python3 app.py --require-relate` with Python 3.10 or newer.
3. Open <http://127.0.0.1:8765>. The header should show **Relate connected**. Without the flag, the server can serve the offline browser demo when Relate is unavailable.

The server seeds `embryo.rl` and checks that the expected first contact is returned before reporting a Relate connection. It serves parameterized Cypher for all Find contacts queries when connected. The server listens on loopback, serves the UI from `web/`, and leaves the persistent store in the project directory for inspection.

```sh
relate query --database embryo.rl --read-only --jsonl \
  'MATCH (c:Cell)-[:DIVIDES_INTO]->(d:Cell) RETURN c.embryo AS embryo, c.name AS parent, d.name AS daughter ORDER BY embryo, parent, daughter'
```

## Graph and data

- `Cell → DIVIDES_INTO → Cell` records lineage within an embryo.
- `Cell → OBSERVED_AS → Observation` links a cell to an individual frame.
- `Observation → CONTACTS → Observation` records a contact at a shared time point and its area. Queries treat the edge as undirected.

The query follows direct daughters of the chosen parent and any generation of the target lineage, including the target cell itself. It applies the minimum area before sorting by frame, daughter and neighbor. The first qualifying observation is reported separately for each embryo. The matching frame count is for the displayed pair and includes every qualifying observation of that pair in the demo window.

Regenerate the fixture with `python3 data/make_demo.py` after changes to the fixture or Cypher. Restart the server for changes to take effect. Remove or move aside the generated `embryo.rl` before seeding a different fixture so stale graph records do not carry over.

A candidate source for replacing the synthetic fixture is the [CShaper morphological atlas](https://doi.org/10.1038/s41467-020-19863-x). Its labeled 3D time series could supply frame observations, and shared voxel faces could supply measured contact areas. The current browser viewer renders schematic cells from 3D centers and radii.
