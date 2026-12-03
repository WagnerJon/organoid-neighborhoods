# Organoid neighborhoods

Start with the [project walkthrough](../README.md) and run `python3 app.py` from the project root. On macOS, Launch.command also opens the live explorer. The first screen reports the live eight-cell study. Changing the radius reacquires the classified pairs from Relate. The fixed cohort is defined by the stacks that have both near and far pairs at 10 µm.

## Segmentation review and measurement sets

The curated review includes X102, X182, X192 and X216. Each case accounts for a connected component of the overlap graph on the full native-grid masks, including predicted fragments outside the atlas main-organoid filter. The 3D button appears for predicted objects represented in the atlas. Matched pairs have one reference, one prediction and at least 0.5 3D IoU. The split and merge labels describe overlap candidates for manual inspection. Object numbers are local to each mask and stack.

Volume equals native voxel count times 1.0 × 0.1733 × 0.1733 µm³. This measurement is identified as `native_mask_volume` to keep its definition explicit. Absent objects have no paired measurement. The visual review retains every label, including those absent from the matched scatterplot.

The default measurement sets are **Reference labels** and **Predicted labels**. Select a point to inspect its values and open its raw-plane review. **Difference** shows prediction minus reference and **Agreement** shows both values against the equal-value diagonal. For the earlier demonstration of rounding, select **validation** and **validation (rounded demo)**. To compare independent cohorts, select **validation** and **train** and choose a shared feature. Each sample has equal weight in the cohort summary.

To regenerate the curated review, install NumPy, SciPy, Pillow and tifffile in the export environment. Run the following from the project root, pointing at the EmbedSeg train directory and the original reconstruction results. The server requires only the generated files and the Relate CLI. Raw image review also needs the original images.

```sh
python3 organoid/prepare_review.py /path/to/train /path/to/reconstruction/results
python3 app.py --build-only
python3 organoid/study.py
python3 organoid/snapshot.py
```

To update the atlas geometry from an Organoid Explorer export, run `python3 organoid/export.py /path/to/explorer_dataset` before rebuilding. Atlas coordinates are in micrometres and each cell has at most 450 sampled vertices. QC and split labels are retained. The split selector limits reference cells. Each neighborhood includes all imported cells within the selected stack and radius.

### Import other datasets

Try the included synthetic outline measurements from the repository root.

```sh
python3 organoid/server.py --measurements-dir organoid/examples
```

Select **Synthetic outlines / Manual** as reference and **Synthetic outlines / Automated** as comparison. The perimeter changes for Field 1 objects A and B are +2 and −1 µm. Field 2 has different objects in the two sets. Select **Synthetic second lab / Manual** to see an independent cohort.

Supply a directory of UTF-8 CSV files using the header in [the example](examples/measurements.csv). Each row records one finite numeric value. A dataset identifies a collection of specimens, a sample identifies a field or organoid within that collection, and an object identifies a measured item within the sample. Use a distinct measurement_set for each method, version or cohort. Use consistent feature definitions, names and units across sets, with 1 for dimensionless values. Omit rows for missing values. The selector offers only features with an exact unit match. Duplicate observations are rejected. No mesh is needed for tabular comparisons. The 3D viewer uses the atlas geometry.

Relate stores each measurement on a path from its set through REPORTS and MEASURES to the measured object. Two measurements can therefore share an object even if their values differ. Matching all three identity fields prevents a repeated label in another sample or dataset from creating a false pair. Atlas objects also link to Cell nodes through ATLAS_CELL. From there, the same database provides the cell's organoid and spatial neighbors. The server prints the path to the persistent comparison database on launch. Changes to CSV content produce a fresh database on restart.

## From tissue measurements to graph questions

Open **Whole-organoid atlas** for a map of every imported organoid and its member cells. Pick a reference hub, choose a similarity lens, then inspect any candidate in the match selector. The side panel shows the raw feature values for the reference and candidate. Use **All stored distances** to see every within-organoid distance edge, or **Membership only** to isolate the hierarchy. The spatial radius controls the analysis independently of edge visibility. Zoom the membership map and select a cell for its surface and local neighborhood.

| Biological question | Graph formulation | Readout |
| --- | --- | --- |
| Do two specimens contain similarly shaped cells? | Group cells by their CONTAINS relationship. | Compare median cell volume, sphericity and elongation. |
| Is a specimen locally connected at a given physical scale? | Keep cells as vertices and connect pairs whose centroid distance is within the chosen radius. | Edge density, fraction of cells in the largest connected component, and mean local clustering coefficient. |
| Which specimens are candidates for a closer comparison? | Represent each specimen by its selected graph and morphology features. Standardize each feature across specimens and rank by root mean squared distance. | Ranked neighbors with raw measurements. Equal profiles tie and sample ID orders ties. |

Connected components use undirected graph traversal. Local clustering counts connected pairs among each cell's neighbors, assigns zero for fewer than two neighbors, and averages over all cells. For a single cell, edge density and clustering are zero and the largest-component fraction is one. A centroid radius expresses spatial proximity. Choose it in relation to the imaging scale. Specimen size, segmentation quality and which cells were reconstructed can affect rankings. Similarity is descriptive and does not establish biological equivalence.

### Adapt the analysis

The two read-only Cypher projections in [tissue-queries.json](web/tissue-queries.json) define the interface to Relate. The first returns one member per specimen with its cell ID and morphology values. The second returns each unordered spatial pair once, with source, target and distance in micrometres. Both endpoints must belong to the same specimen. The browser runs the algorithms on those projections, and the offline export embeds the same rows. Alternative tissue graphs can map their labels, properties and relationships to this interface. For a new morphology feature, extend the member projection and the specimen profile in [tissue.js](web/tissue.js). Measurement-only CSV imports support cohort and paired comparison. Spatial analysis also requires specimen membership and distance data.

## Spherical harmonics per cell

Choose **Cell surface & harmonics** and select a cell. The spectrum shows its three band amplitudes on a common atlas-wide scale, with a white tick for the median cell in the same organoid. In the atlas, **Compare by → Spherical harmonics** ranks organoids using those three medians. In measurement sets, select an individual harmonic degree for paired or cohort comparisons.

Each cell stores three dimensionless values in Relate as `sh_degree_1`, `sh_degree_2`, and `sh_degree_3`. The spectrum displays 100 times each value as a percentage of mean sampled radius. The same keys and unit `1` work in the measurement CSV importer when the measurement definition matches.

The fit uses the exported surface vertices (up to 450 per cell) and the measured centroid. It models the fractional radial deviation from the mean sampled radius using 16 real spherical harmonics through degree 3, including an intercept. The basis has mean square one on the sphere. All vertices have equal weight. The objective uses mean squared residual plus 0.001 times the sum of squared nonconstant coefficients. Each band amplitude is the Euclidean norm of its fitted coefficients. This preserves shape information at three angular scales while discarding orientation and overall size. Vertex sampling density, centroid placement and concavities affect interpretation. The atlas includes sparse reconstructions, and the cell view flags those with fewer than 32 samples.

Run `python3 organoid/harmonics.py` to recompute the descriptors on the bundled surfaces. Fresh Organoid Explorer exports compute them automatically. Restart the server after regeneration. The rotation-invariant band norm follows [Kazhdan, Funkhouser and Rusinkiewicz (2003)](https://www.cs.jhu.edu/~misha/Papers/Kazhdan03.pdf). The radial sampling and fit described here are specific to this explorer.
