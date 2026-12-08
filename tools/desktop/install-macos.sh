#!/bin/bash
set -euo pipefail
if [[ "$(uname -s)" != Darwin ]]; then echo "macOS only" >&2; exit 1; fi
ROOT="$(cd "$(dirname "$0")/../.." && pwd -P)"
NODE="$(command -v node || true)"
CLAUDE="$(command -v claude || true)"
if [[ -z "$NODE" || ! -x "$NODE" ]]; then echo "Node.js 20+ is required." >&2; exit 1; fi
"$NODE" -e 'if(Number(process.versions.node.split(".")[0])<20)process.exit(1)' || { echo "Node.js 20+ is required."; exit 1; }
if [[ -z "$CLAUDE" || ! -x "$CLAUDE" ]]; then echo "Claude Code CLI not found. Install and sign in first." >&2; exit 1; fi
LABEL="local.ascent.desktop"
DOMAIN="gui/$(id -u)"
AGENT="$HOME/Library/LaunchAgents/$LABEL.plist"
SUPPORT="$HOME/Library/Application Support/ASCENT"
LOGDIR="$HOME/Library/Logs/ASCENT"
APP="$HOME/Applications/ASCENT.app"
PORT=8000
mkdir -p "$(dirname "$AGENT")" "$SUPPORT" "$LOGDIR" "$HOME/Applications"
if [[ -e "$APP" && ! -f "$APP/Contents/Resources/ascent-managed" ]]; then echo "Existing unmanaged ASCENT.app: $APP" >&2; exit 1; fi
# Keep the previous localStorage origin and make the server available only on loopback.
if launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; then
  echo "ASCENT is already installed. Reinstall only after any generation job has finished."
  if [[ "${1:-}" != "--replace" ]]; then exit 1; fi
  launchctl bootout "$DOMAIN/$LABEL"
fi
if /usr/bin/nc -z -w 1 127.0.0.1 "$PORT" >/dev/null 2>&1; then
  echo "Port $PORT is occupied. Stop the previous local server before installing." >&2
  exit 1
fi
# Use Node to encode plist values safely, including paths with spaces and XML characters.
"$NODE" - "$AGENT" "$ROOT" "$NODE" "$CLAUDE" "$LOGDIR" "$PATH" <<'JS'
const fs=require("node:fs");
const [file,root,node,claude,logs,envPath]=process.argv.slice(2);
const x=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
const str=s=>"<string>"+x(s)+"</string>";
const kv=(k,v)=>"<key>"+x(k)+"</key>"+v;
const xml='<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>'+
kv("Label",str("local.ascent.desktop"))+
kv("ProgramArguments","<array>"+[node,root+"/tools/english/server.mjs"].map(str).join("")+"</array>")+
kv("WorkingDirectory",str(root))+
kv("EnvironmentVariables","<dict>"+kv("PATH",str(envPath))+kv("ASCENT_PORT",str("8000"))+kv("ASCENT_AI_COMMAND",str(JSON.stringify([claude,"-p","--output-format","text","--tools",""])))+"</dict>")+
kv("RunAtLoad","<true/>")+kv("KeepAlive","<false/>")+
kv("StandardOutPath",str(logs+"/server.log"))+kv("StandardErrorPath",str(logs+"/server-error.log"))+
"</dict></plist>\n";
fs.writeFileSync(file,xml,{mode:0o600});
JS
/usr/bin/plutil -lint "$AGENT" >/dev/null
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
touch "$APP/Contents/Resources/ascent-managed"
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.ascent.desktop</string>
<key>CFBundleName</key><string>ASCENT</string>
<key>CFBundleDisplayName</key><string>ASCENT</string>
<key>CFBundleExecutable</key><string>launch</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSUIElement</key><true/>
</dict></plist>
PLIST
cat > "$APP/Contents/MacOS/launch" <<'LAUNCH'
#!/bin/bash
set -u
DOMAIN="gui/$(id -u)"
LABEL="local.ascent.desktop"
URL="http://127.0.0.1:8000"
if ! /usr/bin/curl -fsS --max-time 1 "$URL/api/english/health" | /usr/bin/grep -q '"service":"ascent"'; then
  /bin/launchctl kickstart "$DOMAIN/$LABEL" >/dev/null 2>&1 || true
fi
for i in {1..30}; do
  if /usr/bin/curl -fsS --max-time 1 "$URL/api/english/health" | /usr/bin/grep -q '"service":"ascent"'; then
    /usr/bin/open "$URL/#english"
    exit 0
  fi
  /bin/sleep 1
done
/usr/bin/osascript -e 'display alert "ASCENTを起動できませんでした" message "ポート8000と ~/Library/Logs/ASCENT/server-error.log を確認してください。" as critical'
exit 1
LAUNCH
chmod 755 "$APP/Contents/MacOS/launch"
/usr/bin/plutil -lint "$APP/Contents/Info.plist" >/dev/null
launchctl bootstrap "$DOMAIN" "$AGENT"
echo "Installed: $APP"
echo "Logs: $LOGDIR"
open "$APP"
