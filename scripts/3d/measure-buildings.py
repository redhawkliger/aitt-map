"""Measure the downloaded US Overture buildings: how many carry a height or a floor count, by metro area.

Metro areas are the Census Bureau's (CBSA boundaries, cb_2023_us_cbsa_500k.zip, free). A building is counted in
the metro area that holds the middle of its 0.01-degree grid cell (about 1 km), which is exact enough for shares.

Run: python -I scripts/3d/measure-buildings.py <overture-folder> <cbsa.zip> <out.json>
"""
import glob
import json
import os
import sys

import duckdb

SRC, CBSA, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
files = sorted(glob.glob(os.path.join(SRC, "*.parquet")))
buildings = [f.replace("\\", "/") for f in files if os.path.basename(f).startswith("building_") and not os.path.basename(f).startswith("building_part_")]
parts = [f.replace("\\", "/") for f in files if os.path.basename(f).startswith("building_part_")]
size = lambda fs: sum(os.path.getsize(f) for f in fs)

con = duckdb.connect()
con.sql("INSTALL spatial; LOAD spatial;")
q = lambda sql: con.sql(sql).fetchall()

con.sql(f"""
  CREATE TABLE cells AS
  SELECT floor((bbox.xmin + bbox.xmax) * 50)::INT AS ix, floor((bbox.ymin + bbox.ymax) * 50)::INT AS iy,
    count(*) AS n,
    count(height) AS with_height,
    count(*) FILTER (height IS NULL AND num_floors IS NOT NULL) AS floors_only,
    count(*) FILTER (height IS NULL AND num_floors IS NULL) AS neither,
    count(*) FILTER (has_parts) AS has_parts,
    count(*) FILTER (is_underground) AS underground,
    count(*) FILTER (height >= 35) AS tall
  FROM read_parquet({buildings})
  GROUP BY 1, 2
""")
con.sql(f"""
  CREATE TABLE cbsa AS SELECT NAME AS name, LSAD AS kind, geom
  FROM ST_Read('/vsizip/{CBSA.replace(chr(92), '/')}/cb_2023_us_cbsa_500k.shp')
""")
con.sql("""
  CREATE TABLE placed AS
  SELECT c.*, m.name, m.kind
  FROM cells c LEFT JOIN cbsa m ON ST_Contains(m.geom, ST_Point((c.ix + 0.5) / 100, (c.iy + 0.5) / 100))
""")
COLS = "sum(n)::BIGINT, sum(with_height)::BIGINT, sum(floors_only)::BIGINT, sum(neither)::BIGINT, sum(has_parts)::BIGINT, sum(tall)::BIGINT"
keys = ["buildings", "with_height", "floors_only", "neither", "has_parts", "tall_35m"]
row = lambda r: dict(zip(keys, r))

out = {
    "files": {"buildings": len(buildings), "building_bytes": size(buildings), "parts": len(parts), "part_bytes": size(parts)},
    "total": row(q(f"SELECT {COLS} FROM cells")[0]),
    "by_kind": {(k or "outside any metro or micro area"): row(r) for k, *r in q(f"SELECT kind, {COLS} FROM placed GROUP BY 1 ORDER BY 2 DESC")},
    "metros": [{"name": name, **row(r)} for name, *r in q(f"SELECT name, {COLS} FROM placed WHERE kind = 'M1' GROUP BY 1 ORDER BY 2 DESC")],
    "height_sources": q(f"""
      SELECT s.dataset, count(*)::BIGINT FROM (SELECT unnest(sources) AS s FROM read_parquet({buildings}) WHERE height IS NOT NULL)
      WHERE s.property LIKE '%height%' GROUP BY 1 ORDER BY 2 DESC LIMIT 12"""),
    "footprint_sources": q(f"""
      SELECT sources[1].dataset, count(*)::BIGINT FROM read_parquet({buildings}) GROUP BY 1 ORDER BY 2 DESC LIMIT 12"""),
    "types": q(f"SELECT subtype, count(*)::BIGINT FROM read_parquet({buildings}) GROUP BY 1 ORDER BY 2 DESC LIMIT 15"),
    "height_spread": q(f"""
      SELECT count(*) FILTER (height < 6)::BIGINT, count(*) FILTER (height >= 6 AND height < 12)::BIGINT,
        count(*) FILTER (height >= 12 AND height < 35)::BIGINT, count(*) FILTER (height >= 35 AND height < 100)::BIGINT,
        count(*) FILTER (height >= 100)::BIGINT, max(height) FROM read_parquet({buildings})""")[0],
    "parts": q(f"""
      SELECT count(*)::BIGINT, count(height)::BIGINT, count(*) FILTER (height IS NULL AND num_floors IS NOT NULL)::BIGINT,
        count(min_height)::BIGINT, count(*) FILTER (min_height IS NULL AND min_floor IS NOT NULL)::BIGINT
      FROM read_parquet({parts})""")[0],
}
with open(OUT, "w") as f:
    json.dump(out, f, indent=1)
t = out["total"]
print("buildings", t["buildings"], "with height %.1f%%" % (100 * t["with_height"] / t["buildings"]), "floors only %.1f%%" % (100 * t["floors_only"] / t["buildings"]))
for m in out["metros"][:12]:
    print(" ", m["name"], m["buildings"], "%.1f%%" % (100 * (m["with_height"] + m["floors_only"]) / m["buildings"]))
