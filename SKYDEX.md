# Skydex map

A fork of [Louis Arge’s Sol](https://github.com/louislva/sol) with a Skydex discovery layer. The original MIT license is retained. The map uses Sol’s own Kepler orbits, moving camera, display transform and simulation time.

Run `npm ci`, `npm run dev` or `npm run build`. Deploy the static `dist` directory. The application needs no database or server credentials.

## Refresh the catalog

Install Python 3 and PyYAML. From the project root, run

```sh
git clone --depth 1 https://github.com/macrogrants/skydex.git ../skydex
python3 scripts/skydex.py ../skydex
npm run build
```

For subsequent runs, update the ledger clone first. The importer matches the live index to the finding files at that revision and fails on missing reports. It does not run contributed code. The source commit is recorded in `public/data/skydex.json`.

- The count at top right is reports. The search list expands compatible batch catalogs. Entries can be multiple reports on the same object. Other batches have a single report or representative positions. Some reports concern fields, null results, or follow-up work.
- Orbits use two-body motion from posted elements. Barycentric and heliocentric elements share the same displayed origin at this scale. The GCT catalog omits timing for most paths, so they have no moving dot. Select them in Findings or enable all paths in the information menu. The sky view uses published coordinates, including the last available observation for GCT records with astrometry. A sky point does not track the simulation clock.
- The AI field detects named tools in report text and is not a verified model registry. For 2017 HT119 it also uses the team's public announcement. Check the linked source before attributing a particular version. Some authors have not disclosed the model.
- Search with / and reset with 0. Use Sol’s original controls to change the date or speed and watch missions. The gray layer can be hidden from the information menu.
