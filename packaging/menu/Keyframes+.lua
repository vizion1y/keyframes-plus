-- Keyframes+ for DaVinci Resolve: opens the panel, or brings it back when it was closed.
-- In Resolve it is under Workspace > Scripts. Without the plugin it only says so and can be deleted.
local plugin = (os.getenv("PROGRAMDATA") or "C:\\ProgramData") ..
    "\\Blackmagic Design\\DaVinci Resolve\\Support\\Workflow Integration Plugins\\com.vizion1y.keyframes"
local start = loadfile(plugin .. "\\autostart.scriptlib")   -- the same way Resolve starts it
if start then start("menu") else print("Keyframes+ is not installed. This script can be deleted.") end
