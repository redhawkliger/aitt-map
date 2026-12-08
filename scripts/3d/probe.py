"""Look at the newest Overture buildings release without downloading it.

Prints the release name, the columns and the list of files with sizes.
Run: python -I scripts/3d/probe.py
"""
import duckdb

con = duckdb.connect()
con.sql("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET s3_region='us-west-2';")
latest = con.sql("SELECT latest FROM read_json('https://stac.overturemaps.org/catalog.json')").fetchall()[0][0]
print("release", latest)
for kind in ("building", "building_part"):
    base = f"s3://overturemaps-us-west-2/release/{latest}/theme=buildings/type={kind}/*"
    print(kind)
    for row in con.sql(f"DESCRIBE SELECT * FROM read_parquet('{base}')").fetchall():
        print("  ", row[0], row[1][:110])
    files = con.sql(
        f"SELECT file_name, sum(total_compressed_size) AS bytes, sum(num_values) FILTER (path_in_schema = 'id') AS n "
        f"FROM parquet_metadata('{base}') GROUP BY 1 ORDER BY 1"
    ).fetchall()
    print("  files", len(files), "GB", round(sum(f[1] for f in files) / 1e9, 1), "rows", sum(f[2] for f in files))
