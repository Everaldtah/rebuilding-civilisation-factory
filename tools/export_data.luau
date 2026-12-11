--!nocheck
-- Exports the source game's data (Rebuilding Civilisation, the Roblox game) to JSON for the Factory Edition.
-- READ-ONLY on the source repo: it only requires the Defs modules and reads a few server files as text.
--
-- Run through the npm wrapper (it finds lune.exe and the source repo):   npm run export-data
-- or by hand from the rc-factory root:
--   <source>/tools/lune.exe run tools/export_data.luau <require path to Defs, relative to tools/> <source root> <out dir> [commit]
--
-- Rules (data/SCHEMA.md documents every file):
--   * field names are exactly the Luau field names; arrays stay arrays (Luau 1..n), maps become objects
--   * functions are dropped (every dropped path is listed in data/_meta.json)
--   * index tables that only alias records of a list in the same module (byId, byIdx, byDisc, byDesign,
--     Planets.<id>, ...) are dropped; rebuild them from the list (src/data/index.ts does)
--   * empty tables: {} for the map-valued keys in MAP_KEYS, [] otherwise
--   * Roblox values (Vector3, Color3, EnumItem, CFrame) would be converted ({x,y,z} / "rrggbb" / "Enum.X.Y");
--     the Defs create none at load time (Voyages builds Vector3s only inside functions)
--   * NaN / inf become null (none occur today)
--   * object keys are sorted, numbers use the shortest round-trip form: re-running gives byte-identical files
local fs = require("@lune/fs")
local process = require("@lune/process")
local luau = require("@lune/luau")

assert(process.args[1] and process.args[2], "run through `npm run export-data` (it passes the source paths)")
local REQ = process.args[1]
local SRC_ROOT = process.args[2]
local OUT = process.args[3] or "data"
local COMMIT = process.args[4] or "unknown"

local DEFS = REQ .. "Defs/"

------------------------------------------------------------------------------------------------ JSON encoder
local MAP_KEYS = {
	out = true, ins = true, unlocks = true, mods = true, items = true, passive = true, perks = true,
	facilities = true, regionMult = true, discBonus = true, rewards = true, requires = true, needs = true,
	byId = true, prog = true, recipeTech = true, packOfDisc = true, packTechs = true, children = true,
	ICON = true, DPACK = true, nextOf = true, trackFirst = true, ROBUX_PRODUCTS = true, stores = true,
	cost = true, shop = true, give = true, take = true, price = true, ammo = true, caps = true, mult = true,
}

local live = {} -- the expansion modules as loaded (filled below; moduleData compares against live.Planets)
local meta = { dropped = {}, aliases = {}, empty = {}, converted = {}, nonfinite = {} }
local currentFile = ""

local function note(kind: string, path: string)
	meta[kind][currentFile] = meta[kind][currentFile] or {}
	table.insert(meta[kind][currentFile], path)
end

local function esc(s: string): string
	s = s:gsub('[%c"\\]', function(c)
		if c == '"' then return '\\"' end
		if c == "\\" then return "\\\\" end
		if c == "\n" then return "\\n" end
		if c == "\r" then return "\\r" end
		if c == "\t" then return "\\t" end
		return string.format("\\u%04x", string.byte(c))
	end)
	return '"' .. s .. '"'
end

local function num(v: number, path: string): string
	if v ~= v or v == math.huge or v == -math.huge then
		note("nonfinite", path)
		return "null"
	end
	if v == math.floor(v) and math.abs(v) < 2 ^ 53 then return string.format("%d", v) end
	for p = 1, 17 do
		local s = string.format("%." .. p .. "g", v)
		if tonumber(s) == v then return s end
	end
	return string.format("%.17g", v)
end

local function isArray(t: any): boolean
	local n = #t
	if n == 0 then return false end
	local c = 0
	for k in t do
		c += 1
		if type(k) ~= "number" or k < 1 or k > n or k ~= math.floor(k) then return false end
	end
	return c == n
end

local function convertRoblox(v: any, path: string): any
	local ty = typeof(v)
	note("converted", path .. " (" .. ty .. ")")
	if ty == "vector" or ty == "Vector3" then return { x = v.X or v.x, y = v.Y or v.y, z = v.Z or v.z } end
	if ty == "Vector2" then return { x = v.X, y = v.Y } end
	if ty == "Color3" then
		return string.format("%02x%02x%02x", math.floor(v.R * 255 + 0.5), math.floor(v.G * 255 + 0.5), math.floor(v.B * 255 + 0.5))
	end
	if ty == "EnumItem" then return tostring(v) end
	if ty == "CFrame" then return { v:GetComponents() } end
	return tostring(v)
end

local function encode(v: any, path: string, key: string?, ind: string, stack: { [any]: boolean }): string?
	local t = type(v)
	if t == "nil" then return "null" end
	if t == "boolean" then return v and "true" or "false" end
	if t == "number" then return num(v, path) end
	if t == "string" then return esc(v) end
	if t == "function" or t == "thread" then
		note("dropped", path .. " (" .. t .. ")")
		return nil
	end
	if t ~= "table" then
		return encode(convertRoblox(v, path), path, key, ind, stack)
	end
	if stack[v] then
		note("dropped", path .. " (cycle)")
		return nil
	end
	stack[v] = true
	local inner = ind .. "  "
	local out
	if next(v) == nil then
		local asMap = key ~= nil and MAP_KEYS[key] == true
		note("empty", path .. (asMap and " {}" or " []"))
		out = asMap and "{}" or "[]"
	elseif isArray(v) then
		local parts = {}
		for i = 1, #v do
			local s = encode(v[i], path .. "[" .. (i - 1) .. "]", nil, inner, stack)
			table.insert(parts, s or "null")
		end
		-- short arrays of scalars stay on one line
		local flat = true
		local len = 0
		for _, s in parts do
			len += #s
			if string.find(s, "\n") or string.sub(s, 1, 1) == "{" then flat = false end
		end
		if flat and len < 100 then
			out = "[" .. table.concat(parts, ", ") .. "]"
		else
			out = "[\n" .. inner .. table.concat(parts, ",\n" .. inner) .. "\n" .. ind .. "]"
		end
	else
		local keys = {}
		for k in v do table.insert(keys, k) end
		table.sort(keys, function(a, b)
			local ta, tb = type(a), type(b)
			if ta ~= tb then return ta < tb end
			return a < b
		end)
		local parts = {}
		for _, k in keys do
			local ks = type(k) == "number" and num(k, path) or tostring(k)
			local s = encode(v[k], path .. "." .. ks, ks, inner, stack)
			if s then table.insert(parts, esc(ks) .. ": " .. s) end
		end
		if #parts == 0 then
			out = "{}"
		else
			local len = 0
			local flat = true
			for _, s in parts do
				len += #s
				if string.find(s, "\n") then flat = false end
			end
			if flat and len < 90 then
				out = "{ " .. table.concat(parts, ", ") .. " }"
			else
				out = "{\n" .. inner .. table.concat(parts, ",\n" .. inner) .. "\n" .. ind .. "}"
			end
		end
	end
	stack[v] = nil
	return out
end

------------------------------------------------------------------------------------------------ helpers
local function deepcopy(v: any, seen: { [any]: any }?): any
	if type(v) ~= "table" then return v end
	local s = seen or {}
	if s[v] then return s[v] end
	local c = {}
	s[v] = c
	for k, x in v do c[deepcopy(k, s)] = deepcopy(x, s) end
	return c
end

-- A module's top level without functions and without index tables that alias records of its own arrays.
local function moduleData(m: any, label: string): any
	local refs = {}
	for _, v in m do
		if type(v) == "table" and isArray(v) then
			for _, e in v do
				if type(e) == "table" then refs[e] = true end
			end
		end
	end
	local out = {}
	for k, v in m do
		if type(v) == "table" and v == live.Planets and label ~= "Planets" then
			note("aliases", label .. "." .. tostring(k) .. " (the Planets module: planets.json)")
		elseif type(v) == "function" then
			note("dropped", label .. "." .. tostring(k) .. " (function)")
		elseif type(v) == "table" and not isArray(v) and refs[v] then
			note("aliases", label .. "." .. tostring(k) .. " (record of a list)")
		elseif type(v) == "table" and not isArray(v) and next(v) ~= nil then
			local all = true
			for _, e in v do
				if not (type(e) == "table" and refs[e]) then all = false break end
			end
			if all then note("aliases", label .. "." .. tostring(k) .. " (index of a list)") else out[k] = v end
		else
			out[k] = v
		end
	end
	return out
end

local written = {}
local function M(m: any, label: string): () -> any
	return function() return moduleData(m, label) end
end
-- value may be a thunk, so notes made while building it (moduleData) are filed under this file
local function write(name: string, value: any, from: string)
	currentFile = name
	if type(value) == "function" then value = value() end
	local s = encode(value, name, nil, "", {})
	fs.writeFile(OUT .. "/" .. name, (s or "null") .. "\n")
	local count = nil
	if type(value) == "table" then
		if isArray(value) then
			count = #value
		elseif type(value.list) == "table" then
			count = #value.list
		end
	end
	table.insert(written, { file = name, from = from, count = count, bytes = #(s or "") })
end

-- A Luau table literal assigned in a source file (server modules need Roblox to load, so read them as text).
local function literal(file: string, pattern: string): any
	local src = fs.readFile(SRC_ROOT .. "/" .. file)
	local text = src:match(pattern)
	assert(text, "could not find " .. pattern .. " in " .. file)
	return luau.load("return " .. text, { debugName = file })()
end

------------------------------------------------------------------------------------------------ load
-- Expansion modules first, copied before the base modules append (and adjust) them, so space_*.json are the
-- files as authored. The merged + derived lists are in buildings/items/recipes/techs/story/characters.json.
local SPACE = { "SpaceBuildings", "SpaceItems", "SpaceRecipes", "SpaceTechs", "Planets", "Machines", "SuitModules",
	"Bosses", "Projects", "SpaceCharacters", "SpaceStory", "Voyages" }
local raw = {}

for _, n in SPACE do
	live[n] = require(DEFS .. "Space/" .. n)
	raw[n] = deepcopy(live[n])
end

local Config = require(REQ .. "Config")
local Items = require(DEFS .. "Items")
local Buildings = require(DEFS .. "Buildings")
local Recipes = require(DEFS .. "Recipes")
local Techs = require(DEFS .. "Techs")
local SciencePacks = require(DEFS .. "SciencePacks")
local Regions = require(DEFS .. "Regions")
local Story = require(DEFS .. "Story")
local Characters = require(DEFS .. "Characters")
local Difficulty = require(DEFS .. "Difficulty")
local Guide = require(DEFS .. "Guide")

fs.writeDir(OUT)

------------------------------------------------------------------------------------------------ base game
write("buildings.json", Buildings.list, "Defs/Buildings.luau Buildings.list (base + SpaceBuildings + Machines.buildings, base wins)")
write("items.json", Items.list, "Defs/Items.luau Items.list (base + SpaceItems + Machines/SuitModules/Fleet items + discipline packs; idx = position)")
write("recipes.json", Recipes.list, "Defs/Recipes.luau Recipes.list (base + SpaceRecipes + Machines/SuitModules/Fleet + discipline packs; name filled)")
write("techs.json", M(Techs, "Techs"), "Defs/Techs.luau (after SpaceTechs/Machines/SuitModules/Fleet append, discipline packs, implied prerequisites)")
write("sciencepacks.json", M(SciencePacks, "SciencePacks"), "Defs/SciencePacks.luau")
write("regions.json", M(Regions, "Regions"), "Defs/Regions.luau")
write("story.json", M(Story, "Story"), "Defs/Story.luau (base + SpaceStory chapters)")
write("characters.json", M(Characters, "Characters"), "Defs/Characters.luau (base + SpaceCharacters)")
write("difficulty.json", M(Difficulty, "Difficulty"), "Defs/Difficulty.luau")
do -- the Guide's data + what its functions compute (Guide.lines: hand-written + generated walkthroughs per kit)
	currentFile = "guide.json"
	local guide = moduleData(Guide, "Guide")
	local D = { Items = Items, Recipes = Recipes, Buildings = Buildings, Techs = Techs }
	guide.LINES = deepcopy(Guide.lines(D))
	-- tables that live in the client (Client/UI/Guide.luau), read as text: where raws grow, panel keys
	guide.SOURCE = literal("src/ReplicatedStorage/Client/UI/Guide.luau", "local SOURCE%s*=%s*(%b{})")
	guide.PANEL_KEY = literal("src/ReplicatedStorage/Client/UI/Guide.luau", "local PANEL_KEY%s*=%s*(%b{})")
	write("guide.json", guide, "Defs/Guide.luau (+ LINES = Guide.lines evaluated; SOURCE / PANEL_KEY read as text from Client/UI/Guide.luau)")
end

-- Config + engine constants that live in server code (read as text, never executed in Roblox)
local config = deepcopy(Config)
config._source = {
	NODE_ITEM = literal("src/ServerScriptService/Server/WorldGen.luau", "W%.NODE_ITEM%s*=%s*(%b{})"),
	NODE_AMOUNT = literal("src/ServerScriptService/Server/WorldGen.luau", "local AMOUNT%s*=%s*(%b{})"),
	NODE_TOOL = literal("src/ServerScriptService/Server/Services/World.luau", "local TOOL%s*=%s*(%b{})"),
	NODE_VERB = literal("src/ServerScriptService/Server/Services/World.luau", "local VERB%s*=%s*(%b{})"),
	MODIFIER_KEYS = literal("src/ReplicatedStorage/Shared/Modifiers.luau", "Modifiers%.KEYS%s*=%s*(%b{})"),
	FACTORY_DIRS = literal("src/ServerScriptService/Server/Services/Factory.luau", "local DIRS%s*=%s*(%b{})"),
	FACTORY_BELTISH = literal("src/ServerScriptService/Server/Services/Factory.luau", "local BELTISH%s*=%s*(%b{})"),
}
write("config.json", config, "Shared/Config.luau + _source (WorldGen NODE_ITEM/AMOUNT, World TOOL/VERB, Modifiers.KEYS, Factory DIRS/BELTISH, read as text)")

------------------------------------------------------------------------------------------------ expansion (as authored)
write("space_buildings.json", raw.SpaceBuildings, "Defs/Space/SpaceBuildings.luau (raw list)")
write("space_items.json", raw.SpaceItems, "Defs/Space/SpaceItems.luau (raw list)")
write("space_recipes.json", raw.SpaceRecipes, "Defs/Space/SpaceRecipes.luau (raw list)")
write("space_techs.json", M(raw.SpaceTechs, "SpaceTechs"), "Defs/Space/SpaceTechs.luau (raw, before Techs adds implied prerequisites)")
write("space_characters.json", M(raw.SpaceCharacters, "SpaceCharacters"), "Defs/Space/SpaceCharacters.luau (raw)")
write("space_story.json", M(raw.SpaceStory, "SpaceStory"), "Defs/Space/SpaceStory.luau (raw)")
write("machines.json", M(raw.Machines, "Machines"), "Defs/Space/Machines.luau (raw: mechs, vehicles, turrets)")
write("suit_modules.json", M(raw.SuitModules, "SuitModules"), "Defs/Space/SuitModules.luau (raw)")
write("bosses.json", M(raw.Bosses, "Bosses"), "Defs/Space/Bosses.luau")
write("projects.json", M(raw.Projects, "Projects"), "Defs/Space/Projects.luau")
write("voyages.json", M(raw.Voyages, "Voyages"), "Defs/Space/Voyages.luau (data only; lane/nav/rocket are functions)")

-- Sailing (Defs/Voyage + Shared/SeaMask + Defs/MapSites; the Lodestar's hull numbers read as text from Shared/ShipLooks)
do
	local Voyage = require(DEFS .. "Voyage")
	local MapSites = require(DEFS .. "MapSites")
	local Mask = Voyage.SeaMask
	-- the game's land per mask cell after the lane carving and the region zones (Voyage.gameLand): '#' land, '.' sea
	local rows = {}
	if Mask then
		for r = 1, Mask.H do
			local line = table.create(Mask.W)
			for c = 1, Mask.W do line[c] = if Voyage.gameLand(c, r) then "#" else "." end
			rows[r] = table.concat(line)
		end
	end
	local lanes = {}
	for _, l in Voyage.LANES do
		local pts = {}
		for _, p in l.pts do table.insert(pts, { x = p.x, z = p.z, name = p.name, port = p.port }) end
		table.insert(lanes, { id = l.id, a = l.a, b = l.b, name = l.name, len = l.len, pts = pts })
	end
	local spec = literal("src/ReplicatedStorage/Shared/ShipLooks.luau", "ShipLooks%.SPEC%s*=%s*(%b{})")
	write("sea.json", {
		NEAR = Voyage.NEAR, OWN = Voyage.OWN, LANE_W = Voyage.LANE_W, MARGIN = Voyage.MARGIN,
		BOUNDS = Voyage.BOUNDS, PORTS = Voyage.PORTS, PORT_NOTES = Voyage.PORT_NOTES, LANES = lanes,
		mask = if Mask then { SOURCE = Mask.SOURCE, LICENCE = Mask.LICENCE, RES = Mask.RES, LON_W = Mask.LON_W,
			LAT_N = Mask.LAT_N, W = Mask.W, H = Mask.H, rows = rows } else nil,
		ship = spec,
		sites = { KINGDOM = MapSites.KINGDOM, list = MapSites.list },
	}, "Defs/Voyage.luau (ports, resolved lanes, bounds) + Shared/SeaMask.luau (game land after lane carving, Voyage.gameLand) + Defs/MapSites.luau + Shared/ShipLooks.luau SPEC (text)")
end

do -- planets + what its functions compute, for every pair of worlds
	local P = live.Planets
	currentFile = "planets.json"
	local planets = moduleData(raw.Planets, "Planets")
	local ids = {}
	for id in P.HOME do table.insert(ids, id) end
	for _, p in P.list do table.insert(ids, p.id) end
	table.sort(ids)
	local travel, tier, grav = {}, {}, {}
	for _, a in ids do
		travel[a], tier[a] = {}, {}
		grav[a] = P.gravityOf(a)
		for _, b in ids do
			travel[a][b] = P.travel(a, b)
			tier[a][b] = P.routeTier(a, b)
		end
	end
	planets._derived = { worlds = ids, travel = travel, routeTier = tier, gravityOf = grav }
	write("planets.json", planets, "Defs/Space/Planets.luau (+ _derived: travel/routeTier/gravityOf evaluated for every world pair)")
end

------------------------------------------------------------------------------------------------ cinematics (dialogue)
-- Defs/Cinematics + CinematicsSpace build Vector3 / Color3 values while loading, so they load with lune's roblox
-- datatypes (as the source's tools/cine_check.luau does). Only what a 2D story presentation needs is written: each
-- cutscene's title, arc and its text beats in order (say / caption / title), plus the speaker names and arc names.
local cinematicsCount = 0
do
	currentFile = "cinematics.json"
	local roblox = require("@lune/roblox")
	local env: any = {}
	for k, v in roblox :: any do env[k] = v end
	env.Vector3, env.Color3, env.CFrame = roblox.Vector3, roblox.Color3, roblox.CFrame
	env.warn = function(...) print("warn:", ...) end
	local defsDir = SRC_ROOT .. "/src/ReplicatedStorage/Shared/Defs/"
	local cineSrc = fs.readFile(defsDir .. "Cinematics.luau"):gsub("\r\n", "\n")
	local spaceSrc = fs.readFile(defsDir .. "CinematicsSpace.luau"):gsub("\r\n", "\n")
	local spaceMod = {}
	function spaceMod:IsA(c) return c == "ModuleScript" end
	local parent = {}
	function parent:FindFirstChild(n) return if n == "CinematicsSpace" then spaceMod else nil end
	function parent:WaitForChild(n) return parent:FindFirstChild(n) end
	env.script = { Parent = parent }
	env.require = function(m)
		assert(m == spaceMod, "export_data: unexpected require in Cinematics")
		return luau.load(spaceSrc, { debugName = "CinematicsSpace", environment = env })()
	end
	local Cinematics = luau.load(cineSrc, { debugName = "Cinematics", environment = env })()
	local function beats(steps: any, out: { any })
		for _, s in steps or {} do
			if type(s) == "table" then
				if s.k == "say" then
					table.insert(out, { k = "say", s = s.s, t = s.t, e = s.e })
				elseif s.k == "caption" then
					table.insert(out, { k = "caption", t = s.t })
				elseif s.k == "title" then
					table.insert(out, { k = "title", t = s.t, sub = s.sub })
				elseif s.k == "par" then
					for _, tr in s.tracks or {} do beats(tr, out) end
				elseif s.k == "bg" then
					beats(s.steps, out)
				end
			end
		end
	end
	local list = {}
	for _, id in Cinematics.ORDER do
		local c = Cinematics.byId[id]
		local b = {}
		beats(c.steps, b)
		table.insert(list, { id = c.id, title = c.title, arc = c.arc, set = c.set, beats = b })
	end
	cinematicsCount = #list
	local arcs = {}
	for n, name in Cinematics.ARCS do arcs[tostring(n)] = name end
	write("cinematics.json", {
		ARCS = arcs,
		NAMES = deepcopy(Cinematics.NAMES),
		DISCOVERY_SHORT = literal("src/ServerScriptService/Server/Services/Story.luau", "local DISCOVERY_SHORT%s*=%s*(%b{})"),
		list = list,
	}, "Defs/Cinematics.luau + CinematicsSpace.luau (text beats only: say / caption / title, in order; Services/Story DISCOVERY_SHORT read as text)")
end

------------------------------------------------------------------------------------------------ the store (catalogue + looks)
-- Defs/Products (the catalogue: prices in Robux, grants, tunables) loads plainly. Shared/Cosmetics builds Color3s
-- while loading, so it loads with lune's roblox datatypes like the cinematics; colours are written as "rrggbb".
-- The Factory Edition's own commerce fields (real-money prices, what is on sale) are not here: src/store/catalogue.ts.
local productsCount, cosmeticsCount = 0, 0
do
	local Products = require(DEFS .. "Products")
	productsCount = #Products.list
	write("products.json", M(Products, "Products"), "Defs/Products.luau (catalogue, Robux prices, grants, tunables; byKey/byProductId/byPassId are aliases)")
	currentFile = "cosmetics.json"
	local roblox = require("@lune/roblox")
	local env: any = {}
	for k, v in roblox :: any do env[k] = v end
	env.Color3, env.Enum, env.Instance = roblox.Color3, roblox.Enum, roblox.Instance
	local src = fs.readFile(SRC_ROOT .. "/src/ReplicatedStorage/Shared/Cosmetics.luau"):gsub("\r\n", "\n")
	local Cosmetics = luau.load(src, { debugName = "Cosmetics", environment = env })()
	cosmeticsCount = #Cosmetics.list
	write("cosmetics.json", M(Cosmetics, "Cosmetics"), "Shared/Cosmetics.luau (looks: suit paints, ship liveries, building themes, titles, trails; Guild months; colours as rrggbb)")
end

------------------------------------------------------------------------------------------------ meta
currentFile = "_meta.json"
local metaOut = {
	source = { repo = "roblox-edition", commit = COMMIT, defs = "src/ReplicatedStorage/Shared/Defs" },
	counts = {
		buildings = #Buildings.list, items = #Items.list, recipes = #Recipes.list, techs = #Techs.list,
		sciencepacks = #SciencePacks.list, chapters = #Story.chapters, characters = #Characters.list,
		tierKits = #Techs.PACKS, disciplinePacks = #Techs.DPACKS, products = productsCount, cosmetics = cosmeticsCount,
	},
	files = written,
	droppedFunctionsAndCycles = meta.dropped,
	droppedIndexAliases = meta.aliases,
	convertedRobloxValues = meta.converted,
	nonFiniteNumbers = meta.nonfinite,
}
local emptySummary = {}
for file, list in meta.empty do
	local byKind = { map = 0, array = 0 }
	for _, p in list do
		if string.sub(p, -2) == "{}" then byKind.map += 1 else byKind.array += 1 end
	end
	emptySummary[file] = byKind
end
metaOut.emptyTables = emptySummary
fs.writeFile(OUT .. "/_meta.json", (encode(metaOut, "_meta", nil, "", {}) or "{}") .. "\n")
if process.env.RC_EXPORT_DEBUG then
	fs.writeFile(OUT .. "/_empty_paths.txt", (function()
		local lines = {}
		for file, list in meta.empty do
			for _, p in list do table.insert(lines, p) end
		end
		table.sort(lines)
		return table.concat(lines, "\n") .. "\n"
	end)())
end

print(string.format("exported %d files to %s: %d buildings, %d items, %d recipes, %d techs", #written + 1, OUT,
	#Buildings.list, #Items.list, #Recipes.list, #Techs.list))
