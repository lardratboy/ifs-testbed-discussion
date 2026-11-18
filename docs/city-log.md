# The city: the build log (2026-11-17)

Asked for 2026-11-17: "let's build one more world type. I would like to build a city with different types of sky scrapers and buildings filled with rooms can be entered, maybe some parks and districts." No plan round first, as with the dungeon: this log says what was decided along the way, and §9 asks what to change.

Code: [../city-core.js](../city-core.js) (every decision), `'city'` in [../colours.js](../colours.js), world `city:<seed>` in [../stream-viewer.html](../stream-viewer.html) (`?world=city:1&depth=11`, D = 9 to 13). Tests: [../test/city-core.test.js](../test/city-core.test.js), a city tower climbed by the real walker in [../test/walk-core.test.js](../test/walk-core.test.js), a step in `streamSelftest` (pinned in `test/browser/stream.test.js`) and a case in `fileSelftest` (`test/browser/file.test.js`). Pictures: `images/stream-city-*.png` (`node test/browser/stream-shots.mjs docs/images city-`), and the second round's (§10: a river, a harbour, a railway and its station, a stadium, a cathedral) `images/stream-city2-*.png`.

![the opening view, D = 11](images/stream-city-opening.png)

## 1. What the world is

**Tiles and storeys.** A tile is 8 voxels a side, one level-3 node. A storey is one tile tall: a slab one voxel thick and seven of air over it, so a walker 4.5 tall (walk-core's) has room, and a voxel is about 0.4 m (a storey 3.2 m). The ground is layer ty = 0 (y 0…7), solid, with the road's asphalt as its top voxel. Everything else stands on ty = 1: sidewalks, lawns, plazas and every building's ground storey have their slab at y = 8. So the road is one voxel lower than the rest, and the curb is a step the walker takes.

**Blocks.** The city is NB × NB blocks of 32 tiles (256 voxels), NB = 2^(D − 8): 4 blocks at D = 9, 64 at D = 11, 1,024 at D = 13. A block has a road ring 2 tiles wide, so two blocks' rings make a street 32 voxels wide with its centre line on the block boundary. Inside that are a sidewalk ring 1 tile wide and a lot area of 26 × 26 tiles. The road has a dashed yellow centre line and zebra crossings next to each intersection. The sidewalks have a lamp every fourth tile and, outside downtown and the industrial blocks, a street tree between the lamps.

**Districts.** Every block gets a score: its squared distance from the centre, scaled to the city, plus noise. The blocks are ranked by it. The first 8% (at least one) are **downtown**, the next 22% **midtown**, then **residential** and the **suburb**. The outer blocks within about 41° of one direction are **industrial**. A **central park** of 2 × 2 blocks (2 × 1 in a city of 4 × 4) goes a quarter of the city out from the centre, on the opposite side from industry, and its inner streets are park too. About 7% of residential blocks become parks of their own, and a city of 2 × 2 blocks makes its last block a park.

**Lots.** Every lot touches its block's edge, so every building has a street front:

- downtown: the whole block, halves, quarters, or a half and two quarters;
- midtown: quarters, strips of three, or halves split unevenly;
- residential: a perimeter block, a ring of lots 9 deep round a garden courtyard, with a path 3 wide through the ring to the courtyard;
- suburb: the same ring, 7 deep, with narrower lots round a bigger shared garden;
- industrial: halves, quarters or the whole block, in paved yards with crates.

**Parks** have grass, a path ring and a cross through the middle, a plaza with a fountain where the paths cross, and a pond (an ellipse, sunk a voxel) in one quarter when there's room. They also have trees, about half of them big, a few bushes, and benches on the paths. One tree in nine is autumn orange.

## 2. Buildings

A building is **tiers** of storeys. Each tier is a rectangle (with its corners notched, for a cruciform tower) nested inside the one below: a podium, a shaft, setbacks. Its facade style, its storeys and its crown come from hashes of its lot.

| kind | where | storeys | shape | facade | crown |
|---|---|---|---|---|---|
| **tower** | downtown, lots ≥ 10 × 10 | 20 to 90 (D ≥ 11), skewed low | five shapes, below | by shape | spire, or flat with plant |
| **office** | midtown (60%), small downtown lots | 6 to 22 | one tier, or a setback at 70% | punched grid or ribbon | flat, AC units and vents |
| **apartment** | residential, midtown (40%) | 4 to 9 (midtown 6 to 14) | one tier | paired windows; shop fronts at street level in midtown | a water tank |
| **house** | suburb | 2 to 4 | one tier, abutting in rows | paired windows | a gable, its ridge along the longer side |
| **warehouse** | industrial | 2 to 3 | one tier, a hall | high clerestory windows, a loading door 2 wide | skylights |

The five **tower** shapes:

- **setback**, a deco tower: a podium, then a shaft set back a tile, then two more setbacks at 60% and 82% of its height, in stone or brick with punched windows, and a spire;
- **glass slab**: a podium and one straight shaft, glazed;
- **cruciform**: a podium and a shaft with its four corners notched, glazed or open, with a spire;
- **stepped**: three equal tiers, each set back a tile, with ribbon windows;
- **slender**: a podium and a shaft set back two tiles, an open curtain wall, and a tall spire.

On a whole downtown block, one time in four, there are **twin towers**: two of the same height and shape either side of a plaza with a fountain.

A tower's storeys are 20 + (max − 20)·a·max(¼, b), with a and b hashes in [0, 1]. Most towers are 25 to 50 storeys, and a few reach the top. The maximum is 70% of the world's height, 90 storeys at most: 42 at D = 9 and 87 at D = 10. The spire, the stair house and its roof go above.

## 3. Rooms that can be entered

**The stair core.** Every building has a core of 2 × 2 tiles in the middle of every tier, so its stairs run from the ground to a **stair house** on the roof. A gabled house's stairs stop at its top storey instead. The core's two lanes run along z. Storey s climbs one lane: on even storeys the −x lane, climbing +z, and on odd storeys the +x lane, climbing −z. A flight rises one voxel per voxel across, 8 in all, so the next storey's flight starts where this one ends: a switchback. A divider between the lanes keeps them apart, and there are landings at both ends. The slab is open over the flight below for headroom, except over that flight's last step, which is the next storey's floor.

**A storey's plan.** A storey's spaces are:

- the core;
- the corridor: the ring of tiles round the core and, on a long tier, a spine through it to a tile from each end;
- the rest, packed into rectangular rooms: up to 3 × 3 tiles in offices, 3 × 2 in flats, 2 × 2 in houses.

Then a **spanning tree of doors**, the dungeon's join on a small scale. Breadth first over the spaces from the corridor, each tree edge becomes a door on one tile edge the two spaces share (a hash picks which), and one in five other pairs gets a door too, for loops. Every room is reachable, and the code throws if one isn't.

Some storeys are **open**: the core and one space. These are a tower's or an office's lobby, every fourth office floor (an open-plan floor), and a warehouse's hall. On a hall's upper storeys only a mezzanine, the ring round the core, has a floor (§6).

The **ground storey** has the street door, in the middle of the front. A warehouse's is two tiles wide. The **first storey of each tier above a setback** has a door onto the terrace on each side it is set back.

**Walls stand between any two spaces, half on each side**: two voxels thick inside and one outside. That's what keeps a junction free of pinholes without corner posts. A tile's corner voxel is solid if either of its walls is. A diagonal gap would need two diagonal corner voxels solid and the other two empty, and that makes the four tiles round the point one space with a wall in it, which can't happen. Doors are 4 wide and 6 tall in the middle of a tile edge, so never at a corner.

**Windows** are open, except on glass towers, where they're glazed solid. Above the street they have a sill two voxels high and are four tall at most, so a walker can look out but can't step out: the step is one voxel, and the walker is 4.5 tall. Street-level shop fronts (towers, offices and midtown apartments) have a sill of one and an opening five tall, and can be walked through. A wall against another building (houses in a row, a perimeter block) has no windows.

**Furniture** stands in the middle 2 × 2 of a tile (desks, tables, plants, a warehouse's racks), or is one voxel high and walked over (beds, sofas). So there are always two voxels clear round it. A third of a room's tiles have something, never a tile with a door, and lobbies only the odd plant.

## 4. The DAG, and why a tower costs two storeys

The leaves are each tile's block, made once per code (`fromDense` on `tileMats`). A **code** is a 30-bit integer: a kind (room, core, roof, cap, spire, gable, ground, surface, tree) and its fields. A tile's voxels are a function of its code alone, so every tile with the same code is the same level-3 node. A D = 11 city uses 7,790 different tiles.

Above the leaves, `buildCity` goes top down in tile units, with three shortcuts:

1. **Above everything** in its columns (a pyramid of column tops): EMPTY.
2. **Periodic**: a storey's plan depends on its tier and its parity only (the lane alternates), apart from a tier's first storey (its doors) and a gabled house's top storey. So within each column's **band**, its tallest tier's storeys past the first, the codes repeat with period 2. The air over a street is a band too. A box of two storeys or more whose bottom is even is the same box at any height in its columns' bands, so it's memoized on (level, x, z) alone. A 90-storey shaft costs about what two storeys do.
3. Each tile's block once.

| D | blocks | buildings | rooms | plan ms | build ms | visits | memo hits | tiles | nodes | voxels |
|---|---|---|---|---|---|---|---|---|---|---|
| 9 | 4 | 14 | 4,811 | 4 | 52 | 28,489 | 952 | 2,446 | 3,525 | 5,423,681 |
| 10 | 16 | 100 | 12,918 | 6 | 63 | 100,145 | 2,522 | 4,373 | 7,582 | 18,798,314 |
| **11** | 64 | 410 | 53,781 | 12 | 110 | 401,873 | 10,940 | 7,790 | **23,906** | 75,925,676 |
| 12 | 256 | 1,709 | 232,043 | 32 | 254 | 1,661,513 | 46,297 | 11,166 | 82,567 | 313,451,464 |
| 13 | 1,024 | 7,050 | 956,748 | 70 | 913 | 6,687,009 | 182,922 | 13,532 | 298,400 | 1,267,933,532 |

Seed 1, Node on the M2 Max (`rooms` counts each room on each storey). The default is **D = 11**. The DAG is about a node per 3,000 voxels, against the dungeon's 20,000: a city has far more distinct storey layouts, and its blocks don't repeat.

**The colour** is the descriptor alone. Each chunk worker rebuilds the plan from `{ kind: 'city', D, seed }` (10 to 90 ms; the floor plans are made lazily, building by building, when first read), and a voxel's material is read off its tile:

- **buildings**: a palette by kind (stone, brick, render, siding, steel), coursed brick for the brick palettes, a glass tint that lightens with height on glass towers;
- **rooms**: floors and walls by a finish the code carries (carpet, wood planks, tiles, concrete);
- **the ground**: asphalt with its markings, paving with joints every 4 voxels, grass in clumps.

A coarse cell's centre may be air: inside a building's columns it takes the facade, under a tree the leaves, elsewhere the ground's top.

## 5. The viewer

World `city:<seed>` in the stream viewer, in the menu's "built" group. The depth is the depth menu (D = 9 to 13, 11 by default), and the seed is the seed control, which keeps the eye. It's built on the page's thread in ~0.12 s at D = 11 (0.9 s at D = 13), into a real store, so **both edit tools** work (break a wall, drop a world into a plaza) and so does **walking** (`C`). Occlusion queries are on by default, as in the caves, the kit and the dungeon. That isn't measured; down in a street, the buildings hide almost everything. The panel says what was built: blocks by district, buildings by kind, towers by shape, the tallest, the rooms, and what it cost.

The opening view is from outside the city's corner nearest its tallest tower, above the skyline's middle, looking at the tower. A file of the city opens anywhere, with its colour rebuilt from the descriptor (the shelf, `fileSelftest`).

| | |
|---|---|
| ![a downtown crossing](images/stream-city-street.png) | ![a lobby](images/stream-city-lobby.png) |
| a downtown crossing at walking height | the glass slab's lobby, its core and doors |
| ![an open office floor](images/stream-city-office.png) | ![a terrace](images/stream-city-terrace.png) |
| an open-plan floor, 20 storeys up (the ceiling is the floor above's underside, §9 Q4) | the setback tower's terrace, 44 storeys up |
| ![the park](images/stream-city-park.png) | ![the suburb](images/stream-city-suburb.png) |
| the central park, its pond, downtown behind | the suburb: gables, street trees, lamps, crossings |
| ![industry](images/stream-city-industrial.png) | ![D = 12](images/stream-city-d12.png) |
| warehouses and their skylights from an office roof | D = 12, 256 blocks |

## 6. What the walk test found

"Rooms can be entered" is held on foot. The test walker is stricter than walk-core's: 2 × 2 × 5 voxels, standing on floor, steps, paving, grass, roof and the like, and stepping a voxel up or down at most. It starts on the street round each building and must reach **every place to stand** inside or on top of it. Every room, core landing and roof tile must also have such a place at its floor. It found three real problems before any picture was taken:

1. **The far landing was a pocket.** The core had one door, onto the landing its storey's flight leaves from. The landing at the other end sits under the next storey's landing and beside the top of this storey's flight, so nothing could walk into it: (369, 17, 65) at D = 9. Real switchback cores have a door on each landing, and now so does this one.
2. **A bed cut off its room.** A bed four voxels wide in a room one tile wide left a voxel each side, and its pillow (one higher) faced the door. So the bed's top and the floor past it couldn't be reached, by the test's walker or by walk-core's 1.5-wide one. Beds are two wide now, which is the rule above: two voxels clear round anything.
3. **A warehouse's far landing opened onto air.** On a hall's upper storeys the void came right up to the core, so fix 1's second door led nowhere. The ring round the core keeps its floor now, as a **mezzanine** round the core.

And one bug the walk couldn't see:

4. **A pond on the road.** `h >> 1` of a 32-bit hash past 2^31 is negative, `h % 2` was then −1, a park's pond quarter was offset outside the park, and the pond landed on the road at the world's edge. The walk didn't mind, since water is stood on at the asphalt's height; the pictures showed it. Every shift of a hash is `>>>` now, `pick` coerces its hash to uint32 anyway, and a check holds that no water touches a road.

## 7. Tests

`test/city-core.test.js` (~45 s with its mutants):

- **The DAG is the voxels**: the D = 9 city built with every shortcut, walked back into a dense grid by Morton octants alone, equals `cityVoxel` at every voxel.
- **Every room can be entered**: the walk above, for every building at D = 9 and D = 10 (114 buildings: 71,197 room tiles, 3,644 core tiles, 5,968 roof tiles), and **closed above**: over every column's highest room or core tile there's a roof, a gable or the stair house's roof.
- **The streets join everything**: the same walker on the ground and first storeys of the whole D = 9 and D = 10 worlds, from a road, reaches every place to stand. Every outdoor tile has one, and no water touches a road.
- **No window can be stepped through**: above the street, every opening in an outside wall that isn't a door has a sill of two and is four tall at most, and a wall against another building has none.
- **The districts are there**: every district and every kind of building at D = 11, and every tower shape at D = 12. Towers average more than twice the other buildings' storeys.
- **The same everywhere**: golden prints of the plan for D = 9, 10 and 11, and the D = 9 DAG's nodes and voxels (3,525 and 5,423,681).
- **The colour** is the descriptor alone: every material has a colour, and the field is the same twice.
- **25 mutants** of city-core.js's text, each caught: a steep stair, no headroom, one door in the core, one door onto it, a door on one side, no tree of doors, a low door, a tall window, no street door, no terrace door, no stair house, no floor, a trunk filling its tile, a deep pond, windows on a party wall, shop fronts upstairs, the band from a tier's first storey, the band past its top, the roofs cut off, the divider across a landing, no road, furniture against the wall, a wide bed, no mezzanine, a signed shift. One mutant was dropped: a low tree crown can't block a walker, since crowns are drawn only in the layers above the street level.

`test/walk-core.test.js`: the **real walker** on the real D = 9 DAG goes from the corridor outside the tallest tower's core in at its door, up four storeys of switchback, out onto that storey's corridor, and back down, never inside.

Browser: `streamSelftest`'s step 10 builds D = 9 and holds it to Node's numbers, its panel, its link, both tools, occlusion queries and colour words, then seed 2 through the seed control, keeping the eye. `fileSelftest` keeps the city on the shelf, writes it to a file, opens it and draws the original's frame **byte for byte**, raster and ray.

## 8. Not done

- No lights. The dungeon's lights wait on the deferred-rendering talk, and so would street lamps and lit windows.
- No traffic or people. The roads and sidewalks are empty; actors could be cars and walkers (actors-log step 4).
- No elevators: the core is all stairs. A 90-storey climb on foot is 90 flights. Shift runs, and you can always fly.
- No interior doors to open: doorways are holes.
- ~~No bridges, rivers, rail or tunnels, and no landmarks (a stadium, a church, a station).~~ All but tunnels came in the second round (§10).

## 9. Questions

1. **Glass.** Glass towers are glazed solid. They read as glass from outside, but inside you see blue walls, not the city. Everything else has open windows. Should glass towers be open too? Should open windows be glazed?

[BPT: I'm fine with the glass towers being unable to see out from the opaque windows ]

2. **Size and default.** D = 11 (64 blocks, about 800 m across, 410 buildings) builds in ~0.12 s. D = 12 (256 blocks, 1,709 buildings) is ~0.3 s. Is 11 the right default?

[BPT: D=11 is good ]

3. **More kinds.** Which would you want next: landmarks (a stadium, a cathedral, a station), a river with bridges, an elevated railway, a harbour, a skyline of supertalls past 90 storeys (D ≥ 12 has the room)?

[BPT: yes on everything except the supertalls ]

4. **Ceilings.** A slab is one voxel, so a room's ceiling is the floor above seen from below: a patchwork of the finishes upstairs (the office shot). A two-voxel slab with a plaster underside would cost a voxel of headroom (storeys of 8 leave 7); a 9-voxel storey would break the tiles' alignment. Leave it?

[BPT: leave it ]

5. **Interiors.** Rooms are up to 3 × 3 tiles in offices and 3 × 2 in flats, and a third of their tiles are furnished. Bigger rooms, kitchens and bathrooms, or more furniture kinds?

[BPT: I think they are fine for now ]

6. **Getting up.** Should towers have an elevator, a shaft you rise in by holding a key, or is the stair plus flying enough?

[BPT: flying and stairs for now ]

## 10. The second round: more variety (2026-11-17)

§9's answers: glass stays opaque (Q1), D = 11 stays the default (Q2), ceilings and interiors stay as they are (Q4, Q5), and stairs and flying are enough (Q6). Q3 was "yes on everything except the supertalls": landmarks (a stadium, a cathedral, a station), a river with bridges, an elevated railway and a harbour. All of them are built, and all of them can be walked into.

![D = 11 from over the harbour](images/stream-city2-overview.png)

**D = 10 and up only.** A city of 2 × 2 blocks has no room for any of it, so D = 9 is the first round's city, to the voxel. Its pins (3,525 nodes, 5,423,681 voxels; seed 2's too) still hold in Node, in `streamSelftest` and in `fileSelftest`, and its golden print hasn't moved. D = 10 (4 × 4 blocks) has everything once: the river, a harbour of two blocks, the railway and its station, the stadium and the cathedral. That makes D = 10 mostly landmarks. It has one downtown block and no industry left, and §7's walks of every building now find their warehouse at D = 11.

### 10.1 Where things go

Everything is placed before the districts, in `districtsOf`, by integers and hashes as before:

- **The coast** is the side of the world nearest the industry's direction, so the harbour sits by the warehouses. When that direction is a diagonal, a hash picks between the two sides. The axis across the coast is called *ca*; the other axis is *la*.
- **The river** runs along *ca*, through one row of blocks next to the city's middle (a hash picks which of the two). Every block in the row is a river block. The one at the coast is the harbour's **mouth**.
- **The harbour** is the mouth and its neighbour along the coast, or both neighbours from 8 × 8 blocks.
- **The railway** runs along *la*, parallel to the coast, on the street between *ca*-blocks k − 1 and k (the middle, moved inland off the harbour's column). It runs from its station to the world's edge on the far side of the river, so it always crosses the river.
- **The station** takes the two blocks either side of that street, two blocks from the river. The street between them becomes the station's.
- **The central park** goes to the nearest place to where it went before that is free and doesn't hold the line's street inside it.
- **The cathedral** takes the free block just outside downtown (the old town), and **the stadium** one 60% of the way out (the residential ring).

The seeds put the coast on every side. Seeds 1 and 5 have it at +z, 2, 3 and 4 at −x, 6 and 8 at +x, and 7 at −z. The line runs along x or z and toward either end. `test/city-core.test.js` walks seeds 2, 6 and 7 as it walks seed 1.

### 10.2 The river and its bridges

| | |
|---|---|
| ![the river](images/stream-city2-river.png) | ![the viaduct over the river](images/stream-city2-viaduct.png) |
| the river from a bridge: promenades, railings, steps, gardens | the railway over a street, the river under it |

The river is a channel sunk into the ground layer. Its bed is at y 0…1 and its water at y 2…3, so you stand on it at 4, five below the street's slab. It is ten tiles wide, inside the river block's 26 tiles of lots, so the streets along it (the blocks' own rings) are embankments. Its middle moves by up to three tiles from street to street (a hash a street), smoothstepped between them (3n² − 2n³ in integers). So it bends, and at every street it runs square to it, and every bridge is straight.

- **Bridges.** Every street that crosses the river is a bridge. The road is on a deck two voxels thick (y 6…7, its markings kept), and the sidewalks are footways on the same deck, railed on the water side. There are two voxels of air between the deck and the water, so nothing walks under a bridge.
- **Banks.** A tile beside the water is a promenade (a gravel path, benches). The rest of the bank is garden with trees, a fifth of them big.
- **Railings.** Every surface tile in a river or harbour block gets a railing two voxels high (the walker's step is one) on each side over open water (`railings`). The railing opens four voxels wide where steps go down.
- **Steps.** Water is stood on, so the walk has to reach it. Bridges cut the river into a stretch a block, and each stretch has a flight of steps down from each bank, halfway along. They go a voxel a voxel, four wide, from the bank's slab to the water (`G_STAIR`).

### 10.3 The harbour

| | |
|---|---|
| ![the harbour](images/stream-city2-harbour.png) | ![a ship](images/stream-city2-ship.png) |
| tower cranes, container rows, a ship at its pier | a ship's bow, containers on deck |

In a harbour block, a is the tile toward the sea and b the tile along the coast.

- **The quay.** Past a = 12 is the quay: a strip of stone paving across the whole block (the cross streets end at it, a curb step up), railed on the water side. Past it is water out to the world's edge.
- **Piers and breakwaters.** Piers two tiles wide go out every eight tiles. Where the harbour stops at its flank (no harbour block beyond it), the cross street out to sea is a breakwater instead of water.
- **The yard.** Inland of the quay are rows of container stacks, one or two high, each 6 × 4 voxels in its tile, with aisles every fourth tile. Two **tower cranes** stand by the quay, their jibs out over the water.
- **Ships.** One or two ships are moored to the first and the last pier. A ship is 96 × 24 voxels, its hull from the water to a deck flush with the pier, so you walk aboard through a gangway in the gunwale. It has a wheelhouse at the stern with a funnel, containers on deck and a mast at the bow.
- **The mouth** is a river block up to the quay and the harbour's water after it.

### 10.4 The railway and the station

| | |
|---|---|
| ![the station](images/stream-city2-station.png) | ![the train hall](images/stream-city2-hall.png) |
| the terminus: a glass barrel vault, the headhouse, the clock tower | the train hall from a platform, toward the concourse |

**The viaduct** is two tiles across the line's street, one track a tile. Its deck's ballast is the slab of layer 3 (y = 24), with rails a voxel over it and a parapet two high at the outer edge. It stands on a girder at y 22…23 and on pillars two by four voxels on the road every fourth tile (on a bridge's deck over the river). At the world's edge it ends in a buffer. Street trees under it lose their crowns. You walk on it: between the rails, between the tracks, or on a rail.

**The station** is a terminus 26 tiles along the line and 10 across, its front away from the line:

- **The headhouse** has a lobby behind three doors, ticket halls each side, and a grand stair 32 wide climbing a voxel every two to the concourse (y = 25, the viaduct's height). A clock tower stands over the front.
- **The train hall** has the two tracks between two platforms, the platforms a step over the ballast with yellow edges. The tracks end at buffers, with a gap between them, so you can walk off the concourse onto the track. The windows are seven over the platforms. A glass barrel vault on iron ribs springs from the walls, closed at both ends by glass.
- **The end wall** is open where the line comes in, and the ballast runs through it onto the viaduct's.

So the way up to the railway is the station. The rest of its two blocks is forecourt, with gardens at the far sides.

### 10.5 The stadium and the cathedral

| | |
|---|---|
| ![the stadium](images/stream-city2-stadium.png) | ![the stands from the pitch](images/stream-city2-stands.png) |
| the stadium on its block, floodlights in the corners | from the pitch: the stands, a tunnel, the canopy |
| ![the cathedral](images/stream-city2-cathedral.png) | ![the nave](images/stream-city2-nave.png) |
| the cathedral from a neighbouring roof: the transept's rose window and door, the west towers | the nave: pews, the arcade, stained glass, the apse |

**The stadium** fills its block. Its pitch is 88 × 48 voxels at street level, with a running track round it. Round that are 20 rows of seats, each two deep and a voxel higher than the last, so walking up the bowl is walking up stairs, then a walkway and an outer wall. The rows follow the distance from the pitch's rectangle in half voxels, by an exact integer square root (`isqrt`), so the corners are round, and a step to a neighbouring voxel moves the distance by two half voxels at most. No row is ever two above its neighbour. Four tunnels, eight wide and six tall, go through the stands on the axes. A canopy covers the upper rows on posts at the wall, there are goals at the ends, and floodlight masts stand in the plaza's corners. The seats are red and blue by quarter, the pitch mown in stripes with its lines.

**The cathedral** fills its block too, its front on a side by hash:

- **The front:** two west towers with slate spires (to y = 172) and a narthex between them behind a pointed portal under a rose window.
- **The body:** the nave, 28 wide and 56 tall inside, between arcades of piers with pointed arches. An aisle each side under a lean-to roof, buttresses outside, stained glass in the aisle walls and the clerestory.
- **The transept** crosses it, with a door and a rose window in each end, under a crossing tower.
- **The apse** is a half circle with the altar.

The pews are a voxel high, two deep with two between, round a middle aisle. The floor is black and white marble, and it runs through every door: a wall's foot two thick that isn't stood on would cut the walk (§10.7).

### 10.6 How they're made: a voxel function in its own frame

A landmark, a ship or a crane is one function `(X, Y, Z) → material` in its own frame: X from its front, Z across, Y up from the street level's slab (a ship's hull reaches down into the ground layer). A new tile kind, `K_MARK`, holds which thing, the tile's place in it, the layer, the thing's front side and a flip. `markMats` undoes the frame for each tile's 512 voxels. So every tile is still a function of its code alone, and a landmark costs a leaf a tile like everything else. A ship's columns are taken over from the ground layer up, and a crane's from the layer over the street (its foot is a surface feature).

The railway is a tile kind of its own, `K_RAIL`: axis, side, a pillar, layer and the line's end. It isn't a mark, because it is periodic: a mark's tile would need its place along a line up to 1,024 tiles long.

**Cost.** Most of a landmark's tiles are the air over its lot and roofs: 84% of the cathedral's, 75% of the stadium's. `markCeil` is an upper bound on each column's highest voxel (held by the test against every voxel). With it, the build skips those tiles, and an empty tile is EMPTY without `fromDense`. That took D = 11's build from 0.37 s to 0.25 s. The first round's D = 11 was 0.11 s.

| D | buildings | plan ms | build ms | tiles | nodes | voxels | railway (voxels) | ships / cranes |
|---|---|---|---|---|---|---|---|---|
| 9 | 14 | 5 | 51 | 2,446 | 3,525 | 5,423,681 | none | none |
| 10 | 34 + 3 | 8 | 248 | 27,043 | 7,415 | 14,255,462 | 792 | 1 / 2 |
| **11** | 323 + 3 | 23 | 251 | 31,707 | **23,857** | 69,569,686 | 1,304 | 3 / 4 |
| 12 | 1,597 + 3 | 52 | 365 | 35,472 | 81,548 | 299,563,801 | 2,328 | 1 / 4 |
| 13 | 6,851 + 3 | 118 | 964 | 38,339 | 292,878 | 1,243,232,014 | 4,376 | 3 / 4 |

Seed 1, Node on the M2 Max; "+ 3" are the landmarks. D = 11 is a few nodes smaller than before (23,906): the river, the landmarks and the harbour took blocks of towers and flats, and cost less than they did. The colour is still the descriptor alone. The new materials (quay, railing, ballast, rail, platform, seat, pitch, ashlar, slate, stained glass, marble, hull, deck, container, crane, clock) are read in the thing's frame, for the pitch's lines, the seats' quarters, the platforms' edges, the hull's waterline, the funnel and the containers' colours.

### 10.7 What the tests hold

`test/city-core.test.js` (~2 min now, mostly its 42 mutants):

- **Walked, as everything else is.** The stand-in walker (2 × 2 × 5, a step of one) walks every landmark at D = 10 and D = 11 from the street. Every place to stand on it must be reached, and its walk must have stood on its own floors: the stadium's seats, pitch, track and walkway; the cathedral's marble; the station's marble, platforms, ballast and rails.
- **The ground walk** is 32 voxels tall now, tall enough for the viaduct's deck, and every railway tile must have somewhere on its deck reached. The only way up is the station, so this holds the stair, the concourse, the buffers' gap, the end wall's opening and the deck end to end. Every river stretch's water is stood on and reached by its steps.
- **No edge onto the water without a railing.** Wherever a surface at street level meets sunk water, the edge's voxels are solid two high, except over a flight of steps. The viaduct's outer edges are solid two over the deck.
- **The river, the bridges, the railway** by voxels: the river is sunk water at least 8 tiles wide on every row of its blocks from the inland edge to the harbour. A bridge carries the road over the river's whole width, and there is one a street. The deck is ballast on every tile from the world's edge into the station, and the station's track is the viaduct's.
- **The DAG is the voxels at D = 10:** every voxel of each landmark's, ship's and crane's box, the railway's columns and a million random ones, 18.5 million in all, read from the DAG by Morton octants alone.
- **The bound:** `markCeil` against every voxel of the three landmarks. A deliberately low bound was caught.
- **Every coast:** seeds 2, 6 and 7 walked as seed 1 is.
- **Goldens:** the plan prints for D = 10 and 11 moved (D = 9's didn't), and a print of the ground layer, the railway and the things, column by column.
- **17 new mutants**, each caught, run from D = 10. They cover the river's steps (gone, or too steep), the bridges (gone), a river too narrow, railings gone or shut over the steps, the station shut to the line, a gap in the viaduct, the viaduct a storey up, its parapet, the grand stair stopping short, the stadium's rows two high or its tunnels gone, the cathedral's doors too low, a ship with no gangway, a container stack or a crane's foot filling its tile.

`test/walk-core.test.js` puts the **real walker** on the real D = 10 DAG, never inside. It goes in at the station's front door, up the grand stair, between the buffers onto the track, out through the end wall and along the viaduct over the river to the world's edge (at y = 25 all the way). It goes into the stadium by a tunnel, across the pitch and up the stands to the walkway, in at the cathedral's portal and up the nave to the apse, down a river's steps to the water and back up, and from a pier aboard a ship.

The browser suites are unchanged (`streamSelftest` and `fileSelftest` pin D = 9, which didn't move) and pass. Pictures: `node test/browser/stream-shots.mjs docs/images city2-`.

### 10.8 Not done

- **No tunnels** (a road or a railway under the city). The stadium's tunnels are the only ones.
- **No trains, boats or cars.** The railway and the water are empty. Actors could run along the deck (actors-log step 4).
- **One of each landmark** at every size. D = 13 has 1,024 blocks and still one stadium.
- **The station's forecourt** is a wide empty plaza, with gardens at its far sides only.

## 11. Questions (second round)

1. **More than one of each.** Should bigger cities (D ≥ 12) get more landmarks: a second stadium, parish churches, more stations along a longer line, or a line that runs the whole city with the terminus in the middle?

[BPT: I think we will pause on adding more I have what I need now ]

2. **Trains and boats.** The deck and the water are empty. Should actors run trains along the viaduct and boats on the river and in the harbour (actors-log step 4)?

[BPT: I think we will pause on adding more I have what I need now ]

3. **The river's shape.** It is a canal: ten tiles wide, embanked, bending by up to three tiles between streets. Should it be wider, meander more, or have an island?

[BPT: I think we will pause on adding more I have what I need now ]

4. **The station's forecourt.** It is a wide empty plaza. Fill it with offices, a bus station or a market?

[BPT: I think we will pause on adding more I have what I need now ]

5. **D = 10.** It is now mostly landmarks (one downtown block, no industry). Should D = 10 keep everything, or leave out the stadium and the cathedral so it reads as a city?

[BPT: I think we will pause on adding more I have what I need now ]
