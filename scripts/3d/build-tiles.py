"""Build the 3D buildings tile file (PMTiles) from the downloaded Overture buildings. Local only; nothing is uploaded.

Height rules (docs/3d-prd.md), applied here once so the map style reads two ready numbers per shape:
  top  = Overture height; else num_floors x 3 + 2 m; else 6 m      (rule = 1, 2 or 3)
  base = min_height; else min_floor x 3 m; else 0                   (building parts only)
  A building marked has_parts is left out: its parts are drawn instead. Underground shapes are left out.
Lidar: there is no separate lidar step. Overture's height already holds the USGS lidar heights where it has them.

Tiles: zoom 14 and 15, layer "building", values top, base, rule; each shape has a feature id (one per building). Zoom 15 is stretched for closer views.

Run: python -I scripts/3d/build-tiles.py <overture-folder> <out.pmtiles> [west,south,east,north]
     python -I scripts/3d/build-tiles.py --selftest
"""
import glob
import gzip
import json
import math
import os
import sys
import time

import duckdb

ZOOMS = (14, 15)
DEFAULT_M = 6
# Each shape carries a number (the tile feature id) so the map can turn one building see-through. It is made from the
# Overture id; the parts of one building share their building's number. 31 bits: the tile writer takes no more.
FID = "(hash({}) & 2147483647)::INTEGER"
RULES = f"""
  SELECT {FID.format('id')} AS fid, geometry, bbox,
    round(coalesce(height, num_floors * 3 + 2, {DEFAULT_M}), 1) AS top, 0.0 AS base,
    CASE WHEN height IS NOT NULL THEN 1 WHEN num_floors IS NOT NULL THEN 2 ELSE 3 END AS rule
  FROM b WHERE NOT coalesce(has_parts, false) AND NOT coalesce(is_underground, false)
  UNION ALL
  SELECT {FID.format('coalesce(building_id, id)')} AS fid, geometry, bbox,
    greatest(round(coalesce(height, num_floors * 3 + 2, {DEFAULT_M}), 1), round(coalesce(min_height, min_floor * 3, 0), 1) + 3) AS top,
    round(coalesce(min_height, min_floor * 3, 0), 1) AS base,
    CASE WHEN height IS NOT NULL THEN 1 WHEN num_floors IS NOT NULL THEN 2 ELSE 3 END AS rule
  FROM p WHERE NOT coalesce(is_underground, false)
"""


def selftest():
    con = duckdb.connect()
    con.sql("LOAD spatial")
    con.sql("""CREATE TABLE b AS SELECT * FROM (VALUES
      ('tower', 120.0, 30, false, false), ('floors', NULL, 4, false, false), ('plain', NULL, NULL, false, false),
      ('outline', 80.0, NULL, true, false), ('cellar', 5.0, NULL, false, true), ('flagless', 9.0, NULL, NULL, NULL)
    ) t(geometry, height, num_floors, has_parts, is_underground)""")
    con.sql("ALTER TABLE b ADD COLUMN id VARCHAR; UPDATE b SET id = geometry")
    con.sql("ALTER TABLE b ADD COLUMN bbox INT")
    con.sql("""CREATE TABLE p AS SELECT * FROM (VALUES
      ('podium', 20.0, NULL, NULL, NULL, false), ('upper', 80.0, NULL, 20.0, NULL, false), ('byfloor', NULL, 10, NULL, 4, false),
      ('floating', NULL, NULL, 30.0, NULL, false), ('basement', 3.0, NULL, NULL, NULL, true)
    ) t(geometry, height, num_floors, min_height, min_floor, is_underground)""")
    con.sql("ALTER TABLE p ADD COLUMN bbox INT")
    con.sql("ALTER TABLE p ADD COLUMN id VARCHAR; ALTER TABLE p ADD COLUMN building_id VARCHAR; UPDATE p SET id = geometry, building_id = CASE WHEN geometry IN ('podium', 'upper') THEN 'tower-x' END")
    got = {r[0]: r[1:] for r in con.sql(f"SELECT geometry, top, base, rule FROM ({RULES})").fetchall()}
    want = {"tower": (120, 0, 1), "floors": (14, 0, 2), "plain": (6, 0, 3), "flagless": (9, 0, 1),
            "podium": (20, 0, 1), "upper": (80, 20, 1), "byfloor": (32, 12, 2), "floating": (33, 30, 3)}
    assert got == want, (got, want)  # outline, cellar and basement are left out
    ids = dict(con.sql(f"SELECT geometry, fid FROM ({RULES})").fetchall())
    assert ids["podium"] == ids["upper"] and len(set(ids.values())) == len(ids) - 1 and all(0 <= v < 2 ** 31 for v in ids.values()), ids
    print("height rules: 8 checks pass; has_parts outline and underground shapes left out; parts of one building share its number")


if sys.argv[1] == "--selftest":
    selftest()
    sys.exit(0)

from pmtiles.tile import Compression, TileType, zxy_to_tileid  # noqa: E402
from pmtiles.writer import Writer  # noqa: E402

SRC, OUT = sys.argv[1], sys.argv[2]
files = sorted(glob.glob(os.path.join(SRC, "*.parquet")))
bfiles = [f.replace("\\", "/") for f in files if not os.path.basename(f).startswith("building_part_")]
pfiles = [f.replace("\\", "/") for f in files if os.path.basename(f).startswith("building_part_")]
box = [float(v) for v in sys.argv[3].split(",")] if len(sys.argv) > 3 else None
work = OUT + ".work"
os.makedirs(work, exist_ok=True)

con = duckdb.connect()
con.sql("LOAD spatial; SET preserve_insertion_order=false;")
con.sql(f"CREATE VIEW b AS SELECT * FROM read_parquet({bfiles})")
con.sql(f"CREATE VIEW p AS SELECT * FROM read_parquet({pfiles})")
con.sql(f"CREATE VIEW shapes AS {RULES}")
if box:
    w, s, e, n = box
else:
    w, e, s, n = con.sql("SELECT min(bbox.xmin), max(bbox.xmax), min(bbox.ymin), max(bbox.ymax) FROM b").fetchall()[0]
print("area", w, s, e, n, flush=True)

TX = lambda z: f"floor((lon + 180) / 360 * {2 ** z})::INT"
TY = lambda z: f"floor((1 - asinh(tan(radians(lat))) / pi()) / 2 * {2 ** z})::INT"
t0 = time.time()
STEP = 2.0  # degrees of longitude per pass, to keep memory small
for z in ZOOMS:
    x = math.floor(w / STEP) * STEP
    while x < e:
        dest = f"{work}/z{z}_{x:+08.2f}.parquet".replace("\\", "/")
        if not os.path.exists(dest):
            n2 = 2 ** z
            xa, xb = int((x + 180) / 360 * n2), int((x + STEP + 180) / 360 * n2)  # tile columns of this pass
            con.sql(f"""
              COPY (
                WITH s AS (
                  SELECT fid, geometry, top, base, rule,
                    {TX(z).replace('lon', 'bbox.xmin')} AS x0, {TX(z).replace('lon', 'bbox.xmax')} AS x1,
                    {TY(z).replace('lat', 'bbox.ymax')} AS y0, {TY(z).replace('lat', 'bbox.ymin')} AS y1
                  FROM shapes
                  WHERE bbox.xmax >= {x - 0.01} AND bbox.xmin < {x + STEP + 0.01} AND bbox.ymax >= {s} AND bbox.ymin < {n}
                    AND bbox.xmax >= {w} AND bbox.xmin < {e}
                ), t AS (
                  SELECT ST_Transform(geometry::GEOMETRY, 'EPSG:4326', 'EPSG:3857', always_xy := true) AS g, fid, top, base, rule,
                    unnest(range(x0, x1 + 1)) AS x, y0, y1 FROM s WHERE x1 - x0 < 8 AND y1 - y0 < 8
                ), u AS (
                  SELECT g, fid, top, base, rule, x, unnest(range(y0, y1 + 1)) AS y FROM t WHERE x >= {xa} AND x < {xb}
                ), m AS (
                  SELECT x, y, fid, top, base, rule, ST_AsMVTGeom(g, ST_Extent(ST_TileEnvelope({z}, x::INT, y::INT)), 4096, 64, true) AS geom FROM u
                )
                SELECT {z} AS z, x, y, ST_AsMVT({{'geom': geom, 'fid': fid, 'top': top, 'base': base, 'rule': rule}}, 'building', 4096, 'geom', 'fid') AS data
                FROM m WHERE geom IS NOT NULL GROUP BY x, y
              ) TO '{dest}.part' (FORMAT PARQUET, COMPRESSION ZSTD)
            """)
            os.replace(dest + ".part", dest)
            print(f"zoom {z} lon {x:+.0f} done, {round(time.time() - t0)} s", flush=True)
        x += STEP

con.create_function("tid", lambda z, x, y: zxy_to_tileid(z, x, y), ["INT", "INT", "INT"], "BIGINT")
tiles = f"read_parquet('{work.replace(chr(92), '/')}/z*.parquet')"
count, biggest = 0, 0
sizes = {z: 0 for z in ZOOMS}
with open(OUT, "wb") as f:
    wr = Writer(f)
    cur = con.execute(f"SELECT tid(z::INT, x::INT, y::INT) AS id, z, data FROM {tiles} ORDER BY id")
    while True:
        rows = cur.fetchmany(20000)
        if not rows:
            break
        for tid, z, data in rows:
            gz = gzip.compress(bytes(data), 6)
            wr.write_tile(tid, gz)
            count += 1
            sizes[z] += len(gz)
            biggest = max(biggest, len(gz))
    wr.finalize(
        {"tile_type": TileType.MVT, "tile_compression": Compression.GZIP, "min_zoom": ZOOMS[0], "max_zoom": ZOOMS[-1],
         "min_lon_e7": int(w * 1e7), "min_lat_e7": int(s * 1e7), "max_lon_e7": int(e * 1e7), "max_lat_e7": int(n * 1e7),
         "center_zoom": ZOOMS[-1], "center_lon_e7": int((w + e) / 2 * 1e7), "center_lat_e7": int((s + n) / 2 * 1e7)},
        {"name": "aitt 3D buildings", "attribution": "© Overture Maps Foundation, © OpenStreetMap contributors",
         "vector_layers": [{"id": "building", "minzoom": ZOOMS[0], "maxzoom": ZOOMS[-1], "fields": {"top": "Number", "base": "Number", "rule": "Number"}}]},
    )
info = {"file": OUT, "bytes": os.path.getsize(OUT), "tiles": count, "largest_tile_bytes": biggest, "bytes_by_zoom": sizes,
        "seconds": round(time.time() - t0), "area": [w, s, e, n]}
json.dump(info, open(OUT + ".json", "w"), indent=1)
print(json.dumps(info))
