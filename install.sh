#!/bin/sh
# Installs Paper Scout, or updates it. For macOS and Linux:
#   curl -fsSL https://raw.githubusercontent.com/GOGHSY/paper-scout/main/install.sh | sh
# Inside a copy of the repository, `sh install.sh` builds and installs that copy instead.
# --yes answers the question about unsigned add-ons in advance.
set -eu

REPO=GOGHSY/paper-scout
FILE=paper-scout.xpi
PREF=xpinstall.signatures.required

say() { printf '%s\n' "$@"; }
die() { printf '\n%s\n' "$*" >&2; exit 1; }

# Looks for a browser. Sets NAME, APP (what starts it), PROCESS, DATA (its profiles) and PROFILES (which of those are its own).
found() { NAME=$1 APP=$2 PROCESS=$3 DATA=$4 PROFILES=$5; }

find_mac() {
  support="$HOME/Library/Application Support"
  for dir in "$HOME/Applications" /Applications; do
    if [ -d "$dir/Zen.app" ]; then found Zen "$dir/Zen.app" zen "$support/zen" .; return; fi
    app="$dir/Firefox Developer Edition.app"
    if [ -d "$app" ]; then found "Firefox Developer Edition" "$app" firefox "$support/Firefox" dev-edition; return; fi
    app="$dir/Firefox Nightly.app"
    if [ -d "$app" ]; then found "Firefox Nightly" "$app" firefox "$support/Firefox" nightly; return; fi
  done
  for dir in "$HOME/Applications" /Applications; do
    app="$dir/Firefox.app"
    [ -d "$app" ] || continue
    if grep -q mozilla-esr "$app/Contents/Resources/application.ini" 2>/dev/null; then
      found "Firefox ESR" "$app" firefox "$support/Firefox" esr
    else
      found Firefox "$app" firefox "$support/Firefox" release
    fi
    return
  done
}

find_linux() {
  zen="$HOME/.zen"
  [ -d "$zen" ] || zen="$HOME/.config/zen"
  for c in zen zen-browser; do
    if command -v $c >/dev/null; then found Zen $c 'zen|zen-bin' "$zen" .; return; fi
  done
  mozilla="$HOME/.mozilla/firefox"
  if command -v firefox-developer-edition >/dev/null; then
    found "Firefox Developer Edition" firefox-developer-edition 'firefox.*' "$mozilla" dev-edition
  elif command -v firefox-nightly >/dev/null; then
    found "Firefox Nightly" firefox-nightly 'firefox.*' "$mozilla" nightly
  elif command -v firefox-esr >/dev/null; then
    found "Firefox ESR" firefox-esr 'firefox.*' "$mozilla" esr
  elif command -v firefox >/dev/null; then
    found Firefox firefox 'firefox.*' "$mozilla" release
  fi
}

# Prints the settings file of the profile the browser opens by default. If there are several, the one used last.
find_prefs() {
  newest=
  [ -f "$DATA/installs.ini" ] || return 0
  while IFS= read -r line; do
    case $line in Default=*) path=${line#Default=} ;; *) continue ;; esac
    case $path in /*) ;; *) path="$DATA/$path" ;; esac
    printf '%s' "$path" | grep -q "$PROFILES" || continue
    [ -f "$path/prefs.js" ] || continue
    if [ -z "$newest" ] || [ -n "$(find "$path/prefs.js" -newer "$newest")" ]; then newest="$path/prefs.js"; fi
  done < "$DATA/installs.ini"
  printf '%s' "$newest"
}

unsigned_allowed() {
  [ "$(grep "^user_pref(\"$PREF\"" "$1" | tail -n 1 | tr -d ' ')" = "user_pref(\"$PREF\",false);" ]
}

running() { pgrep -x "$PROCESS" >/dev/null 2>&1; }

get_file() {
  here=$(cd "$(dirname "$0")" 2>/dev/null && pwd) || here=
  if [ "$(basename "$0")" = install.sh ] && [ -f "$here/src/manifest.json" ]; then
    command -v npm >/dev/null || die "Building Paper Scout needs Node 22 or later: https://nodejs.org"
    say "Building Paper Scout..."
    (cd "$here" && { [ -d node_modules ] || npm ci --no-audit --no-fund; } && npm run -s package) ||
      die "The build didn't work. The messages above say why."
    XPI="$here/$FILE"
  else
    cache="${XDG_CACHE_HOME:-$HOME/.cache}/paper-scout"
    mkdir -p "$cache"
    XPI="$cache/$FILE"
    say "Downloading Paper Scout..."
    curl -fsSL "https://github.com/$REPO/releases/latest/download/$FILE" -o "$XPI.part" ||
      die "The download didn't work. Try https://github.com/$REPO/releases in your browser."
    mv "$XPI.part" "$XPI"
  fi
}

main() {
  yes=
  for arg in "$@"; do
    case $arg in
      --yes) yes=1 ;;
      *) die "Unknown option: $arg. The only one is --yes." ;;
    esac
  done

  NAME=
  case $(uname -s) in
    Darwin) find_mac ;;
    Linux) find_linux ;;
    *) die "This installer is for macOS and Linux. The README explains how to install by hand." ;;
  esac
  [ -n "$NAME" ] || die "No Zen or Firefox found. The README explains how to install by hand."

  get_file

  # Mozilla's signature is a file inside the add-on.
  if ! unzip -l "$XPI" | grep -q META-INF/mozilla.rsa; then
    [ "$NAME" != Firefox ] || die "Regular Firefox only keeps add-ons signed by Mozilla, and this one isn't signed yet.
To try it until you close Firefox: open about:debugging#/runtime/this-firefox,
choose Load Temporary Add-on, and pick
  $XPI
To keep it, use Zen or Firefox Developer Edition."

    prefs=$(find_prefs)
    [ -n "$prefs" ] || die "Couldn't find your $NAME profile. Open $NAME once, then run this again."
    if ! unsigned_allowed "$prefs"; then
      say "" "Paper Scout isn't signed by Mozilla yet, so $NAME needs one setting changed:" \
        "  $PREF = false" \
        "It lets $NAME install any unsigned add-on, so only open add-on files you trust." \
        "You can change it back in about:config, but that also turns Paper Scout off."
      if [ -z "$yes" ]; then
        (: </dev/tty) 2>/dev/null || die "Run this in a terminal, or add --yes to agree."
        printf '\nChange it and install Paper Scout? [y/N] '
        read -r answer </dev/tty || answer=
        case $answer in [yY]*) ;; *) die "Nothing was changed." ;; esac
      fi
      change=1
    fi
  fi

  if running; then
    say "" "Quit $NAME to carry on. This waits for you, and opens it again afterwards."
    while running; do sleep 1; done
  fi
  # The browser rewrites this file when it quits, so it can only be changed once it's closed.
  [ -z "${change:-}" ] || printf 'user_pref("%s", false);\n' "$PREF" >> "$prefs"

  say "" "Opening $NAME. Choose Add when it asks about Paper Scout, and it takes you through the setup."
  if [ "$(uname -s)" = Darwin ]; then
    open -a "$APP" --args "$XPI"
  else
    nohup "$APP" "$XPI" >/dev/null 2>&1 &
  fi
}

# Everything runs from here, so a download that stops halfway does nothing.
main "$@"
