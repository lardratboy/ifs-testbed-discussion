/* The second source of real OpenVDB files: Homebrew's OpenVDB 14 (Apache-2.0),
   used as a tool only, as Blender's pyopenvdb is by make-fixtures.py. No
   OpenVDB code goes into vdb/: this program links against the library to
   write fixtures and to say what the library reads back from them, and the
   tests hold vdb-core.js to that. (Asked 2026-11-24: "brew install openvdb",
   for point data grids, which pyopenvdb can read but not make.)

     c++ -std=c++17 -O1 vdb/test/openvdb-tool.cpp -o <scratch>/openvdb-tool \
         -I/opt/homebrew/include -L/opt/homebrew/lib -lopenvdb -ltbb
     <scratch>/openvdb-tool write vdb/test/fixtures      the files
     <scratch>/openvdb-tool dump <file.vdb>              its dump, JSON on stdout
     <scratch>/openvdb-tool uvec                         every uvec code's decode

   `make-ovdb-fixtures.sh` runs all three and gzips the dumps.

   The dump is make-fixtures.py's for volumes (every leaf voxel and its
   active bit, every tile that isn't inactive background and a count of
   those, the transform at four points, the metadata), so one test reads
   both. A point data grid adds its leaves' offsets and every point: its
   voxel-space position as OpenVDB decodes it, its index-space and world
   positions, every attribute's values through an AttributeHandle, and its
   groups. */
#include <openvdb/openvdb.h>
#include <openvdb/io/File.h>
#include <openvdb/points/PointDataGrid.h>
#include <openvdb/points/PointConversion.h>
#include <openvdb/points/PointAttribute.h>
#include <openvdb/points/PointGroup.h>
#include <openvdb/points/AttributeArrayString.h>
#include <openvdb/tools/PointIndexGrid.h>
#include <openvdb/tools/LevelSetSphere.h>
#include <openvdb/math/QuantizedUnitVec.h>
#include <cstdio>
#include <cstring>
#include <random>
#include <sstream>
#include <string>
#include <vector>

using namespace openvdb;
using namespace openvdb::points;

/* ---- JSON and base64 ------------------------------------------------------------ */
static std::string b64(const void* data, size_t n){
  static const char* A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const unsigned char* p = static_cast<const unsigned char*>(data);
  std::string out;
  out.reserve((n + 2) / 3 * 4);
  for (size_t i = 0; i < n; i += 3){
    unsigned v = p[i] << 16 | (i + 1 < n ? p[i + 1] << 8 : 0) | (i + 2 < n ? p[i + 2] : 0);
    out += A[v >> 18 & 63]; out += A[v >> 12 & 63];
    out += i + 1 < n ? A[v >> 6 & 63] : '=';
    out += i + 2 < n ? A[v & 63] : '=';
  }
  return out;
}
static std::string jstr(const std::string& s){
  std::string o = "\"";
  for (char c : s){
    if (c == '"' || c == '\\'){ o += '\\'; o += c; }
    else if ((unsigned char)c < 0x20){ char b[8]; std::snprintf(b, 8, "\\u%04x", c); o += b; }
    else o += c;
  }
  return o + "\"";
}
static std::string num(double v){
  if (std::isnan(v)) return "null";
  char b[40]; std::snprintf(b, 40, "%.17g", v); return b;
}
static std::string vec(const Vec3d& v){ return "[" + num(v[0]) + "," + num(v[1]) + "," + num(v[2]) + "]"; }

/* Metadata the way make-fixtures.py kept it: numbers, strings, bools and vectors. */
static std::string metaJson(const MetaMap& m, bool asStrings){
  std::string o = "{";
  bool first = true;
  for (auto it = m.beginMeta(); it != m.endMeta(); ++it){
    const Metadata& v = *it->second;
    std::string val, t = v.typeName();
    if (asStrings) val = jstr(v.str());
    else if (t == "string") val = jstr(static_cast<const StringMetadata&>(v).value());
    else if (t == "bool") val = static_cast<const BoolMetadata&>(v).value() ? "true" : "false";
    else if (t == "int32") val = num(static_cast<const Int32Metadata&>(v).value());
    else if (t == "int64") val = num(double(static_cast<const Int64Metadata&>(v).value()));
    else if (t == "float") val = num(static_cast<const FloatMetadata&>(v).value());
    else if (t == "double") val = num(static_cast<const DoubleMetadata&>(v).value());
    else if (t == "vec3i"){ auto x = static_cast<const Vec3IMetadata&>(v).value(); val = vec(Vec3d(x[0], x[1], x[2])); }
    else if (t == "vec3s"){ auto x = static_cast<const Vec3SMetadata&>(v).value(); val = vec(Vec3d(x[0], x[1], x[2])); }
    else if (t == "vec3d") val = vec(static_cast<const Vec3DMetadata&>(v).value());
    else continue;
    o += (first ? "" : ",") + jstr(it->first) + ":" + val;
    first = false;
  }
  return o + "}";
}

static std::string common(const GridBase& g){
  const math::Transform& T = g.constTransform();
  std::string o = "\"name\":" + jstr(g.getName()) + ",\"type\":" + jstr(g.type()) +
    ",\"class\":" + jstr(GridBase::gridClassToString(g.getGridClass())) + ",\"half\":" + (g.saveFloatAsHalf() ? "true" : "false") +
    ",\"voxelSize\":" + vec(T.voxelSize()) + ",\"indexToWorld\":[";
  const Vec3d P[4] = { Vec3d(0, 0, 0), Vec3d(1, 0, 0), Vec3d(0, 1, 0), Vec3d(0, 0, 1) };
  for (int i = 0; i < 4; i++) o += (i ? "," : "") + vec(T.indexToWorld(P[i]));
  o += "],\"meta\":" + metaJson(g, false);
  return o;
}

/* ---- a volume grid ---------------------------------------------------------------- */
template <typename T> struct Comps { static const int n = 1; static double at(const T& v, int){ return double(v); } };
template <typename T> struct Comps<math::Vec3<T>> { static const int n = 3; static double at(const math::Vec3<T>& v, int k){ return double(v[k]); } };
template <> struct Comps<ValueMask> { static const int n = 1; static double at(const ValueMask&, int){ return 1; } };
template <> struct Comps<math::half> { static const int n = 1; static double at(const math::half& v, int){ return double(float(v)); } };

template <typename GridT>
static std::string dumpVolume(const GridT& g, const char* valueType, bool wide){
  using V = typename GridT::ValueType;
  const int n = Comps<V>::n;
  const V bg = g.background();
  std::string o = "{" + common(g) + ",\"valueType\":" + jstr(valueType) + ",\"background\":[";
  for (int k = 0; k < n; k++) o += (k ? "," : "") + num(Comps<V>::at(bg, k));
  o += "],\"activeVoxels\":" + num(double(g.activeVoxelCount())) + ",\"leafCount\":" + num(double(g.tree().leafCount())) + ",\"tiles\":[";
  long quiet = 0;
  bool first = true;
  for (auto it = g.cbeginValueAll(); it; ++it){
    if (it.getDepth() >= 3) continue;
    const V v = *it;
    bool same = true;
    for (int k = 0; k < n; k++) if (!(Comps<V>::at(v, k) == Comps<V>::at(bg, k))) same = false;
    if (!it.isValueOn() && same){ quiet++; continue; }
    CoordBBox b; it.getBoundingBox(b);
    o += std::string(first ? "" : ",") + "{\"depth\":" + num(it.getDepth()) + ",\"min\":" + vec(b.min().asVec3d()) + ",\"max\":" + vec(b.max().asVec3d()) +
      ",\"active\":" + (it.isValueOn() ? "true" : "false") + ",\"value\":[";
    for (int k = 0; k < n; k++) o += (k ? "," : "") + num(Comps<V>::at(v, k));
    o += "]}";
    first = false;
  }
  o += "],\"quietTiles\":" + num(double(quiet)) + ",\"valueBytes\":" + (wide ? "8" : "4") + ",\"leaves\":[";
  first = true;
  for (auto L = g.tree().cbeginLeaf(); L; ++L){
    unsigned char bits[64] = { 0 };
    std::vector<float> f; std::vector<double> d;
    for (Index i = 0; i < 512; i++){
      if (L->isValueOn(i)) bits[i >> 3] |= 1 << (i & 7);
      // A mask leaf's values are its active bits.
      if constexpr (std::is_same_v<V, ValueMask>){ f.push_back(L->isValueOn(i) ? 1.f : 0.f); continue; }
      else {
        const V v = L->getValue(i);
        for (int k = 0; k < n; k++) wide ? d.push_back(Comps<V>::at(v, k)) : f.push_back(float(Comps<V>::at(v, k)));
      }
    }
    o += std::string(first ? "" : ",") + "{\"origin\":" + vec(L->origin().asVec3d()) + ",\"active\":\"" + b64(bits, 64) + "\",\"values\":\"" +
      (wide ? b64(d.data(), d.size() * 8) : b64(f.data(), f.size() * 4)) + "\"}";
    first = false;
  }
  return o + "]}";
}

/* ---- a point data grid ------------------------------------------------------------------ */
template <typename T> static void pushValues(const AttributeArray& a, Index count, Index stride, std::vector<double>& out){
  AttributeHandle<T> h(a);
  for (Index i = 0; i < count; i++) for (Index m = 0; m < stride; m++){
    const T v = h.get(i, m);
    for (int k = 0; k < Comps<T>::n; k++) out.push_back(Comps<T>::at(v, k));
  }
}
static std::string dumpPoints(const PointDataGrid& g){
  std::string o = "{" + common(g) + ",\"valueType\":\"points\",\"activeVoxels\":" + num(double(g.activeVoxelCount())) +
    ",\"leafCount\":" + num(double(g.tree().leafCount()));
  auto L0 = g.tree().cbeginLeaf();
  if (!L0) return o + ",\"leaves\":[],\"attributes\":[],\"groups\":[]}";
  const AttributeSet::Descriptor& desc = L0->attributeSet().descriptor();
  // Attributes in their descriptor's order, the order their arrays are written in.
  std::vector<std::string> names(desc.size());
  for (const auto& kv : desc.map()) names[kv.second] = kv.first;
  o += ",\"descriptorMeta\":" + metaJson(desc.getMetadata(), true) + ",\"attributes\":[";
  std::vector<std::vector<double>> vals(desc.size());
  std::vector<std::vector<std::string>> strs(desc.size());
  std::vector<double> voxelPos, worldPos;
  std::vector<std::vector<unsigned char>> groups;
  std::vector<std::string> gnames;
  for (const auto& kv : desc.groupMap()) gnames.push_back(kv.first);
  groups.resize(gnames.size());
  const math::Transform& T = g.constTransform();
  std::string leaves = "";
  bool firstLeaf = true;
  long total = 0;
  for (auto L = g.tree().cbeginLeaf(); L; ++L){
    unsigned char bits[64] = { 0 };
    uint32_t off[512];
    for (Index i = 0; i < 512; i++){ if (L->isValueOn(i)) bits[i >> 3] |= 1 << (i & 7); off[i] = uint32_t(L->getValue(i)); }
    leaves += std::string(firstLeaf ? "" : ",") + "{\"origin\":" + vec(L->origin().asVec3d()) + ",\"active\":\"" + b64(bits, 64) + "\",\"offsets\":\"" + b64(off, sizeof off) + "\"}";
    firstLeaf = false;
    const Index count = off[511];
    const AttributeSet& set = L->attributeSet();
    const AttributeArray& P = *set.getConst("P");
    AttributeHandle<Vec3f> ph(P);
    std::vector<Vec3d> here(count);
    for (Index i = 0; i < 512; i++){
      const Index a = i ? off[i - 1] : 0, b = off[i];
      const Coord c = L->offsetToGlobalCoord(i);
      for (Index p = a; p < b; p++){
        const Vec3f v = ph.get(p);
        const Vec3d ix = c.asVec3d() + Vec3d(v), w = T.indexToWorld(ix);
        voxelPos.insert(voxelPos.end(), { double(v[0]), double(v[1]), double(v[2]) });
        worldPos.insert(worldPos.end(), { w[0], w[1], w[2] });
      }
    }
    for (size_t a = 0; a < desc.size(); a++){
      const AttributeArray& A = *set.getConst(a);
      const NamePair& t = A.type();
      const Index stride = A.stride();
      if (isString(A)){
        StringAttributeHandle h(A, set.descriptor().getMetadata());
        for (Index i = 0; i < count; i++) strs[a].push_back(h.get(i));
      }
      else if (isGroup(A)){
        AttributeHandle<GroupType, GroupCodec> h(A);
        for (Index i = 0; i < count; i++) vals[a].push_back(double(h.get(i)));
      }
      else if (t.first == "float") pushValues<float>(A, count, stride, vals[a]);
      else if (t.first == "double") pushValues<double>(A, count, stride, vals[a]);
      else if (t.first == "int32") pushValues<int32_t>(A, count, stride, vals[a]);
      else if (t.first == "int64") pushValues<int64_t>(A, count, stride, vals[a]);
      else if (t.first == "int16") pushValues<int16_t>(A, count, stride, vals[a]);
      else if (t.first == "uint8") pushValues<uint8_t>(A, count, stride, vals[a]);
      else if (t.first == "vec3s") pushValues<Vec3f>(A, count, stride, vals[a]);
      else if (t.first == "vec3d") pushValues<Vec3d>(A, count, stride, vals[a]);
      else if (t.first == "vec3i") pushValues<Vec3i>(A, count, stride, vals[a]);
      else { std::fprintf(stderr, "a type the dump doesn't know: %s %s\n", t.first.c_str(), t.second.c_str()); std::exit(1); }
    }
    for (size_t k = 0; k < gnames.size(); k++){
      GroupHandle h = L->groupHandle(gnames[k]);
      for (Index i = 0; i < count; i++) groups[k].push_back(h.get(i) ? 1 : 0);
    }
    total += count;
  }
  for (size_t a = 0; a < desc.size(); a++){
    const AttributeArray& A = *L0->attributeSet().getConst(a);
    o += std::string(a ? "," : "") + "{\"name\":" + jstr(names[a]) + ",\"valueType\":" + jstr(A.type().first) + ",\"codec\":" + jstr(A.type().second) +
      ",\"stride\":" + num(A.stride()) + ",\"uniform\":" + (A.isUniform() ? "true" : "false");
    if (!strs[a].empty() || isString(A)){
      o += ",\"strings\":[";
      for (size_t i = 0; i < strs[a].size(); i++) o += (i ? "," : "") + jstr(strs[a][i]);
      o += "]}";
      continue;
    }
    // Each at its own width: float32 for what OpenVDB decodes to float32, int32 for ints.
    const std::string& vt = A.type().first;
    const bool f64 = vt == "double" || vt == "vec3d" || vt == "int64", i32 = vt == "int32" || vt == "vec3i" || vt == "int16" || vt == "uint8" || isGroup(A);
    o += std::string(",\"width\":\"") + (f64 ? "f64" : i32 ? "i32" : "f32") + "\",\"values\":\"";
    if (f64) o += b64(vals[a].data(), vals[a].size() * 8);
    else if (i32){ std::vector<int32_t> v(vals[a].begin(), vals[a].end()); o += b64(v.data(), v.size() * 4); }
    else { std::vector<float> v(vals[a].begin(), vals[a].end()); o += b64(v.data(), v.size() * 4); }
    o += "\"}";
  }
  o += "],\"groups\":[";
  for (size_t k = 0; k < gnames.size(); k++) o += (k ? "," : "") + std::string("{\"name\":") + jstr(gnames[k]) + ",\"members\":\"" + b64(groups[k].data(), groups[k].size()) + "\"}";
  // Voxel-space positions as OpenVDB decodes them (float32); world positions
  // (ijk + p through the transform, in double) only for the smaller grids.
  std::vector<float> vp(voxelPos.begin(), voxelPos.end());
  o += "],\"points\":" + num(double(total)) + ",\"voxelPositions\":\"" + b64(vp.data(), vp.size() * 4) + "\"";
  if (total <= 20000) o += ",\"worldPositions\":\"" + b64(worldPos.data(), worldPos.size() * 8) + "\"";
  o += ",\"leaves\":[" + leaves + "]}";
  return o;
}

static int dump(const char* path){
  io::File f(path);
  f.open();
  std::string o = "{\"file\":" + jstr(path) + ",\"fileVersion\":" + num(f.fileVersion()) +
    ",\"library\":[" + num(f.libraryVersion().first) + "," + num(f.libraryVersion().second) + "],\"meta\":" + metaJson(*f.getMetadata(), true) + ",\"grids\":[";
  GridPtrVecPtr grids = f.getGrids();
  bool first = true;
  for (const GridBase::Ptr& g : *grids){
    std::string s;
    if (auto p = gridPtrCast<PointDataGrid>(g)) s = dumpPoints(*p);
    else if (auto p = gridPtrCast<FloatGrid>(g)) s = dumpVolume(*p, "float", false);
    else if (auto p = gridPtrCast<HalfGrid>(g)) s = dumpVolume(*p, "half", false);
    else if (auto p = gridPtrCast<DoubleGrid>(g)) s = dumpVolume(*p, "double", !p->saveFloatAsHalf());
    else if (auto p = gridPtrCast<Int32Grid>(g)) s = dumpVolume(*p, "int32", false);
    else if (auto p = gridPtrCast<Int64Grid>(g)) s = dumpVolume(*p, "int64", true);
    else if (auto p = gridPtrCast<BoolGrid>(g)) s = dumpVolume(*p, "bool", false);
    else if (auto p = gridPtrCast<MaskGrid>(g)) s = dumpVolume(*p, "mask", false);
    else if (auto p = gridPtrCast<Vec3SGrid>(g)) s = dumpVolume(*p, "vec3s", false);
    else if (auto p = gridPtrCast<Vec3DGrid>(g)) s = dumpVolume(*p, "vec3d", !p->saveFloatAsHalf());
    else { std::fprintf(stderr, "a grid type the dump doesn't know: %s\n", g->type().c_str()); return 1; }
    o += (first ? "" : ",") + s;
    first = false;
  }
  std::fputs((o + "]}\n").c_str(), stdout);
  return 0;
}

/* ---- the fixtures ------------------------------------------------------------------------ */
using Rng = std::mt19937;
static float uni(Rng& r){ return std::uniform_real_distribution<float>(0.f, 1.f)(r); }

struct Cloud { std::vector<Vec3R> P; };

/* A point data grid from world positions, positions stored by `Codec`. */
template <typename Codec>
static std::pair<PointDataGrid::Ptr, tools::PointIndexGrid::Ptr> grid(const std::vector<Vec3R>& P, const math::Transform::Ptr& xf, const char* name){
  PointAttributeVector<Vec3R> wrap(P);
  auto idx = tools::createPointIndexGrid<tools::PointIndexGrid>(wrap, *xf);
  auto g = createPointDataGrid<Codec, PointDataGrid>(*idx, wrap, *xf);
  g->setName(name);
  return { g, idx };
}
template <typename V, typename C = NullCodec>
static void attr(PointDataGrid& g, const tools::PointIndexGrid& idx, const char* name, const std::vector<V>& data, Index stride = 1){
  appendAttribute(g.tree(), name, TypedAttributeArray<V, C>::attributeType(), stride);
  populateAttribute(g.tree(), idx.tree(), name, PointAttributeVector<V>(data, stride), stride);
}

static GridPtrVec pointGrids(bool big){
  GridPtrVec out;
  Rng r(11);
  // 1. "cloud": a lumpy shell and a core at voxel 0.25, across leaf
  //    boundaries and below zero; every kind of attribute.
  {
    std::vector<Vec3R> P;
    for (int i = 0; i < 4000; i++){
      const float u = uni(r) * 2 - 1, t = uni(r) * 6.2831853f, s = std::sqrt(1 - u * u);
      const float rad = i % 5 ? 3.0f + 0.4f * std::sin(5 * t) : 1.2f * std::cbrt(uni(r));
      P.push_back(Vec3R(rad * s * std::cos(t) - 0.6, rad * u + 1.0, rad * s * std::sin(t) + 0.3));
    }
    auto xf = math::Transform::createLinearTransform(0.25);
    auto [g, idx] = grid<FixedPointCodec<false>>(P, xf, "cloud");
    const size_t n = P.size();
    std::vector<Vec3f> cd(n), N(n); std::vector<float> ps(n), alpha(n), w(3 * n); std::vector<int32_t> id(n);
    std::vector<std::string> nm(n); std::vector<short> top(n), odd(n);
    for (size_t i = 0; i < n; i++){
      cd[i] = Vec3f(float(P[i][0] + 4) / 8, float(P[i][1] + 3) / 8, 0.25f + 0.5f * uni(r));
      N[i] = Vec3f(float(P[i][0] + 0.6), float(P[i][1] - 1.0), float(P[i][2] - 0.3)); if (N[i].length() > 0) N[i].normalize(); else N[i] = Vec3f(0, 1, 0);
      ps[i] = 0.05f + 0.1f * uni(r); alpha[i] = uni(r); id[i] = int32_t(i * 7 - 1000);
      for (int k = 0; k < 3; k++) w[3 * i + k] = float(k) - float(i % 13) * 0.5f;
      nm[i] = i % 3 ? (i % 3 == 1 ? "left" : "right") : "";
      top[i] = P[i][1] > 1.0; odd[i] = i & 1;
    }
    attr<Vec3f, TruncateCodec>(*g, *idx, "Cd", cd);
    attr<Vec3f, UnitVecCodec>(*g, *idx, "N", N);
    attr<float>(*g, *idx, "pscale", ps);
    attr<float, FixedPointCodec<true, UnitRange>>(*g, *idx, "Alpha", alpha);
    attr<int32_t>(*g, *idx, "id", id);
    attr<float>(*g, *idx, "w", w, 3);
    appendAttribute<float>(g->tree(), "density", 0.75f);                // a uniform array: one value
    appendAttribute(g->tree(), "name", StringAttributeArray::attributeType());
    populateAttribute(g->tree(), idx->tree(), "name", PointAttributeVector<std::string>(nm));
    appendGroup(g->tree(), "top"); setGroup(g->tree(), idx->tree(), top, "top");
    appendGroup(g->tree(), "odd"); setGroup(g->tree(), idx->tree(), odd, "odd");
    g->insertMeta("creator", StringMetadata("vdb/test/openvdb-tool.cpp"));
    out.push_back(g);
  }
  // 2. "plain": positions as plain floats, a scale-translate map, colour at 16-bit fixed point.
  {
    std::vector<Vec3R> P;
    for (int i = 0; i < 600; i++) P.push_back(Vec3R(uni(r) * 9 - 2, uni(r) * 5, uni(r) * 7 - 30));
    auto xf = math::Transform::createLinearTransform(0.5); xf->postTranslate(Vec3d(0.25, -0.5, 1.125));
    auto [g, idx] = grid<NullCodec>(P, xf, "plain");
    std::vector<Vec3f> cd(P.size());
    for (size_t i = 0; i < P.size(); i++) cd[i] = Vec3f(uni(r), uni(r), uni(r));
    attr<Vec3f, FixedPointCodec<false, UnitRange>>(*g, *idx, "Cd", cd);
    out.push_back(g);
  }
  // 3. "byte": positions at 8-bit fixed point, turned by an affine map; doubles and int64s.
  {
    std::vector<Vec3R> P;
    for (int i = 0; i < 500; i++) P.push_back(Vec3R(uni(r) * 4, uni(r) * 4, uni(r) * 4));
    const double a = 0.6, s = 0.3;
    Mat4d M(s * std::cos(a), 0.0, -s * std::sin(a), 0.0, 0.0, s, 0.0, 0.0, s * std::sin(a), 0.0, s * std::cos(a), 0.0, 2.0, 1.0, -3.0, 1.0);
    auto xf = math::Transform::createLinearTransform(M);
    auto [g, idx] = grid<FixedPointCodec<true>>(P, xf, "byte");
    std::vector<Vec3d> vel(P.size()); std::vector<int64_t> big(P.size()); std::vector<double> heat(P.size());
    for (size_t i = 0; i < P.size(); i++){ vel[i] = Vec3d(uni(r) - 0.5, uni(r), -uni(r)); big[i] = int64_t(i) * 1000000007LL - 3; heat[i] = uni(r) * 1000.0; }
    attr<Vec3d>(*g, *idx, "v", vel);
    attr<int64_t>(*g, *idx, "big", big);
    attr<double>(*g, *idx, "temperature", heat);
    out.push_back(g);
  }
  // 4. "half": positions as halves, many points in few voxels (a voxel holds up to 120).
  {
    std::vector<Vec3R> P;
    for (int i = 0; i < 3000; i++){ const int c = i % 25; P.push_back(Vec3R(c % 5 + uni(r) * 0.999, c / 5 + uni(r) * 0.999, 0.5 + uni(r) * 0.25)); }
    auto xf = math::Transform::createLinearTransform(1.0);
    auto [g, idx] = grid<TruncateCodec>(P, xf, "half");
    out.push_back(g);
  }
  // 5. "few": 24 points in one leaf, so an int32 attribute is 96 bytes in
  //    all, a page Blosc pads to 128 before compressing (StreamCompression).
  {
    std::vector<Vec3R> P; std::vector<int32_t> id;
    for (int i = 0; i < 24; i++){ P.push_back(Vec3R(1 + (i % 4) * 0.5, 2 + (i / 4 % 3) * 0.5, 3 + (i / 12) * 0.5)); id.push_back(i / 6); }
    auto xf = math::Transform::createLinearTransform(0.5);
    auto [g, idx] = grid<FixedPointCodec<false>>(P, xf, "few");
    attr<int32_t>(*g, *idx, "id", id);
    out.push_back(g);
  }
  // 6. "big": enough points that an attribute's paged stream takes several
  //    1 MB pages: 100,000 positions as plain floats are 1.2 MB. On an
  //    eighth-voxel lattice at a voxel of 1/8, exact in binary, so Blosc and
  //    gzip shrink them and the dump.
  if (big){
    std::vector<Vec3R> P; std::vector<int32_t> id;
    for (int i = 0; i < 100000; i++){
      const int x = i % 80, y = (i / 80) % 40, z = i / 3200;
      P.push_back(Vec3R((x + (i % 7) / 8.0 - 0.375) * 0.125, (y + (i % 5) / 8.0 - 0.25) * 0.125, (z + (i % 3) / 8.0 - 0.125) * 0.125));
      id.push_back(i);
    }
    auto xf = math::Transform::createLinearTransform(0.125);
    auto [g, idx] = grid<NullCodec>(P, xf, "big");
    attr<int32_t>(*g, *idx, "id", id);
    out.push_back(g);
  }
  return out;
}

static GridPtrVec volumeGrids(){
  GridPtrVec out;
  auto ls = tools::createLevelSetSphere<FloatGrid>(6.0f, Vec3f(1, 2, 3), 0.5f, 3.0f);
  ls->setName("sphere");
  out.push_back(ls);
  // OpenVDB 13's half grid (file format 225), its values two bytes.
  auto h = HalfGrid::create(math::half(0.0f));
  h->setName("halfgrid"); h->setGridClass(GRID_FOG_VOLUME);
  auto acc = h->getAccessor();
  Rng r(5);
  for (int x = -3; x < 13; x++) for (int y = 0; y < 9; y++) for (int z = -5; z < 4; z++)
    if ((x + y + z) % 3) acc.setValue(Coord(x, y, z), math::half(uni(r) * 4 - 1));
  h->tree().addTile(1, Coord(64, 0, 0), math::half(0.5f), true);
  out.push_back(h);
  auto fh = ls->deepCopy(); fh->setName("sphere_saved_half"); fh->setSaveFloatAsHalf(true);
  out.push_back(fh);
  auto v = Vec3SGrid::create(Vec3f(0)); v->setName("Cd");
  auto va = v->getAccessor();
  for (int x = 0; x < 10; x++) for (int y = 0; y < 10; y++) for (int z = 0; z < 10; z++) va.setValue(Coord(x, y, z), Vec3f(x / 10.f, y / 10.f, uni(r)));
  out.push_back(v);
  auto m = MaskGrid::create(); m->setName("mask");
  for (int i = 0; i < 300; i++) m->tree().setValueOn(Coord(int(uni(r) * 40) - 20, int(uni(r) * 20), int(uni(r) * 30)));
  out.push_back(m);
  return out;
}

static void write(const std::string& dir){
  {
    io::File f(dir + "/ovdb-points.vdb");            // OpenVDB's default: Blosc and active-mask
    f.write(pointGrids(true));
    f.close();
  }
  for (auto [name, comp] : { std::pair<const char*, uint32_t>{ "ovdb-points-zip.vdb", io::COMPRESS_ZIP | io::COMPRESS_ACTIVE_MASK },
                             std::pair<const char*, uint32_t>{ "ovdb-points-none.vdb", io::COMPRESS_NONE } }){
    io::File f(dir + "/" + name);
    f.setCompression(comp);
    f.write(pointGrids(false));
    f.close();
  }
  {
    io::File f(dir + "/ovdb14-grids.vdb");
    MetaMap meta; meta.insertMeta("creator", StringMetadata("vdb/test/openvdb-tool.cpp"));
    f.write(volumeGrids(), meta);
    f.close();
  }
}

/* Every unit-vector code as OpenVDB unpacks it: 65,536 × 3 float32, raw. */
static int uvec(){
  for (uint32_t c = 0; c < 65536; c++){
    const Vec3s v = math::QuantizedUnitVec::unpack(uint16_t(c));
    std::fwrite(v.asPointer(), 4, 3, stdout);
  }
  return 0;
}

int main(int argc, char** argv){
  initialize();
  const std::string cmd = argc > 1 ? argv[1] : "";
  if (cmd == "write" && argc == 3){ write(argv[2]); return 0; }
  if (cmd == "dump" && argc == 3) return dump(argv[2]);
  if (cmd == "uvec") return uvec();
  std::fprintf(stderr, "usage: openvdb-tool write <dir> | dump <file.vdb> | uvec\n");
  return 2;
}
