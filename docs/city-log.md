# The city: the build log (2026-11-17)

Asked for 2026-11-17: "let's build one more world type. I would like to build a city with different types of sky scrapers and buildings filled with rooms can be entered, maybe some parks and districts." No plan round first, as with the dungeon: this log says what was decided along the way, and §9 asks what to change.

Code: [../city-core.js](../city-core.js) (every decision), `'city'` in [../colours.js](../colours.js), world `city:<seed>` in [../stream-viewer.html](../stream-viewer.html) (`?world=city:1&depth=11`, D = 9 to 13). Tests: [../test/city-core.test.js](../test/city-core.test.js), a city tower climbed by the real walker in [../test/walk-core.test.js](../test/walk-core.test.js), a step in `streamSelftest` (pinned in `test/browser/stream.test.js`) and a case in `fileSelftest` (`test/browser/file.test.js`). Pictures: `images/stream-city-*.png` (`node test/browser/stream-shots.mjs docs/images city-`).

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
- No bridges, rivers, rail or tunnels, and no landmarks (a stadium, a church, a station).

## 9. Questions

1. **Glass.** Glass towers are glazed solid. They read as glass from outside, but inside you see blue walls, not the city. Everything else has open windows. Should glass towers be open too? Should open windows be glazed?
2. **Size and default.** D = 11 (64 blocks, about 800 m across, 410 buildings) builds in ~0.12 s. D = 12 (256 blocks, 1,709 buildings) is ~0.3 s. Is 11 the right default?
3. **More kinds.** Which would you want next: landmarks (a stadium, a cathedral, a station), a river with bridges, an elevated railway, a harbour, a skyline of supertalls past 90 storeys (D ≥ 12 has the room)?
4. **Ceilings.** A slab is one voxel, so a room's ceiling is the floor above seen from below: a patchwork of the finishes upstairs (the office shot). A two-voxel slab with a plaster underside would cost a voxel of headroom (storeys of 8 leave 7); a 9-voxel storey would break the tiles' alignment. Leave it?
5. **Interiors.** Rooms are up to 3 × 3 tiles in offices and 3 × 2 in flats, and a third of their tiles are furnished. Bigger rooms, kitchens and bathrooms, or more furniture kinds?
6. **Getting up.** Should towers have an elevator, a shaft you rise in by holding a key, or is the stair plus flying enough?
