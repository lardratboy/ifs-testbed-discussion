#!/bin/sh
# The fixtures OpenVDB 14 writes (point data grids, and file format 225's
# half grids), with what it reads back from each: see openvdb-tool.cpp.
# Needs `brew install openvdb` (OpenVDB 14, Apache-2.0; a tool, not a part
# of vdb/). From the repo root:  sh vdb/test/make-ovdb-fixtures.sh
set -e
OUT=vdb/test/fixtures
BIN=${TMPDIR:-/tmp}/openvdb-tool
c++ -std=c++17 -O1 vdb/test/openvdb-tool.cpp -o "$BIN" -I/opt/homebrew/include -L/opt/homebrew/lib -lopenvdb -ltbb
"$BIN" write "$OUT"
for f in ovdb-points ovdb14-grids; do "$BIN" dump "$OUT/$f.vdb" | gzip -9n > "$OUT/$f.vdb.dump.json.gz"; done
# The zip and uncompressed files hold the same grids: one dump for both,
# and the two must agree with it (the "file" entry and each grid's
# file_compression, which names the compression, aside).
SAME='s/^{"file":"[^"]*"/{"file":"ovdb-points-small"/; s/"file_compression":"[^"]*",//g'
"$BIN" dump "$OUT/ovdb-points-zip.vdb" | sed "$SAME" > "$OUT/.zip.json"
"$BIN" dump "$OUT/ovdb-points-none.vdb" | sed "$SAME" > "$OUT/.none.json"
cmp "$OUT/.zip.json" "$OUT/.none.json"
gzip -9n < "$OUT/.zip.json" > "$OUT/ovdb-points-small.dump.json.gz"
rm "$OUT/.zip.json" "$OUT/.none.json"
"$BIN" uvec | shasum -a 256 | cut -d' ' -f1 > "$OUT/ovdb-uvec.sha256"
ls -l "$OUT"/ovdb*
