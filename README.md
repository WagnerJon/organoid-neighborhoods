# Organoid Neighborhoods

Do nearby cells in eight-cell stacks have more similar shapes? Explore 765 reconstructed cells in 108 microscopy stacks, change the neighborhood radius, and inspect the cells behind the answer. Then review where the segmentation differs from the original annotation.

![Stack X102 and the effect of neighborhood radius on the mean sphericity gap](docs/neighborhood-study.png)

## Run the live demo

Install Python 3.10+ and the [Relate CLI](https://relatedb.ai/docs/get-started/install/), then run this command from the extracted project directory.

```sh
python3 app.py
```

The app opens a local browser tab and prints its URL and active database path. Relate 1.2.0 was used for the bundled store. The launcher checks PATH and `~/.local/bin/relate`; set `RELATE_BIN` to use another location. No API key, Python package installation or model download is needed to explore the graph.

## A two-minute walkthrough

1. **Start at 10 µm.** Of the 40 stacks with eight reconstructed cells, 19 have both near and far pairs. The 47 near and 485 far pairs have mean sphericity gaps of 0.0462 and 0.0414, respectively. Each contributing stack has equal weight.
2. **Inspect X102:L1.** The 3D view highlights X102:L2 at 7.25 µm and X102:L4 at 9.28 µm. Drag to rotate. Open *Spatial neighbor measurements* for the signed differences.
3. **Try 15 µm.** All 40 stacks now contribute. The near and far gaps are 0.0368 and 0.0382. Turn on *Hold the cohort eligible at 10 µm fixed* to compare the original 19 stacks at 15 µm (0.0409 and 0.0449). Method details expose the executed Cypher and parameters.
4. **Open Segmentation review.** The largest matched volume disagreement in this four-stack review is X192, reference label 3 and prediction 4. The predicted cell is 356.8 µm³ larger. Toggle either outline on the plane of greatest disagreement. Change review group to see actual split and merge candidates. The measurement chart links matched points back to these cases.

### See the raw microscopy

The workspace uses the original Mouse-Organoid-Cells-CBG TIFFs in `~/Downloads/Mouse-Organoid-Cells-CBG/train/images` if present. On another computer, download [Mouse-Organoid-Cells-CBG.zip from EmbedSeg](https://github.com/juglab/EmbedSeg/releases/download/v0.1.0/Mouse-Organoid-Cells-CBG.zip), extract it, and select the requested `X###.tif` in the review. The browser reads the selected file locally and checks its SHA-256. To load every reviewed stack automatically, use `python3 app.py --raw-dir /path/to/train/images`. The app shows outlines and measurements while the source TIFF is absent.

A portable [offline explorer](organoid/OrganoidNeighborhoods.html) includes saved graph projections and review outlines. It also accepts original TIFFs. The live app adds editable Cypher and measurement-set comparisons.

## What Relate does

A stack contains its cells, within-stack cell pairs have weighted centroid-distance edges, and each measurement set reports observations about identifiable objects. Objects with a reconstructed atlas cell link to its neighborhood. The live study traverses membership, filters stacks by reconstructed cell count, and classifies pairs using the selected and baseline radii. The browser averages within stacks and then across stacks. The default comparison joins the two native-mask volume measurements through their shared object IDs.

The release includes the persistent store `organoid/morphology-c7fd7b2e189efe59.rl`. Run this from the project root to inspect it directly.

```sh
relate query --database organoid/morphology-c7fd7b2e189efe59.rl --read-only --jsonl \
  'MATCH (:Cell {id:"X102:L1"})-[r:CENTROID_DISTANCE]-(b:Cell) WHERE r.um <= 10 RETURN b.id AS cell, r.um AS distance ORDER BY distance'
```

## Source, reuse and publication

- Alf Honigmann and Anna Goncharova provided the source data and annotations, distributed with [EmbedSeg](https://github.com/juglab/EmbedSeg). Cite [Lalit et al., Medical Image Analysis, 2022](https://doi.org/10.1016/j.media.2022.102523).
- The pre-contest [Organoid Atlas](https://github.com/WagnerJon/organoid-atlas) reconstruction and morphometry work predates this entry (analysis commit `794b7a1`, September 22, 2026). It supplied Cellpose 4.2.1.1/cpsam_v2 and u-Segment3D predictions, cell measurements, centroids, and sampled surfaces. Physical spacing was inferred from literature. The 108 stacks have unverified biological independence.
- The hackathon application adds the persistent Relate graph, parameterized spatial queries, same-object measurement joins, linked browser views, four-stack segmentation review and offline graph projections. Codex assisted with implementation, documentation and verification. The live app uses Python's standard library, browser JavaScript and the Relate CLI.
- The package contains derived measurements, sampled geometry and rendered outlines. Original TIFFs, complete label volumes and model weights are obtained separately. We could verify the data attribution but did not find an explicit redistribution license for the microscopy archive or its derivatives. Confirm the scope of permission for the included derivatives before public release. The EmbedSeg code license describes its software.
- The official submission calls for a public repository with the `relate` topic, setup and capability disclosures, and a working demo link or video up to two minutes. The deadline is December 12, 2026 at 03:00 in Berlin. [Contest rules](https://relate.devpost.com/rules)

See the [analysis and import guide](organoid/README.md) for methods, regeneration and custom measurement CSVs. The separate [Embryo Trace prototype](examples/embryo-trace/README.md) demonstrates synthetic lineage and contact data.
