-- Keyframes+ (by vizion1y) - The icon that puts Fusion's Spline view in the panel's place, and the other way round.
-- kfworker.py (switch_tick) hands this over to Resolve's interface thread, in a Lua state of its own that only that thread
-- uses, with two lines in front: NAME (this version of the file) and ICONS (the folder with the pictures).
-- It gives every Spline view, and the Keyframes view while the panel isn't in it, an icon right of the zoom sliders. The
-- panel's own icon (viewswitch.js) asks for the same switch with window messages:
--   0x8001 switch (the address of the clicked icon, 0 the panel's own, 1 the shortcut), 0x8002 take everything out, 0x8004 the shortcut was changed, 0x8005 the panel's process number,
--   0x8006 the panel opened (1) or closed (0) the Keyframes view: Resolve's button for it follows
-- Our window's property "Both" says 2 while both views are open (then there is no icon), 1 otherwise. "Arrived" counts the
-- switches to the Keyframes view.
-- Everything it needs from Fusion is looked up and compared first. If something differs (another Resolve version), it ends
-- with an error before anything was touched, and there is no icon.
jit.off()
local ffi = require("ffi")
-- Entry 0 of LuaJIT's callback table must never be a real callback: LuaJIT leaves notes there which Resolve's interface
-- thread overwrites, and the next call to it would crash (found in the preset buttons, 2026-12-25)
local spare = ffi.cast("void(*)(void)", function() end)
ffi.cdef [[
	void* GetModuleHandleA(const char*); void* GetProcAddress(void*, const char*);
	typedef intptr_t (*VS_PROC)(void*, unsigned, uintptr_t, intptr_t);
	typedef struct { unsigned style; VS_PROC proc; int a, b; void *instance, *icon, *cursor, *brush; const char *menu, *name; } VS_CLASS;
]]
local C = ffi.C
local logged = 0
local function log(t)
	logged = logged + 1
	local f = logged < 100 and io.open(os.getenv("LOCALAPPDATA") .. "\\vizion1y-keyframes\\view-switch.log", logged == 1 and "w" or "a")
	if f then f:write(os.date("%m-%d %H:%M:%S "), tostring(t), "\n") f:close() end
end
local function address(dll, name)
	local m = C.GetModuleHandleA(dll)
	local p = m ~= nil and C.GetProcAddress(m, name) or nil
	if p == nil then error("missing " .. name, 0) end
	return p
end
local function fn(dll, name, sig) return ffi.cast(sig, address(dll, name)) end
local USER, CORE, WIDGETS, FUSION, SCRIPT = "user32.dll", "Qt5Core.dll", "Qt5Widgets.dll", "fusionsystem.dll", "fusionscript.dll"

-- ---------------- Windows, Qt and Fusion functions, each looked up once ----------------
local createWindow = fn(USER, "CreateWindowExA", "void*(*)(unsigned, const char*, const char*, unsigned, int, int, int, int, intptr_t, void*, void*, void*)")
local destroyWindow, defProc = fn(USER, "DestroyWindow", "int(*)(void*)"), fn(USER, "DefWindowProcA", "VS_PROC")
local register, unregister = fn(USER, "RegisterClassA", "unsigned short(*)(const VS_CLASS*)"), fn(USER, "UnregisterClassA", "int(*)(const char*, void*)")
local setTimer, killTimer = fn(USER, "SetTimer", "uintptr_t(*)(void*, uintptr_t, unsigned, void*)"), fn(USER, "KillTimer", "int(*)(void*, uintptr_t)")
local post, ticks = fn(USER, "PostMessageA", "int(*)(void*, unsigned, uintptr_t, intptr_t)"), fn("kernel32.dll", "GetTickCount", "uint32_t(*)(void)")
if not ffi.string(fn(CORE, "qVersion", "const char*(*)(void)")()):match("^5%.15%.") then error("another Qt", 0) end
local topLevels = fn(WIDGETS, "?topLevelWidgets@QApplication@@SA?AV?$QList@PEAVQWidget@@@@XZ", "void*(*)(void*)")
local findChildren = fn(CORE, "?qt_qFindChildren_helper@@YAXPEBVQObject@@AEBVQString@@AEBUQMetaObject@@PEAV?$QList@PEAX@@V?$QFlags@W4FindChildOption@Qt@@@@@Z",
	"void(*)(const void*, const void*, const void*, void**, int)")
local dropList = fn(CORE, "?dispose@QListData@@SAXPEAUData@1@@Z", "void(*)(void*)")
local emptyList, noName = address(CORE, "?shared_null@QListData@@2UData@1@B"), ffi.new("void*[1]", address(CORE, "?shared_null@QArrayData@@2QBU1@B"))
local className = fn(CORE, "?className@QMetaObject@@QEBAPEBDXZ", "const char*(*)(const void*)")
local parentOf = fn(CORE, "?parent@QObject@@QEBAPEAV1@XZ", "void*(*)(const void*)")
local weak = fn(CORE, "?getAndRef@ExternalRefCountData@QtSharedPointer@@SAPEAU12@PEBVQObject@@@Z", "int*(*)(void*)")
local newObject, installFilter = fn(CORE, "??0QObject@@QEAA@PEAV0@@Z", "void*(*)(void*, void*)"), fn(CORE, "?installEventFilter@QObject@@QEAAXPEAV1@@Z", "void(*)(void*, void*)")
local removeFilter, deleteLater = fn(CORE, "?removeEventFilter@QObject@@QEAAXPEAV1@@Z", "void(*)(void*, void*)"), fn(CORE, "?deleteLater@QObject@@QEAAXXZ", "void(*)(void*)")
local fromUtf8, freeString = fn(CORE, "?fromUtf8@QString@@SA?AV1@PEBDH@Z", "void*(*)(void*, const char*, int)"), fn(CORE, "??1QString@@QEAA@XZ", "void(*)(void*)")
local newButton = fn(WIDGETS, "??0QPushButton@@QEAA@AEBVQString@@PEAVQWidget@@@Z", "void*(*)(void*, void*, void*)")
local setStyle, setToolTip = fn(WIDGETS, "?setStyleSheet@QWidget@@QEAAXAEBVQString@@@Z", "void(*)(void*, void*)"), fn(WIDGETS, "?setToolTip@QWidget@@QEAAXAEBVQString@@@Z", "void(*)(void*, void*)")
local setFocusPolicy, setFixedSize = fn(WIDGETS, "?setFocusPolicy@QWidget@@QEAAXW4FocusPolicy@Qt@@@Z", "void(*)(void*, int)"), fn(WIDGETS, "?setFixedSize@QWidget@@QEAAXHH@Z", "void(*)(void*, int, int)")
local move, raise = fn(WIDGETS, "?move@QWidget@@QEAAXHH@Z", "void(*)(void*, int, int)"), fn(WIDGETS, "?raise@QWidget@@QEAAXXZ", "void(*)(void*)")
local show, hide = fn(WIDGETS, "?show@QWidget@@QEAAXXZ", "void(*)(void*)"), fn(WIDGETS, "?hide@QWidget@@QEAAXXZ", "void(*)(void*)")
local isVisible, isDown = fn(WIDGETS, "?isVisible@QWidget@@QEBA_NXZ", "bool(*)(const void*)"), fn(WIDGETS, "?isDown@QAbstractButton@@QEBA_NXZ", "bool(*)(const void*)")
local setChecked, buttonMeta = fn(WIDGETS, "?setChecked@QAbstractButton@@QEAAX_N@Z", "void(*)(void*, bool)"), address(WIDGETS, "?staticMetaObject@QPushButton@@2UQMetaObject@@B")
local isVisibleTo = fn(WIDGETS, "?isVisibleTo@QWidget@@QEBA_NPEBV1@@Z", "bool(*)(const void*, const void*)")
local setFocus = fn(WIDGETS, "?setFocus@QWidget@@QEAAXW4FocusReason@Qt@@@Z", "void(*)(void*, int)")
local getProp = fn(USER, "GetPropA", "uintptr_t(*)(void*, const char*)")
local setProp = fn(USER, "SetPropA", "int(*)(void*, const char*, uintptr_t)")
local setHook, unhook = fn(USER, "SetWindowsHookExA", "uintptr_t(*)(int, void*, void*, unsigned)"), fn(USER, "UnhookWindowsHookEx", "int(*)(uintptr_t)")
local nextHook = fn(USER, "CallNextHookEx", "intptr_t(*)(uintptr_t, int, uintptr_t, intptr_t)")
local keyState, thisThread = fn(USER, "GetKeyState", "short(*)(int)"), fn("kernel32.dll", "GetCurrentThreadId", "unsigned(*)(void)")
local asyncState = fn(USER, "GetAsyncKeyState", "short(*)(int)")
-- a mouse button is down: Fusion may be in the middle of a drag, so nothing is put in, taken out or switched until it is let go
local function held() return asyncState(1) < 0 or asyncState(2) < 0 or asyncState(4) < 0 end
local focusWidget = fn(WIDGETS, "?focusWidget@QApplication@@SAPEAVQWidget@@XZ", "void*(*)(void)")
local popup, modal = fn(WIDGETS, "?activePopupWidget@QApplication@@SAPEAVQWidget@@XZ", "void*(*)(void)"), fn(WIDGETS, "?activeModalWidget@QApplication@@SAPEAVQWidget@@XZ", "void*(*)(void)")
-- a move of the mouse that goes nowhere, for what has come up under it
local handleOf, sendEvent = fn(WIDGETS, "?windowHandle@QWidget@@QEBAPEAVQWindow@@XZ", "void*(*)(const void*)"), fn(CORE, "?sendEvent@QCoreApplication@@SA_NPEAVQObject@@PEAVQEvent@@@Z", "bool(*)(void*, void*)")
local newMouse = fn("Qt5Gui.dll", "??0QMouseEvent@@QEAA@W4Type@QEvent@@AEBVQPointF@@11W4MouseButton@Qt@@V?$QFlags@W4MouseButton@Qt@@@@V?$QFlags@W4KeyboardModifier@Qt@@@@@Z",
	"void*(*)(void*, int, const double*, const double*, const double*, int, int, int)")
local endMouse = fn("Qt5Gui.dll", "??1QMouseEvent@@UEAA@XZ", "void(*)(void*)")
local cursorPos, fromScreen = fn("Qt5Gui.dll", "?pos@QCursor@@SA?AVQPoint@@XZ", "void*(*)(int*)"), fn(WIDGETS, "?mapFromGlobal@QWidget@@QEBA?AVQPoint@@AEBV2@@Z", "void*(*)(const void*, int*, const int*)")
local getCursor, windowAt, rootOf = fn(USER, "GetCursorPos", "int(*)(int*)"), fn(USER, "WindowFromPoint", "void*(*)(int64_t)"), fn(USER, "GetAncestor", "void*(*)(void*, unsigned)")
local handleNumber = fn(WIDGETS, "?internalWinId@QWidget@@QEBA_KXZ", "uintptr_t(*)(const void*)")
local topOf, activeTop = fn(WIDGETS, "?window@QWidget@@QEBAPEAV1@XZ", "void*(*)(const void*)"), fn(WIDGETS, "?activeWindow@QApplication@@SAPEAVQWidget@@XZ", "void*(*)(void)")
local inherits = fn(CORE, "?inherits@QObject@@QEBA_NPEBD@Z", "bool(*)(const void*, const char*)")
local malloc = fn("ucrtbase.dll", "malloc", "void*(*)(size_t)")      -- Qt frees its objects itself

local findKey = fn(SCRIPT, "?FindKey@ScriptVal@Fusion@@QEAAAEAV12@PEBD@Z", "void*(*)(void*, const char*)")
local ensure = fn(SCRIPT, "?Ensure@ScriptVal@Fusion@@QEAAAEAV12@W4ScriptValType@2@@Z", "void*(*)(void*, int)")
local isTable = fn(SCRIPT, "?IsTable@ScriptVal@Fusion@@QEBA_NXZ", "bool(*)(const void*)")
local toBoolean = fn(SCRIPT, "?ToBoolean@ScriptVal@Fusion@@QEBA_N_N@Z", "bool(*)(const void*, bool)")
local copy = fn(SCRIPT, "??4ScriptVal@Fusion@@QEAAAEAV01@AEBV01@@Z", "void*(*)(void*, const void*)")
local setBoolean, setInt = fn(SCRIPT, "??4ScriptVal@Fusion@@QEAAAEAV01@_N@Z", "void*(*)(void*, bool)"), fn(SCRIPT, "??4ScriptVal@Fusion@@QEAAAEAV01@H@Z", "void*(*)(void*, int)")
local toNumber = fn(SCRIPT, "?ToNumber@ScriptVal@Fusion@@QEBANN@Z", "double(*)(const void*, double)")
local updateLayout = fn(FUSION, "?UpdateLayout@FuFrame@Fusion@@QEAAXXZ", "void(*)(void*)")
local frameTable, frameQt = address(FUSION, "??_7FusionSubWnd@Fusion@@6B@"), address(FUSION, "??_7FusionSubWnd@Fusion@@6BQObject@@@")
local setViewVisible = fn(FUSION, "?SetViewVisible@FuFrame@Fusion@@UEAAXAEBV?$FuStringT@D@2@_N@Z", "void(*)(void*, void*, bool)")
local newText, endText = fn(SCRIPT, "??0?$FuStringT@D@Fusion@@QEAA@PEBD@Z", "void*(*)(void*, const char*)"), fn(SCRIPT, "??1?$FuStringT@D@Fusion@@QEAA@XZ", "void(*)(void*)")
local activate = fn(WIDGETS, "?activateWindow@QWidget@@QEAAXXZ", "void(*)(void*)")
local frameMeta = address(FUSION, "?staticMetaObject@FusionSubWnd@Fusion@@2UQMetaObject@@B")
local areaMeta = address(FUSION, "?staticMetaObject@FusionMdiArea@Fusion@@2UQMetaObject@@B")
local stripMeta = address(FUSION, "?staticMetaObject@ActionStrip@Fusion@@2UQMetaObject@@B")
local ITEMS = {
	slider = address(FUSION, "?staticMetaObject@ActionSlider@Fusion@@2UQMetaObject@@B"),
	separator = address(FUSION, "?staticMetaObject@ActionSeparator@Fusion@@2UQMetaObject@@B"),
	label = address(FUSION, "?staticMetaObject@ActionLabel@Fusion@@2UQMetaObject@@B"),
}
local KINDS = {
	{ view = "Spline", other = "Keyframes", tip = "Keyframes+", icon = "keyframes", meta = address(FUSION, "?staticMetaObject@SplineWindow@Fusion@@2UQMetaObject@@B") },
	{ view = "Keyframes", other = "Spline", tip = "Spline", icon = "spline", meta = address(FUSION, "?staticMetaObject@KeyFrameWindow@Fusion@@2UQMetaObject@@B") },
}

-- A frame (all views of one comp) keeps what it knows about each view in a table, ViewInfo. Where that is isn't written
-- down anywhere, so Fusion's own SetViewVisible is asked: it has to be the function known from 21.1.1, or nothing is done.
local QT_PART, VIEW_INFO, COMP = 0x1E8, 0x188, 0x28
do
	local at = ffi.cast("const uint8_t*", address(FUSION, "?SetViewVisible@FuFrame@Fusion@@UEAAXAEBV?$FuStringT@D@2@_N@Z"))
	local want = { 0x48, 0x8D, 0x8D, 0x88, 0x01, 0x00, 0x00 }      -- +2Eh: lea rcx, [rbp+188h]
	for i, b in ipairs(want) do if at[0x2D + i] ~= b then error("another Fusion: SetViewVisible changed", 0) end end
end

-- ---------------- types, parsed once ----------------
local voidp, voidpp, voidppp, charp, intp, u16p = ffi.typeof("void*"), ffi.typeof("void**"), ffi.typeof("void***"), ffi.typeof("char*"), ffi.typeof("int*"), ffi.typeof("uint16_t*")
local intpp = ffi.typeof("int**")
local ptr1, uptr, MetaFn = ffi.typeof("void*[1]"), ffi.typeof("uintptr_t"), ffi.typeof("const void*(*)(const void*)")
local function id(p) return tonumber(ffi.cast(uptr, p)) end
local function metaOf(o) return ffi.cast(MetaFn, ffi.cast(voidppp, o)[0][0])(o) end
local function class(o) return ffi.string(className(metaOf(o))) end
local function hold(p) return { p = p, ref = weak(p) } end      -- Qt's own weak reference: says if an object still exists
local function alive(h) return h ~= nil and h.ref[1] ~= 0 end
local function withString(s, f) local q = ptr1() fromUtf8(q, s, #s) f(q) freeString(q) end
local function each(list, f)                                     -- a QList of pointers, given back afterwards
	local d = ffi.cast(intp, list[0])
	local a = ffi.cast(voidpp, ffi.cast(charp, list[0]) + 16)
	local r
	for i = d[2], d[3] - 1 do r = f(a[i]) if r ~= nil then break end end
	if d[0] == 1 then dropList(list[0]) end
	return r
end
local function below(top, meta, f, direct, name)
	local list = ptr1(emptyList)
	findChildren(top, name or noName, meta, list, direct and 0 or 1)
	return each(list, f)
end

local function place(w)                                           -- x, y in the parent, width
	local d = ffi.cast(intpp, ffi.cast(charp, w) + 40)[0]
	return d[5], d[6], d[7] - d[5] + 1
end

-- ---------------- the switch ----------------
-- One change of the layout for both views: the new one takes over the width of the old one. Fusion's own way (close one,
-- open the other) makes the views next to them smaller each time a view with a changed width is opened.
local lastTime = 0
local main
local entries = {}      -- one per view: kind, window (weak), button (weak)
local function seen(kind) for _, n in ipairs(entries) do if n.kind.view == kind and alive(n.view) and isVisible(n.view.p) then return true end end return false end
local function frameOf(w)
	for _ = 1, 12 do
		w = parentOf(w)
		if w == nil then return end
		if ffi.cast(voidpp, w)[0] == frameQt then
			local frame = ffi.cast(charp, w) - QT_PART
			return ffi.cast(voidpp, frame)[0] == frameTable and frame or nil
		end
	end
end
-- An undocked view is in a window of its own (a frame as well, only for that view), and stays undocked while it is closed.
-- home: the frame in Resolve's window of the comp that the view belongs to
local filter, area
local function floatOf(w) local top = topOf(w) if class(top) == "Fusion::FloatViewFrame" then return ffi.cast(charp, top) - QT_PART, top end end
local function compOf(frame) return ffi.cast(voidpp, frame + COMP)[0] end
local function home(w)
	local float = floatOf(w)
	if not float then return frameOf(w) end
	return alive(area) and below(area.p, frameMeta, function(o)
		local frame = ffi.cast(charp, o) - QT_PART
		if isVisible(o) and ffi.cast(voidpp, o)[0] == frameQt and compOf(frame) == compOf(float) then return frame end
	end) or nil
end
local function open(frame, view, on) local t = ffi.new("void*[4]") newText(t, view) setViewVisible(frame, t, on) endText(t) end
-- A docked view that opens takes its share of the width from Nodes, but Fusion doesn't give it back when the view closes, so
-- Nodes would get narrower each time. Where the share is taken already, the view opens with it and Nodes stays as it is
local function openDocked(frame, view)
	local views = frame + VIEW_INFO
	local nodes, new = isTable(views) and findKey(views, "Nodes"), isTable(views) and findKey(views, view)
	if nodes and isTable(nodes) and isTable(new) and toBoolean(findKey(nodes, "Show"), false) and not toBoolean(findKey(new, "Show"), false) then
		local share = toNumber(findKey(new, "RatioX"), 1)
		if share > 0 and share < 1 and share + toNumber(findKey(nodes, "RatioX"), 1) < 1.01 then
			setBoolean(findKey(new, "Adjust"), false)
			setBoolean(findKey(new, "Show"), true)
			updateLayout(frame)
			return
		end
	end
	open(frame, view, true)
end
-- Resolve lights the view's button in its top bar only when that was clicked, so the two are set here. That makes it ask
-- Fusion for the view that is there already, which does nothing.
local topBar
local function light(view, only, off)      -- only: that one's button alone, on or off
	for _, b in ipairs(topBar or {}) do if not alive(b) then topBar = nil break end end
	if not topBar or #topBar == 0 then
		topBar = {}
		for _, n in ipairs{ { "Spline", "SplineInSSM" }, { "Keyframes", "LayersInSSM" }, { "Spline", "SplineInDSM" }, { "Keyframes", "LayersInDSM" } } do
			withString("btnFusionToggle" .. n[2], function(name)
				local list = ptr1()
				topLevels(list)
				each(list, function(w)
					below(w, buttonMeta, function(b) local h = hold(b) h.view = n[1] topBar[#topBar + 1] = h end, false, name)
				end)
			end)
		end
	end
	if only then
		for _, b in ipairs(topBar) do if isVisible(b.p) and b.view == view then setChecked(b.p, not off) end end
		return
	end
	for _, on in ipairs{ false, true } do
		for _, b in ipairs(topBar) do if isVisible(b.p) and (b.view == view) == on then setChecked(b.p, on) end end
	end
end

-- ---------------- the ticks in the list of the Spline view ----------------
-- After a switch from Keyframes+ only the splines with selected keys are ticked; with no key selected nothing is touched.
-- This is what Fusion itself does for "Hide all" and for a click on a tick, with its own functions. Those have no names, so
-- they are taken from the code of "Hide all", and only if that is the code known from 21.1.1.
local tickers = nil
local function tickFunctions()
	local u8, i32 = ffi.typeof("const uint8_t*"), ffi.typeof("const int32_t*")
	local function check(p, at, hex)
		for b in hex:gmatch("%x%x") do if p[at] ~= tonumber(b, 16) then error("another Fusion: the ticks changed", 0) end at = at + 1 end
	end
	local function target(p, at) return p + at + 5 + ffi.cast(i32, p + at + 1)[0] end
	local menu = ffi.cast(u8, address(FUSION, "?OnHideAllSplines@SplineWindow@Fusion@@AEAAXXZ"))
	check(menu, 0x36, "48 8b 9f 80 03 00 00 48 8d 4b 38") check(menu, 0x50, "e8") check(menu, 0x76, "e9")
	local all = target(menu, 0x50)
	check(all, 0x29, "48 8b 81 c8 00 00 00") check(all, 0x72, "4c 8b 51 10") check(all, 0xE0, "48 83 7b 38 00")
	check(all, 0x15F, "48 89 bd a0 00 00 00") check(all, 0x184, "e8") check(all, 0x18D, "b8 00 01 00 00 66 09 03")
	check(all, 0x198, "c6 43 32 00") check(all, 0x1D6, "41 b0 01") check(all, 0x1DF, "e8")
	return {
		all = ffi.cast("void(*)(void*, void*, int)", all),                             -- list, row, state: every row below that one
		sync = ffi.cast("void(*)(void*, void*)", target(menu, 0x76)),                 -- list, row: the curves follow the ticks
		usable = ffi.cast("bool(*)(void*)", target(all, 0x184)),
		parents = ffi.cast("void(*)(void*, void*, int)", target(all, 0x1DF)),         -- list, row: the ticks of the rows above
		window = address(FUSION, "??_7SplineWindow@Fusion@@6BQObject@@@"),
		list = ffi.cast(voidpp, address(FUSION, "??_7_SplineStateTreeCtrl@Fusion@@6B@")),
		buttons = fn(FUSION, "?UpdateViewButtons@SplineWindow@Fusion@@QEAAXXZ", "void(*)(void*)"),
		name = fn(FUSION, "?GetName@Operator@Fusion@@QEAAPEADXZ", "const char*(*)(void*)"),
		root = fn(WIDGETS, "?invisibleRootItem@QTreeWidget@@QEBAPEAVQTreeWidgetItem@@XZ", "void*(*)(const void*)"),
		count = fn(WIDGETS, "?childCount@QTreeWidgetItem@@QEBAHXZ", "int(*)(const void*)"),
		child = fn(WIDGETS, "?child@QTreeWidgetItem@@QEBAPEAV1@H@Z", "void*(*)(const void*, int)"),
		set = fn(WIDGETS, "?setCheckState@QTreeWidgetItem@@QEAAXHW4CheckState@Qt@@@Z", "void(*)(void*, int, int)"),
		type = fn(CORE, "?userType@QVariant@@QEBAHXZ", "int(*)(const void*)"),
		value = fn(CORE, "?constData@QVariant@@QEBAPEBXXZ", "const void*(*)(const void*)"),
		free = fn(CORE, "??1QVariant@@QEAA@XZ", "void(*)(void*)"),
		Data = ffi.typeof("void*(*)(const void*, void*, int, int)"), variant = ffi.new("uint64_t[2]"),
		u8p = ffi.typeof("uint8_t*"),
	}
end
local function wantedCurves()                                    -- the panel writes them right before it asks: the curves of its selected keys and rows
	local f = io.open(os.getenv("APPDATA") .. "\\vizion1y-keyframes\\view-switch-curves.txt", "rb")
	local names, n = {}, 0
	if f then
		for name in f:read("*a"):gmatch("[^\r\n]+") do if not names[name] then names[name] = true n = n + 1 end end
		f:close()
	end
	if n > 0 then return names, n end
end
local function tick(window, names, wanted, last)                 -- true: done. last: also when a curve is not in the list
	local F = tickers
	local qt = window.p
	if ffi.cast(voidpp, qt)[0] ~= F.window then error("the Spline view is another one", 0) end
	local spline = ffi.cast(charp, qt) - 0x340
	local list = ffi.cast(voidpp, spline + 0x380)[0]
	if list == nil then return false end
	local listQt = ffi.cast(charp, list) + 0x38
	-- its class is not named anywhere, but it is made from one that is: the same functions in the first 36 places except its own destructor
	local funcs = ffi.cast(voidppp, list)[0]
	for i = 1, 35 do if funcs[i] ~= F.list[i] then error("the list is another one", 0) end end
	if not inherits(listQt, "QTreeWidget") then error("the list is another widget", 0) end
	local root, rows, left = F.root(listQt), {}, 20000
	local function walk(row)
		for i = 0, F.count(row) - 1 do
			left = left - 1
			if left < 0 then return end
			local r = F.child(row, i)
			ffi.cast(F.Data, ffi.cast(voidppp, r)[0][2])(r, F.variant, 0, 0x100)
			local info = F.type(F.variant) >= 1024 and ffi.cast(voidpp, F.value(F.variant))[0] or nil
			F.free(F.variant)
			if info ~= nil then
				local curve = ffi.cast(voidpp, ffi.cast(charp, info) + 0x38)[0]
				if curve ~= nil then
					local name = F.name(curve)
					if name ~= nil and names[ffi.string(name)] then rows[#rows + 1] = { row = r, info = info } end
				end
			end
			walk(r)
		end
	end
	walk(root)
	if #rows == 0 or (#rows < wanted and not last) then return false end
	local busy = ffi.cast(voidpp, ffi.cast(charp, list) + 0xA0)   -- the row Fusion is changing itself: not a click
	F.all(list, root, 0)
	for _, r in ipairs(rows) do
		busy[0] = r.row
		F.set(r.row, 0, 2)
		busy[0] = nil
		if F.usable(r.info) then
			local flags = ffi.cast(u16p, r.info)
			flags[0] = bit.bor(flags[0], 0x100)
		end
		ffi.cast(F.u8p, r.info)[0x32] = 0
		F.parents(list, r.row, 1)
	end
	F.sync(list, root)
	F.buttons(spline)
	return true
end
local ticking
local function tickNow()                                         -- the list may need a moment after the view has come up
	local t = ticking
	if not t then return end
	local last = ticks() - t.since > 1200
	ticking = nil      -- an error ends it
	if not alive(t.window) or not isVisible(t.window.p) then return end
	if tick(t.window, t.names, t.count, last) then return end
	if last then log("ticks: left alone, the curves are not in the list") else ticking = t end
end
-- The icon under a resting mouse lights up: Qt itself notices only when the mouse moves next. Only in a window of Resolve's
-- that really lies there, and with no button down
local function touch(w)
	if held() or popup() ~= nil or modal() ~= nil then return end
	local top = topOf(w)
	local real, at, inside, h = ffi.new("int[2]"), ffi.new("int[2]"), ffi.new("int[2]"), handleOf(top)
	if h == nil or getCursor(real) == 0 or ffi.cast("uintptr_t", rootOf(windowAt(ffi.cast("int64_t*", real)[0]), 2)) ~= handleNumber(top) then return end
	cursorPos(at) fromScreen(top, inside, at)
	local p, s, ev = ffi.new("double[2]", inside[0], inside[1]), ffi.new("double[2]", at[0], at[1]), ffi.new("uint64_t[24]")
	newMouse(ev, 5, p, p, s, 0, 0, 0)
	sendEvent(h, ev)
	endMouse(ev)
end
local arrived, landing = 0, nil
local look
-- how: "icon", "panel" (the panel's own icon) or "key". A double click is one click, but every press of the key counts
local function switch(from, how)
	if held() or seen("Spline") and seen("Keyframes") then return end      -- both are open
	if not alive(from.window) or not isVisible(from.window.p) then return end
	local t = ticks()
	if how ~= "key" and t - lastTime < 250 and t >= lastTime then return end
	lastTime = t
	local frame = home(from.window.p)
	if not frame then log("no switch: the comp's own window isn't there") return end
	local a, b = from.kind.view, from.kind.other
	local float, window = floatOf(from.window.p)
	local to, toWindow
	for _, n in ipairs(entries) do
		if n.kind.view == b and alive(n.view) then
			local f, top = floatOf(n.view.p)
			if f and compOf(f) == compOf(frame) then to, toWindow = f, top end
		end
	end
	if float or to then      -- one of them is undocked: each opens and closes where it is, as with Resolve's buttons
		updateLayout(frame)      -- see below
		if not alive(from.window) or home(from.window.p) ~= frame then return end
		if float then hide(window) end
		open(float or frame, a, false)
		if to then show(toWindow) open(to, b, true) else openDocked(frame, b) end
		local top = toWindow or topOf(area.p)
		if activeTop() ~= top then activate(top) end
	else
		local views = frame + VIEW_INFO
		if not isTable(views) then log("no switch: no ViewInfo") return end
		updateLayout(frame)      -- changes nothing on the screen, but Fusion notes the present sizes (a splitter may have been dragged)
		if not alive(from.window) or frameOf(from.window.p) ~= frame then return end      -- the comp was closed meanwhile
		ensure(findKey(views, a), 4) ensure(findKey(views, b), 4)      -- 4: a table
		local old, new = findKey(views, a), findKey(views, b)
		if not toBoolean(findKey(new, "Show"), false) then
			for _, k in ipairs{ "RatioX", "RatioY", "PixelX", "PixelY", "MRU" } do
				local v = findKey(old, k)
				copy(findKey(new, k), v)
			end
			setBoolean(findKey(new, "Adjust"), false)
			setBoolean(findKey(new, "Show"), true)
		end
		setInt(findKey(old, "MRU"), 0)
		setBoolean(findKey(old, "Show"), false)
		updateLayout(frame)
	end
	if not alive(from.window) or home(from.window.p) ~= frame then return end
	light(b)
	lastTime = ticks()
	look()      -- a view that is there for the first time has no entry yet
	for _, n in ipairs(entries) do      -- the keyboard goes along
		if n.kind.view == b and alive(n.window) and isVisible(n.window.p) then
			setFocus(n.window.p, 7)
			landing = { window = n.window, view = n.view, since = ticks(), touched = 0 }
			setTimer(main, 5, 30, nil)
			if b == "Keyframes" then arrived = arrived + 1 setProp(main, "Arrived", arrived) end      -- the panel takes the keyboard
			if b == "Spline" and tickers and how ~= "icon" then
				local names, count = wantedCurves()
				if names then
					ticking = { window = n.window, names = names, count = count, since = ticks() }
					setTimer(main, 2, 30, nil)
				end
			end
			break
		end
	end
end

-- ---------------- the icons ----------------
-- The icon is a cell like the ones on the right of the title bar, in front of the first of them. The zoom sliders are
-- Fusion's own and move to the left for it. Fusion puts them back whenever the view gets another width: the filter notices.
local W, H, GAP = 37, 23, 8      -- a cell, and the space next to a slider, as Fusion has them
local byButton, byItem, byView = {}, {}, {}
local function forget(n)
	for _, i in ipairs(n.items) do byItem[id(i.p)] = nil end
	n.items, n.sliders = {}, nil
end
local function collect(n)
	forget(n)
	for what, meta in pairs(ITEMS) do
		below(n.strip.p, meta, function(w)
			local i = hold(w)
			i.what = what
			n.items[#n.items + 1] = i
			byItem[id(w)] = n
			installFilter(w, filter)
		end, true)
	end
end
local both, asked, keyNames = nil, false, ""
local arranging = false
local function arrange(n, calm, off)      -- calm: Fusion is not in the middle of its own layout
	if arranging or not alive(n.strip) or not alive(n.button) then return end
	local strip, edge, left, sliders = n.strip.p, nil, 0, {}
	for _, i in ipairs(n.items) do
		if alive(i) and isVisibleTo(i.p, strip) then
			local x, _, w = place(i.p)
			if i.what == "separator" then edge = math.min(edge or x, x)
			elseif i.what == "label" then left = math.max(left, x + w)
			else sliders[#sliders + 1] = i end
		end
	end
	if not edge then return end
	if not n.sliders then      -- their order from right to left, noted once
		if not calm or edge < 100 then return end
		table.sort(sliders, function(a, b) return (place(a.p)) > (place(b.p)) end)
		for k, i in ipairs(sliders) do i.order = k end
		n.sliders = true
	end
	table.sort(sliders, function(a, b) return (a.order or 99) < (b.order or 99) end)
	local need = W
	for _, i in ipairs(sliders) do local _, _, w = place(i.p) need = need + GAP + w end
	local fits = not off and not both and edge - need >= left      -- both views open: nothing to switch to
	local sx, sy = place(strip)
	local at = fits and edge - W or edge
	arranging = true
	if fits then move(n.button.p, sx + at, sy) end
	if fits ~= n.shown then
		n.shown = fits
		if fits then show(n.button.p) raise(n.button.p) else hide(n.button.p) end
	end
	for _, i in ipairs(sliders) do
		local x, y, w = place(i.p)
		at = at - GAP - w
		if x ~= at then move(i.p, at, y) end
	end
	arranging = false
end
local function add(kind, window)
	local view = parentOf(window)
	if view == nil or class(view) ~= "Fusion::MultiView" then return end
	local strip = below(view, stripMeta, function(w) return w end, true)
	if not strip then return end
	local p
	withString("", function(s) p = newButton(malloc(256), s, view) end)
	setFocusPolicy(p, 0)
	withString(('QPushButton{background:transparent;background-image:url("%s%s.svg");background-position:center;background-repeat:no-repeat;'
		.. 'border:0;border-left:1px solid #090909;border-radius:0;padding:0;margin:0;min-width:0;min-height:0}'
		.. 'QPushButton:hover{background-image:url("%s%s-over.svg")}'):format(ICONS, kind.icon, ICONS, kind.icon), function(s) setStyle(p, s) end)
	withString(kind.tip .. keyNames, function(s) setToolTip(p, s) end)
	setFixedSize(p, W, H)
	local n = { kind = kind, window = hold(window), button = hold(p), strip = hold(strip), view = hold(view), items = {}, shown = false }
	entries[#entries + 1] = n
	byButton[id(p)] = n
	installFilter(p, filter)
	byView[id(view)] = n
	installFilter(view, filter)
	collect(n)
	arrange(n, true)
end
function look()
	arranging = false
	local now = seen("Spline") and seen("Keyframes")
	if now ~= both then      -- Keyframes+ reads this from our window
		both = now
		setProp(main, "Both", now and 2 or 1)
	end
	for i = #entries, 1, -1 do
		local n = entries[i]
		if not alive(n.window) or not alive(n.button) then
			byButton[id(n.button.p)] = nil
			byView[id(n.view.p)] = nil
			forget(n)
			table.remove(entries, i)
		else
			for _, k in ipairs(n.items) do if not alive(k) then if alive(n.strip) then collect(n) end break end end
			arrange(n, true)
		end
	end
	if not alive(area) then      -- the place where every open comp has its window; there once Fusion has been used
		area = nil
		local list = ptr1()
		topLevels(list)
		each(list, function(w) return below(w, areaMeta, function(a) area = hold(a) return true end) end)
		if not area then return false end
	end
	local have = {}
	for _, n in ipairs(entries) do have[id(n.window.p)] = true end
	for _, kind in ipairs(KINDS) do
		local new = {}
		below(area.p, kind.meta, function(w) if not have[id(w)] then new[#new + 1] = w end end)
		local list = ptr1()      -- undocked ones
		topLevels(list)
		each(list, function(t)
			if class(t) == "Fusion::FloatViewFrame" then below(t, kind.meta, function(w) if not have[id(w)] then new[#new + 1] = w end end) end
		end)
		for _, w in ipairs(new) do add(kind, w) end
	end
	return true
end

-- ---------------- the key ----------------
-- Set in the panel's settings; viewswitch.js writes it to view-switch-keys.txt: "key number, 1 Shift + 2 Ctrl + 4 Alt, name"
-- per line. It counts here only while the keyboard is in the Spline or Keyframes view and nobody types there.
local keys, keyHook = {}, nil
local TYPING = { "QLineEdit", "QTextEdit", "QPlainTextEdit", "QAbstractSpinBox", "Fusion::TimeCodeEdit", "Fusion::TransportEdit" }
local function onKey(vk, repeated)                               -- true: it was ours
	local k = keys[vk]
	if not k then return false end
	local mods = (keyState(0x10) < 0 and 1 or 0) + (keyState(0x11) < 0 and 2 or 0) + (keyState(0x12) < 0 and 4 or 0)
	if not k[mods] or keyState(0x5B) < 0 or keyState(0x5C) < 0 then return false end
	if popup() ~= nil or modal() ~= nil then return false end
	local w, since = focusWidget(), ticks() - lastTime
	local soon = since >= 0 and since < 1000      -- soon: right after a switch the keyboard may still be on its way to the view
	if w == nil then
		if soon and activeTop() ~= nil and not repeated then post(main, 0x8001, 1, 0) return true end
		return false
	end
	for _, c in ipairs(TYPING) do if inherits(w, c) then return false end end
	for _ = 1, 20 do
		local n = byView[id(w)]
		if n then
			if n.kind.view == "Keyframes" and getProp(main, "Drawn") == 2 then return false end      -- something is typed in the panel, it gets the key next
			if both or not alive(n.button) or not (soon or isVisible(w)) then return false end
			if not repeated then post(main, 0x8001, 1, 0) end
			return true
		end
		w = parentOf(w)
		if w == nil then break end
	end
	if soon and not both and not repeated then post(main, 0x8001, 1, 0) return true end
	return false
end
local keyCallback
local function readKeys(off)
	local names, any = {}, false
	keys = {}
	local f = not off and io.open(os.getenv("APPDATA") .. "\\vizion1y-keyframes\\view-switch-keys.txt", "rb")
	if f then
		for line in f:lines() do
			local vk, mods, name = line:match("^(%d+) (%d+) ([^\r]+)")
			if vk then
				vk, any = tonumber(vk), true
				keys[vk] = keys[vk] or {}
				keys[vk][tonumber(mods)] = true
				names[#names + 1] = name
			end
		end
		f:close()
	end
	if any and not keyHook then
		keyHook = setHook(2, ffi.cast(voidp, keyCallback), nil, thisThread())      -- WH_KEYBOARD, this thread only
		if keyHook == 0 then keyHook = nil log("no keyboard hook") end
	elseif not any and keyHook then
		unhook(keyHook)
		keyHook = nil
	end
	keyNames = #names > 0 and "  (" .. table.concat(names, " / ") .. ")" or ""
	for _, n in ipairs(entries) do if alive(n.button) then withString(n.kind.tip .. keyNames, function(q) setToolTip(n.button.p, q) end) end end
end

-- ---------------- the keyboard after a switch ----------------
-- After a switch from the panel Qt may only now learn that its window has the keyboard again, and then puts the focus
-- somewhere else (the time ruler). So for a moment we see to it that it is in the new view, unless a mouse button is pressed.
-- The mouse is told about the new view twice: the panel comes up a moment after the view
local function landNow()
	local l = landing
	landing = nil      -- an error ends it
	if not l or ticks() - l.since > 700 or held() or popup() ~= nil or modal() ~= nil or not alive(l.window) or not isVisible(l.window.p) then return end
	landing = l
	local age = ticks() - l.since
	if l.touched == 0 or l.touched == 1 and age > 120 or l.touched == 2 and age > 350 then
		l.touched = l.touched + 1
		touch(l.window.p)
		if not alive(l.window) then return end
	end
	if activeTop() ~= topOf(l.window.p) then return end      -- not yet
	local w = focusWidget()
	for _ = 1, 20 do
		if w == nil then break end
		if w == l.window.p or w == l.view.p then return end      -- the view: the panel in it has the keyboard for a moment (lend() in view.c)
		w = parentOf(w)
	end
	setFocus(l.window.p, 7)
end

-- ---------------- messages ----------------
local errors = 0
local function guard(what, f, ...)
	local fine, r = pcall(f, ...)
	if fine then return r end
	errors = errors + 1
	if errors <= 20 then log("ERROR in " .. what .. ": " .. tostring(r)) end
end
do      -- an object of Qt's plainest class with our own function in the place of eventFilter
	local std = ffi.cast(voidpp, address(CORE, "??_7QObject@@6B@"))
	if std[5] ~= address(CORE, "?eventFilter@QObject@@UEAA_NPEAV1@PEAVQEvent@@@Z") then error("this Qt is laid out differently", 0) end
	filterCallback = ffi.cast("bool(*)(void*, void*, void*)", function(_, watched, ev)
		local what = ffi.cast(u16p, ev)[8]
		if what == 13 then                      -- Fusion moved something in the title bar
			local n = not arranging and byItem[id(watched)]
			if n then guard("arrange", arrange, n) arranging = false end
		elseif what == 17 or what == 18 then    -- a view comes or goes
			if byView[id(watched)] and not asked then asked = true post(main, 0x8003, 0, 0) end
		elseif what == 3 then                   -- a mouse button was let go. The switch comes after this event: it hides the button
			local n = byButton[id(watched)]
			if n and isDown(watched) then post(main, 0x8001, id(watched), 0) end
		end
		return false
	end)
	filterTable = ffi.new("void*[13]")
	for i = -1, 11 do filterTable[i + 1] = std[i] end
	filterTable[6] = ffi.cast(voidp, filterCallback)
	filter = malloc(64)
	newObject(filter, nil)
	ffi.cast(voidpp, filter)[0] = filterTable + 1
end
keyCallback = ffi.cast("intptr_t(*)(int, uintptr_t, intptr_t)", function(code, vk, l)
	if code == 0 and l >= 0 and bit.band(tonumber(l), 0x80000000) == 0 then
		if guard("key", onKey, tonumber(vk), bit.band(tonumber(l), 0x40000000) ~= 0) then return 1 end
	end
	return nextHook(0, code, vk, l)
end)
local openProcess, waitFor = fn("kernel32.dll", "OpenProcess", "void*(*)(unsigned, int, unsigned)"), fn("kernel32.dll", "WaitForSingleObject", "unsigned(*)(void*, unsigned)")
local closeHandle = fn("kernel32.dll", "CloseHandle", "int(*)(void*)")
local panel, alone = nil, ticks()      -- the panel's process, and since when there is none
local found = false
local function onMessage(h, msg, w, l)
	if msg == 0x113 and tonumber(w) == 2 then
		guard("ticks", tickNow)
		if not ticking then killTimer(h, 2) end
	elseif msg == 0x113 and tonumber(w) == 5 then
		guard("landing", landNow)
		if not landing then killTimer(h, 5) end
	elseif msg == 0x8003 then                                        -- a view came or went (while dragging: timer 1 sees it later)
		asked = false
		if not held() then look() end
	elseif msg == 0x8005 then                                        -- the panel is here
		if panel then closeHandle(panel) end
		panel = openProcess(0x100000, 0, tonumber(w))                  -- SYNCHRONIZE
		if panel == nil then panel = nil end
		alone = ticks()
	elseif msg == 0x8006 then                                        -- the panel opened or closed the view
		if not held() then light("Keyframes", true, tonumber(w) == 0) end
	elseif msg == 0x8004 then                                        -- another key was set
		readKeys()
	elseif msg == 0x113 and tonumber(w) == 1 then
		if held() then return 1 end
		if panel and waitFor(panel, 0) == 0 then closeHandle(panel) panel, alone = nil, ticks() end
		if not panel and ticks() - alone > 20000 then post(h, 0x8002, 0, 0) return 1 end      -- closed or uninstalled (a crashed one is back sooner)
		local now = look()
		if now ~= found then found = now setTimer(h, 1, now and 700 or 4000, nil) if now then log("icons: " .. #entries) end end
	elseif msg == 0x8001 then                                        -- an icon in Resolve (its address), or the one in Keyframes+ (0)
		local n = byButton[tonumber(w)]
		if tonumber(w) < 2 then
			for _, m in ipairs(entries) do if (tonumber(w) == 1 or m.kind.view == "Keyframes") and alive(m.window) and isVisible(m.window.p) then n = m break end end
		end
		if n then switch(n, tonumber(w) == 0 and "panel" or tonumber(w) == 1 and "key" or "icon") end
	elseif msg == 0x8002 or msg == 0x113 then                        -- take everything out again
		if held() then setTimer(h, 3, 100, nil) return 1 end
		killTimer(h, 3)
		killTimer(h, 1)
		killTimer(h, 2)
		killTimer(h, 5)
		ticking, landing = nil, nil
		readKeys(true)
		for _, n in ipairs(entries) do if alive(n.view) then removeFilter(n.view.p, filter) end if alive(n.window) then guard("off", arrange, n, true, true) end end
		for _, n in ipairs(entries) do for _, i in ipairs(n.items) do if alive(i) then removeFilter(i.p, filter) end end end
		for _, n in ipairs(entries) do if alive(n.button) then removeFilter(n.button.p, filter) hide(n.button.p) deleteLater(n.button.p) end end
		entries, byButton, byItem, byView = {}, {}, {}, {}
		log("off")
		destroyWindow(h)
	end
	return 1
end
windowCallback = ffi.cast("VS_PROC", function(h, msg, w, l)
	if msg == 0x113 or msg >= 0x8001 and msg <= 0x8006 then return guard("message " .. msg, onMessage, h, msg, w, l) or 0 end
	return defProc(h, msg, w, l)
end)
local c = ffi.new("VS_CLASS")
c.proc, c.instance, c.name = windowCallback, C.GetModuleHandleA(nil), "KeyframesPlus.ViewSwitch"
unregister(c.name, c.instance)                                     -- of an earlier copy that has ended
if register(c) == 0 then error("it is here already", 0) end
main = createWindow(0, "KeyframesPlus.ViewSwitch", NAME, 0, 0, 0, 0, 0, -3, nil, c.instance, nil)      -- -3: only for messages
if main == nil then unregister(c.name, c.instance) error("no message window", 0) end
setTimer(main, 1, 700, nil)
guard("keys", readKeys)
do      -- without them the switch still works
	local fine, f = pcall(tickFunctions)
	if fine then tickers = f else log("no ticks: " .. tostring(f)) end
end
log("ready, " .. NAME)
return look      -- a function: this Lua state stays
