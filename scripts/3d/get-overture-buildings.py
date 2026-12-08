"""Download the US part of the Overture buildings to the data folder.

Free public release, no account. Nothing is uploaded.
Area: the same outline as the US basemap (scripts/us-outline.geojson).
Output: one GeoParquet file per strip of the map, so a failed run can pick up where it stopped.

Run: python -I scripts/3d/get-overture-buildings.py <out-folder> [release]
"""
import json
import os
import sys
import time

import duckdb

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)

con = duckdb.connect()
con.sql("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET s3_region='us-west-2';")
con.sql("SET preserve_insertion_order=false; SET http_retries=8; SET http_timeout=120;")

release = sys.argv[2] if len(sys.argv) > 2 else con.sql(
    "SELECT latest FROM read_json('https://stac.overturemaps.org/catalog.json')").fetchall()[0][0]

outline = json.load(open(os.path.join(HERE, "..", "us-outline.geojson")))
NAMES = ["conus", "alaska", "aleutians-west", "hawaii", "puerto-rico"]

# Each outline part becomes one or more strips. The lower 48 states are cut into 4-degree strips.
strips = []
for name, poly in zip(NAMES, outline["coordinates"]):
    xs = [c[0] for c in poly[0]]
    ys = [c[1] for c in poly[0]]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    wkt = "POLYGON((" + ",".join(f"{c[0]} {c[1]}" for c in poly[0]) + "))"
    step = 4.0 if name == "conus" else 360.0
    x = x0
    while x < x1:
        nx = min(x + step, x1)
        strips.append((f"{name}_{x:+08.2f}", x, nx, y0, y1, wkt))
        x = nx

COMMON = """id, geometry, bbox, height, num_floors, num_floors_underground, min_height, min_floor,
  is_underground, roof_shape, roof_height, level,
  list_transform(sources, lambda s: {'property': s.property, 'dataset': s.dataset}) AS sources"""
KINDS = {
    "building_part": COMMON + ", building_id",  # small, so it goes first as a check
    "building": COMMON + ", subtype, class, has_parts",
}


def log(*a):
    line = time.strftime("%H:%M:%S ") + " ".join(str(x) for x in a)
    print(line, flush=True)
    with open(os.path.join(OUT, "download.log"), "a") as f:
        f.write(line + "\n")


log("release", release, "strips", len(strips))
with open(os.path.join(OUT, "release.json"), "w") as f:
    json.dump({"release": release, "source": "s3://overturemaps-us-west-2 (public)", "licence": "ODbL / CDLA Permissive 2.0, see Overture attribution"}, f)

for kind, cols in KINDS.items():
    src = f"s3://overturemaps-us-west-2/release/{release}/theme=buildings/type={kind}/*"
    for name, x0, x1, y0, y1, wkt in strips:
        dest = os.path.join(OUT, f"{kind}_{name}.parquet").replace("\\", "/")
        if os.path.exists(dest):
            continue
        t = time.time()
        for attempt in range(1, 4):
            try:
                con.sql(f"""
                  COPY (
                    SELECT {cols}
                    FROM read_parquet('{src}')
                    WHERE bbox.xmin >= {x0} AND bbox.xmin < {x1} AND bbox.ymin >= {y0} AND bbox.ymin < {y1}
                      AND bbox.xmax >= {x0} AND bbox.xmax < {x1 + 1} AND bbox.ymax >= {y0} AND bbox.ymax < {y1 + 1}
                      AND ST_Contains(ST_GeomFromText('{wkt}'), ST_Point((bbox.xmin + bbox.xmax) / 2, (bbox.ymin + bbox.ymax) / 2))
                  ) TO '{dest}.part' (FORMAT PARQUET, COMPRESSION ZSTD, ROW_GROUP_SIZE 200000)
                """)
                os.replace(dest + ".part", dest)
                n = con.sql(f"SELECT count(*) FROM read_parquet('{dest}')").fetchall()[0][0]
                log(kind, name, "rows", n, "MB", round(os.path.getsize(dest) / 1e6), "seconds", round(time.time() - t))
                break
            except Exception as e:  # network trouble: wait and try again
                log(kind, name, "attempt", attempt, "failed:", str(e)[:300])
                time.sleep(60 * attempt)
        else:
            log(kind, name, "GAVE UP")
log("done")
